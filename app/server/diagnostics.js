'use strict';
const {pipeline}=require('node:stream/promises');
const {createGzip}=require('node:zlib');
const {version,tag,uuid}=require('./log-schema');
const logs=require('./logs');
const {fail}=require('./db');
const durations=[0,15,30,60,1440];
const admin=uid=>uuid(uid)&&uid===process.env.CENTLET_LOG_ADMIN_ID;
const active=new Map();
// Keep scans and downloads outside the database transaction and session lock.
async function authorize(q,ctx,user,session,action){
  if(!user.ready)fail('Finish account setup.',403);
  if(!['log-list','log-preview','log-download','log-debug'].includes(action))fail('Unknown action.',404);
  if(action==='log-debug'&&!admin(user.id))fail('Only an administrator can change the logging level.',403);
  const db=action==='log-download'?(await q("SELECT current_setting('server_version_num')::int AS version"))[0].version:undefined;
  return {uid:user.id,db};
}
async function limited(uid,fn){
  if(active.size>=8||(active.get(uid)||0)>=2)fail('Diagnostics are busy. Try again shortly.',429);
  active.set(uid,(active.get(uid)||0)+1);
  try{return await fn();}
  catch(e){
    if(e.status)throw e;
    logs.record('storage_failure','error',{error:e,outcome:'failed'});
    fail('Logs changed or storage is unavailable. Refresh and try again.',409);
  }finally{
    if(active.get(uid)===1)active.delete(uid);
    else active.set(uid,active.get(uid)-1);
  }
}
async function selected(uid,ids,fn){
  if(!Array.isArray(ids)||!ids.length||ids.length>8192||!ids.every(tag)||new Set(ids).size!==ids.length)
    fail('Choose valid log files.');
  return limited(uid,async()=>{
    const entries=await logs.instance().select(logs.scopeFor(uid),new Set(ids));
    try{return await fn(entries);}
    finally{for(const entry of entries)entry.release();}
  });
}
// Search only the account's projected events, including compressed files.
// Retain one page, even if every row in a large log matches.
async function preview(entry,{offset,newest=false,query='',issues=false,snapshot=entry.info.count}){
  if(typeof query!=='string'||query.length>80||typeof issues!=='boolean'||typeof newest!=='boolean')fail('Invalid filter.');
  const needle=query.trim().toLowerCase();
  const lines=[];
  // A preview request itself appends a request event. Anchor pagination to
  // the original account-scoped length so later pages can't move underneath it.
  if(!Number.isSafeInteger(snapshot)||snapshot<0||snapshot>entry.info.count)fail('Refresh this log and try again.',409);
  let count=snapshot;
  if(!needle&&!issues){
    const take=Math.min(50,count-offset);
    if(take>0)for await(const line of entry.rows(newest?count-offset-take:offset,take))lines.push(JSON.parse(line));
  }else{
    const matches=row=>(!issues||['warn','error','fatal'].includes(row.level)||['failed','denied','retry','limited'].includes(row.outcome))&&
      (!needle||Object.values(row).some(value=>{
        const s=String(value).toLowerCase();
        return s.includes(needle)||s.replace(/[_-]/g,' ').includes(needle);
      }));
    count=0;
    for await(const line of entry.rows(0,snapshot)){
      const row=JSON.parse(line);
      if(!matches(row))continue;
      if(newest&&!offset){
        if(lines.length===50)lines.shift();
        lines.push(row);
      }else if(!newest&&count>=offset&&lines.length<50)lines.push(row);
      count++;
    }
    if(newest&&offset&&offset<count){
      let n=0;
      for await(const line of entry.rows(0,snapshot)){
        const row=JSON.parse(line);
        if(!matches(row))continue;
        if(n>=count-offset-50)lines.push(row);
        if(++n===count-offset)break;
      }
    }
  }
  return {lines:newest?lines.reverse():lines,count,snapshot};
}
async function action({uid},action,b){
  const logger=logs.instance();
  if(action==='log-debug'){
    if(!admin(uid))fail('Administrator required.',403);
    if(!durations.includes(b.minutes))fail('Choose a debug duration.');
    return {until:logger.debug(b.minutes)};
  }
  if(action==='log-list')return limited(uid,async()=>{
    const files=await logger.select(logs.scopeFor(uid));
    files.sort((a,b)=>b.modified-a.modified||b.name.localeCompare(a.name,'en',{numeric:true}));
    const {degraded,nearLimit,until}=logger.status();
    return {files,nearLimit,degraded,days:logger.config.days,
      ...(admin(uid)?{debug:{until,level:logger.config.threshold}}:{})};
  });
  if(action==='log-preview'){
    if(!Number.isSafeInteger(b.offset)||b.offset<0)fail('Invalid page.');
    return selected(uid,[b.id],([entry])=>preview(entry,b));
  }
  if(action==='log-download')return selected(uid,b.ids,async()=>({}));
  fail();
}
// POSIX ustar regular files only. Names are generated internally and below
// 100 ASCII bytes. The index supplies the exact length of the safe projection.
function header(name,bytes,time){
  if(!/^[a-z0-9_./-]{1,99}$/.test(name)||name.startsWith('/')||name.includes('..'))throw Error();
  const h=Buffer.alloc(512);
  function oct(value,start,len){h.write(value.toString(8).padStart(len-1,'0')+'\0',start,len);}
  h.write(name);oct(0o600,100,8);oct(0,108,8);oct(0,116,8);oct(bytes,124,12);
  oct(Math.floor(time/1000),136,12);h.fill(32,148,156);
  h.write('0',156);h.write('ustar\0'+'00',257);
  oct(h.reduce((sum,b)=>sum+b,0),148,7);
  return h;
}
const padding=size=>Buffer.alloc((512-size%512)%512);
async function* archive(entries,manifest,time){
  const json=Buffer.from(JSON.stringify(manifest,null,2)+'\n');
  yield header('manifest.json',json.length,time);yield json;yield padding(json.length);
  for(const entry of entries){
    const {bytes,modified}=entry.info;
    yield header(entry.path,bytes,modified);
    let written=0,batch=[],n=0;
    for await(const line of entry.rows()){
      batch.push(line);written+=line.length;n+=line.length;
      if(n>=65536){yield Buffer.concat(batch);batch=[];n=0;}
    }
    if(written!==bytes)throw Error('Incomplete diagnostic export');
    if(n)yield Buffer.concat(batch);
    yield padding(bytes);
  }
  yield Buffer.alloc(1024);
}
async function download(res,{uid,db},ids){
  return selected(uid,ids,async entries=>{
    const time=Date.now(),iso=new Date(time).toISOString();
    const name='centlet-logs-'+iso.slice(0,10)+'_'+iso.slice(11,19).replaceAll(':','')+'.tar.gz';
    const logger=logs.instance(),status=logger.status();
    const manifest={version,exportedAt:iso,scope:'current account',runtime:process.version,
      os:{platform:process.platform,arch:process.arch},database:{engine:'PostgreSQL',version:Math.floor(db/10000)+'.'+db%10000},
      logging:logger.config,timezone:'UTC',categories:[...new Set(entries.map(e=>e.info.category))],
      health:{database:'connected',logging:status.degraded?'degraded':'available',nearLimit:status.nearLimit}};
    res.writeHead(200,{'Content-Type':'application/gzip','Content-Disposition':'attachment; filename="'+name+'"'});
    await pipeline(archive(entries,manifest,time),createGzip({level:3}),res,{signal:AbortSignal.timeout(300000)});
  });
}
module.exports={action,authorize,download,archive};
