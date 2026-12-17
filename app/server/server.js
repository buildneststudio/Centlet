'use strict';
const http=require('node:http');
const fs=require('node:fs');
const path=require('node:path');
const zlib=require('node:zlib');
const gzip=require('node:util').promisify(zlib.gzip);
const logs=require('./logs');
const diagnostics=require('./diagnostics');
const {AsyncResource}=require('node:async_hooks');
const {pool,mac,random,limit,transaction,fail,testMail,emailAvailable,mailFromEnv,allowSignups}=require('./db');
const {session,publicAuth,signIn,withCapacity,heartbeat}=require('./auth');
const {sourceFor}=require('./source');
const {account}=require('./ledger');
const sites=require('./origins').configuredSites(process.env,emailAvailable,'/keys',mailFromEnv);
const source=sourceFor(sites.remote||sites.auto?'':process.env.CENTLET_TRUSTED_PROXY);
const tunnelSource=(sites.remote||sites.auto)&&sourceFor(process.env.CENTLET_TRUSTED_PROXY,'cf-connecting-ip');
console.info('Centlet email:',mailFromEnv?'SMTP from .env':emailAvailable?'SMTP from private file':'local test inbox');
console.info('Centlet access:',sites.auto?'localhost and automatic HTTPS via host Cloudflare Tunnel':
  sites.remote?'localhost and one configured domain':sites.primary.local?'localhost only':'configured public domain only');
const files=[
  'index.html','closed.html','preview.html','notify-worker.js',
  'manifest.webmanifest','assets/centlet-192.png','assets/centlet-512.png','assets/apple-touch-icon.png',
  'assets/currency-flags.webp','assets/flag-icons.LICENSE.txt','assets/Inter-OFL.txt','assets/AGPL-3.0.txt',
  ...['calendar','wallet','receipt','donut'].map(name=>'assets/centlet-'+name+'.webp'),
  'css/app.css','css/account.css','css/welcome.css','css/insights.css','css/budgets.css','css/monthly.css','css/ledger.css',
  'css/warranties.css','js/warranty-data.js','js/warranties.js','js/transfer-data.js','js/transfers.js',
  ...['access','welcome','client','copies','diagnostics','currencies','preview','settings','app','history','reports','budgets','icons','insights','monthly','ledger-views','viewer','report-reader','report-pdf','motion','receipts','store','pickers','reminders'].map(f=>'js/'+f+'.js'),
  ...fs.readdirSync('public/assets').filter(f=>f.endsWith('.svg')).map(f=>'assets/'+f)
];
const assets=new Map(files.map(file=>['/'+file,fs.readFileSync(path.join('public',file))]));
// Authenticated startup previously required several round trips in sequence.
// Assemble the same local scripts in dependency order once per server start.
// Preserve each script's own strict-mode directive and keep the CSP intact.
const workspace=['store','motion','pickers','history','reports','budgets','insights','monthly','ledger-views',
  'viewer','report-reader','report-pdf','diagnostics','receipts','reminders','warranty-data','warranties',
  'settings','copies','transfer-data','transfers','app'];
assets.set('/js/workspace.js',Buffer.from(workspace.map(name=>
  '(()=>{\n'+assets.get('/js/'+name+'.js').toString()+'\n})();\n').join('')));
