'use strict';
const {Readable}=require('node:stream');
const {crc32}=require('node:zlib');
const yazl=require('yazl'),yauzl=require('yauzl');
const {seal,open,mac,encrypt,decrypt,fail}=require('./db');
const {kinds,validate,preferences,reminders,warrantyDue}=require('./ledger');
const storage=require('./storage');
const {PART}=storage,MAX=16*1024*PART,ROW=64*PART;
const tag=(uid,cid,n)=>'zip:'+uid+':'+cid+':'+n;
const check=ok=>{if(!ok)fail('Invalid or incomplete Centlet ZIP. Your data is unchanged.');};

async function put(q,uid,cid,n,data,temp=false){
  if(n*PART+data.length>MAX)fail('This ZIP exceeds the 16 GiB limit.');
  await storage.writeBlock(uid,cid,n,encrypt(tag(uid,cid,n),data),temp);
}
async function get(uid,cid,n,temp=false){
  return decrypt(tag(uid,cid,n),await storage.readBlock(uid,cid,n,temp));
}

// Account backups contain portable file references, never receipt payloads.
// The key for each object is re-wrapped under the destination account on restore.
const objects=require('./attachments');
async function* links(q,uid){
  await q(`DECLARE archive_links NO SCROLL CURSOR FOR SELECT id,locator,wrapped_key
    FROM files WHERE user_id=$1 ORDER BY id`,[uid]);
  while(true){
    const batch=await q('FETCH 256 FROM archive_links');
    if(!batch.length)break;
    yield Buffer.from(batch.map(r=>JSON.stringify([r.id,r.locator,objects.unwrap(uid,r).toString('hex')])+'\n').join(''));
  }
  await q('CLOSE archive_links');
}

// Stream a complete download directly from the host. Only the account ZIP
// and the references to immutable objects are retained by the scheduler.
async function* complete(uid,cid,size,query){
  const zip=new yazl.ZipFile();
  zip.on('error',err=>zip.outputStream.destroy(err));
  const database=Readable.from((async function*(){
    for(let i=0;i*PART<size;i++)yield await get(uid,cid,i);
  })(),{objectMode:false});
  database.on('error',e=>zip.outputStream.destroy(e));
  zip.addReadStream(database,'database.zip',{compress:false});
  const refs=await query(q=>q('SELECT locator FROM copy_links WHERE user_id=$1 AND copy_id=$2 ORDER BY locator',[uid,cid]));
  for(const {locator} of refs){
    zip.addReadStreamLazy('attachments/'+objects.relative(locator),{compress:false},cb=>{
      if(zip.outputStream.destroyed)return;
      objects.read(uid,locator).then(bytes=>cb(null,Readable.from([bytes])),err=>cb(err));
    });
  }
  zip.end({forceZip64Format:true});
  try{yield* zip.outputStream;}finally{database.destroy();zip.outputStream.destroy();}
}

