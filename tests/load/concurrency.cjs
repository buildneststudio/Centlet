// Synthetic service tests. Run from stdin in the isolated test container only.
// No network target, login credentials or session material is accepted as input.
'use strict';
const {pool,transaction,scope,mac,random,mailConfig}=require('./server/db');
const {session}=require('./server/auth');
const {account}=require('./server/ledger');
const {randomUUID}=require('node:crypto');
const {isDeepStrictEqual:same}=require('node:util');
const http=require('node:http');
if(process.env.SITE!=='http://localhost:4195'||process.env.CENTLET_LISTEN_PORT!=='4195'||mailConfig().mode!=='test'||process.env.CENTLET_SYNTHETIC!=='yes')throw Error('Use the isolated test container.');
const total=1000, series=randomUUID(), key=randomUUID();
const started=Date.now(), fixtures=[];
const loopback=process.env.QA_HTTP==='yes';
const mixedLoad=loopback&&process.env.QA_MIXED==='yes';
const agent=new http.Agent({keepAlive:true,maxSockets:64});
let comparisons=0, mismatches=0,errors=0;
function check(ok){comparisons++;if(!ok){mismatches++;throw Error('comparison');}}
const labels=['USD','SAR','EUR','GBP'];
const fixturesFor=i=>{
  const id=randomUUID(), name='Synthetic '+i, email=series+'-'+i+'@example.test';
  const ledger={version:1,demo:false,budgetEnabled:false,budgets:[],currency:labels[i%4],theme:i%2?'dark':'light',incomeEnabled:true,
    categories:[{id:'food',name:'Food '+i,color:'#247eca',icon:'coffee'}],transactions:[],subscriptions:[],debts:[]};
  const messages={zone:i%2?'UTC':'Asia/Riyadh',email:false,lead:i%2?3:1,browser:false};
  const fresh=random();
  // A real 1x1 PNG with a unique text chunk so cross-account mixups remain detectable.
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
  const text=Buffer.from('tEXtReceipt\0'+series+'-'+i);
  const chunk=Buffer.alloc(text.length+8);
  chunk.writeUInt32BE(text.length-4);text.copy(chunk,4);
  chunk.writeUInt32BE(require('node:zlib').crc32(text),text.length+4);
  const bytes=Buffer.concat([png.subarray(0,33),chunk,png.subarray(33)]).toString('base64');
  return {id,i,email,name,ledger,messages,rev:0,bytes,
    ctx:{fresh,sid:mac(fresh),pending:mac(random()),account:id,cookie:()=>{}}};
};
for(let i=0;i<total;i++)fixtures.push(fixturesFor(i));
function call(ctx,verb,body={}){
  if(!loopback||verb==='setup')return transaction(q=>session(q,ctx,verb,body,account));
  const data=Buffer.from(JSON.stringify(body));
  return new Promise((resolve,reject)=>{
    const request=http.request({agent,host:'127.0.0.1',port:4195,method:'POST',path:'/cloud-api/'+verb,
      headers:{Host:'localhost:4195',Origin:'http://localhost:4195','Content-Type':'application/json',
        'Content-Length':data.length,'X-Centlet':'1','X-Account':ctx.account,Cookie:'__Secure-centlet-4195-session='+ctx.fresh}},response=>{
        let s='';response.on('data',chunk=>s+=chunk);
        response.on('end',()=>{
          if(response.statusCode!==200)return reject({status:response.statusCode});
          try{resolve(JSON.parse(s));}catch{reject(Error('response'));}
        });
        response.on('error',reject);
      });
    request.on('error',e=>{
      e.reused=request.reusedSocket;
      reject(e);
    });
    request.end(data);
  });
}
const createSession=(q,a)=>q('INSERT INTO sessions(token,user_id) VALUES($1,$2)',[a.ctx.sid,a.id]);
async function wave(label,job,items=fixtures){
  const t=Date.now(),timings=[],failures={};
  await Promise.all(items.map(async(a,index)=>{
    try{await job(a,index);}catch(e){const k=e.status||e.code||(e.message==='comparison'?'comparison':'exception');failures[k]=(failures[k]||0)+1;errors++;}
    timings.push(Date.now()-t);
  }));
  timings.sort((a,b)=>a-b);
  console.log(label,items.length,'queued','p95-ms',timings[Math.ceil(timings.length*.95)-1],'max-ms',timings.at(-1),JSON.stringify(failures));
  if(Object.keys(failures).length)throw Error('wave failed');
}
function entry(a,k){
  return {id:'tx-'+k,description:'Account '+a.i+' row '+k,amount:500+a.i+k,date:'2026-12-12',type:'expense',categoryId:'food',attachments:[]};
}
async function save(a,files=[]){
  const result=await call(a.ctx,'save',{ledger:a.ledger,files,rev:a.rev});
  check(result.rev===a.rev+1);a.rev=result.rev;
}
async function verify(a){
  const s=await call(a.ctx,'state');
  check(s.id===a.id&&s.email===a.email&&s.name===a.name&&s.rev===a.rev&&s.ready);
  check(same(s.ledger,a.ledger));
  // Existing clients can omit Telegram. The server supplies the default.
  check(same(s.messages,{telegram:true,...a.messages}));
  const f=await call(a.ctx,'file',{key});
  check(f.bytes===a.bytes&&f.mime==='image/png');
}
// Keep the standard correctness run identical to the baseline. In the optional
// mixed run, measure scheduled arrivals including any wait for an HTTP slot.
async function steadyLoad(){
  const {signIn}=require('./server/auth');
  const {secretHash,withCapacity}=require('./server/credentials');
  const {setTimeout:pause}=require('node:timers/promises');
  const peak=process.env.QA_PEAK==='yes';
  const single=process.env.QA_SINGLE_EDIT==='yes';
  console.log('Edit request:',single?'single transaction':'full ledger');
  const seconds=peak?25:30,signins=peak?40:20,edits=peak?40:30,tabs=peak?1000:500;
  const people=fixtures.slice(0,signins*seconds);
  await wave('credential-setup',a=>withCapacity('finish',async()=>{
    a.password=random()+'Xa!7';
    const hash=await secretHash(a.password);
    await pool.query('UPDATE users SET pass=$2 WHERE id=$1 AND email=$3',[a.id,hash,a.email]);
  }),people);
  async function login(i){
    const a=people[i];
    const ctx={account:a.id,sid:mac(random()),pending:mac(random()),cookie(name,value){if(name==='session')this.fresh=value;}};
    const result=await signIn(ctx,{email:a.email,password:a.password});
    check(result.signedIn&&result.accountId===a.id);
    const state=await call(ctx,'state');
    check(state.id===a.id&&state.ledger.categories[0].name==='Food '+a.i);
    check((await call(ctx,'logout')).signedOut);
  }
  async function edit(i){
    const a=fixtures[i];
    const record=a.ledger.transactions[0];
    record.description='Live update '+i;
    if(single){
      // Match the current transaction editor, keeping the same read-back,
      // receipt and revision checks as the full-ledger baseline.
      const result=await call(a.ctx,'save',{rev:a.rev,transaction:{id:record.id,record,create:false},files:[]});
      check(result.rev===a.rev+1);
      a.rev=result.rev;
    }else await save(a);
    const s=await call(a.ctx,'state');
    check(s.id===a.id&&same(s.ledger,a.ledger)&&s.rev===a.rev);
  }
  async function heartbeat(i){
    const a=fixtures[i%total];
    check((await call(a.ctx,Math.floor(i/total)%2?'poll':'active')).minutes===0);
  }
  const began=performance.now();
  async function schedule(label,rate,run){
    const ms=[],pending=new Set();
    let failures=0;
    const reasons={};
    for(let i=0;i<seconds*rate;i++){
      const due=began+i*1000/rate,delay=due-performance.now();
      if(delay>0)await pause(delay);
      if(pending.size>=256){failures++;reasons.backlog=(reasons.backlog||0)+1;continue;}
      const p=run(i).then(()=>ms.push(Math.ceil(performance.now()-due)),e=>{
        failures++;
        const reason=(e.status||e.code||e.name||'unknown')+(e.reused?'-reused-socket':'');
        reasons[reason]=(reasons[reason]||0)+1;
      }).finally(()=>pending.delete(p));
      pending.add(p);
    }
    await Promise.all(pending);
    ms.sort((a,b)=>a-b);
    console.log(label,'rate',rate,'completed',ms.length,'errors',failures,'p50',ms[Math.floor(ms.length/2)],
      'p95',ms[Math.ceil(ms.length*.95)-1],'max-ms',ms.at(-1),'failures',JSON.stringify(reasons));
    errors+=failures;
  }
  await Promise.all([schedule('sign-in + state + logout',signins,login),schedule('edit + verify',edits,edit),schedule('session',tabs,heartbeat)]);
  if(errors)throw Error('Mixed load failed');
  await wave('final-owners',verify);
  await wave('end-sessions',async a=>check((await call(a.ctx,'logout')).signedOut));
}
async function main(){
  // This standalone process does not inherit the web worker's storage ID.
  // Resolve it before the first wave occupies every database connection.
  await require('./server/storage').guard();
  // Every ledger uses identical row IDs and attachment IDs but distinct contents.
  await wave('provision',a=>transaction(async q=>{
    await q('INSERT INTO users(id,email,username,pass) VALUES($1,$2,$3,$4)',[a.id,a.email,a.name,'disabled-test-fixture']);
    await scope(q,a.id);
    await q('INSERT INTO preferences(user_id) VALUES($1)',[a.id]);
    await createSession(q,a);
  }));
  await wave('onboard',async a=>{
    const r=await call(a.ctx,'setup',{ledger:a.ledger,messages:a.messages});a.rev=r.rev;check(a.rev===1);
  });
  await wave('create',async a=>{
    const s=a.ledger;
    s.transactions=Array.from({length:mixedLoad?100:12},(_,k)=>entry(a,k));
    s.transactions[0].attachments=[{name:'test.png',type:'image/png',key,size:Buffer.from(a.bytes,'base64').length}];
    s.subscriptions.push({id:'sub',name:'Plan '+a.i,amount:400+a.i,categoryId:'food',frequency:'monthly',nextDue:'2026-12-31',paused:false,automatic:false});
    s.debts.push({id:'debt',name:'Debt '+a.i,original:900000+a.i,installment:0,frequency:'monthly',direction:'owe',nextDue:'',payments:[{id:'repayment',date:'2026-12-12',amount:1000+a.i,note:'Paid '+a.i}]});
    await save(a,[{key,bytes:a.bytes}]);
  });
  if(mixedLoad)return steadyLoad();
  await wave('read-back-all',verify);
  await wave('edit',async a=>{
    a.ledger.transactions[1].amount+=101;
    a.ledger.transactions[2].description='Updated '+a.i;
    a.ledger.debts[0].payments[0].amount+=11;
    a.ledger.subscriptions[0].paused=true;
    const edit=(kind,record)=>({kind,id:record.id,create:false,record});
    const edits=[edit('transactions',a.ledger.transactions[1]),edit('transactions',a.ledger.transactions[2]),
      edit('debts',a.ledger.debts[0]),edit('subscriptions',a.ledger.subscriptions[0])];
    const result=await call(a.ctx,'save',{changes:{edits},files:[],rev:a.rev});
    check(result.rev===a.rev+1);a.rev=result.rev;
  });
  await wave('delete',async a=>{a.ledger.transactions.splice(3,4);await save(a);});
  // Mix operations across accounts with different completion times.
  await wave('mixed',async a=>{
    if(a.i%4===0){a.ledger.transactions.push(entry(a,20));await save(a);}
    if(a.i%4===1){a.ledger.transactions.pop();await save(a);}
    if(a.i%4===2){a.ledger.categories[0].name+=' edited';await save(a);}
    if(a.i%4===3){check((await call(a.ctx,'logout')).signedOut);
      check((await call(a.ctx,'state')).guest);
      a.ctx.fresh=random();a.ctx.sid=mac(a.ctx.fresh);await transaction(q=>createSession(q,a));}
  });
  await wave('read-back-mixed',verify);
  // Two simultaneous versions of the same account. Exactly one must commit.
  await wave('simultaneous-edits',async a=>{
    const copy=structuredClone(a.ledger);copy.transactions[0].amount+=98;
    const record=copy.transactions[0];
    const changes={edits:[{kind:'transactions',id:record.id,create:false,record}]};
    const results=await Promise.allSettled([{ledger:a.ledger},{changes}].map(change=>call(a.ctx,'save',{...change,files:[],rev:a.rev})));
    check(results.filter(r=>r.status==='fulfilled').length===1&&results.filter(r=>r.reason?.status===409).length===1);
    a.rev++;if(results[1].status==='fulfilled')a.ledger=copy;
  },fixtures.slice(0,250));
  await wave('read-back-final',verify);
  await wave('sign-out',async a=>check((await call(a.ctx,'logout')).signedOut));
  await wave('session-ended',async a=>check((await call(a.ctx,'state')).guest));
  console.log('Expected rows',fixtures.reduce((n,a)=>n+a.ledger.transactions.length,0),'transactions,',total,'each categories, subscriptions, debts, receipts');
}
main().catch(()=>{process.exitCode=1;}).finally(async()=>{
  console.log('Elapsed-ms',Date.now()-started,'comparisons',comparisons,'mismatches',mismatches,'errors',errors);
  agent.destroy();await pool.end();
});