const compressed=new Map();
for(const [url,body] of assets)if(/\.(js|css)$/.test(url)&&body.length>=4096)compressed.set(url,zlib.gzipSync(body));
// Lazy browser imports, pinned in package-lock. No remote scripts or account
// data leave the browser to render a receipt or create a statement.
for(const f of ['pdf','pdf.worker','pdf.renderer']){
  assets.set('/js/'+f+'.mjs',fs.readFileSync('node_modules/pdfjs-dist/legacy/build/'+f+'.min.mjs'));
}
assets.set('/js/pdf-lib.js',fs.readFileSync('node_modules/pdf-lib/dist/pdf-lib.esm.min.js'));
for(const name of ['pdfjs-dist','pdf-lib']){
  assets.set('/assets/'+name+'-license.txt',fs.readFileSync('node_modules/'+name+(name==='pdf-lib'?'/LICENSE.md':'/LICENSE')));
}
// Release images carry a snapshot of the tagged commit. Never build an
// archive from the running server or from the operator's storage.
const sourceZip='public/Centlet-source.zip';
if(fs.lstatSync(sourceZip,{throwIfNoEntry:false})?.isFile()){
  assets.set('/Centlet-source.zip',fs.readFileSync(sourceZip));
  assets.set('/index.html',Buffer.from(assets.get('/index.html').toString().replace('<!-- source-download -->',
    '<a href="/Centlet-source.zip" download>Source code</a>')));
}
const mime={'.webmanifest':'application/manifest+json','.png':'image/png','.webp':'image/webp','.txt':'text/plain','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.html':'text/html'};
const publicPaths=new Set(['signup','reset','login','verify','finish','factor-login']);
// Aggregate only fixed labels. Never log cookies, bodies, raw URLs or identities.
const counters=new Map();
function observe(action,res){
  action=logs.route(action);
  const began=performance.now();
  res.setHeader('X-Request-Id',logs.current().requestId);
  res.once('close',AsyncResource.bind(()=>{
    const status=res.writableFinished?res.statusCode:499;
    const key=action+'-'+status,duration=Math.ceil(performance.now()-began);
    logs.request(action,status,duration,res.logOutcome,res.logCode);
    const row=counters.get(key)||{action,status,count:0,over2s:0,maxMs:0,totalMs:0};
    row.count++;
    row.totalMs+=duration;
    if(duration>2000)row.over2s++;
    row.maxMs=Math.max(row.maxMs,duration);
    counters.set(key,row);
  }));
}
let windowStart=performance.now();
function summary(){
  const windowSeconds=Math.max(1,Math.round((performance.now()-windowStart)/1000));
  windowStart=performance.now();
  const requests=[];
  for(const {totalMs,...row} of counters.values()){
    row.avgMs=Math.round(totalMs/row.count);
    requests.push(row);
    logs.record('requests','info',{...row,windowSeconds});
  }
  if(requests.length)console.info(JSON.stringify({windowSeconds,requests}));
  counters.clear();
}
const summaryTimer=setInterval(summary,60000).unref();
function send(res,status,data){
  res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});
  res.end(JSON.stringify(data));
}
function acceptsGzip(req,res){
  res.setHeader('Vary','Accept-Encoding');
  return (req.headers['accept-encoding']||'').split(',').some(value=>{
    const match=/^\s*gzip\s*(?:;\s*q\s*=\s*([01](?:\.\d{0,3})?))?\s*$/i.exec(value);
    const quality=Number(match?.[1]??1);
    return match&&quality>0&&quality<=1;
  });
}
// A download link is a single-use lookup, bound to the same unlocked
// session. It cannot authorize access on its own.
const downloads=new Map();
const exportsInProgress=new Map();
setInterval(()=>{for(const [key,v] of exportsInProgress)if(v.expires<Date.now())exportsInProgress.delete(key);},15000).unref();
setInterval(()=>{for(const [key,v] of downloads)if(v.expires<Date.now())downloads.delete(key);},15000).unref();
const uploads=require('./upload-queue')();
async function api(req,res,site){
  const {nameOf,cookiePath}=site;
  const action=req.url.slice('/cloud-api/'.length);
  const receipts=action==='save'&&req.headers['content-type']==='application/octet-stream';
  const type=action==='copy-part'||receipts?'application/octet-stream':'application/json';
  const native=req.method==='GET'&&/^(?:zip|logs)\/[a-f0-9]{64}$/.test(action);
  const download=native&&downloads.get(action);
  observe(native?(action.startsWith('logs/')?'archive_download':download?.export?'export_download':'zip-download'):action,res);
  if(req.headers['sec-fetch-site']&&req.headers['sec-fetch-site']!=='same-origin')fail('Invalid request.',403);
  if(!native&&(req.method!=='POST'||req.headers.origin!==site.url.origin||req.headers['x-centlet']!=='1'||req.headers['content-type']!==type))fail('Invalid request.',403);
  if(action==='config')return send(res,200,{test:testMail,allowSignups});
  const cookies=[];
  const incoming=(req.headers.cookie||'').split(';').map(c=>c.trim());
  // Keep sessions, recovery and pending 2FA credentials isolated per automatic hostname.
  const cookieKey=site.automatic?value=>mac('site:'+site.url.origin+'|'+value):mac;
  const read=name=>cookieKey(incoming.find(c=>c.startsWith(nameOf(name)+'='))?.split('=')[1]||'');
  if(native){
    const item=downloads.get(action);
    if(!item||item.expires<Date.now()||item.sid!==read('session'))fail('Request a new download.',404);
    downloads.delete(action);
    if(item.export){
      logs.current().requestId=item.requestId;
      res.setHeader('X-Request-Id',item.requestId);
      const progress=exportsInProgress.get(action)?.progress;
      if(!progress)fail('Start a new export.',404);
      progress.status='preparing';
      try{
        const options=await transaction(q=>session(q,item,'export-data',item.export,account));
        return await require('./exports').download(res,item.account,options,progress);
      }catch(e){
        progress.status='failed';progress.error??='Start a new export from Settings.';
        progress.error+=' Reference '+item.requestId.slice(0,8);
        throw e;
      }finally{
        const item=exportsInProgress.get(action);
        if(item)item.expires=Date.now()+120000;
      }
    }
    if(item.ids){
      const owner=await transaction(q=>session(q,item,'log-download',{},diagnostics.authorize));
      return diagnostics.download(res,owner,item.ids);
    }
    const info=await transaction(q=>session(q,item,'copy-download',{id:item.id},account));
    return require('./copies').download(res,item.account,item.id,info,item.include);
  }
  const flow=req.headers['x-centlet-step'];
  const attempts=incoming.map(c=>c.split('=')[0]).filter(k=>k.startsWith(nameOf('otp-')))
    .map(k=>k.slice(nameOf('').length)).filter(k=>/^otp-[0-9a-f]{24}$/.test(k));
  const pendingName=action==='factor-login'&&/^[0-9a-f]{64}$/.test(flow)?'otp-'+flow.slice(0,24):'pending';
  const ctx={sid:read('session'),pending:read(pendingName),account:req.headers['x-account'],flow,cookieKey,
    cookie:(name,value,ttl)=>cookies.push(nameOf(name)+'='+value+'; Path='+cookiePath+'; Max-Age='+ttl+'; HttpOnly; Secure; SameSite=Strict')};
  // Keep a bounded set of in-progress sign-ins. A successful sign-in
  // replaces the browser session and ends every other pending sign-in.
  ctx.clearAttempts=keep=>{
    for(const name of attempts.slice(0,Math.max(0,attempts.length-keep)))ctx.cookie(name,'',0);
  };
  const isPublic=publicPaths.has(action);
  const importing=action==='import-preview'||action==='import-commit';
  const max=action==='copy-part'?1048576:action==='save'?80*1024*1024:importing?11*1024*1024:isPublic?4096:action==='log-download'?300000:65536;
  const size=Number(req.headers['content-length']);
  if(!Number.isInteger(size)||size<=0||size>max)fail('Request too large.',413);
  if(isPublic)await limit('auth-ip:'+(site===sites.remote||site.automatic?tunnelSource:source)(req),100,600);
  if(action==='copy-part')await limit('upload:'+ctx.sid,3000,60);
  if(action==='copy-progress')await limit('copy-progress:'+ctx.sid,150,60);
  if(action.startsWith('log-'))await limit('diagnostics:'+ctx.sid,60,60);
  if(action==='copy-download')await limit('download:'+ctx.sid,60,60);
  if(action==='export-data')await limit('export:'+ctx.sid,20,600);
  if(action==='import-template')await limit('template:'+ctx.sid,60,600);
  const processRequest=()=>processBody(req,res,action,isPublic,ctx,cookies,receipts);
  if(action!=='save'&&!importing)return processRequest();
  if(!ctx.account)fail('Session expired.',401);
  if((await heartbeat(ctx,'poll')).locked)fail('Centlet is locked.',423);
  logs.bind(ctx.account);
  await limit('save:'+ctx.sid,120,60);
  if(receipts)clearTimeout(req.bodyDeadline);
  // Wait before reading the body, with no checked-out database connection.
  // The real transaction rechecks the session, PIN and revision after upload.
  const cancel=new AbortController(),stop=()=>cancel.abort();
  if(res.destroyed)fail('Request cancelled.',408);
  res.once('close',stop);
  const start=performance.now();
  let release;
  try{
    release=await uploads.acquire(size,ctx.account,cancel.signal,receipts?150000:15000);
    const waitMs=Math.round(performance.now()-start);
    if(waitMs>=10)logs.record('upload_wait','info',{durationMs:waitMs,bytes:size,outcome:'ok'});
    if(res.destroyed)fail('Request cancelled.',408);
    return await processRequest();
  }finally{
    res.removeListener('close',stop);
    release?.();
  }
}
// The JSON manifest is the first line. Only the transport parser can supply
// Buffer instances to ledger.upload. Never accept client offsets or paths.
function receiptPacket(body){
  const split=body.indexOf(10);
  if(split<=0)fail();
  const b=JSON.parse(body.toString('utf8',0,split));
  if(!Array.isArray(b?.files)||!b.files.length||b.files.length>5&&!b.ledger)fail();
  let start=split+1;
  b.files=b.files.map(({key,size,thumbnail})=>{
    if(!Number.isSafeInteger(size)||size<=0||size>10485760||start+size>body.length)fail();
    const bytes=body.subarray(start,start+size);
    start+=size;
    return {key,bytes,thumbnail};
  });
  if(start!==body.length)fail();
  return b;
}
async function processBody(req,res,action,isPublic,ctx,cookies,receipts){
  let b;
  try{
    const start=performance.now();
    const body=Buffer.allocUnsafe(Number(req.headers['content-length']));
    let offset=0;
    for await(const chunk of req){
      if(offset+chunk.length>body.length)fail();
      offset+=chunk.copy(body,offset);
    }
    if(offset!==body.length)fail();
    if(action==='copy-part')b={id:req.headers['x-copy'],offset:Number(req.headers['x-offset']),data:body};
    else if(receipts){
      b=receiptPacket(body);
      logs.record('upload_received','info',{phase:'upload',durationMs:Math.ceil(performance.now()-start),bytes:body.length,count:b.files.length});
    }
    else b=JSON.parse(body.toString());
  }catch{fail();}
  if(!b||typeof b!=='object'||Array.isArray(b))fail();
  if(action==='poll'||action==='active')return send(res,200,await heartbeat(ctx,action));
  const controller=new AbortController();
  res.once('close',()=>controller.abort());
  if(res.destroyed)fail('Request cancelled.',408);
  if(action==='export-status'){
    await limit('export-status:'+ctx.sid,150,60);
    if((await heartbeat(ctx,'poll')).locked)fail('Unlock Centlet to check export progress.',423);
    const item=exportsInProgress.get(b.path);
    if(!item||item.sid!==ctx.sid||item.account!==ctx.account)fail('Export status unavailable.',404);
    if(item.progress.status==='waiting'&&!downloads.has(b.path))fail('Download expired. Start a new export.',410);
    return send(res,200,item.progress);
  }
  if(action.startsWith('log-')){
    const owner=await transaction(q=>session(q,ctx,action,b,diagnostics.authorize));
    const result=await diagnostics.action(owner,action,b);
    if(action!=='log-download')return send(res,200,result);
    if(downloads.size>=4096||[...downloads.values()].filter(d=>d.ids).length>=64)fail('Downloads busy. Try again shortly.',503);
    const path='logs/'+random();
    downloads.set(path,{sid:ctx.sid,account:owner.uid,ids:b.ids,expires:Date.now()+30000});
    return send(res,200,{path});
  }
  const data=action==='login'?await signIn(ctx,b,controller.signal):await withCapacity(action,()=>{
    if(res.destroyed)fail('Request cancelled.',408);
    return transaction(q=>isPublic?publicAuth(q,ctx,action,b):session(q,ctx,action,b,account));
  },controller.signal);
  if(action==='export-data'){
    if(downloads.size>=4096||exportsInProgress.size>=1024)fail('Downloads busy. Try again shortly.',503);
    const path='zip/'+random();
    const auth={sid:ctx.sid,account:ctx.account};
    downloads.set(path,{...auth,export:data,requestId:logs.current().requestId,expires:Date.now()+60000});
    exportsInProgress.set(path,{...auth,expires:Date.now()+3600000,progress:{status:'waiting',rows:0,files:0}});
    return send(res,200,{path});
  }
  if(action==='copy-download'){
    if(downloads.size>=4096)fail('Downloads busy. Try again shortly.',503);
    const path='zip/'+random();
    downloads.set(path,{sid:ctx.sid,account:ctx.account,id:b.id,include:b.include===true,expires:Date.now()+30000});
    return send(res,200,{path});
  }
  if(ctx.flowChanged)res.setHeader('X-Centlet-Step',ctx.flow);
  if(cookies.length)res.setHeader('Set-Cookie',cookies);
  if(action==='file'&&Buffer.isBuffer(data.bytes)){
    res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Length':data.bytes.length,
      'Content-Disposition':'attachment','X-Receipt-Type':data.mime});
    return res.end(data.bytes);
  }
  if(action==='unlock'&&(data.wrong||data.signedOut))res.logOutcome='denied';
  else if(action==='login'&&data.needsFactor)res.logOutcome='factor_required';
  else if(data?.signedIn)res.logOutcome=data.recovered?'recovered':'signed_in';
  else if(data?.signedOut)res.logOutcome='signed_out';
  // Compress only the read-only state snapshot. It never reflects request
  // parameters or contains sign-in tokens. Never cache a user's ledger.
  if(action==='state'&&data.ledger&&acceptsGzip(req,res)){
    const body=JSON.stringify(data);
    const encoded=body.length>=32768?await gzip(body,{level:1}):body;
    if(Buffer.isBuffer(encoded))res.setHeader('Content-Encoding','gzip');
    res.writeHead(200,{'Content-Type':'application/json; charset=utf-8'});
    return res.end(encoded);
  }
  send(res,200,data);
}
// Leave a grace interval beyond the advertised keep-alive window for a
// client already reusing a connection near its idle deadline.
const server=http.createServer({requestTimeout:300000,headersTimeout:12000,
  keepAliveTimeout:25000,keepAliveTimeoutBuffer:5000},async(req,res)=>{
  // Only authenticated, rate-limited binary saves get the longer body
  // deadline. A full 50 MiB cannot fit into 60 seconds on many uplinks.
  req.bodyDeadline=setTimeout(()=>{if(!req.complete)req.destroy();},60000).unref();
  req.once('close',()=>clearTimeout(req.bodyDeadline));
  res.setHeader('Cache-Control','private, no-store');
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Cross-Origin-Opener-Policy','same-origin');
  res.setHeader('Cross-Origin-Resource-Policy','same-origin');
  res.setHeader('X-Frame-Options','DENY');
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('Permissions-Policy','camera=(), microphone=(), geolocation=(), payment=()');
  const pathname=req.url.split('?',1)[0];
  res.setHeader('Content-Security-Policy',"default-src 'none'; manifest-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' blob: data:; worker-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; object-src 'none'");
  try{
    if(req.url==='/health'){await pool.query('SELECT 1 FROM users LIMIT 0');await require('./storage').guard();return send(res,200,{ok:true});}
    const {primary}=sites;
    if(primary.local&&req.headers.host==='127.0.0.1:'+primary.url.port&&req.method==='GET'&&pathname==='/'&&
       !req.headers['cf-ray']&&!req.headers['x-forwarded-proto']){
      res.writeHead(302,{Location:primary.url.origin+'/'});return res.end();
    }
    const site=sites.match(req.headers,req.socket.remoteAddress);
    if(!site&&primary.local&&pathname==='/'&&req.method==='GET'&&req.headers['cf-ray']&&sites.fromHost(req.socket.remoteAddress)){
      const message=req.headers['x-forwarded-proto']!=='https'?'Open this address over HTTPS.':
        !emailAvailable?'Centlet is reachable. The server owner must configure SMTP in .env and restart Centlet before public sign-in.':
        sites.auto?'Centlet is reachable. Preserve the public hostname in Cloudflare and leave HTTP Host Header empty.':
        'Centlet is reachable. Check the configured domain or local-only setting on the server.';
      res.writeHead(403,{'Content-Type':'text/plain; charset=utf-8'});
      return res.end(message);
    }
    if(!site)fail('Use the configured Centlet address.',403);
    if(!site.local)res.setHeader('Strict-Transport-Security','max-age=31536000');
    if(req.url.startsWith('/cloud-api/'))return await logs.trace(async()=>{
      try{return await api(req,res,site);}
      catch(error){
        if(!error.status)logs.record('unhandled_request','error',{error,outcome:'failed'});
        throw error;
      }
    });
    const file=pathname==='/'?'/index.html':pathname;
    if(req.method!=='GET'||!assets.has(file))fail('Not found',404);
    if(file==='/Centlet-source.zip'){
      res.writeHead(200,{'Content-Type':'application/zip','Content-Disposition':'attachment; filename="Centlet-source.zip"'});
      return res.end(assets.get(file));
    }
    // Keep the HTML that boots Centlet intact through proxies. Leave scripts,
    // styles, API responses and downloads eligible for transport compression.
    if(file.endsWith('.html'))res.setHeader('Cache-Control','private, no-store, no-transform');
    const type=mime[path.extname(file)];
    const zipped=compressed.has(file)&&acceptsGzip(req,res);
    if(zipped)res.setHeader('Content-Encoding','gzip');
    res.writeHead(200,{'Content-Type':type.startsWith('image/')?type:type+'; charset=utf-8'});
    res.end((zipped?compressed:assets).get(file));
  }catch(e){
    res.logCode=e.code;
    if(!e.status&&!res.hasHeader('X-Request-Id'))logs.record('unhandled_request','error',{error:e});
    if(res.headersSent)return res.destroy();
    if(!e.status)console.error('Request failed');
    if(e.code==='UPLOAD_BUSY')res.setHeader('Retry-After','5');
    if(!res.headersSent)send(res,e.status||500,{error:e.status?e.message:'Unable to complete this request. Please retry.',
      ...(e.code==='UPLOAD_BUSY'||e.code==='STORAGE_MISMATCH'?{code:e.code}:{})});
  }
});
server.on('error',error=>{
  logs.record('runtime_failure','fatal',{error});process.emit('SIGTERM');process.exitCode=1;
});
server.listen(Number(process.env.CENTLET_LISTEN_PORT||4175));
module.exports.close=async()=>{
  await new Promise(resolve=>server.close(resolve));
  clearInterval(summaryTimer);
  summary();
  await pool.end();
};
