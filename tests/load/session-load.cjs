// Local-only throughput check for already signed-in tabs. No exposed endpoint,
// no credentials accepted and no cookies, identifiers or bodies printed.
'use strict';
const http=require('node:http');
const {mac,random,mailConfig,pool}=require('./server/db');
if(process.env.SITE!=='http://localhost:4195'||process.env.CENTLET_LISTEN_PORT!=='4195'||mailConfig().mode!=='test'||process.env.CENTLET_SYNTHETIC!=='yes')throw Error('Disposable QA only');
const agent=new http.Agent({keepAlive:true,maxSockets:64});
function heartbeat(a,route){
  return new Promise((resolve,reject)=>{
    const req=http.request({agent,host:'127.0.0.1',port:4195,path:'/cloud-api/'+route,method:'POST',
      headers:{Host:'localhost:4195',Origin:process.env.SITE,'Content-Type':'application/json','Content-Length':2,
        'X-Centlet':'1','X-Account':a.id,Cookie:'__Secure-centlet-4195-session='+a.raw}},res=>{
      let text='';
      res.on('data',chunk=>text+=chunk);
      res.on('error',reject);
      res.on('end',()=>{
        if(res.statusCode!==200||text!=='{"minutes":0}')return reject(Error('Session validation failed'));
        resolve();
      });
    });
    req.on('error',reject);
    req.setTimeout(10000,()=>req.destroy(Error('Timeout')));
    req.end('{}');
  });
}
async function main(){
  const {rows}=await pool.query(`SELECT id FROM users WHERE email LIKE 'population-%@example.test'
    AND pass LIKE 'disabled-%' AND NOT ready ORDER BY id`);
  if(rows.length!==100000)throw Error('Run population.cjs first');
  for(let i=0;i<rows.length;i+=2000){
    const chunk=rows.slice(i,i+2000);
    for(const a of chunk)a.raw=random();
    const result=await pool.query(`UPDATE sessions s SET token=f.token,created=now(),touched=now()
      FROM unnest($1::uuid[],$2::text[]) f(id,token) WHERE s.user_id=f.id`,
      [chunk.map(a=>a.id),chunk.map(a=>mac(a.raw))]);
    if(result.rowCount!==chunk.length)throw Error('Incomplete fixtures');
  }
  let index=0,errors=0;
  const timings=[],start=performance.now();
  await Promise.all(Array.from({length:64},async()=>{
    while(index<rows.length){
      const i=index++,t=performance.now();
      try{await heartbeat(rows[i],i%2?'poll':'active');}
      catch{errors++;}
      timings.push(performance.now()-t);
    }
  }));
  const elapsed=performance.now()-start;
  timings.sort((a,b)=>a-b);
  console.log('Sessions',timings.length,'active/poll 50:50, HTTP parallel 64, errors',errors,
    'total-ms',Math.round(elapsed),'per-sec',Math.round(rows.length*1000/elapsed),
    'p50-ms',Math.ceil(timings[49999]),'p95-ms',Math.ceil(timings[94999]),'p99-ms',Math.ceil(timings[98999]),'max-ms',Math.ceil(timings.at(-1)));
  if(errors)process.exitCode=1;
}
main().catch(e=>{console.log('Session test failed',e.code||e.name);process.exitCode=1;}).finally(()=>{agent.destroy();pool.end();});