// One repeatable-read snapshot covers both records and attachments.
async function write(q,uid,copy,p){
  q.onRollback(()=>storage.remove(uid,copy.id,false));
  const [{n:total}]=await q('SELECT count(*)::int AS n FROM files WHERE user_id=$1',[uid]);
  if(total>500000)fail('Too many attachment references.');
  await q('INSERT INTO copy_links SELECT user_id,$2,locator FROM files WHERE user_id=$1',[uid,copy.id]);
  let count=0;
  async function* records(){
    await q('DECLARE archive_rows NO SCROLL CURSOR FOR SELECT kind,id,body FROM records WHERE user_id=$1 ORDER BY kind,position',[uid]);
    while(true){
      const rows=await q('FETCH 256 FROM archive_rows');
      if(!rows.length)break;
      let lines='';
      for(const row of rows){
        const r=open(uid+':'+row.kind+':'+row.id,row.body);

        const line=JSON.stringify([row.kind,r])+'\n';
        if(Buffer.byteLength(line)>ROW)fail('A record is too large to export.');
        lines+=line;
        count++;
        if(lines.length>PART){yield Buffer.from(lines);lines='';}
      }
      if(lines)yield Buffer.from(lines);
    }
    await q('CLOSE archive_rows');
  }
  const zip=new yazl.ZipFile();
  const output=zip.outputStream;
  zip.on('error',e=>output.destroy(e));
  const {zone,lead,email,browser}=p.messages;
  zip.addBuffer(Buffer.from(JSON.stringify({version:3,createdAt:copy.created,settings:preferences(p.settings),
    reminders:{zone,lead,email,browser},attachments:total})),'account.json');
  const rows=Readable.from(records(),{objectMode:false});
  rows.on('error',e=>output.destroy(e));
  zip.addReadStream(rows,'records.ndjson');
  if(total){
    const index=Readable.from(links(q,uid),{objectMode:false});
    index.on('error',e=>output.destroy(e));
    zip.addReadStream(index,'attachments.ndjson');
  }
  zip.end({forceZip64Format:true});
  let n=0,used=0;
  const part=Buffer.allocUnsafe(PART);
  try{
    for await(const data of output){
      for(let i=0;i<data.length;){
        const copied=data.copy(part,used,i);
        used+=copied;i+=copied;
        if(used===PART){await put(q,uid,copy.id,n++,part);used=0;}
      }
    }
    if(used)await put(q,uid,copy.id,n,part.subarray(0,used));
  }finally{rows.destroy();output.destroy();}
  await storage.sync(uid,copy.id);
  await q(`UPDATE account_copies SET bytes=$3,entries=$4,receipts=$5,status='ready',created=now()
    WHERE user_id=$1 AND id=$2`,[uid,copy.id,n*PART+used,count,total]);
}

// yauzl asks for small ranges, including the directory at the end. Cache
// a small window for the directory and file contents. A single-block cache
// would repeatedly evict the directory for ZIPs with many small files.
class ArchiveReader extends yauzl.RandomAccessReader{
  constructor(uid,copy){super();this.fetch=n=>get(uid,copy.id,n,copy.status==='upload');this.blocks=new Map();}
  _readStreamForRange(start,end){return Readable.from(this.range(start,end),{objectMode:false});}
  async *range(start,end){
    while(start<end){
      const n=Math.floor(start/PART),offset=start%PART;
      const block=this.blocks.get(n)||await this.fetch(n);
      this.blocks.delete(n);
      this.blocks.set(n,block);
      if(this.blocks.size>4)this.blocks.delete(this.blocks.keys().next().value);
      const slice=block.subarray(offset,offset+end-start);
      check(slice.length);
      yield slice;
      start+=slice.length;
    }
  }
}

async function* contents(zip,entry,max){
  check(!entry.isEncrypted()&&entry.uncompressedSize>0&&entry.uncompressedSize<=max);
  const source=await new Promise((resolve,reject)=>zip.openReadStream(entry,(err,s)=>err?reject(err):resolve(s)));
  let size=0,crc=0;
  for await(const chunk of source){
    size+=chunk.length;check(size<=max);
    crc=crc32(chunk,crc);yield chunk;
  }
  check(size===entry.uncompressedSize&&crc===entry.crc32);
}
async function buffer(zip,entry,max){
  const pieces=[];
  for await(const chunk of contents(zip,entry,max))pieces.push(chunk);
  return Buffer.concat(pieces);
}
async function* lines(zip,entry){
  const parts=[];
  let length=0;
  for await(const chunk of contents(zip,entry,MAX)){
    for(let pos=0;pos<chunk.length;){
      const newline=chunk.indexOf(10,pos);
      const bytes=chunk.subarray(pos,newline<0?chunk.length:newline);
      length+=bytes.length;check(length<=ROW);
      parts.push(bytes);
      if(newline<0)break;
      yield JSON.parse(Buffer.concat(parts,length).toString());
      pos=newline+1;parts.length=0;length=0;
    }
  }
  check(!length);
}
async function readRecords(zip,entry,q,uid,refs){
  const init=fn=>Object.fromEntries(kinds.map(k=>[k,fn()]));
  const batch=init(()=>[]),positions=init(()=>0),budgetKeys=new Set();
  let bytes=0,count=0;
  async function flush(){
    if(!count)return;
    validate(batch,refs,true,budgetKeys);
    const insert=[];
    for(const k of kinds){
      for(const r of batch[k]){
        check(positions[k]<500000);
        insert.push({kind:k,id:r.id,position:positions[k]++,audit_state:require('./audit').snapshot(uid,k,r),body:seal(uid+':'+k+':'+r.id,r),
          fingerprint:mac(uid+':'+JSON.stringify(r)),warranty_due:warrantyDue(uid,r)});
      }
      batch[k].length=0;
    }
    await q(`INSERT INTO records(user_id,kind,id,position,body,fingerprint,audit_state,warranty_due) SELECT $1,r.* FROM jsonb_to_recordset($2)
      AS r(kind text,id text,position int,body text,fingerprint text,audit_state text,warranty_due text)`,[uid,JSON.stringify(insert)]);
    bytes=count=0;
  }
  for await(const pair of lines(zip,entry)){
    check(Array.isArray(pair)&&pair.length===2&&kinds.includes(pair[0]));
    batch[pair[0]].push(pair[1]);
    bytes+=JSON.stringify(pair).length;
    if(++count>=256||bytes>PART)await flush();
  }
  await flush();
  check(positions.categories>0);
}

