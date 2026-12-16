'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const {join}=require('node:path');
const {tmpdir}=require('node:os');
const {gunzipSync}=require('node:zlib');
const {createLogger,trace,current,configuration}=require('../../app/server/logs');
const {folders,prefix}=require('../../app/server/log-files');
const {project}=require('../../app/server/log-schema');
const alice='a'.repeat(32),bob='b'.repeat(32);
const as=(scope,fn)=>trace(()=>{current().scope=scope;return fn();});
async function fixture(t,options={}){
  const root=await fs.mkdtemp(join(tmpdir(),'centlet-log-'));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  let time=Date.parse('2026-12-12T23:59:59Z');
  const make=()=>createLogger({root,role:'web',now:()=>time,...options});
  const path=(category,date='2026-12-12')=>join(root,folders[category],prefix(category)+'_'+date+'.log');
  const rows=async k=>(await fs.readFile(path(k),'utf8')).trim().split('\n').map(JSON.parse);
  return {...make(),make,root,path,rows,advance:ms=>{time+=ms;}};
}
test('backup and transfer traces keep safe counters and suppress successful polling noise',async t=>{
  const log=await fixture(t);
  as(alice,()=>{
    for(const name of ['copy-list','export-status'])log.request(name,200,14);
    log.request('export_download',200,18000);
    log.record('export_result','info',{outcome:'ok',format:'xlsx',records:25000,files:2,durationMs:18000,
      name:'private.xlsx',notes:'private',kind:'private',phase:'download',bytes:-1});
    log.record('backup_stage','info',{phase:'verify',completed:10,total:16,bytes:10737418240});
    log.record('manual_backup','error',{outcome:'failed',reason:'ATTACHMENT',phase:'files',error:Error('private')});
  });
  await log.flush();
  const transfers=await log.rows('transfers'),requests=await log.rows('request'),jobs=await log.rows('backups');
  assert.equal(requests.length,1);assert.equal(requests[0].level,'info');
  assert.equal(transfers.length,1);assert.equal(transfers[0].format,'xlsx');
  assert.equal(transfers[0].records,25000);assert.equal(transfers[0].bytes,undefined);
  assert.equal(jobs[0].bytes,10737418240);assert.equal(jobs[0].phase,'verify');
  assert.equal(jobs[1].reason,'ATTACHMENT');assert.equal(jobs[1].requestId,jobs[0].requestId);
  assert.doesNotMatch(JSON.stringify({transfers,jobs,requests}),/private/);
});
test('fixed names and measurements only, even for debug, exceptions and nested values',async t=>{
  const log=await fixture(t,{level:'debug'});
  const secret='private-marker@example.test\nrecord';
  const error=Object.assign(Error(secret),{stack:secret+'\n    at fn (/srv/server/worker.js:10:22)\n    at '+secret});
  as(alice,()=>{
    log.record('verification_email','error',{error,email:secret,token:secret,code:secret,headers:{cookie:secret},
      nested:[{url:'?password='+secret}],message:secret,durationMs:10,outcome:'failed',status:535});
    log.request('zip/'+secret,404,7,secret,secret);
    log.request('login',200,6,'factor_required');
    log.request('copy-restore',200,55);
    log.record(secret,'info',{});
    log.record('telegram_reminder','debug',{outcome:'retry',error,body:secret});
  });
  await log.flush();
  for(const folder of Object.values(folders))assert.ok((await fs.stat(join(log.root,folder))).isDirectory());
  for(const file of await fs.readdir(log.root,{recursive:true})){
    if(file.endsWith('.log'))assert.doesNotMatch(await fs.readFile(join(log.root,file),'utf8'),/private-marker/);
  }
  assert.equal((await log.rows('request'))[0].action,'unknown');
  assert.equal((await log.rows('authentication'))[0].outcome,'factor_required');
  const first=(await log.rows('email'))[0];
  assert.equal(first.requestId,(await log.rows('backups'))[0].requestId);
  assert.deepEqual(first.frames,['worker.js:10:22']);
  assert.deepEqual(await log.rows('email'),await log.rows('error'));
  assert.equal((await log.rows('telegram'))[0].level,'debug');
  assert.equal(project({...first,secret,token:secret}).scope,undefined);
});

test('UTC rollover, delayed gzip, compatibility, recovery, scoped reads and retention',async t=>{
  const log=await fixture(t,{days:9});
  as(alice,()=>log.request('state',200,11));
  as(bob,()=>log.request('save',200,12));
  await log.flush();
  const yesterday=log.path('request'),original=await fs.readFile(yesterday);
  const other=[join(log.root,'application','operator.log'),log.path('application','2025-02-30')];
  for(const file of other)await fs.writeFile(file,'keep');
  const legacy=join(log.root,'application','centlet-2026-12-12-worker.jsonl');
  await fs.writeFile(legacy,'{}\n');
  await fs.unlink(yesterday+'.idx');
  const restarted=log.make();
  log.advance(1001);
  restarted.record('stopping');
  await restarted.flush();
  await fs.access(yesterday);
  assert.equal((await restarted.select(alice)).length,1);
  log.advance(6*86400000);
  await restarted.flush();
  assert.deepEqual(gunzipSync(await fs.readFile(yesterday+'.gz')),original);
  await assert.rejects(fs.stat(yesterday),{code:'ENOENT'});
  const [info]=await restarted.select(alice);
  assert.match(info.name,/\.log\.gz$/);
  const [entry]=await restarted.select(alice,new Set([info.id]));
  const lines=await Array.fromAsync(entry.rows());
  assert.equal(lines.length,1);assert.equal(lines[0].length,info.bytes);
  assert.equal(JSON.parse(lines[0]).action,'state');
  log.advance(2*86400000);
  await restarted.flush();
  await fs.access(yesterday+'.gz');
  entry.release();log.advance(3600001);await restarted.flush();
  await assert.rejects(fs.stat(yesterday+'.gz'),{code:'ENOENT'});
  await assert.rejects(fs.stat(legacy+'.gz'),{code:'ENOENT'});
  for(const file of other)assert.equal(await fs.readFile(file,'utf8'),'keep');
});

