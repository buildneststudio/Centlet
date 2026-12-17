'use strict';
// Opt-in only. Run through stdin in a fresh disposable capacity stack.
// Nothing from a live account or an existing browser session is used.
const assert=require('node:assert/strict');
const {randomBytes,randomUUID,createHash}=require('node:crypto');
const {statfs}=require('node:fs/promises');
const {setTimeout:delay}=require('node:timers/promises');
const {PDFDocument}=require('pdf-lib');
const http=require('node:http');
const {pool,scope,transaction,seal,mac,testMail}=require('./server/db');
const {snapshot}=require('./server/audit');
const objects=require('./server/attachments');
const site=process.env.SITE,large=process.env.QA_BACKUP_VOLUME==='10GiB';
if(!testMail||process.env.CENTLET_TEST_ONLY!=='capacity'||site!=='http://localhost:4195'||process.env.CENTLET_DB_HOST||
    !['smoke','10GiB'].includes(process.env.QA_BACKUP_VOLUME))throw Error('Only run in the disposable capacity stack.');
const count=large?1000000:1000,attachments=large?1024:5,bytes=10*1048576;
const uid=randomUUID(),email=uid+'@example.test',password=randomBytes(22).toString('hex')+'aA7!';
const query=fn=>transaction(async q=>{await scope(q,uid);return fn(q);});
const now=()=>Math.round(performance.now());
const sha=data=>createHash('sha256').update(data).digest('hex');
const hashes=new Map();
let cookie='';
// Node fetch has a shorter header timeout than Centlet's 30-minute restore.
// A real full-volume import can take longer than five minutes before it commits.
async function restore(id,rev){
  const data=JSON.stringify({id,confirm:true,rev});
  return new Promise((resolve,reject)=>{
    const req=http.request(site+'/cloud-api/copy-restore',{method:'POST',headers:{Origin:site,'X-Account':uid,
      'X-Centlet':'1','Content-Type':'application/json','Content-Length':Buffer.byteLength(data),Cookie:cookie}},res=>{
      let response='';
      res.setEncoding('utf8').on('data',chunk=>{response+=chunk;}).on('error',reject).on('end',()=>{
        if(res.statusCode!==200)return reject(Error('Restore returned HTTP '+res.statusCode));
        try{resolve(JSON.parse(response));}catch(e){reject(e);}
      });
    });
    req.setTimeout(1800000,()=>req.destroy(Error('Restore timed out')));
    req.on('error',reject).end(data);
  });
}
async function api(route,body={},status=200){
  const r=await fetch(site+'/cloud-api/'+route,{method:'POST',headers:{Origin:site,'X-Account':uid,'X-Centlet':'1',
    'Content-Type':'application/json',Cookie:cookie},body:JSON.stringify(body)});
  assert.equal(r.status,status,route+' returned HTTP '+r.status);
  if(route==='login')cookie=r.headers.getSetCookie().find(c=>c.startsWith('__Secure-centlet-4195-session=')).split(';')[0];
  return r.json();
}
async function seed(){
  const disk=await statfs('/storage');
  if(large)assert(disk.bavail*disk.bsize>45*1024**3,'Allow 45 GiB of free disk space');
  const pass=await require('./server/credentials').secretHash(password);
  const settings={theme:'light',incomeEnabled:true,budgetEnabled:true,currency:'SAR'};
  await query(async q=>{
    await q("INSERT INTO users(id,email,username,pass,ready) VALUES($1,$2,'Volume test',$3,true)",[uid,email,pass]);
    await q('INSERT INTO preferences(user_id,settings,messages) VALUES($1,$2,$3)',[uid,settings,{zone:'UTC',email:false,browser:false,lead:0}]);
  });
  const pdf=await PDFDocument.create();
  pdf.addPage().drawText('Centlet synthetic volume-test receipt');
  const source=Buffer.from(await pdf.save()),cut=source.lastIndexOf('startxref');
  const payload=Buffer.alloc(bytes,32);
  source.copy(payload,0,0,cut);source.copy(payload,bytes-(source.length-cut),cut);
  // The filler is legal whitespace before startxref. Every receipt has a distinct comment and encryption key.
  const files=[],parts=[];
  for(let i=0;i<attachments;i++){
    const key=randomUUID();
    payload.write('% Synthetic receipt '+String(i).padStart(5,'0')+'\n',cut);
    hashes.set(key,sha(payload));
    files.push({name:'Receipt '+i+'.pdf',key,type:'application/pdf',size:bytes});
    if(!large){parts.push(Buffer.from(payload));continue;}
    const object=await query(async q=>{
      const f=await objects.store(uid,key,payload,q);
      await q('INSERT INTO files(user_id,id,mime,locator,wrapped_key) VALUES($1,$2,$3,$4,$5)',[uid,key,'application/pdf',f.locator,f.wrapped_key]);
      return f;
    });
    assert(objects.valid(object.locator));
    if((i+1)%256===0)console.log('Encrypted receipts',i+1);
  }
  function insert(kind,position,row){
    return {kind,position,id:row.id,body:seal(uid+':'+kind+':'+row.id,row),
      fingerprint:mac(uid+':'+JSON.stringify(row)),audit_state:snapshot(uid,kind,row)};
  }
  for(let start=0;start<count;start+=1000){
    const batch=start?[]:[insert('categories',0,{id:'shopping',name:'Shopping',color:'#ff913a',icon:'bag'})];
    for(let i=start;i<start+1000;i++)batch.push(insert('transactions',i,{id:'sale-'+i,categoryId:'shopping',
      amount:100+i,date:'2026-12-01',type:'expense',description:'Sample',attachments:large&&files[i]?[files[i]]:[]}));
    await query(q=>q('INSERT INTO records(user_id,kind,position,id,body,fingerprint,audit_state) SELECT $1,r.* FROM jsonb_to_recordset($2) AS r(kind text,position int,id text,body text,fingerprint text,audit_state text)',[uid,JSON.stringify(batch)]));
    if(!((start+1000)%250000))console.log('Transactions',start+1000);
  }
  return {files,parts};
}
async function maxUpload({files,parts}){
  const record={id:'sale-0',categoryId:'shopping',amount:100,date:'2026-12-01',type:'expense',description:'Sample',attachments:files};
  const manifest={rev:0,transaction:{id:record.id,create:false,record},files:files.map(({key,size})=>({key,size}))};
  const body=new Blob([JSON.stringify(manifest),'\n',...parts]);
  assert(body.size>=5*bytes&&body.size<5*bytes+4096);
  const start=now();
  const res=await fetch(site+'/cloud-api/save',{method:'POST',headers:{Origin:site,'X-Account':uid,'X-Centlet':'1',
    'Content-Type':'application/octet-stream',Cookie:cookie},body});
  assert.equal(res.status,200);
  assert.equal((await res.json()).rev,1);
  console.log('Saved five 10 MiB receipts over HTTP',body.size,'bytes in',now()-start,'ms');
  const state=await api('state');
  assert.equal(state.rev,1);
  assert.deepEqual(state.ledger.transactions[0],record);
}
async function test(){
  const fixture=await seed();
  assert((await api('login',{email,password})).signedIn);
  if(!large)await maxUpload(fixture);
  const start=now(),{id}=await api('copy-new'),phases=new Set();
  const fetchJob=async()=> (await api('copy-list')).items.find(x=>x.id===id);
  let relogged=false,reads=0,worst=0;
  for(;;){
    assert(now()-start<1800000,'Job timed out');
    const began=now(),job=await fetchJob();
    worst=Math.max(worst,now()-began);reads++;
    assert(job);assert.notEqual(job.status,'failed',job.failure||'Backup failed');
    if(job.status==='ready'){
      assert(job.verified&&job.attachments);
      assert.equal(job.entries,count+1);assert.equal(job.receipts,attachments);
      assert(Number(job.bytes)>attachments*bytes);
      console.log('Verified ZIP',job.entries,'records',job.receipts,'files',job.bytes,'bytes',now()-start,'ms, max poll',worst,'ms over',reads,'requests');
      break;
    }
    assert.equal(job.status,'queued');assert(!job.verified);
    if(job.progress){
      const {phase,completed,total}=job.progress;
      assert(completed>=0&&completed<=total);
      if(!phases.has(phase)){phases.add(phase);console.log('Phase',phase,'after',now()-start,'ms');}
      if(!relogged&&large&&completed>0){
        await api('copy-new',{},400);
        assert((await api('logout')).signedOut);
        await api('copy-list',{},401);
        cookie='';
        assert((await api('login',{email,password})).signedIn);
        const resumed=await fetchJob();
        assert.equal(resumed.id,id);assert(resumed.progress||resumed.verified);
        console.log('Same job after sign out and fresh login. Duplicate request rejected.');
        relogged=true;
      }
    }
    await delay(large?750:100);
  }
  if(large){assert(relogged);assert.equal(phases.size,3);}
  const restoreStart=now();
  assert((await restore(id,large?0:1)).restored);
  const [{n}]=await query(q=>q("SELECT count(*)::int AS n FROM records WHERE user_id=$1 AND kind='transactions'",[uid]));
  assert.equal(n,count);
  const files=await query(q=>q('SELECT id,locator,mime,wrapped_key FROM files WHERE user_id=$1',[uid]));
  assert.equal(files.length,attachments);
  for(const f of files)assert.equal(sha(await objects.load(uid,f)),hashes.get(f.id));
  console.log('Restored',n,'transactions and checked every attachment against its original SHA-256 in',now()-restoreStart,'ms.');
}
test().catch(e=>{console.error(e.message.slice(0,150),e.stack.split('\n')[1]);process.exitCode=1;}).finally(()=>pool.end());