async function restore(q,uid,copy,p){
  const zip=await new Promise((resolve,reject)=>yauzl.fromRandomAccessReader(new ArchiveReader(uid,copy),Number(copy.bytes),
    {lazyEntries:true,autoClose:false,strictFileNames:true},(err,z)=>err?reject(err):resolve(z)));
  const refs=new Map();

  function next(){
    return new Promise((resolve,reject)=>{
      const finish=(err,v)=>{
        zip.off('entry',entry);zip.off('end',end);zip.off('error',error);
        if(err)reject(err);else resolve(v);
      };
      const entry=v=>finish(null,v),end=()=>finish(null,null),error=e=>finish(e);
      zip.once('entry',entry).once('end',end).once('error',error);
      zip.readEntry();
    });
  }
  try{
    if(zip.entryCount<2||zip.entryCount>3)fail('Select the account ZIP. For a complete download, extract it first and select database.zip.');
    const meta=await next();
    if(meta.fileName!=='account.json')fail('Extract the backup first, copy the attachments folder and select database.zip.');
    const info=JSON.parse((await buffer(zip,meta,65536)).toString());
    check(info.version===3&&Number.isInteger(info.attachments)&&info.attachments>=0&&info.attachments<=500000);
    const settings=preferences(info.settings),messages=reminders(info.reminders);
    const data=await next();
    check(data.fileName==='records.ndjson');
    await q("SET LOCAL statement_timeout='120s'");
    await q('DELETE FROM records WHERE user_id=$1',[uid]);
    await q('DELETE FROM files WHERE user_id=$1',[uid]);
    await readRecords(zip,data,q,uid,refs);
    check(refs.size===info.attachments);
    if(refs.size){
      const index=await next();
      check(index?.fileName==='attachments.ndjson');
      let group=[];
      async function insert(){
        if(!group.length)return;
        // Restore only the reference and its wrapped object key. Check the
        // encrypted object on access, so a folder can be copied in later.
        await q(`INSERT INTO files(user_id,id,mime,locator,wrapped_key)
          SELECT $1,* FROM unnest($2::uuid[],$3::text[],$4::text[],$5::bytea[])`,
          [uid,group.map(f=>f.id),group.map(f=>f.mime),group.map(f=>f.locator),group.map(f=>f.wrapped_key)]);
        group=[];
      }
      for await(const row of lines(zip,index)){
        check(Array.isArray(row)&&row.length===3);
        const [id,locator,key]=row;
        check(refs.has(id)&&objects.valid(locator)&&typeof key==='string'&&/^[a-f0-9]{64}$/.test(key));
        group.push({id,mime:refs.get(id),locator,wrapped_key:objects.wrap(uid,id,locator,Buffer.from(key,'hex'))});
        refs.delete(id);
        if(group.length===256)await insert();
      }
      await insert();
    }
    check(!refs.size&&!(await next()));
    // Keep delivery consent and the connected bot on the destination account.
    await q(`UPDATE preferences SET settings=$2,messages=$3,rev=rev+1 WHERE user_id=$1`,
      [uid,settings,{...p.messages,zone:messages.zone,lead:messages.lead}]);
  }finally{zip.close();}
}
module.exports={write,restore,put,get,complete,PART,MAX};
