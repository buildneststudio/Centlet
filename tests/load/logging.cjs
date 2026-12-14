'use strict';
// Run via stdin in the QA web container only. No external deliveries.
const {createLogger,trace,current}=require('./server/logs');
const {mailConfig,pool}=require('./server/db');
const fs=require('node:fs/promises');
const {join}=require('node:path');
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {createGzip,gunzipSync}=require('node:zlib');
const {Readable}=require('node:stream');
const {archive}=require('./server/diagnostics');
const {deliver}=require('./server/worker');
const tests=require('node:test');
if(process.env.SITE!=='http://localhost:4195'||mailConfig().mode!=='test')throw Error('Use QA only');
const tag=i=>createHash('sha256').update('qa-'+i).digest('hex').slice(0,32);
const run=(i,fn)=>trace(()=>{current().scope=tag(i);return fn();});
tests.test('Host logging under synthetic account load',async t=>{
  const root=await fs.mkdtemp('/storage/temp/qa-logs-');
  t.after(async()=>{await fs.rm(root,{recursive:true,force:true});await pool.end();});
  let now=Date.UTC(2026,11,1,1);
  const log=createLogger({role:'web',now:()=>now,root});
  const start=performance.now();
  for(let i=0;i<100000;i+=2000){
    await Promise.all(Array.from({length:2000},(_,j)=>run(i+j,async()=>{
      await Promise.resolve();
      log.request('save',200,11);
    })));
    await log.flush();
  }
  const finish=performance.now();
  const list=await log.select(tag(99999));
  const cold=performance.now();
  assert.equal(list.length,1);
  assert.equal(list[0].count,1);
  const lengths=[];
  for(const name of await fs.readdir(join(root,'request'))){
    if(!name.endsWith('.log'))continue;
    const file=join(root,'request',name);
    lengths.push((await fs.readFile(file,'utf8')).trimEnd().split('\n').length);
  }
  assert.equal(lengths.reduce((n,m)=>n+m,0),100000);
  assert.ok(lengths.length>=2);
  const hot=performance.now();
  for(let i=0;i<50;i++)assert.equal((await log.select(tag(i*1999)))[0].count,1);
  t.diagnostic(JSON.stringify({elapsedMs:Math.round(finish-start),coldListMs:Math.round(cold-finish),
    warmMeanMs:Math.round((performance.now()-hot)/50),counts:lengths,bytes:log.status().usage}));
  // Select a record from the oldest compressed part and the new active file.
  now+=7*86400000;
  run(0,()=>log.request('state',200,1));
  await log.flush();
  const files=await log.select(tag(0));
  assert.ok(files.some(f=>f.name.endsWith('gz')));
  const entries=await log.select(tag(0),new Set(files.map(f=>f.id)));
  try{
    const collected=await Array.fromAsync(Readable.from(archive(entries,{version:'test'},now)).pipe(createGzip()));
    const tar=gunzipSync(Buffer.concat(collected)).toString();
    assert(tar.includes('request/request_2026-12-01.log')&&tar.includes('request/request_2026-12-08.log'));
    assert(!tar.includes('scope')&&!tar.includes('.log.gz'));
    assert.equal(tar.split('"event":"request"').length,3);
  }finally{for(const entry of entries)entry.release();}
});
tests.test('Directory symlinks, file symlinks and hard links are refused on Linux',async t=>{
  const root=await fs.mkdtemp('/tmp/qa-logs-');
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const outside=join(root,'fixture');
  await fs.writeFile(outside,'fixture');await fs.mkdir(join(root,'elsewhere'));
  await fs.symlink(join(root,'elsewhere'),join(root,'authentication'));
  const log=createLogger({role:'web',root,now:()=>Date.UTC(2026,11,1)});
  await log.flush();
  await fs.symlink(outside,join(root,'security','security_2026-12-01.log'));
  await fs.link(outside,join(root,'request','request_2026-12-01.log'));
  log.request('login',401,1);await log.flush();
  assert.equal(await fs.readFile(outside,'utf8'),'fixture');
  assert.equal((await fs.readdir(join(root,'elsewhere'))).length,0);
  assert(log.status().degraded);
});
tests.test('Email and Telegram success and failure via the actual delivery wrapper',async t=>{
  const logs=require('./server/logs');
  const root=await fs.mkdtemp('/tmp/qa-notices-');
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const log=createLogger({role:'worker',level:'debug',root});
  t.mock.method(logs,'record',log.record);
  for(const event of ['verification_email','email_reminder','telegram_reminder']){
    await run(1,()=>deliver(event,async()=>true));
    await assert.rejects(run(1,()=>deliver(event,async()=>{throw Object.assign(Error('private-marker'),{status:503});})));
  }
  await log.flush();
  const files=await log.select(tag(1));
  const entries=await log.select(tag(1),new Set(files.map(f=>f.id)));
  for(const name of ['email','telegram','integrations','error'])assert(files.some(f=>f.category===name));
  for(const entry of entries){
    const body=Buffer.concat(await Array.fromAsync(entry.rows())).toString();
    assert(!body.includes('private-marker')&&body.includes('"outcome":"failed"'));
    entry.release();
  }
});
