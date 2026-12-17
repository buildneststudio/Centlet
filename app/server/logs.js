'use strict';
const {AsyncLocalStorage}=require('node:async_hooks');
const {randomUUID}=require('node:crypto');
const {version,project,categories,route,levels,uuid,tag,frames}=require('./log-schema');
const {createStore}=require('./log-files');
const context=new AsyncLocalStorage();
// Bulk operations can legitimately take minutes. Their durations remain in
// Requests, but elapsed time alone shouldn't turn a verified result into a warning.
const bulk=new Set(['zip-download','copy-restore','export_download','import-preview','import-commit','archive_download']);
const detailed=new Set(['import-preview','import-commit','export_download']);
const current=()=>context.getStore();
const trace=(fn,id)=>context.run({requestId:uuid(id)?id:randomUUID()},fn);
// Bind only from a server-verified session, account lookup or claimed job.
function bind(uid){
  if(current()&&uuid(uid))current().scope=scopeFor(uid);
}
function scopeFor(uid){
  if(!uuid(uid))throw Error('Invalid account');
  return require('./db').mac('technical-log-v2:'+uid).slice(0,32);
}
const MB=1048576;
function configuration(env){
  function int(key,fallback,max){
    const n=Number(env['CENTLET_LOG_'+key]);
    return Number.isInteger(n)&&n>0&&n<=max?n:fallback;
  }
  return {level:env.CENTLET_LOG_LEVEL||'info',days:int('RETENTION_DAYS',30,365),
    compression:env.CENTLET_LOG_COMPRESSION_ENABLED!=='false',compressionDays:int('COMPRESSION_AFTER_DAYS',7,365),
    maxFile:int('MAX_FILE_SIZE_MB',20,128)*MB,maxTotal:int('MAX_TOTAL_SIZE_MB',500,102400)*MB};
}
const maxQueue=4096;
function createLogger({role,root='/storage/logs',level='info',days=30,compression=true,compressionDays=7,
  maxFile=20*MB,maxTotal=500*MB,now=Date.now,send,notify=()=>{}}){
  if(!['web','worker','init'].includes(role))throw Error('Invalid logging role');
  if(!levels.includes(level)){console.warn('Invalid CENTLET_LOG_LEVEL. Using info.');level='info';}
  let pending=[],writing,dropped=0,lastWarning=-Infinity,until=0,degraded=false,soon;
  function warn(){
    degraded=true;
    if(now()-lastWarning>=60000){
      lastWarning=now();
      console.warn('Centlet log output incomplete. Check permissions, available disk space and load.');
    }
  }
  const store=send?null:createStore({root,days,compression,compressionDays,maxFile,maxTotal,now,warn});
  const config={threshold:level,days,compressionDays:compression?compressionDays:0,fileMB:maxFile/MB,totalMB:maxTotal/MB};
  function debug(minutes,relay=false){
    if(![0,15,30,60,1440].includes(minutes))throw Error('Invalid duration');
    const expired=until&&until<=now();
    until=minutes?now()+minutes*60000:0;
    if(!relay){
      record(minutes?'debug_enabled':expired?'debug_expired':'debug_disabled','info',{minutes,outcome:'ok'},true);
      notify(until);
    }
    return until;
  }
  function enqueue(raw){
    const row=project(raw);
    if(!row)return;
    if(pending.length>=maxQueue){dropped++;warn();return;}
    if(tag(raw.scope))row.scope=raw.scope;
    pending.push(row);
    if(pending.length>=512&&!soon&&!writing){
      soon=setImmediate(()=>{soon=null;if(pending.length&&!writing)flush();});
      soon.unref();
    }
  }
  function record(event,severity='info',values={},force=false){
    if(!force&&levels.indexOf(severity)<(until>now()?0:levels.indexOf(level)))return;
    const ctx=current()||{};
    enqueue({...values,time:new Date(now()).toISOString(),level:severity,service:role,event,
      requestId:ctx.requestId,scope:ctx.scope,frames:frames(values.error),
      code:values.code??values.error?.code??values.error?.cause?.code});
  }
  function request(action,status,durationMs,outcome,code){
    action=route(action);
    const slow=durationMs>2000&&!bulk.has(action);
    const severity=status>=500?'error':status>=400||outcome==='denied'||slow?'warn':'info';
    const result=status===429?'limited':status===499?'cancelled':status>=400?'failed':outcome||'ok';
    const v={action,status,durationMs,outcome:result,code};
    if(severity==='info'&&['poll','active','config','copy-part','copy-list','copy-progress','export-status'].includes(action))return;
    record('request',severity,v);
    const ctx=current();
    if(ctx?.queries)record('request_detail','debug',{action,count:ctx.queries,durationMs:Math.ceil(ctx.queryMs),outcome:result});
    if(categories.has(action)&&action!=='security'&&(status>=400||!detailed.has(action)))record(action,severity,v);
    if(status===429)record('rate_limited','warn',v);
    if([401,403,423].includes(status)||result==='denied')record('unauthorized','warn',v);
    if(slow)record('slow_request','warn',v);
    if(action==='file'&&status>=400)record('attachment_read',severity,v);
  }
  async function drain(){
    if(until&&until<=now())debug(0,!!send);
    const batch=pending;pending=[];
    if(dropped){record('events_dropped','error',{count:dropped},true);dropped=0;}
    if(send){if(batch.length)await send(batch);return;}
    const recovering=degraded;
    degraded=false;
    await store.sweep();
    const grouped=new Map();
    for(const row of batch){
      const line=Buffer.from(JSON.stringify(row)+'\n');
      function add(k){
        const key=k+' '+row.time.slice(0,10);
        if(!grouped.has(key))grouped.set(key,[]);
        grouped.get(key).push(line);
      }
      const k=categories.get(row.event);
      add(k);
      if(['error','fatal'].includes(row.level)&&k!=='error')add('error');
    }
    for(const [key,rows] of grouped){
      const [k,date]=key.split(' ');
      try{await store.appendRows(k,date,rows);}catch{dropped+=rows.length;warn();}
    }
    if(recovering&&!degraded&&batch.length)record('logging_recovered','warn',{outcome:'recovered'});
    if(recovering&&!batch.length)degraded=true;
  }
  async function flush(){
    while(writing)await writing;
    // A threshold flush can be scheduled by any request. Never attribute
    // housekeeping events to the account that happened to fill the batch.
    writing=context.exit(drain).catch(warn);
    try{await writing;}finally{
      writing=null;
      if(pending.length>=512&&!degraded)queueMicrotask(()=>{if(!writing)flush();});
    }
  }
  return {record,request,flush,tick:()=>{if(!writing)return flush();},debug,config,select:store?.select,
    status:()=>({until,usage:store?.usage(),degraded,nearLimit:store?.usage()>=maxTotal*0.85}),
    worker:batch=>{if(Array.isArray(batch))for(const r of batch)if(r?.service==='worker')enqueue(r);},
    threshold:t=>{until=Number.isSafeInteger(t)?t:0;}};
}
let logger,timer;
async function start(role,notify){
  const send=role==='worker'&&process.send?batch=>new Promise((resolve,reject)=>{
    process.send(batch,e=>e?reject(e):resolve());
  }):undefined;
  logger=createLogger({role,...configuration(process.env),send,notify});
  process.once('uncaughtException',error=>{
    console.error('Centlet stopped after an unexpected error.');
    logger.record('runtime_failure','fatal',{error,outcome:'failed'},true);
    setTimeout(()=>process.exit(1),2000).unref();
    logger.flush().finally(()=>process.exit(1));
  });
  if(send)process.on('message',t=>logger.threshold(t));
  logger.record('started','info',{version,outcome:'ok'});
  if(role==='web')logger.record('configuration','info',logger.config,true);
  timer=setInterval(()=>logger.tick(),1000);
  timer.unref();
  await logger.flush();
}
async function close(){
  clearInterval(timer);
  logger?.record('stopping');
  await logger?.flush();
}
module.exports={createLogger,start,close,configuration,route,trace,current,bind,scopeFor,instance:()=>logger,
  record:(...args)=>logger?.record(...args),request:(...args)=>logger?.request(...args),
  after:(q,event,v)=>q.afterCommit(async()=>logger?.record(event,'info',{outcome:'ok',...v}))};
