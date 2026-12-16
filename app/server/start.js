'use strict';
const fs=require('node:fs');
const {spawn}=require('node:child_process');

// Setup runs before any network listener. Only the short-lived child loads
// the bundled administrator password. External setup uses a separate owner.
const children=new Set();
const logs=require('./logs');
const began=Date.now();
let stopping=false,web,worker,releaseChanged=false,migrationCode;
function stop(code){
  if(stopping)return;
  stopping=true;
  process.exitCode=code;
  for(const child of children)child.kill('SIGTERM');
  const ended=worker?new Promise(resolve=>worker.once('close',resolve)):Promise.resolve();
  Promise.allSettled([web?.close(),ended]).then(()=>logs.close());
  setTimeout(()=>{for(const child of children)child.kill('SIGKILL');},8000).unref();
}
process.on('SIGTERM',()=>stop(0));
process.on('SIGINT',()=>stop(0));

function launch(file,done){
  const child=spawn(process.execPath,['server/'+file+'.js'],{stdio:['inherit','inherit','inherit','ipc']});
  children.add(child);
  child.on('message',data=>{
    if(file==='worker')logs.instance()?.worker(data);
    if(file==='init'&&data==='updated')releaseChanged=true;
    if(file==='init'&&data?.migrationCode)migrationCode=data.migrationCode;
    if(file==='init'&&data?.storageId)process.env.CENTLET_ACTIVE_STORAGE_ID=data.storageId;
  });
  child.on('error',()=>stop(1));
  child.on('close',code=>{
    children.delete(child);
    if(stopping)return;
    if(file==='worker')worker=null;
    if(done)return done(code===0).catch(error=>{
      console.error('Startup failed. Check installation permissions and configuration.');
      logs.record('runtime_failure','fatal',{error});stop(1);
    });
    logs.record('runtime_failure','fatal');
    console.error('Centlet process stopped unexpectedly:',file);
    stop(1);
  });
  return child;
}

async function runtime(success){
  process.setgroups([]);
  process.setgid(1000);
  process.setuid(1000);
  if(process.getuid()!==1000||process.getgid()!==1000||
    !/^CapEff:\s*0+$/m.test(fs.readFileSync('/proc/self/status','utf8'))){
    throw Error('Could not drop setup privileges.');
  }
  // /provision is owned by root with mode 0700. Runtime gets only /keys:ro.
  for(const path of ['/provision/data','/provision/data/admin/password']){
    try{fs.accessSync(path,fs.constants.R_OK);}
    catch(error){if(error.code==='EACCES')continue;throw error;}
    throw Error('Unsafe private directory permissions.');
  }
  if(!success){
    if(migrationCode==='STORAGE_MISMATCH')return stop(1);
    await logs.start('init');
    logs.record('migration','fatal',{code:migrationCode,outcome:'failed',durationMs:Date.now()-began});
    stop(1);return;
  }
  await logs.start('web',until=>{if(worker?.connected)worker.send(until,()=>{});});
  if(stopping)return logs.close();
  // Cancel unfinished registrations and their queued mail before serving requests.
  // Reopening registration must not revive a previously verified signup.
  const {pool,allowSignups}=require('./db');
  if(!allowSignups)await pool.query("DELETE FROM challenges WHERE purpose='signup'");
  if(stopping)return logs.close();
  logs.trace(()=>{
    logs.record('migration','info',{outcome:'ok',durationMs:Date.now()-began});
    logs.record('startup_checks','info',{outcome:'ok'});
    if(releaseChanged)logs.record('application_update','info',{outcome:'ok',version:require('../package.json').version});
  });
  worker=launch('worker');
  web=require('./server');
}
// Report configuration mistakes in plain language before launching any workers.
try{
  const {databaseSettings}=require('./postgres');
  if(databaseSettings())databaseSettings(process.env,true);
  require('./smtp').deliveryConfig();
}catch(error){
  console.error('Centlet setup:',error.message);
  process.exit(1);
}
launch('init',runtime);
// Only schema setup uses the external owner. Do not pass it to the worker.
delete process.env.CENTLET_DB_OWNER_PASSWORD;
