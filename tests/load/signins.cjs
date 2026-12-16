// Exercises ordinary successful sign-ins using ephemeral users, inside the QA service.
// Does not accept a server address, username or password. No outbound delivery.
'use strict';
const {randomUUID}=require('node:crypto');
const {mailConfig,mac,transaction,open,random,pool}=require('./server/db');
const {publicAuth,signIn,session,withCapacity:admit}=require('./server/auth');
const {account}=require('./server/ledger');
const OTP=require('otpauth');
if(process.env.SITE!=='http://localhost:4195'||process.env.CENTLET_LISTEN_PORT!=='4195'||mailConfig().mode!=='test'||process.env.CENTLET_SYNTHETIC!=='yes')throw Error('Use QA only');
const httpWave=process.env.QA_HTTP==='yes';
const batch=Array.from({length:httpWave?30:process.env.QA_LARGE==='yes'?1000:200},(_,i)=>{
  // Each synthetic user has a single active form. Match the server's
  // per-form authenticator cookie as well as the enrollment cookie.
  const ctx={sid:mac(random()),pending:mac(random()),cookie(name,value){
    if(name==='session')ctx.sid=mac(value);
    if(name==='pending'||name==='otp-'+ctx.flow?.slice(0,24))ctx.pending=mac(value);
  }};
  const email=randomUUID()+'@example.test',password=random()+'!Q6z';
  const auth=(route,b)=>route==='login'?signIn(ctx,b):admit(route,()=>transaction(q=>publicAuth(q,ctx,route,b)));
  const call=(action,b={})=>transaction(q=>session(q,ctx,action,b,account));
  return {ctx,email,password,auth,call,i};
});
const start=Date.now();
async function withCapacity(items,fn){
  const q=items.slice();
  await Promise.all([0,1,2].map(async()=>{while(q.length)await fn(q.shift());}));
}
const check=ok=>{if(!ok)throw Error('mismatch');};
async function register(a){
  const {ctx,auth,call,i,email,password}=a;
  await auth('signup',{email});
  const {rows:[mail]}=await pool.query('SELECT body FROM mail WHERE token=$1',[ctx.pending]);
  const {code}=open('mail:'+ctx.pending,mail.body);
  await auth('verify',{code});
  await auth('finish',{name:'Demo '+i,password});
  const state=await call('state');check(state.email===email);
  ctx.account=state.id;
  await call('setup',{ledger:{currency:'SAR',theme:'light',incomeEnabled:true,categories:[{id:'demo',name:'Demo '+i,color:'#267aee',icon:'coffee'}],transactions:[],subscriptions:[],debts:[]},messages:{zone:'UTC',email:false,lead:0,browser:false}});
  if(i%5===0){
    const {secret}=await call('enable',{password});
    a.factor=new OTP.TOTP({secret:OTP.Secret.fromBase32(secret)});
    // Allow the enrollment call to cross a 30-second TOTP boundary.
    const enroll=()=>call('confirm-factor',{code:a.factor.generate({timestamp:Date.now()-30000})});
    const result=await enroll().catch(e=>{if(e.status!==400)throw e;return enroll();});
    check(result.codes.length===8);
  }
  check((await call('logout')).signedOut);
}
async function login(a,begin=performance.now()){
  const {auth,call,email,password,i,ctx}=a;
  const result=await auth('login',{email,password});
  if(a.factor){
    check(result.needsFactor&&(await call('state')).guest);
    await auth('factor-login',{code:a.factor.generate()});
  }else check(result.signedIn);
  a.elapsed=performance.now()-begin;
  const state=await call('state');
  check(state.id===ctx.account&&state.email===email&&state.ledger.categories[0].name==='Demo '+i);
  check((await call('logout')).signedOut&&(await call('state')).guest);
}
// One small, ordinary HTTP wave including the real per-source limiter.
// All requests originate on the QA loopback interface. Never retry 429s.
async function httpLogin(a,begin){
  const jar=new Map();
  let step='';
  async function submit(route,values){
    const response=await fetch('http://localhost:4195/cloud-api/'+route,{method:'POST',redirect:'error',
      headers:{'X-Centlet':'1','Content-Type':'application/json',Origin:process.env.SITE,'X-Centlet-Step':step,
        Cookie:[...jar].map(([k,v])=>k+'='+v).join('; ')},body:JSON.stringify(values)});
    if(!response.ok)throw Object.assign(Error('HTTP check'),{status:response.status});
    for(const cookie of response.headers.getSetCookie()){
      const [name,value]=cookie.split(';')[0].split('=');
      if(value)jar.set(name,value);else jar.delete(name);
    }
    step=response.headers.get('X-Centlet-Step')||'';
    return response.json();
  }
  const result=await submit('login',{email:a.email,password:a.password});
  if(a.factor){
    check(result.needsFactor&&!jar.has('__Secure-centlet-4195-session'));
    check((await submit('factor-login',{code:a.factor.generate()})).signedIn);
  }else check(result.signedIn);
  a.elapsed=performance.now()-begin;
  a.ctx.sid=mac(jar.get('__Secure-centlet-4195-session'));
  const state=await a.call('state');
  check(state.id===a.ctx.account&&state.email===a.email&&state.ledger.categories[0].name==='Demo '+a.i);
  check((await a.call('logout')).signedOut&&(await a.call('state')).guest);
}
function report(label,items){
  const times=items.map(a=>a.elapsed).sort((a,b)=>a-b);
  const percentile=n=>Math.round(times[Math.ceil(n*times.length)-1]);
  console.log(label,times.length,'median-ms',percentile(.5),'p95-ms',percentile(.95),'max-ms',percentile(1));
}
async function main(){
  const initial=Math.min(batch.length,250);
  await withCapacity(batch.slice(0,initial),register);
  if(httpWave){
    const begin=performance.now();
    await Promise.all(batch.map(a=>httpLogin(a,begin)));
    report('HTTP including 6 second factors',batch);return;
  }
  const basic=batch.slice(0,initial).filter(a=>!a.factor);
  for(const a of basic.slice(0,10))await login(a);
  report('One at a time',basic.slice(0,10));
  for(const count of [3,10,24,50,100,150,200].filter(n=>n<=basic.length)){
    await Promise.all(basic.slice(0,count).map(a=>login(a)));
    report('Simultaneous',basic.slice(0,count));
  }
  let provisioned=initial;
  await withCapacity(batch.slice(initial),async a=>{
    await register(a);
    if(++provisioned%200===0)console.log('Verified',provisioned);
  });
  console.log('Verified accounts',batch.length,'including',batch.filter(a=>a.factor).length,'with 2FA, signup-ms',Date.now()-start);
  const t=Date.now(),begin=performance.now(),results=await Promise.allSettled(batch.map(a=>login(a,begin))),busy=[];
  for(const [i,r] of results.entries()){
    if(r.status==='rejected'){
      if(r.reason.status!==429)throw r.reason;
      busy.push(batch[i]);
    }
  }
  console.log('Login wave',batch.length,'admitted',batch.length-busy.length,'busy',busy.length,'elapsed-ms',Date.now()-t);
  report('First attempt admitted',batch.filter((_,i)=>results[i].status==='fulfilled'));
  await Promise.all(busy.map(async a=>check((await a.call('state')).guest)));
  let complete=batch.length-busy.length;
  await withCapacity(busy,async a=>{
    await login(a,begin);
    if(++complete%200===0)console.log('Completed',complete);
  });
  report('Simulated wait including test retries',batch);
  console.log('All signed in, matched and signed out. Login-ms with controlled retries',Date.now()-t);
}
main().catch(e=>{console.log('Failed',e.status||e.code||e.name);process.exitCode=1;}).finally(()=>pool.end());
