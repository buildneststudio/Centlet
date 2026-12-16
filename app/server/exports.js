'use strict';
const {Readable}=require('node:stream');
const {pipeline}=require('node:stream/promises');
const yazl=require('yazl');
const {open,scope,transaction,fail}=require('./db');
const {money}=require('../public/js/currencies');
const {line,titles}=require('../public/js/transfer-data');
const {workbook,mime}=require('./workbook');
const logs=require('./logs');
const objects=require('./attachments');
const storage=require('./storage');

const active=new Set();
async function authorize(uid,p,b){
  if(typeof b.include!=='boolean'||typeof b.year!=='string'||b.year!==''&&!/^[1-9]\d{3}$/.test(b.year))
    fail('Choose all years or enter a four-digit year.');
  if(b.rev!==p.rev)fail('Your records changed. Reload and try again.',409);
  const format=b.format??'csv';
  if(!['csv','xlsx'].includes(format))fail('Choose Excel or CSV.');
  if(b.include)await storage.guard('uploads');
  return {year:b.year,include:b.include,rev:p.rev,format};
}

async function* records(q,uid,kind){
  await q('DECLARE export_rows NO SCROLL CURSOR FOR SELECT id,body FROM records WHERE user_id=$1 AND kind=$2 ORDER BY position',[uid,kind]);
  while(true){
    const batch=await q('FETCH 256 FROM export_rows');
    if(!batch.length)break;
    for(const r of batch)yield open(uid+':'+kind+':'+r.id,r.body);
  }
  await q('CLOSE export_rows');
}
const extensions={'image/jpeg':'jpg','image/png':'png','image/webp':'webp','image/heic':'heic','image/heif':'heif','application/pdf':'pdf'};
function attachmentPath(f,date,kind){
  const stem=Array.from(f.name.replace(/\.[^.]*$/,'').normalize().replace(/[^\p{L}\p{N} _-]+/gu,'-').trim()).slice(0,40).join('')||'receipt';
  const folder=/^\d{4}-\d{2}-\d{2}$/.test(date)?date.slice(0,7).replace('-','/'):'Undated';
  return 'Attachments/'+folder+'/'+kind+'/'+stem+'-'+f.key+'.'+extensions[f.type];
}

