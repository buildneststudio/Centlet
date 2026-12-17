'use strict';
const fs=require('node:fs/promises');
const {constants:C}=require('node:fs');
const {join}=require('node:path');
const {createGzip,createGunzip}=require('node:zlib');
const {pipeline}=require('node:stream/promises');
const {createHmac}=require('node:crypto');
const {day,categories,tag,project}=require('./log-schema');
const folders=Object.fromEntries([...new Set(categories.values())].map(k=>[k,['email','telegram'].includes(k)?'notifications/'+k:k]));
const prefix=k=>({error:'system_error',backups:'backup'})[k]||k;
const DAY=86400000,WIDTH=32,MAX_LINE=4096,MAX_BYTES=1024*1024*256;
const extra=Buffer.byteLength(',"scope":"'+'0'.repeat(32)+'"');
const append=C.O_CREAT|C.O_APPEND|C.O_WRONLY;
const absent=e=>{if(e.code!=='ENOENT')throw e;};
const regular=st=>st.isFile()&&st.nlink===1;
function check(ok){if(!ok)throw Error('Log storage unavailable');}
// Only known directories and generated basenames reach the filesystem.
// On Linux each lookup is relative to an open, no-follow directory descriptor.
async function inside(root,folder,fn,create=false){
  const handles=[];
  let path=root;
  try{
    for(const part of ['',...folder.split('/')]){
      if(part)path=join(path,part);
      if(create)await fs.mkdir(path,{mode:0o700}).catch(e=>{if(e.code!=='EEXIST')throw e;});
      if(process.platform==='linux'){
        const handle=await fs.open(path,C.O_DIRECTORY|C.O_NOFOLLOW|C.O_RDONLY);
        handles.push(handle);
        path='/proc/self/fd/'+handle.fd;
      }else check((await fs.lstat(path)).isDirectory());
    }
    return await fn(path);
  }finally{await Promise.all(handles.map(h=>h.close()));}
}
async function open(path,flags=C.O_RDONLY){
  check(!(await fs.lstat(path).then(s=>!regular(s),absent)));
  const h=await fs.open(path,flags|C.O_NOFOLLOW|C.O_NONBLOCK,0o600);
  try{check(regular(await h.stat()));return h;}
  catch(e){await h.close();throw e;}
}
async function using(path,flags,fn){
  const h=await open(path,flags);
  try{return await fn(h);}finally{await h.close();}
}
async function* lines(h,gz,size){
  if(!size)return;
  const raw=h.createReadStream({start:0,end:size-1,autoClose:false});
  const input=gz?raw.pipe(createGunzip()):raw;
  if(gz)raw.on('error',e=>input.destroy(e));
  let carry=Buffer.alloc(0),total=0;
  try{
    for await(let chunk of input){
      total+=chunk.length;
      check(total<=MAX_BYTES);
      if(carry.length)chunk=Buffer.concat([carry,chunk]);
      let start=0,end;
      while((end=chunk.indexOf(10,start))>=0){
        check(end-start<MAX_LINE);
        yield chunk.subarray(start,end+1);
        start=end+1;
      }
      carry=chunk.subarray(start);
      check(carry.length<MAX_LINE);
    }
    check(!carry.length);
  }finally{input.destroy();raw.destroy();}
}
// One fixed-width metadata record per JSON line. No raw user identifiers.
// Positions refer to uncompressed bytes even after a file is gzipped.
function indexRow(buf,n,row,offset,len){
  if(tag(row?.scope))buf.write(row.scope,n,16,'hex');
  buf.writeUInt32LE(offset,n+16);
  buf.writeUInt32LE(len,n+20);
  buf.writeDoubleLE(Date.parse(row?.time)||0,n+24);
}
function parse(line){
  try{return JSON.parse(line.toString());}catch{return null;}
}
function createStore({root,days,compression,compressionDays,maxFile,maxTotal,now,warn}){
  const files=new Map(),cache=new Map();
  let used=0,cached=0,sweepDate,sequence=new Map(),lastSweep=0;
  function forget(f){
    if(cache.has(f)){cached-=cache.get(f).length;cache.delete(f);}
  }
  function account(f,delta){used+=delta;f.disk+=delta;}
  const run=(f,fn)=>inside(root,f.folder,dir=>fn(join(dir,f.name),join(dir,f.base+'.idx')));
  async function repair(f){
    await run(f,async(path,idx)=>{
      const size=(await fs.lstat(idx).catch(absent))?.size;
      if(size&&size%WIDTH===0&&size<=MAX_BYTES/2){
        const valid=await using(idx,C.O_RDONLY,async h=>{
          const b=Buffer.alloc(WIDTH);
          await h.read(b,0,WIDTH,size-WIDTH);
          return f.gz||b.readUInt32LE(16)+b.readUInt32LE(20)===f.size;
        });
        if(valid){f.meta=size;return;}
      }
      // A crash between writing the log and its index is recoverable.
      const tmp=idx+'.partial';
      await fs.unlink(tmp).catch(absent);
      try{
        let offset=0,n=0;
        const buf=Buffer.alloc(65536);
        await using(tmp,C.O_CREAT|C.O_EXCL|C.O_WRONLY,out=>using(path,C.O_RDONLY,async h=>{
          for await(const line of lines(h,f.gz,f.size)){
            if(line.length<64)throw Error('Invalid diagnostic record');
            indexRow(buf,n,parse(line),offset,line.length);
            offset+=line.length;n+=WIDTH;
            if(n===buf.length){await out.writeFile(buf);buf.fill(0);n=0;}
          }
          if(n)await out.writeFile(buf.subarray(0,n));
        }));
        await fs.rename(tmp,idx);
        f.meta=(await fs.lstat(idx)).size;
      }finally{await fs.unlink(tmp).catch(absent);}
    });
  }
  async function scan(k,folder){
    const pattern=new RegExp('^'+prefix(k)+'_(\\d{4}-\\d{2}-\\d{2})(?:_([1-9]\\d{0,7}))?\\.log(\\.gz)?$');
    const legacy=/^centlet-(\d{4}-\d{2}-\d{2})-(?:web|worker)\.jsonl(\.gz)?$/;
    await inside(root,folder,async dir=>{
      const names=new Set(await fs.readdir(dir));
      for(const name of names){
        try{
          const base=name.replace(/\.gz$/,'');
          const fresh=pattern.exec(name),old=legacy.exec(name),m=fresh||old;
          if(!m){
            const original=name.replace(/(?:\.gz\.partial|\.idx(?:\.partial)?)$/,'');
            if(original!==name&&(pattern.test(original)||legacy.test(original))&&
              (name.endsWith('.partial')||(!names.has(original)&&!names.has(original+'.gz'))))
              await fs.unlink(join(dir,name)).catch(absent);
            continue;
          }
          if(!Number.isFinite(Date.parse(m[1]))||day(Date.parse(m[1]))!==m[1])continue;
          const st=await fs.lstat(join(dir,name));
          if(!regular(st))continue;
          const key=folder+'/'+base,gz=name.endsWith('.gz'),seq=Number(fresh?.[2]||0);
          if(gz&&names.has(base))continue;
          const f={key,base,folder,name,k,date:m[1],seq,gz,legacy:!!old,size:st.size,disk:st.size,meta:0,pins:0};
          files.set(key,f);used+=st.size;
          if(old)continue;
          const id=k+m[1];
          sequence.set(id,Math.max(sequence.get(id)||0,seq+Number(gz)));
          try{await repair(f);account(f,f.meta);}
          catch(e){
            f.broken=true;
            account(f,(await fs.lstat(join(dir,base+'.idx')).catch(absent))?.size||0);
            warn(e);
          }
        }catch(e){warn(e);}
      }
    },true);
  }
  async function remove(f){
    if(f.pins||f.busy)return false;
    f.busy=true;
    try{
      await run(f,async(path,idx)=>{
        await fs.unlink(path).catch(absent);
        if(!f.legacy)await fs.unlink(idx).catch(absent);
      });
      forget(f);files.delete(f.key);used-=f.disk;
      return true;
    }catch(e){warn(e);return false;}
    finally{f.busy=false;}
  }
  async function space(bytes,except){
    if(used+bytes<=maxTotal)return;
    const priority=f=>Number(['error','security','authentication'].includes(f.k));
    const order=[...files.values()].filter(f=>f!==except&&!f.busy&&!f.pins)
      .sort((a,b)=>a.date.localeCompare(b.date)||priority(a)-priority(b)||a.seq-b.seq);
    for(const f of order){
      if(await remove(f)&&used+bytes<=maxTotal)return;
    }
    check(used+bytes<=maxTotal);
  }
  async function compress(f){
    if(f.busy||f.pins||f.gz||f.broken)return;
    f.busy=true;
    try{
      await run(f,async path=>{
        const dest=path+'.gz',tmp=dest+'.partial';
        check(!await fs.lstat(dest).catch(absent));
        try{
          await using(path,C.O_RDONLY,src=>using(tmp,C.O_WRONLY|C.O_CREAT|C.O_EXCL,async out=>{
            const input=src.createReadStream({autoClose:false});
            await pipeline(input,createGzip({level:3}),async stream=>{
              for await(const chunk of stream)await out.writeFile(chunk);
            });
            await out.sync();
          }));
          const {size}=await fs.lstat(tmp);
          await fs.rename(tmp,dest);
          await fs.unlink(path);
          f.gz=true;f.name+='.gz';account(f,size-f.size);f.size=size;
        }finally{await fs.unlink(tmp).catch(absent);}
      });
    }finally{f.busy=false;}
  }
  async function sweep(){
    const t=now();
    if(!sweepDate){
      for(const [k,dir] of Object.entries(folders))await scan(k,dir).catch(warn);
      for(const dir of ['notifications','errors']){
        if(await fs.lstat(join(root,dir)).catch(absent))await scan(dir,dir).catch(warn);
      }
    }
    if(sweepDate===day(t)&&t-lastSweep<3600000)return;
    sweepDate=day(t);lastSweep=t;
    for(const id of sequence.keys())if(!id.endsWith(sweepDate))sequence.delete(id);
    for(const f of files.values()){
      const age=Math.floor((t-Date.parse(f.date))/DAY);
      if(age>=days)await remove(f);
      else if(compression&&age>=compressionDays)await compress(f).catch(warn);
    }
    await space(0).catch(warn);
  }
  async function appendRows(k,date,rows){
    const folder=folders[k],id=k+date;
    let i=0,seq=sequence.get(id)||0;
    while(i<rows.length){
      const base=prefix(k)+'_'+date+(seq?'_'+seq:'')+'.log',key=folder+'/'+base;
      let f=files.get(key);
      if(f&&(f.broken||f.gz||f.size+rows[i].length>maxFile)){seq++;continue;}
      sequence.set(id,seq);
      if(!f)f={key,base,name:base,k,date,seq,folder,size:0,meta:0,disk:0,pins:0};
      const start=i;
      let bytes=0;
      while(i<rows.length&&f.size+bytes+rows[i].length<=maxFile&&f.disk+bytes+rows[i].length+(i-start+1)*WIDTH<=maxTotal){
        bytes+=rows[i++].length;
      }
      if(i===start){if(!f.size)throw Error('Log entry too large');seq++;continue;}
      const data=Buffer.concat(rows.slice(start,i)),meta=Buffer.alloc((i-start)*WIDTH);
      let offset=f.size;
      for(let j=start;j<i;j++){
        indexRow(meta,(j-start)*WIDTH,parse(rows[j]),offset,rows[j].length);
        offset+=rows[j].length;
      }
      await space(bytes+meta.length,f);
      try{
        await run(f,(path,idx)=>using(path,append,async h=>{
          check((await h.stat()).size===f.size);
          await using(idx,append,async index=>{
            check((await index.stat()).size===f.meta);
            await h.writeFile(data);
            await index.writeFile(meta);
          });
        }));
        files.set(key,f);forget(f);
        f.size+=bytes;f.meta+=meta.length;account(f,bytes+meta.length);
      }catch(e){
        // Never reuse an uncertain tail. Reconcile its size at the next startup.
        f.broken=true;
        // Keep nonexistent files out of memory when the disk remains unavailable.
        const actual=await run(f,async(path,idx)=>{
          const a=await fs.lstat(path).catch(absent),b=await fs.lstat(idx).catch(absent);
          return (a?.size||0)+(b?.size||0);
        }).catch(()=>null);
        if(actual||f.disk){
          files.set(key,f);account(f,(actual??f.disk+bytes+meta.length)-f.disk);
        }
        throw e;
      }
    }
  }
  async function index(f){
    const length=f.meta;
    if(cache.has(f))return cache.get(f);
    check(length<=MAX_BYTES/2);
    const buf=Buffer.alloc(length);
    await run(f,(_,path)=>using(path,C.O_RDONLY,async h=>{
      let offset=0;
      while(offset<length){
        const {bytesRead}=await h.read(buf,offset,length-offset,offset);
        check(bytesRead);offset+=bytesRead;
      }
    }));
    if(length===f.meta&&!cache.has(f)&&length<=32*1024*1024){
      cache.set(f,buf);cached+=length;
      while(cached>32*1024*1024)forget(cache.keys().next().value);
    }
    return buf;
  }
  function* positions(buf,needle,limit=buf.length){
    for(let i=buf.indexOf(needle);i>=0&&i+WIDTH<=limit;i=buf.indexOf(needle,i+1)){
      if(i%WIDTH===0)yield i;
    }
  }
  // Store only byte counts and snapshot boundaries for selected files.
  // Never resolve a pathname supplied by an HTTP client.
  async function select(scope,ids){
    check(tag(scope));
    const needle=Buffer.from(scope,'hex'),result=[];
    try{
      for(const f of [...files.values()]){
        if(f.legacy||f.broken||f.busy||!f.meta||!files.has(f.key))continue;
        const id=createHmac('sha256',scope).update(f.key).digest('hex').slice(0,32);
        if(ids&&!ids.has(id))continue;
        f.pins++;
        let keep=false;
        try{
          const limit=f.meta,size=f.size;
          const buf=await index(f);
          let modified=0,bytes=0,count=0;
          for(const i of positions(buf,needle,limit)){
            const len=buf.readUInt32LE(i+20),t=buf.readDoubleLE(i+24);
            check(len>extra&&len<=MAX_LINE&&Number.isFinite(t)&&day(t)===f.date);
            bytes+=len-extra;modified=Math.max(modified,t);count++;
          }
          if(!count)continue;
          const info={id,category:f.k,date:f.date,name:f.name,bytes,modified,count};
          if(ids){
            keep=true;
            result.push({info,path:f.key,rows:(skip=0,take=count)=>read(f,needle,scope,limit,size,skip,take),release:()=>f.pins--});
          }else result.push(info);
        }finally{if(!keep)f.pins--;}
      }
      if(ids&&result.length!==ids.size)
        throw Object.assign(Error('Log selection unavailable. Refresh the files and try again.'),{status:409});
      return result;
    }catch(e){
      if(ids)for(const entry of result)entry.release();
      throw e;
    }
  }
  async function* read(f,needle,scope,limit,size,skip,take){
    if(!take)return;
    const buf=await index(f);
    const h=await run(f,path=>open(path));
    let offset=0,block,start=-1;
    const iter=f.gz?lines(h,true,size):null;
    try{
      for(const i of positions(buf,needle,limit)){
        if(skip-->0)continue;
        const pos=buf.readUInt32LE(i+16),len=buf.readUInt32LE(i+20);
        let line;
        if(iter){
          while(offset<=pos){
            const {value}=await iter.next();
            check(value);
            if(offset===pos)line=value;
            offset+=value.length;
          }
          check(line?.length===len);
        }else{
          check(pos+len<=size);
          if(start<0||pos<start||pos+len>start+block.length){
            block=Buffer.alloc(Math.min(65536,size-pos));start=pos;
            const {bytesRead}=await h.read(block,0,block.length,pos);
            block=block.subarray(0,bytesRead);
          }
          line=block.subarray(pos-start,pos-start+len);
        }
        const row=parse(line),safe=project(row);
        check(row?.scope===scope&&safe&&day(safe.time)===f.date);
        const output=Buffer.from(JSON.stringify(safe)+'\n');
        check(output.length===len-extra);
        yield output;
        if(--take<=0)break;
      }
    }finally{
      try{await iter?.return();}finally{await h.close();}
    }
  }
  return {sweep,appendRows,select,usage:()=>used};
}
module.exports={createStore,folders,prefix};
