// Run through stdin inside the isolated QA web container. See docs/testing.md.
'use strict';
const {randomBytes,scryptSync}=require('node:crypto');
const {sourceFor}=require('./server/source');
const {withCapacity}=require('./server/auth');
const {lanes}=require('./server/credentials');
const {test}=require('node:test');
const assert=require('node:assert/strict');
const http=require('node:http');
const OTP=require('otpauth');
const {pool,mailConfig,smtpConfigured,open,scope,transaction}=require('./server/db');
const dueWarranties=(id,day)=>transaction(async q=>{
  await scope(q,id);
  return require('./server/ledger').expiringWarranties(q,id,day);
});
const site=process.env.SITE;
if(site!=='http://localhost:4195'||process.env.CENTLET_LISTEN_PORT!=='4195'||mailConfig().mode!=='test')throw Error('Use an isolated test stack');
const email=randomBytes(12).toString('hex')+'@example.test';
const pass='A7!'+randomBytes(5).toString('base64url').slice(0,4)+'q';
function browser(jar=new Map(),account=''){
  let flow='';
  return async function request(route,body={},expected=200){
    const binary=Buffer.isBuffer(body);
    const payload=binary?body:Buffer.from(JSON.stringify(body));
    return new Promise((resolve,reject)=>{
      const req=http.request({host:'127.0.0.1',port:4195,path:'/cloud-api/'+route,method:'POST',
        headers:{Host:new URL(site).host,Origin:site,'Content-Type':binary?'application/octet-stream':'application/json','Content-Length':payload.length,
          'X-Centlet':'1','X-Account':account,'X-Centlet-Step':flow,Cookie:[...jar].map(([k,v])=>k+'='+v).join('; ')}},res=>{
        if(res.headers['x-centlet-step'])flow=res.headers['x-centlet-step'];
        for(const s of res.headers['set-cookie']||[]){
          const [k,v]=s.split(';')[0].split('=');
          if(v)jar.set(k,v);else jar.delete(k);
        }
        let data='';
        res.on('data',v=>data+=v);
        res.on('end',()=>{
          if(res.statusCode!==expected)return reject(Error(route+' returned '+res.statusCode+' instead of '+expected));
          const result=JSON.parse(data);
          if(route==='state'&&result.id)account=result.id;
          resolve(result);
        });
      });
      req.on('error',reject);req.end(payload);
    });
  };
}
async function mail(address=email){
  const {rows}=await pool.query('SELECT m.body,m.token FROM mail m JOIN challenges c ON m.token=c.token WHERE c.email=$1 ORDER BY m.created DESC',[address]);
  return open('mail:'+rows[0].token,rows[0].body).code;
}
test('Account lifecycle on a disposable local server',async t=>{
  const first=browser(),second=browser();
  // Run again with --closed after applying CENTLET_ALLOW_SIGNUPS=false.
  const closed=process.argv.includes('--closed');
  assert.deepEqual(await first('config'),{test:true,allowSignups:!closed});
  if(closed){
    await t.test('Closed registration rejects new accounts and leaves password recovery available',async()=>{
      const result=await first('signup',{email,allowSignups:true},403);
      assert.match(result.error,/disabled sign-ups/);
      const count=await pool.query("SELECT count(*)::int AS n FROM challenges WHERE purpose='signup'");
      assert.equal(count.rows[0].n,0);
      assert.deepEqual(await second('reset',{email}),{accepted:true});
      assert.ok((await first('state')).guest);
    });
    return;
  }
  let id,ledger,code,recovery;
  const legacy=async()=>{
    const salt=randomBytes(32).toString('hex');
    const hash=salt+':'+scryptSync(pass,salt,64,{N:131072,r:8,p:1,maxmem:192*1024*1024}).toString('hex');
    await pool.query('UPDATE users SET pass=$2 WHERE id=$1 AND email=$3',[id,hash,email]);
  };
  const upgraded=async()=> (await pool.query("SELECT pass LIKE 'a2id-v1:%' AS current FROM users WHERE id=$1",[id])).rows[0].current;
  await t.test('HTML keeps its script policy and loading order behind a proxy',async()=>{
    for(const path of ['/','/index.html','/preview.html?test=1','/closed.html']){
      const response=await fetch(site+path,{redirect:'error'});
      assert.equal(response.status,200,path);
      assert.equal(response.headers.get('cache-control'),'private, no-store, no-transform',path);
      const csp=response.headers.get('content-security-policy').split(';').map(part=>part.trim());
      assert.ok(csp.includes("script-src 'self'")&&csp.includes("connect-src 'self'"),path);
      assert.ok(csp.includes("frame-ancestors 'none'"),path);
      assert.ok(csp.includes("default-src 'none'")&&!csp.some(rule=>rule.startsWith('frame-src ')),path);
      const scripts=(await response.text()).match(/<script\b[^>]*>/gi)||[];
      assert.equal(scripts.length>0,path!=='/closed.html');
      for(const script of scripts)assert.match(script,/\bdata-cfasync="false"[^>]*\ssrc="\/js\//,path);
    }
    for(const path of ['/js/client.js','/css/app.css','/health']){
      const response=await fetch(site+path);
      assert.equal(response.status,200,path);
      assert.equal(response.headers.get('cache-control'),'private, no-store',path);
      await response.arrayBuffer();
    }
    const workspace=encoding=>fetch(site+'/js/workspace.js',{headers:{'Accept-Encoding':encoding}});
    const plain=await workspace('gzip;q=0, identity'),compressed=await workspace('gzip');
    assert.equal(plain.status,200);
    assert.equal(plain.headers.get('content-encoding'),null);
    assert.equal(compressed.headers.get('content-encoding'),'gzip');
    assert.equal(compressed.headers.get('vary'),'Accept-Encoding');
    assert.equal(compressed.headers.get('cache-control'),'private, no-store');
    assert.equal(await compressed.text(),await plain.text());
  });
  await t.test('Installed app icons are public PNGs and the manifest is allowed by CSP',async()=>{
    const home=await fetch(site+'/');
    assert.match(home.headers.get('content-security-policy'),/manifest-src 'self';/);
    const html=await home.text();
    assert.match(html,/rel="manifest" href="\/manifest\.webmanifest"/);
    const apple=html.match(/rel="apple-touch-icon"[^>]*href="([^"]+)"/);
    assert.ok(apple);
    const response=await fetch(site+'/manifest.webmanifest');
    assert.match(response.headers.get('content-type'),/^application\/manifest\+json/);
    const manifest=await response.json();
    assert.equal(manifest.name,'Centlet');
    assert.equal(manifest.display,'standalone');
    assert.equal(manifest.start_url,'/');
    for(const size of ['192x192','512x512']){
      assert.ok(manifest.icons.some(icon=>icon.sizes===size&&(!icon.purpose||icon.purpose==='any')));
    }
    assert.ok(manifest.icons.some(icon=>icon.purpose==='maskable'));
    for(const {src,sizes} of [...manifest.icons,{src:apple[1],sizes:'180x180'}]){
      assert.match(src,/^\/assets\/[\w-]+\.png$/);
      const icon=await fetch(site+src,{redirect:'error'});
      assert.equal(icon.status,200);
      assert.equal(icon.headers.get('content-type'),'image/png');
      const file=Buffer.from(await icon.arrayBuffer());
      assert.equal(file.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
      assert.equal(file.readUInt32BE(16)+'x'+file.readUInt32BE(20),sizes);
    }
  });
  await t.test('Only an explicitly trusted proxy can supply the source address',()=>{
    const request={socket:{remoteAddress:'::ffff:192.0.2.1'},headers:{'x-real-ip':'192.0.2.2'}};
    assert.equal(sourceFor('')(request),'192.0.2.1');
    assert.equal(sourceFor('192.0.2.1')(request),'192.0.2.2');
    const fromTunnel=sourceFor('192.0.2.1','cf-connecting-ip');
    assert.throws(()=>fromTunnel(request),{status:403});
    request.headers['cf-connecting-ip']='2001:db8::3';
    assert.equal(fromTunnel(request),'2001:db8::3');
    assert.equal(sourceFor('','cf-connecting-ip')(request),'192.0.2.1');
    assert.throws(()=>sourceFor('192.0.2.3')(request),{status:403});
    request.headers['x-real-ip']='192.0.2.1,192.0.2.2';
    assert.throws(()=>sourceFor('192.0.2.1')(request),{status:403});
  });
  await t.test('Overload is bounded and cancellation releases queued work',async()=>{
    let release;
    const stop=new Promise(r=>{release=r;});
    const jobs=Array.from({length:lanes},()=>withCapacity('login',()=>stop));
    let called=0;
    const aborted=new AbortController();
    const waiting=withCapacity('login',()=>called++,aborted.signal);
    aborted.abort();
    await assert.rejects(waiting,{status:408});
    const pending=Array.from({length:1024},()=>withCapacity('login',()=>called++));
    await assert.rejects(withCapacity('login',()=>called++),{status:429});
    release();
    await Promise.all([...jobs,...pending]);
    assert.equal(called,1024);
  });
  await t.test('Each tab completes only its own verified form',async()=>{
    const jar=new Map(),a=browser(jar),b=browser(jar);
    await a('signup',{email:'one'+email});
    await a('verify',{code:await mail('one'+email)});
    await b('signup',{email:'two'+email});
    await b('verify',{code:await mail('two'+email)});
    await a('finish',{name:'One',password:pass},400);
    assert.ok((await b('state')).guest);
  });
  await t.test('Verification, password checks and optional 2FA',async()=>{
    await first('signup',{email});
    await first('verify',{code:'000000'},400);
    const valid=await mail();
    await first('verify',{code:valid});
    await first('verify',{code:valid},400);
    await first('finish',{name:'Test',password:'Password1!'},400);
    await first('finish',{name:'Test',password:'noUpper'},400);
    await first('finish',{name:'Test',password:pass});
    const user=await first('state');id=user.id;
    assert.ok(id&&!user.twoFactor);
    assert.equal(user.emailAvailable,false);
    const example={mode:'smtp',host:'example.test',port:587,user:'dev',password:'fake',from:'test@example.test'};
    assert.ok(smtpConfigured(example));
    for(const missing of Object.keys(example))assert.ok(!smtpConfigured({...example,[missing]:''}));
    for(const field of ['pass','factor','recovery','token','pin','password'])assert.ok(!(field in user));
    ledger={currency:'USD',theme:'light',incomeEnabled:true,categories:[{id:'food',name:'Food',color:'#134fad',icon:'coffee'}],
      transactions:[],subscriptions:[],debts:[]};
    await first('setup',{ledger,messages:{zone:'UTC',lead:3,browser:false,email:true}});
  });
  await t.test('Telegram disconnect pauses reminders and never returns bot credentials',async()=>{
    const token='123456:'+randomBytes(20).toString('hex');
    await first('telegram',{token,chat:'12345678'});
    const state=await first('state');
    assert.ok(state.telegram&&state.messages.telegram&&!state.serverTelegram);
    assert.ok(!JSON.stringify(state).includes(token));
    await first('telegram',{remove:true});
    const after=await first('state');
    assert.equal(after.telegram,false);
    assert.equal(after.messages.telegram,false);
  });
  await t.test('Existing credentials migrate only after a valid login',async()=>{
    assert.ok(await upgraded());
    await legacy();
    await second('login',{email,password:pass+'x'},400);
    assert.ok(!await upgraded());
    assert.ok((await second('state')).guest);
    await second('login',{email,password:pass});
    assert.ok(await upgraded());
    assert.equal((await second('state')).id,id);
    await second('logout');
  });
  await t.test('Heartbeat respects account, lock, PIN and session expiry',async()=>{
    const jar=new Map(),p=browser(jar);
    await p('login',{email,password:pass});
    assert.equal((await p('state')).id,id);
    await browser(jar)('poll',{},401);
    await browser(jar)('active',{},401);
    await p('pin',{password:pass,pin:'429031',minutes:1});
    assert.equal((await p('poll')).minutes,1);
    await pool.query("UPDATE sessions SET active=now()-interval '2 minutes' WHERE user_id=$1 AND pin IS NOT NULL",[id]);
    assert.ok((await p('poll')).locked);
    // Simultaneous active sessions must not inherit another tab's lock,
    // and repeated polls cannot silently unlock or refresh a locked PIN.
    const wrongOwner=browser(jar,require('node:crypto').randomUUID());
    const simultaneous=async locked=>{
      await Promise.all(Array.from({length:8},async(_,i)=>{
        const verb=i%2?'poll':'active';
        const [personal,other]=await Promise.all([
          p(verb,{},locked?(verb==='poll'?200:423):401),first(verb),wrongOwner(verb,{},401)
        ]);
        assert.equal(other.minutes,0);
        if(locked&&verb==='poll')assert.deepEqual(personal,{locked:true,id});
      }));
    };
    await simultaneous(true);
    await p('active',{},423);
    await p('backup',{},423);
    await p('copy-list',{},423);
    assert.ok((await p('unlock',{pin:'429031'})).unlocked);
    assert.equal((await p('active')).minutes,1);
    await pool.query("UPDATE sessions SET touched=now()-interval '13 hours' WHERE user_id=$1 AND pin IS NOT NULL",[id]);
    await simultaneous(false);
    await p('poll',{},401);
    await p('active',{},401);
  });
  await t.test('Row security, stale changes and session revocation',async()=>{
    await second('login',{email,password:pass});
    assert.equal((await second('state')).id,id);
    const result=await transaction(async q=>{
      const [r]=await q('SELECT count(*) FROM records');
      assert.equal(Number(r.count),0);
      await scope(q,id);
      return q('SELECT kind FROM records');
    });
    assert.equal(result.length,1);
    await second('save',{ledger,rev:1,files:[]});
    await first('save',{ledger,rev:1,files:[]},409);
    const backup=await first('backup');
    assert.equal(backup.rev,2);
    assert.deepEqual(Object.keys(backup).sort(),['ledger','rev']);
    assert.equal(backup.ledger.currency,'USD');
    assert.equal(backup.ledger.categories.length,1);
    await first('file',{rev:1,key:require('node:crypto').randomUUID()},409);
    await first('save',{rev:2,ledger:{...ledger,currency:'XXX'},files:[]},400);
    await first('others');
    assert.ok((await second('state')).guest);
  });
  await t.test('Batched currency changes are atomic and reject stale revisions',async()=>{
    const count=Number(process.env.TEST_RECORDS||1025);
    const transactions=Array.from({length:count},(_,i)=>({
      id:'t'+i,type:'expense',amount:i===count-1?1:10000,date:'2026-01-01',attachments:[]
    }));
    const subscriptions=[{id:'sub',name:'Music',amount:500,frequency:'monthly',nextDue:'2026-02-01',paused:false,automatic:false}];
    const debts=[{id:'loan',name:'Car',original:10000,installment:1000,direction:'owe',frequency:'monthly',startDate:'2025-12-20',nextDue:'2026-02-01',
      schedule:{date:'2026-02-01',paid:2000},payments:[{id:'p1',date:'2026-01-01',amount:2000}]}];
    // An invalid date or a start after the first repayment must leave the revision unchanged.
    for(const startDate of ['2025-02-30','2026-01-02']){
      await first('save',{rev:2,files:[],ledger:{...ledger,debts:[{...debts[0],startDate}]}},400);
    }
    const budget={id:'monthly',categoryId:'',month:'2026-01',scope:'monthly',amount:120000};
    const budgets=[budget,{...budget,id:'category',categoryId:'food',scope:'once',amount:900}];
    for(const invalid of [{month:'2026-13'},{amount:-1},{amount:300.5},{scope:'day'},{id:'duplicate'}]){
      await first('save',{rev:2,files:[],ledger:{...ledger,budgets:[budget,{...budget,...invalid}]}},400);
    }
    const warranty={name:'Coffee machine',seller:'Appliances',months:12,expiry:'2027-01-01',lead:7,
      claim:{filed:'2026-03-04',status:'Repaired',reference:'A-102',note:'Heating element'}};
    for(const bad of [{lead:10},{months:3},{claim:{...warranty.claim,status:'Invalid'}}]){
      const item={...transactions[0],warranty:{...warranty,...bad}};
      await first('save',{rev:2,files:[],ledger:{...ledger,transactions:[item]}},400);
    }
    for(const title of ['a'.repeat(121),'line\nbreak']){
      await first('save',{rev:2,files:[],ledger:{...ledger,transactions:[{...transactions[0],title}]}},400);
    }
    transactions[0].title='Coffee machine';
    transactions[0].description='Kitchen purchase';
    transactions[0].warranty=warranty;
    const watch={...warranty,name:'Watch',months:12,expiry:'2026-12-20'};
    for(const field of [{purchase:{}},{debtId:'loan'},{activityType:'lending'}]){
      await first('save',{rev:2,files:[],ledger:{...ledger,transactions:[{...transactions[0],...field}]}},400);
    }
    for(const invalid of [{direction:'owed',warranty:watch},{recordLending:true},{direction:'owed',recordLending:'yes'},
      {direction:'owed',recordLending:true,startDate:undefined},{warranty:{...watch,months:6}},
      {payments:[{...debts[0].payments[0],warranty:watch}]}]){
      await first('save',{rev:2,files:[],ledger:{...ledger,debts:[{...debts[0],...invalid}]}},400);
    }
    debts[0].warranty=watch;
    debts[0].categoryId=ledger.categories[0].id;
    const data={...ledger,transactions,subscriptions,debts,budgetEnabled:true,budgets};
    const {rev}=await first('save',{ledger:data,rev:2,files:[]});
    assert.deepEqual(await dueWarranties(id,'2026-12-25'),[warranty]);
    assert.deepEqual(await dueWarranties(id,'2026-12-13'),[watch]);
    assert.deepEqual(await dueWarranties(id,'2026-12-26'),[]);
    const request={from:'USD',to:'SAR',mode:'convert',rate:'3.75',rev};
    await first('currency',{...request,rate:'0'},400);
    await first('currency',{...request,rate:'0.1'},400);
    const before=await first('backup');
    assert.equal(before.rev,rev);
    assert.deepEqual(before.ledger.budgets,budgets);
    await first('save',{rev,files:[],ledger},409);
    assert.deepEqual(before.ledger.transactions,transactions);
    const {rev:changed}=await first('currency',request);
    await first('currency',request,409);
    await first('save',{ledger:data,rev,files:[]},409);
    const after=await first('backup');
    assert.equal(after.rev,changed);
    assert.equal(after.ledger.currency,'SAR');
    assert.equal(after.ledger.transactions.length,count);
    assert.ok(after.ledger.transactions.every((r,i)=>r.amount===(i===count-1?4:37500)));
    assert.equal(after.ledger.budgetEnabled,true);
    assert.deepEqual(after.ledger.budgets.map(b=>b.amount),[450000,3375]);
    assert.equal(after.ledger.transactions[0].title,'Coffee machine');
    assert.equal(after.ledger.transactions[0].description,'Kitchen purchase');
    assert.equal(after.ledger.debts[0].categoryId,debts[0].categoryId);
    assert.equal(after.ledger.debts[0].original,37500);
    assert.equal(after.ledger.debts[0].startDate,'2025-12-20');
    assert.equal(after.ledger.debts[0].installment,3750);
    assert.equal(after.ledger.debts[0].payments[0].amount,7500);
    assert.equal(after.ledger.debts[0].schedule.paid,7500);
    assert.equal(after.ledger.subscriptions[0].amount,1875);
    await first('currency',{from:'SAR',to:'KWD',mode:'keep',rev:changed});
    const kept=await first('backup');
    assert.equal(kept.ledger.currency,'KWD');
    assert.equal(kept.ledger.transactions[0].amount,375000);
    assert.equal(kept.ledger.subscriptions[0].amount,18750);
    assert.deepEqual(kept.ledger.budgets.map(b=>b.amount),[4500000,33750]);
  });
  await t.test('Reading reminders is separate from payment and follows the due date',async()=>{
    const before=await first('backup');
    const sub={id:'sub',kind:'subscriptions',date:'2026-02-01'};
    const debt={...sub,id:'loan',kind:'debts'};
    await first('reminder-read',{...sub,read:true});
    await first('reminder-read',{...debt,read:true});
    const state=await first('state');
    // The client looks these up by kind and ID. Records of different kinds
    // can have the same position, so a database read can return either first.
    assert.deepEqual(new Set(state.readReminders),new Set([sub,debt]));
    const watch={id:'loan',kind:'debt-warranty',date:'2026-12-20'};
    await first('reminder-read',{...watch,read:true});
    assert.deepEqual(new Set((await first('state')).readReminders),new Set([sub,debt,watch]));
    await first('reminder-read',{...watch,read:false});
    assert.deepEqual(new Set((await first('state')).readReminders),new Set([sub,debt]));
    const coverage={id:'t0',kind:'transactions',date:'2027-01-01'};
    await first('reminder-read',{...coverage,read:true});
    assert.deepEqual(new Set((await first('state')).readReminders),new Set([sub,debt,coverage]));
    await first('reminder-read',{...coverage,read:false});
    await first('reminder-read',{...coverage,date:'2027-01-02',read:true},409);
    assert.ok(state.messages.email&&!state.emailAvailable);
    assert.deepEqual(await first('backup'),before);
    await first('reminder-read',{...debt,read:false});
    assert.deepEqual((await first('state')).readReminders,[sub]);
    before.ledger.subscriptions[0].nextDue='2026-03-01';
    await first('save',{...before,files:[]});
    await first('reminder-read',{...sub,read:true},409);
    assert.deepEqual((await first('state')).readReminders,[]);
  });
  await t.test('Failed reminders retry only the undelivered channel, without duplicating the digest',async t=>{
    const {remind}=require('./server/worker');
    const {seal}=require('./server/db');
    const telegram=seal('telegram:'+id,{token:'test-only',chat:'123'});
    const attempts=[];
    const deliveries=[];
    // The test token never enters the database. Intercept the transport before
    // the worker can contact a real chat, even on a networked developer host.
    t.mock.method(globalThis,'fetch',async(url,options)=>{
      attempts.push(JSON.parse(options.body));
      return new Response(null,{status:attempts.length===1?503:200});
    });
    const report=t.mock.method(console,'error',()=>{});
    const run=()=>transaction(async q=>{
      const query=async(sql,args)=>{
        if(sql.includes('AT TIME ZONE'))return [{today:'2026-12-25',cutoff:'2026-12-28',hour:9}];
        const rows=await q(sql,args);
        if(sql.includes('FROM preferences')&&sql.includes('FOR UPDATE')){
          rows[0].telegram=telegram;
          rows[0].messages.telegram=true;
        }
        return rows;
      };
      await remind(query,{id,email},async(...message)=>deliveries.push(message));
    });
    await run();
    assert.equal(attempts.length,1);
    assert.equal(deliveries.length,1);
    await run();
    await run();
    assert.equal(attempts.length,2);
    assert.deepEqual(attempts[0],attempts[1]);
    assert.equal(attempts[0].chat_id,'123');
    assert.doesNotMatch(attempts[0].text,/Heating element|A-102/);
    assert.equal(report.mock.callCount(),1);
    assert.equal(deliveries.length,1);
    const [to,subject,text,html]=deliveries[0];
    assert.equal(to,email);
    assert.equal(subject,'Centlet reminders');
    assert.match(text,/payment/);
    assert.match(html,/Coffee machine/);
    assert.match(html,/1 Jan 2027/);
    assert.doesNotMatch(html,/Heating element|A-102/);
  });
  await t.test('Single-entry writes preserve other rows, receipts and late reminders',async()=>{
    const before=await first('backup'),key=require('node:crypto').randomUUID();
    const bytes='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
    const file={key,name:'invoice.png',type:'image/png',size:Buffer.from(bytes,'base64').length};
    const record={id:'late',type:'expense',date:'2026-12-01',amount:12345,postedAt:Date.now(),attachments:[file],
      warranty:{name:'Late item',seller:'',expiry:'2026-12-31',lead:7,months:0}};
    const add={rev:before.rev,transaction:{id:record.id,record,create:true},files:[{key,bytes}]};
    await first('save',{...add,files:[{key,bytes:Buffer.from('invalid image').toString('base64')}]},400);
    const {rev}=await first('save',add);
    const preview=()=>first('file-previews',{keys:[key]});
    assert.deepEqual((await preview()).previews,{[key]:null});
    await first('file-previews',{keys:Array(6).fill(key)},400);
    await first('cache-preview',{rev,key,thumbnail:bytes},400);
    await first('cache-preview',{rev,key,thumbnail:'A'.repeat(16385)},400);
    // 2 x 2 JPEG representing a thumbnail generated by the browser.
    const thumbnail='/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAMCAgMCAgMDAwMEAwMEBQgFBQQEBQoHBwYIDAoMDAsKCwsNDhIQDQ4RDgsLEBYQERMUFRUVDA8XGBYUGBIUFRT/2wBDAQMEBAUEBQkFBQkUDQsNFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBT/wAARCAACAAIDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwD8qqKKKAP/2Q==';
    await first('cache-preview',{rev:rev-1,key,thumbnail});
    assert.equal((await preview()).previews[key],null);
    await first('cache-preview',{rev,key,thumbnail});
    assert.equal((await preview()).previews[key],thumbnail);
    assert.equal((await first('file',{rev,key})).bytes,bytes);
    await transaction(async q=>{
      await scope(q,id);
      const [r]=await q('SELECT thumbnail FROM files WHERE user_id=$1 AND id=$2',[id,key]);
      assert.equal(r.thumbnail.length,Buffer.from(thumbnail,'base64').length+28);
      assert.ok(!r.thumbnail.includes(Buffer.from(thumbnail,'base64')));
    });
    await first('save',add,409);
    await first('save',{...add,rev},400);
    const edit={rev,files:[],transaction:{id:record.id,create:false,record:{...record,amount:23456}}};
    await first('save',{...edit,transaction:{id:'t1',create:false,record:{...record,id:'t1'}}},400);
    const changed=await first('save',edit);
    const saved=await first('backup');
    assert.deepEqual(saved.ledger.transactions.at(-1),edit.transaction.record);
    assert.deepEqual(saved.ledger.transactions.slice(0,-1),before.ledger.transactions);
    const delivered=[];
    const check=()=>transaction(q=>require('./server/worker').remind((sql,args)=>sql.includes('AT TIME ZONE')?
      [{today:'2026-12-25',cutoff:'2026-12-28',hour:13}]:q(sql,args),{id,email},async(...m)=>delivered.push(m)));
    await check();await check();
    assert.equal(delivered.length,1);
    assert.equal(delivered[0][1],'Centlet warranty reminder');
    assert.match(delivered[0][2],/Late item/);
    assert.doesNotMatch(delivered[0][2],/Coffee machine|overdue/);
    const removed=await first('save',{rev:changed.rev,transaction:{id:record.id,create:false,record:null},files:[]});
    await first('file',{rev:removed.rev,key},404);
    assert.deepEqual((await preview()).previews,{});
    assert.deepEqual((await first('backup')).ledger,before.ledger);
    if(before.ledger.transactions.length>=10000){
      // Measure complete local HTTP writes, including the commit. Don't fold
      // the full-ledger verification or the attachment setup into these times.
      const timings={add:[],edit:[],delete:[]};
      let revision=removed.rev;
      for(let i=0;i<20;i++){
        const id='benchmark-'+i;
        const row={id,type:'expense',date:'2026-01-02',amount:421,categoryId:'food',attachments:[]};
        for(const [action,record] of [['add',row],['edit',{...row,amount:512}],['delete',null]]){
          const start=performance.now();
          const result=await first('save',{rev:revision,transaction:{id,create:action==='add',record},files:[]});
          timings[action].push(performance.now()-start);
          assert.equal(result.rev,++revision);
        }
      }
      const final=await first('backup');
      assert.equal(final.rev,revision);
      assert.deepEqual(final.ledger,before.ledger);
      for(const [action,samples] of Object.entries(timings)){
        samples.sort((a,b)=>a-b);
        const at=p=>samples[Math.ceil(samples.length*p)-1].toFixed(1);
        console.log('Single-entry',action,'samples',samples.length,'ledger',final.ledger.transactions.length,
          'p50-ms',at(.5),'p95-ms',at(.95),'max-ms',at(1));
      }
    }
  });
  await t.test('Scoped plan, repayment and Undo saves preserve unrelated data and are atomic',async()=>{
    const before=await first('backup'),{ledger}=before;
    const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
    const receipt=()=>({key:require('node:crypto').randomUUID(),name:'receipt.png',type:'image/png',size:png.length});
    const a=receipt(),b=receipt();
    const plan={...ledger.subscriptions[0],id:'plan-extra',attachments:[a]};
    const loan={...ledger.debts[0],id:'loan-extra',payments:[{...ledger.debts[0].payments[0],attachments:[b]}]};
    const renewal={id:'renewal',subscriptionId:plan.id,automatic:true,occurrence:plan.id+':2026-02-01',date:'2026-02-01',amount:500,type:'expense'};
    const edit=(kind,record,create=false)=>({kind,id:record.id,record,create});
    const remove=(kind,id)=>({kind,id,record:null,create:false});
    const edits=[edit('subscriptions',plan,true),edit('transactions',renewal,true),edit('debts',loan,true)];
    const manifest={rev:before.rev,changes:{edits},files:[a,b].map(({key,size})=>({key,size}))};
    const packet=Buffer.concat([Buffer.from(JSON.stringify(manifest)+'\n'),png,png]);
    await first('save',packet.subarray(0,-1),400);
    await first('save',Buffer.concat([packet,png]),400);
    const broken=Buffer.from(packet);
    broken[broken.length-png.length]=0;
    await first('save',broken,400);
    await first('file',{key:a.key},404);
    assert.deepEqual(await first('backup'),before);
    const added=await first('save',packet);
    await first('save',packet,409);
    const duplicate=edit('subscriptions',{...plan,id:'other-plan'},true);
    await first('save',{rev:added.rev,changes:{edits:[duplicate]},files:[{key:a.key,bytes:png.toString('base64')}]},400);
    const save=(edits,expected=200,extra={})=>first('save',{rev:added.rev,changes:{edits,...extra},files:[]},expected);
    await save([edits[0]],400);
    await save([remove('transactions','missing')],400);
    await save([edit('debts',loan),remove('debts',loan.id)],400);
    await save([edit('subscriptions',{...plan,attachments:[b]})],400);
    await save([edit('debts',{...loan,payments:[],attachments:[b]})],400);
    await save([remove('transactions',renewal.id),edit('subscriptions',{...plan,amount:-1})],400);
    await save([],400,{categories:[]});
    await save([],400,{budgets:[ledger.budgets[0],{...ledger.budgets[0],id:'duplicate'}]});
    const after=await first('backup');
    assert.equal(after.rev,added.rev);
    assert.deepEqual(after.ledger,{...ledger,subscriptions:[...ledger.subscriptions,plan],
      transactions:[...ledger.transactions,renewal],debts:[...ledger.debts,loan]});
    const kept=await save([edit('subscriptions',{...plan,paused:true}),edit('debts',{...loan,name:'Edited'})]);
    for(const {key} of [a,b])assert.equal((await first('file',{key})).bytes,png.toString('base64'));
    const deleted=await first('save',{rev:kept.rev,files:[],changes:{edits:[...edits.map(e=>remove(e.kind,e.id)),
      remove('transactions',ledger.transactions[1].id)]}});
    for(const {key} of [a,b])await first('file',{key},404);
    const undo=(before,expected=200)=>first('save',{rev:deleted.rev,files:[],
      changes:{edits:[{...edit('transactions',ledger.transactions[1],true),before}]}},expected);
    await undo(ledger.transactions[0].id,400);
    await undo(ledger.transactions[2].id);
    assert.deepEqual((await first('backup')).ledger,ledger);
  });
  await t.test('Private ZIPs, host attachments, rollback, ownership and retention',async()=>{
    const state=await first('backup');
    const pdf=await require('pdf-lib').PDFDocument.create();
    pdf.addPage().drawText('Receipt');
    await pdf.attach(randomBytes(2100000),'sample.bin');
    const raw=Buffer.from(await pdf.save());
    const key=require('node:crypto').randomUUID(),bytes=raw.toString('base64');
    state.ledger.debts[0].payments[0].attachments=[{key,name:'receipt.pdf',type:'application/pdf',size:raw.length}];
    const {rev}=await first('save',{ledger:state.ledger,rev:state.rev,files:[{key,bytes}]});
    const waitFor=async predicate=>{
      for(let i=0;i<600;i++){
        const list=await first('copy-list');
        assert.ok(!list.items.some(x=>x.status==='failed'));
        const item=list.items.find(x=>x.status==='ready'&&predicate(x));
        if(item)return item;
        await new Promise(r=>setTimeout(r,300));
      }
      throw Error('Backup timed out');
    };
    const archive=async()=>{
      const {id}=await first('copy-new');
      return waitFor(i=>i.id===id);
    };
    const start=Date.now(),full=await archive();
    assert.match(full.filename,/^backup_\d{8}_\d{6}\.zip$/);
    assert.equal(full.receipts,1);
    assert.equal(full.entries,state.ledger.transactions.length+3+state.ledger.budgets.length);
    assert.equal(full.verified,true);
    assert.ok(Number(full.bytes)>raw.length);
    const file=await transaction(async q=>{
      await scope(q,id);
      const [entry]=await q('SELECT locator,octet_length(wrapped_key) AS length FROM files WHERE user_id=$1 AND id=$2',[id,key]);
      assert.equal(entry.length,60);
      return require('./server/attachments').filename(id,entry.locator);
    });
    const fs=require('node:fs/promises');
    assert.equal((await fs.stat(file)).size,raw.length+28);
    console.log('ZIP generation with queue in ms',Date.now()-start,'records',full.entries,'bytes',full.bytes);

    const other=browser(),address='zip'+email;
    await other('signup',{email:address});await other('verify',{code:await mail(address)});
    await other('finish',{name:'Other account',password:pass});
    await other('state');
    await other('setup',{ledger,messages:{zone:'UTC',lead:1,browser:false,email:false}});
    const reminder={kind:'debts',id:'loan',date:'2026-02-01'};
    await first('reminder-read',{...reminder,read:true});
    assert.deepEqual((await other('state')).readReminders,[]);
    assert.deepEqual((await other('state')).ledger.budgets,[]);
    await other('reminder-read',{...reminder,read:false},409);
    assert.deepEqual((await first('state')).readReminders,[reminder]);
    assert.equal((await other('copy-list')).items.length,0);
    await other('copy-download',{id:full.id},404);
    await other('copy-delete',{id:full.id},404);
    await other('file',{key},404);
    assert.deepEqual((await other('file-previews',{keys:[key]})).previews,{});
    await other('copy-restore',{id:full.id,rev:1,confirm:true},404);
    await first('copy-restore',{id:full.id,rev:rev-1,confirm:true},409);
    const empty=structuredClone(state.ledger);
    empty.debts[0].payments[0].attachments=[];
    delete empty.transactions[0].warranty;
    await first('save',{ledger:empty,rev,files:[]});
    assert.deepEqual(await dueWarranties(id,'2026-12-25'),[]);
    const plain=await archive();
    assert.equal(plain.receipts,0);
    assert.match(file,/\/storage\/uploads\/[0-9a-f-]+\/\d{4}\/\d\d\/[0-9a-f]{2}\/[0-9a-f]{64}\.enc$/);
    await fs.rename(file,file+'.moved');
    const began=Date.now();
    try{
      await first('copy-restore',{id:full.id,rev:rev+1,confirm:true});
      assert.ok((await first('file',{key})).bytes===bytes);
    }finally{await fs.rename(file+'.moved',file);}
    console.log('ZIP restore in ms',Date.now()-began);
    const after=await first('backup');
    assert.deepEqual(after.ledger,state.ledger);
    assert.deepEqual(await dueWarranties(id,'2026-12-25'),[state.ledger.transactions[0].warranty]);
    assert.ok((await first('file',{key})).bytes===bytes);
    const saved=await require('./server/storage').archivePath(id,full.id,false,false);
    assert.equal((await fs.stat(saved)).size,Number(full.bytes)+Math.ceil(Number(full.bytes)/1048576)*28);
    await fs.truncate(saved,80);
    await first('copy-download',{id:full.id},409);
    await first('copy-restore',{id:full.id,rev:after.rev,confirm:true},400);
    assert.equal((await first('backup')).rev,after.rev);
    assert.ok((await first('file',{key})).bytes===bytes);
    await first('copy-delete',{id:full.id});
    await assert.rejects(fs.stat(saved),{code:'ENOENT'});
    const config={enabled:true,frequency:'weekly',hour:3,minute:45,keep:1};
    const plan=await first('copy-plan',config);
    assert.equal(new Date(plan.next).getUTCDay(),1);
    for(let i=0;i<2;i++){
      const current=(await first('copy-list')).items.find(x=>x.automatic);
      await pool.query("UPDATE users SET copy_due=now()-interval '1 minute' WHERE id=$1",[id]);
      await waitFor(x=>x.automatic&&x.id!==current?.id);
    }
    await first('copy-plan',{toggleOnly:true,enabled:1},400);
    const latest=await first('copy-plan',{toggleOnly:true,enabled:false});
    assert.deepEqual(latest.plan,{...config,enabled:false});
    assert.equal(latest.next,null);
    assert.equal(latest.items.length,2);
    assert.ok(latest.items.some(x=>x.id===plain.id));
    assert.equal((await other('backup')).ledger.transactions.length,0);
  });
  await t.test('Enrollment, replay rejection and one-use recovery',async()=>{
    const result=await first('enable',{password:pass});
    code=new OTP.TOTP({secret:OTP.Secret.fromBase32(result.secret)}).generate();
    recovery=(await first('confirm-factor',{code})).codes;
    assert.equal(recovery.length,8);
    await legacy();
    assert.deepEqual(await second('signup',{email:email.toUpperCase()}),{accepted:true});
    assert.ok((await second('login',{email,password:pass})).needsFactor);
    assert.ok(!await upgraded());
    assert.ok((await second('state')).guest);
    await second('factor-login',{code},400);
    await second('factor-login',{code:recovery[0]});
    assert.ok(await upgraded());
    assert.equal((await second('state')).id,id);
    await second('logout');
    await second('login',{email,password:pass});
    await second('factor-login',{code:recovery[0]},400);
  });
  await t.test('Switching login tabs preserves the correct 2FA form and expires old attempts',async()=>{
    const jar=new Map(),a=browser(jar),b=browser(jar);
    for(const tab of [a,b])assert.ok((await tab('login',{email,password:pass})).needsFactor);
    assert.equal(jar.size,2);
    await browser(jar)('factor-login',{code:recovery[3]},410);
    await a('factor-login',{code:recovery[3]});
    assert.equal((await a('state')).id,id);
    assert.equal(jar.size,1);
    await b('factor-login',{code:recovery[4]},410);
    await a('logout');
    await a('login',{email,password:pass});
    await pool.query("UPDATE challenges SET expires=now()-interval '1 minute' WHERE email=$1 AND step='otp'",[email]);
    await a('factor-login',{code:recovery[4]},410);
    assert.ok((await a('state')).guest);
  });
  await t.test('Password reset keeps the factor and revokes old sessions',async()=>{
    await second('reset',{email});
    await second('verify',{code:await mail()});
    await second('finish',{password:pass+'9'},400);
    await second('finish',{password:pass+'9',code:recovery[1]});
    assert.ok((await first('state')).guest);
    assert.ok((await second('state')).twoFactor);
    await second('logout');
  });
  await t.test('Sign-up protects membership, skips duplicate mail and retires stale codes across devices',async()=>{
    const address='returning.'+email;
    const old=browser(),fresh=browser(),jar=new Map(),returning=browser(jar);
    const queued=async()=>Number((await pool.query(`SELECT count(*) AS n FROM mail m
      JOIN challenges c ON c.token=m.token WHERE c.email=$1`,[address])).rows[0].n);
    await old('signup',{email:address});
    const previous=await mail(address);
    const accepted=await fresh('signup',{email:address});
    assert.deepEqual(accepted,{accepted:true});
    const code=await mail(address);
    await fresh('verify',{code});
    await fresh('finish',{name:"O'Neil",password:pass});
    const user=await fresh('state');
    assert.equal(await queued(),1);
    const {activeMail}=require('./server/db');
    assert.equal((await pool.query('SELECT m.id '+activeMail+' AND c.email=$1',[address])).rowCount,0);
    const {pendingMail}=require('./server/worker');
    let received=0;
    await pendingMail(async to=>{if(to===address)received++;});
    assert.equal(received,0);
    await old('verify',{code:previous},400);
    const duplicate=await returning('signup',{email:'  '+address.toUpperCase()+'  '});
    assert.deepEqual(duplicate,accepted);
    assert.equal(jar.size,1);
    assert.equal(await queued(),1);
    const error=await returning('verify',{code},400);
    assert.deepEqual(await returning('verify',{code:'000000'},400),error);
    await returning('finish',{name:'Another',password:pass},400);
    assert.ok((await returning('state')).guest);
    await returning('login',{email:address,password:pass});
    assert.equal((await returning('state')).id,user.id);
    assert.equal((await pool.query('SELECT id FROM users WHERE email=$1',[address])).rowCount,1);
    await returning('logout');
    const absent=browser();
    assert.deepEqual(await absent('reset',{email:'absent.'+email}),accepted);
    assert.deepEqual(await absent('verify',{code:'000000'},400),error);
    await absent('signup',{email:'bad\n'+email},400);
  });
  await t.test('Setup is atomic and ledger fields preserve text but reject malformed values',async()=>{
    const account=browser(),address='setup.'+email;
    await account('signup',{email:address});
    await account('verify',{code:await mail(address)});
    await account('finish',{name:'Casey',password:pass});
    await account('state');
    const token='123456:'+randomBytes(20).toString('hex');
    const setup={ledger:{...ledger,transactions:[],debts:[],subscriptions:[],budgets:[]},
      messages:{zone:'UTC',lead:3,browser:false,email:false,telegram:true},
      telegram:{token,chat:'12345678'},pin:'384761',minutes:'5'};
    await account('setup',{...setup,messages:null},400);
    await account('setup',{...setup,telegram:{token,chat:'invalid'}},400);
    await account('setup',{...setup,minutes:[5]},400);
    await account('setup',{...setup,ledger:{...setup.ledger,theme:'unknown'}},400);
    const before=await account('state');
    assert.ok(!before.ready&&!before.telegram&&!before.minutes&&!before.ledger);
    await account('setup',setup);
    const state=await account('state');
    assert.ok(state.ready&&state.telegram&&state.minutes===5&&!JSON.stringify(state).includes(token));
    await account('setup',setup,409);
    const entry={id:'row',type:'income',amount:159,date:'2026-01-01',description:"Sam's <gift> & savings\nSecond line"};
    const save=(record,status)=>account('save',{ledger:{...state.ledger,transactions:[record]},files:[],rev:state.rev},status);
    for(const changes of [{description:{}},{note:'invalid\u0000text'},{automatic:[]},{categoryId:3},{id:'bad id'}])
      await save({...entry,...changes},400);
    await save(entry,200);
    assert.equal((await account('state')).ledger.transactions[0].description,entry.description);
  });
  await t.test('Verification batches use the in-memory test sender exactly once',async()=>{
    const {pendingMail}=require('./server/worker');
    const expected=new Set(),delivered=new Set();
    for(let i=0;i<6;i++){
      const address='worker'+i+email;
      await browser()('signup',{email:address});
      expected.add(address);
    }
    const fake=async(to,subject,body)=>{
      if(!expected.has(to))return;
      assert.ok(/\b\d{6}\b/.test(body)&&!delivered.has(to));
      delivered.add(to);
    };
    await Promise.all([pendingMail(fake),pendingMail(fake)]);
    for(let i=0;i<8&&await pendingMail(fake);i++){}
    assert.equal(delivered.size,expected.size);
    assert.equal(await pendingMail(fake),0);
  });
}).finally(()=>pool.end());