// A lazy stream per sheet keeps cursor lifetimes disjoint. Only the category
// lookup and attachment index are retained. Binary data is read one file at a time.
async function stream(q,uid,options,output,progress){
  const {year,include,rev,format}=options;
  const excel=format==='xlsx',direct=excel&&!include;
  const name='Centlet-export-'+(year||'all-years');
  await q('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
  await q("SET LOCAL idle_in_transaction_session_timeout='2min'");
  await scope(q,uid);
  const [prefs]=await q('SELECT settings,rev FROM preferences WHERE user_id=$1',[uid]);
  if(prefs?.rev!==rev)fail('Your records changed. Start a new export.',409);
  const {currency}=prefs.settings,unit=money(currency);
  const formatted=n=>n?unit.input(n):'';
  const categories=new Map(),plans=new Set(),attachments=new Map();
  const selected=date=>!year||date?.startsWith(year+'-');
  const category=r=>categories.get(r.categoryId)||r.categoryId||'';
  const sources=[],zip=direct?null:new yazl.ZipFile();
  const abort=e=>zip.outputStream.destroy(e);
  zip?.on('error',abort);
  let current;
  function remember(kind,r,date,parent=''){
    if(!include)return;
    for(const f of r.attachments||[]){
      if(attachments.size>=500000)fail('Too many files. Export one year at a time.');
      attachments.set(f.key,{kind,id:r.id,parent,name:f.name,type:f.type,path:attachmentPath(f,date,kind)});
    }
  }
  function sheet(kind,generate){
    if(excel){
      sources.push({kind,generate:async function*(){
        for await(const values of generate()){
          progress.rows++;
          yield values;
        }
      }});
      return;
    }
    zip.addReadStreamLazy(kind+'.csv',{},cb=>{
      if(zip.outputStream.destroyed)return;
      async function* chunks(){
        yield Buffer.from(titles(kind));
        let chunk='';
        for await(const values of generate()){
          progress.rows++;
          chunk+=line(values);
          if(chunk.length>=65536){yield Buffer.from(chunk);chunk='';}
        }
        if(chunk)yield Buffer.from(chunk);
      }
      current=Readable.from(chunks(),{objectMode:false});
      current.on('error',abort);cb(null,current);
    });
  }
  const summary='Centlet · '+(year||'All years')+' · '+currency+'\r\n'+
    'Private, unencrypted export. Keep it safe. Use Backup & restore for a complete account restore.\r\n'+
    'Debt payments and lending are separate from transactions to avoid double counting.\r\n'+
    'For import, use active category names and keep IDs intact. Import up to 10,000 rows and 5 MB at a time.\r\n'+
    'Purchase IDs link warranties to transactions or debts. Import subscriptions before linked transactions.\r\n'+
    (year?'Dates filter transactions, payments, budget rules and warranty purchases. Plans and debts are included when due, started or paid in this year. Categories are included for reference.\r\n':'')+
    (include?'See '+(excel?'the Attachments sheet':'attachments.csv')+' for original file names and their owners.':'Attachments were excluded.');
  zip?.addBuffer(Buffer.from(summary),'Read me.txt');
  sheet('categories',async function*(){
    for await(const r of records(q,uid,'categories')){
      categories.set(r.id,r.name);yield [r.id,r.name,r.color,r.icon];
    }
  });
  sheet('transactions',async function*(){
    for await(const r of records(q,uid,'transactions')){
      if(!selected(r.date))continue;
      if(r.subscriptionId)plans.add(r.subscriptionId);
      remember('transactions',r,r.date);
      yield [r.date,r.type,formatted(r.amount),r.title??r.description?.split('\n')[0]?.slice(0,120),category(r),
        r.subscriptionId?r.note:r.description,r.id,currency,r.subscriptionId,r.occurrence];
    }
  });
  sheet('subscriptions',async function*(){
    for await(const r of records(q,uid,'subscriptions')){
      if(!selected(r.nextDue)&&!plans.has(r.id))continue;
      remember('subscriptions',r,r.nextDue);
      yield [r.name,formatted(r.amount),r.frequency,r.nextDue,category(r),r.paused,r.automatic,r.note,r.id,currency];
    }
  });
  sheet('debts',async function*(){
    for await(const r of records(q,uid,'debts')){
      if(!selected(r.startDate)&&!selected(r.nextDue)&&!r.payments.some(p=>selected(p.date)))continue;
      remember('debts',r,r.startDate);
      yield [r.name,r.direction,formatted(r.original),r.startDate,category(r),formatted(r.installment),r.frequency,r.nextDue,r.recordLending,r.note,r.id,currency];
    }
  });
  sheet('payments',async function*(){
    for await(const d of records(q,uid,'debts')){
      for(const r of d.payments){
        if(!selected(r.date))continue;
        remember('payments',r,r.date,d.id);
        yield [d.id,r.date,formatted(r.amount),r.note,r.id,currency,true];
      }
    }
  });
  sheet('warranties',async function*(){
    for(const k of ['transactions','debts']){
      for await(const r of records(q,uid,k)){
        const w=r.warranty;
        if(!w||!selected(r.startDate||r.date))continue;
        yield [k==='transactions'?'transaction':'debt',r.id,w.name,w.expiry,w.seller,w.lead,
          w.claim?.status,w.claim?.filed,w.claim?.reference,w.claim?.note];
      }
    }
  });
  sheet('budgets',async function*(){
    for await(const r of records(q,uid,'budgets')){
      if(selected(r.month))yield [r.id,r.month,r.scope,category(r),formatted(r.amount)||'0',currency];
    }
  });
  if(include){
    sheet('attachments',async function*(){
      progress.total=attachments.size;
      const keys=attachments.keys();
      let batch=new Map();
      for(const [id,f] of attachments){
        yield [f.kind,f.id,f.parent,id,f.name,f.path];
        zip.addReadStreamLazy(f.path,{compress:false},cb=>{
          if(zip.outputStream.destroyed)return;
          (async()=>{
            // yazl opens one member at a time, in insertion order. Fetch
            // the next block of keys together without buffering file bytes.
            if(!batch.size){
              const ids=[];
              while(ids.length<128){
                const next=keys.next();
                if(next.done)break;
                ids.push(next.value);
              }
              const rows=await q('SELECT id,locator,wrapped_key,mime FROM files WHERE user_id=$1 AND id=ANY($2::uuid[])',[uid,ids]);
              if(rows.length!==ids.length)fail('An attachment is unavailable.');
              batch=new Map(rows.map(r=>[r.id,r]));
            }
            const row=batch.get(id);
            batch.delete(id);
            if(!row||row.mime!==f.type)fail('An attachment is unavailable.');
            const raw=await objects.load(uid,row);
            if(!require('./receipt-format')(raw,row.mime))fail('A receipt could not be verified.');
            progress.files++;
            return Readable.from([raw]);
          })().then(s=>cb(null,s),cb);
        });
      }
      zip.end({forceZip64Format:true});
    });
  }
  if(excel){
    current=workbook(sources,currency);
    if(include){
      current.on('error',abort);
      zip.addReadStream(current,name+'.xlsx',{compress:false});
    }
  }
  if(!include)zip?.end({forceZip64Format:true});
  output.writeHead(200,{'Content-Type':direct?mime:'application/zip',
    'Content-Disposition':'attachment; filename="'+name+(include?'-with-files':'')+(direct?'.xlsx':'.zip')+'"'});
  try{await pipeline(direct?current:zip.outputStream,output);}
  finally{current?.destroy();}
}
async function download(res,uid,options,progress){
  const start=Date.now();
  const stats=()=>({format:options.format,phase:'download',records:progress.rows,files:progress.files,durationMs:Date.now()-start});
  try{
    if(active.has(uid)||active.size>=2)fail('Another export is running. Try again shortly.',429);
    active.add(uid);
    try{
      await transaction(q=>stream(q,uid,options,res,progress));
      progress.status='done';
      logs.record('export_result','info',{...stats(),outcome:'ok'});
    }finally{active.delete(uid);}
  }catch(e){
    const cancelled=e.code==='ERR_STREAM_PREMATURE_CLOSE';
    logs.record('export_result',cancelled||e.status?'warn':'error',{...stats(),outcome:cancelled?'cancelled':'failed',error:e});
    progress.status='failed';
    progress.error=e.status?e.message:'Download interrupted. Retry the export or choose a single year.';
    throw e;
  }
}
module.exports={authorize,download};
