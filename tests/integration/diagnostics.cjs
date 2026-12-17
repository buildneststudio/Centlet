// Run only by piping this file into the disposable Centlet test stack.
'use strict';
const {randomUUID,randomBytes}=require('node:crypto');
const {gunzipSync}=require('node:zlib');
const {setTimeout:wait}=require('node:timers/promises');
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {pool,mailConfig,mac,transaction,scope}=require('./server/db');
const site=process.env.SITE;
if(site!=='http://localhost:4195'||process.env.CENTLET_LISTEN_PORT!=='4195'||mailConfig().mode!=='test')throw Error('Use a disposable QA stack');
const fixtures=[];
async function fixture(id=randomUUID()){
  const secret=randomBytes(32).toString('hex');
  const email=randomUUID()+'@example.test';
  await transaction(async q=>{
    await q('INSERT INTO users(id,email,username,pass,ready) VALUES($1,$2,$3,$4,true)',[id,email,'QA','disabled']);
    await scope(q,id);
    await q('INSERT INTO preferences(user_id) VALUES($1)',[id]);
    await q('INSERT INTO sessions(token,user_id) VALUES($1,$2)',[mac(secret),id]);
  });
  fixtures.push([id,email]);
  const request=async(route,data={},expected=200,account=id)=>{
    const get=route.startsWith('logs/');
    const response=await fetch(site+'/cloud-api/'+route,{method:get?'GET':'POST',headers:{
      Origin:site,'Content-Type':'application/json','X-Centlet':'1','X-Account':account,
      Cookie:'__Secure-centlet-4195-session='+secret},body:get?undefined:JSON.stringify(data)});
    assert.equal(response.status,expected,route.split('/')[0]);
    const trace=response.headers.get('x-request-id');
    if(get&&response.ok)return Buffer.from(await response.arrayBuffer());
    return {trace,...await response.json()};
  };
  return {request,id,email};
}
function unpack(gz){
  const tar=gunzipSync(gz),members=new Map();
  let n=0;
  while(tar[n]){
    const header=Buffer.from(tar.subarray(n,n+512));
    const name=header.toString('ascii',0,100).split('\0')[0],bytes=parseInt(header.toString('ascii',124,136),8);
    const checksum=parseInt(header.toString('ascii',148,156),8);
    header.fill(32,148,156);assert.equal(header.reduce((a,b)=>a+b,0),checksum);
    assert.ok(!members.has(name)&&!name.includes('..')&&!name.startsWith('/'));
    members.set(name,tar.toString('utf8',n+512,n+512+bytes));
    n+=512+512*Math.ceil(bytes/512);
  }
  assert.deepEqual(tar.subarray(n),Buffer.alloc(1024));
  return members;
}
test('Centlet account diagnostics and transactional audit',async t=>{
  try{
    const a=await fixture(process.env.CENTLET_LOG_ADMIN_ID||undefined),b=await fixture();
    const ar=a.request,br=b.request;
    const ledger={currency:'USD',theme:'light',incomeEnabled:true,categories:[{id:'c',name:'Canary',color:'#284abc',icon:'coffee'}],
      transactions:[{id:'fixture',type:'expense',amount:98674533,description:'private-marker',date:'2026-01-01'}],subscriptions:[],debts:[]};
    let one,two,requestLog;
    await t.test('No global downloads or client-selected ownership. DEBUG requires host designation',async()=>{
      await ar('log-list',{},401,b.id);
      await br('log-debug',{minutes:15},403);
      await br('log-preview',{id:'../security',offset:0},400);
      await br('log-download',{ids:['/storage/logs']},400);
      if(process.env.CENTLET_LOG_ADMIN_ID){
        await ar('log-debug',{minutes:90},400);
        assert.ok((await ar('log-debug',{minutes:15})).until>Date.now());
      }
      await pool.query("UPDATE sessions SET pin='qa-disabled',locked=true WHERE user_id=$1",[b.id]);
      await br('log-list',{},423);
      await br('file-previews',{keys:[]},423);
      await br('attachment-check',{},423);
      await br('copy-progress',{},423);
      await pool.query('UPDATE sessions SET pin=NULL,locked=false WHERE user_id=$1',[b.id]);
    });
    await t.test('Committed save and failed edit, runtime has no direct audit privileges',async()=>{
      const result=await ar('save',{rev:0,ledger,files:[]});
      assert.equal(result.rev,1);
      await ar('save',{rev:0,ledger,files:[]},409);
      const {rows:[r]}=await pool.query("SELECT has_table_privilege(current_user,'financial_audit','INSERT,DELETE,UPDATE,TRUNCATE,SELECT') granted");
      assert.equal(r.granted,false);
      // Even a single external login cannot write a history row directly.
      await assert.rejects(transaction(async q=>{
        await scope(q,a.id);
        await q(`INSERT INTO financial_audit(user_id,operation,kind,record_id,source,request_id,previous,current_value)
          VALUES($1,'INSERT','transaction','direct','manual',NULL,NULL,NULL)`,[a.id]);
      }),{code:'42501'});
      await assert.rejects(transaction(async q=>{
        await scope(q,a.id);
        await q("UPDATE records SET fingerprint='invalid',audit_state=NULL WHERE user_id=$1",[a.id]);
      }),{code:'P0001'});
      assert.equal((await ar('state')).ledger.transactions[0].description,'private-marker');
    });
    await t.test('Distinct request IDs, private metadata, both accounts sharing the same physical files',async()=>{
      const events=await Promise.all(Array.from({length:61},()=>ar('backup')));
      const foreign=await br('state');
      await wait(1600);
      one=await ar('log-list');two=await br('log-list',{user:a.id});
      assert.equal(two.debug,undefined);
      requestLog=one.files.find(f=>f.category==='request');
      const theirs=two.files.find(f=>f.category==='request');
      assert.ok(requestLog&&theirs);
      assert.notEqual(theirs.id,requestLog.id);
      assert.ok(requestLog.bytes>theirs.bytes);
      await br('log-preview',{id:requestLog.id,offset:0},409);
      await br('log-download',{ids:[theirs.id,requestLog.id]},409);
      const pages=[];
      for(let offset=0;offset<requestLog.count;offset+=50)pages.push(await ar('log-preview',{id:requestLog.id,offset}));
      assert.equal(pages[0].lines.length,50);
      const ids=new Set(pages.flatMap(r=>r.lines.map(x=>x.requestId)));
      assert.ok(events.every(x=>ids.has(x.trace)));assert.ok(!ids.has(foreign.trace));
      const find=(query,offset=0,issues=false)=>ar('log-preview',{id:requestLog.id,offset,newest:true,query,issues});
      const findById=await find(events[0].trace);
      assert.equal(findById.lines.length,1);
      assert.equal(findById.lines[0].requestId,events[0].trace);
      assert.equal((await find(foreign.trace)).count,0);
      assert.equal((await find('backup',50)).lines.length,11);
      assert.equal((await find('save',0,true)).lines[0].status,409);
      const first=await find('');
      const filtered=await find('backup');
      await ar('backup');
      await wait(1600);
      for(const [page,query] of [[first,''],[filtered,'backup']]){
        const next=await ar('log-preview',{id:requestLog.id,newest:true,query,offset:50,snapshot:page.snapshot});
        assert.equal(next.count,page.count);
        const seen=new Set(page.lines.map(r=>r.requestId));
        assert.ok(next.lines.length&&!next.lines.some(r=>seen.has(r.requestId)));
        assert.ok((await find(query)).count>page.count);
      }
      await ar('log-preview',{id:requestLog.id,offset:0,snapshot:-1},409);
      assert.ok(!JSON.stringify(pages).includes('scope'));
      if(process.env.CENTLET_LOG_ADMIN_ID){
        const details=await ar('log-preview',{id:one.files.find(f=>f.category==='application').id,offset:0});
        assert.ok(details.lines.some(r=>r.level==='debug'&&r.event==='request_detail'));
      }
    });
    await t.test('Concurrent streamed archives, one-use session binding, no unrelated content',async()=>{
      const ids=one.files.map(f=>f.id);
      const {path}=await ar('log-download',{ids});
      await br(path,{},404);
      const second=await ar('log-download',{ids:[requestLog.id]});
      const archives=await Promise.all([ar(path),ar(second.path)]);
      await ar(path,{},404);
      const [all,only]=archives.map(unpack);
      assert.equal(only.size,2);assert.equal(all.size,1+ids.length);
      assert.ok(only.has('request/'+requestLog.name));
      const manifest=JSON.parse(all.get('manifest.json'));
      assert.equal(manifest.database.engine,'PostgreSQL');
      assert.equal(Object.hasOwn(manifest,'deployment'),false);
      for(const value of all.values()){
        assert.doesNotMatch(value,/private-marker|98674533|@example|Canary|\/storage|\/keys|financial_audit|fingerprint/);
        assert.ok(!value.includes(a.id)&&!value.includes(b.id));
      }
      const exported=all.get('request/'+requestLog.name).trim().split('\n').map(JSON.parse);
      assert.ok(exported.every(r=>!r.scope));
      const zip=all.get('backups/'+one.files.find(f=>f.category==='backups').name).trim().split('\n').map(JSON.parse);
      assert.ok(zip.some(row=>exported.some(r=>r.requestId===row.requestId)));
      const ticket=await ar('log-download',{ids});
      if(one.debug)await ar('log-debug',{minutes:0});
      await ar('logout');
      await ar(ticket.path,{},401);await ar('log-list',{},401);
      await ar('copy-progress',{},401);await ar('file-previews',{keys:[]},401);
    });
  }finally{
    for(const args of fixtures)await pool.query('DELETE FROM users WHERE id=$1 AND email=$2',args);
    await pool.end();
  }
});
