'use strict';
const {randomUUID}=require('node:crypto');
const {pool,scope,transaction,mac,testMail}=require('./server/db');
const {PDFDocument}=require('pdf-lib');
const assert=require('node:assert/strict');
const origin=process.env.SITE;
if(!testMail||process.env.CENTLET_TEST_ONLY!=='capacity'||origin!=='http://localhost:4195'||process.env.CENTLET_DB_HOST)throw Error('QA only');
const now=()=>Math.round(performance.now()),mb=10*1024**2;
async function fixture(){
 const id=randomUUID(),secret=randomUUID()+randomUUID();
 await transaction(async q=>{
   await q("INSERT INTO users(id,email,username,pass,ready) VALUES($1,$2,'Synthetic','disabled',true)",[id,id+'@example.test']);
   await scope(q,id);
   await q("INSERT INTO preferences(user_id,settings,messages) VALUES($1,$2,$3)",[id,{theme:'light',incomeEnabled:true,budgetEnabled:true,currency:'SAR'},{zone:'UTC',email:false,browser:false,lead:0}]);
   await q('INSERT INTO sessions(token,user_id) VALUES($1,$2)',[mac(secret),id]);
 });
 async function call(route,body={}){
  const binary=body instanceof Blob;
  const start=now();
  const res=await fetch(origin+'/cloud-api/'+route,{method:'POST',headers:{Origin:origin,'X-Account':id,'X-Centlet':'1','Content-Type':binary?'application/octet-stream':'application/json',Cookie:'__Secure-centlet-4195-session='+secret},body:binary?body:JSON.stringify(body)});
  const result=res.headers.has('X-Receipt-Type')?Buffer.from(await res.arrayBuffer()):await res.json();
  return {status:res.status,ms:now()-start,result,ref:res.headers.get('X-Request-Id')};
 }
 return {call,id};
}
async function run(){
 const doc=await PDFDocument.create();doc.addPage().drawText('Synthetic QA check');
 const src=Buffer.from(await doc.save()),tail=src.lastIndexOf('startxref');
 const payload=Buffer.alloc(mb,32); src.copy(payload,0,0,tail);src.copy(payload,mb-(src.length-tail),tail);
 const files=Array.from({length:5},()=>({key:randomUUID(),size:mb,name:'QA.pdf',type:'application/pdf'}));
 const record={id:'test-sale',categoryId:'shopping',amount:100,date:'2026-12-01',type:'expense',description:'Synthetic',attachments:files};
 const manifest={rev:0,transaction:{id:record.id,create:true,record},files:files.map(({key,size})=>({key,size}))};
 const body=new Blob([JSON.stringify(manifest),'\n',...files.map(()=>payload)]);
 const people=await Promise.all([fixture(),fixture()]);
 const save=x=>x.call('save',body).catch(e=>({status:e.cause?.code||'network'}));
 const list=await Promise.all(people.map(save));console.log('overlap',list.map(({status,ms})=>({status,ms})));
 assert.deepEqual(list.map(r=>r.status),[200,200]);
 for(const [i,p] of people.entries()){
  const check2=(await p.call('state')).result;
  assert.equal(check2.rev,1);assert.equal(check2.ledger.transactions.length,1);assert.deepEqual(check2.ledger.transactions[0],record);
  for(const {key} of files){
    const full=await p.call('file',{key,binary:true});
    assert.equal(full.status,200);
    assert.equal(full.result.length,mb);
    assert.ok(full.result.equals(payload));
  }
  console.log('Confirmed a single saved transaction and five receipt references',i);
 }
 await new Promise(r=>setTimeout(r,1350));
 const fs=require('node:fs'),root='/storage/logs/request/';
 const rows=fs.readdirSync(root).filter(x=>x.endsWith('.log')).flatMap(f=>fs.readFileSync(root+f,'utf8').trim().split('\n').map(x=>JSON.parse(x)));
 const saves=rows.filter(r=>list.some(x=>x.ref&&x.ref===r.requestId));
 assert.equal(saves.length,2);
 assert.ok(saves.every(r=>r.scope&&r.status===200));
 console.log('Overlapping saves in server diagnostic files',rows.filter(r=>list.some(x=>x.ref&&x.ref===r.requestId)).map(r=>[r.action,r.status,r.durationMs,r.scope?'account scoped':'server only']));
}
run().catch(e=>{console.error(e.name,e.code||'error',e.stack.split('\n').find(l=>l.includes('at ')));process.exitCode=1}).finally(()=>pool.end())