test('levels, slow requests, temporary debug and automatic expiry',async t=>{
  const log=await fixture(t,{level:'warn'});
  log.request('state',200,9);log.request('save',200,2050);log.request('login',200,80);
  log.request('login',429,1);log.request('unlock',200,5,'denied');log.request('copy-restore',500,3,null,'EIO');
  log.debug(15);log.record('request_detail','debug',{amount:123,headers:['secret']});
  await log.flush();
  assert.equal((await log.rows('system'))[0].action,'save');
  assert.ok((await log.rows('security')).some(r=>r.event==='rate_limited'));
  assert.equal((await log.rows('error'))[0].code,'EIO');
  assert.equal((await log.rows('application')).length,1);
  log.advance(900001);log.record('request_detail','debug');await log.flush();
  assert.equal(log.status().until,0);
  await assert.rejects(fs.stat(log.path('application','2026-12-13')));
  const off=await fixture(t,{level:'off'});
  off.request('save',500,4);await off.flush();
  assert.deepEqual(await fs.readdir(join(off.root,'request')),[]);
  assert.equal(configuration({CENTLET_LOG_MAX_TOTAL_SIZE_MB:'-5'}).maxTotal,500*1048576);
});

test('a blocked folder cannot overwrite private files or stop other streams',async t=>{
  const log=await fixture(t);t.mock.method(console,'warn',()=>{});
  await fs.writeFile(join(log.root,'authentication'),'keep');
  log.request('login',200,12);log.request('copy-new',200,24);
  await log.flush();
  assert.equal(await fs.readFile(join(log.root,'authentication'),'utf8'),'keep');
  assert.equal((await log.rows('backups'))[0].action,'copy-new');
  assert.equal(console.warn.mock.callCount(),1);
});

test('concurrent calls preserve distinct, filtered snapshots during append and rotation',async t=>{
  const log=await fixture(t,{maxFile:4096});
  const t0=performance.now();
  await Promise.all(Array.from({length:2400},(_,i)=>as(i%2?alice:bob,async()=>{
    await Promise.resolve();
    log.request(i%2?'state':'save',200,1);
  })));
  await log.flush();
  const list=await log.select(alice);
  t.diagnostic('2400 mixed requests, rotation and list in '+Math.round(performance.now()-t0)+' ms');
  assert.ok(list.length>2);
  assert.equal(list.reduce((n,f)=>n+f.count,0),1200);
  assert.ok(list.every(f=>f.bytes<4096));
  await assert.rejects(log.select(bob,new Set([list[0].id])));
  for(const name of ['../application','/tmp/file','__proto__'])await assert.rejects(log.select(alice,new Set([name])));
  const picks=await log.select(alice,new Set(list.map(f=>f.id)));
  const batch=async()=>{as(alice,()=>log.request('state',200,2));await log.flush();};
  await Promise.all([batch(),batch(),batch()]);
  let n=0;
  for(const pick of picks){
    for await(const line of pick.rows()){
      assert.equal(JSON.parse(line).action,'state');assert.equal(JSON.parse(line).scope,undefined);n++;
    }
    pick.release();
  }
  assert.equal(n,1200);
});

test('partial failures and quota exhaustion stay bounded and never recurse',async t=>{
  const log=await fixture(t,{maxFile:1000,maxTotal:3400});
  t.mock.method(console,'warn',()=>{});
  log.record('session_revoked','error');await log.flush();
  for(let i=0;i<100;i++)log.request('state',200,10);
  await log.flush();
  assert.ok(log.status().usage<=3400);
  assert.equal((await log.rows('error')).length,1);
  const open=fs.open;
  for(const code of ['EACCES','ENOSPC','EDQUOT']){
    const mock=t.mock.method(fs,'open',async(path,...args)=>{
      if(String(path).endsWith('.log'))throw Object.assign(Error('secret'),{code});
      return open(path,...args);
    });
    log.record('started');await log.flush();mock.mock.restore();
    assert.equal(log.status().degraded,true);
  }
  assert.equal(console.warn.mock.callCount(),1);
});

test('a debug burst has a bounded queue and reports dropped events',async t=>{
  const log=await fixture(t,{level:'debug'});t.mock.method(console,'warn',()=>{});
  for(let i=0;i<5000;i++)log.request('state',200,1);
  await log.flush();await log.flush();
  const rows=await log.rows('request'),[notice]=await log.rows('error');
  assert.equal(notice.event,'events_dropped');assert.equal(notice.count+rows.length,5000);
  assert.equal(console.warn.mock.callCount(),1);
});
