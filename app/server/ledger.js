'use strict';
const {fail,seal,open,mac,testMail,emailAvailable,serverTelegram,limit}=require('./db');
const logs=require('./logs');
const audit=require('./audit');
const objects=require('./attachments');
const {configurePin}=require('./auth');
const {codes:currencies,conversion}=require('../public/js/currencies');
const kinds=['categories','transactions','subscriptions','debts','budgets'];
const validId=v=>typeof v==='string' && /^[a-zA-Z0-9:_-]{1,128}$/.test(v) && !['__proto__','constructor','prototype'].includes(v);
const uuid=v=>typeof v==='string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(v);
const date=v=>typeof v==='string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(Date.parse(v)) && new Date(v).toISOString().startsWith(v);
const amount=v=>Number.isSafeInteger(v)&&v>0&&v<=100000000000;
const str=(v,n=300)=>typeof v==='string'&&v.length<=n;
// Free text is data. Keep punctuation and multilingual text intact, allow
// line breaks in notes, and reject invisible controls and malformed Unicode.
const text=(v,n,multiline=false)=>str(v,n)&&v.isWellFormed()&&
  !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/.test(v)&&
  (multiline||!/[\t\r\n\u2028\u2029]/.test(v));
const optionalId=v=>v==null||v===''||validId(v);
const check=ok=>{if(!ok)fail('Check the record format, dates and attachments.');};
function preferences(s){
  check(s&&currencies.includes(s.currency)&&['light','dark','system'].includes(s.theme)&&typeof s.incomeEnabled==='boolean');
  check(s.budgetEnabled===undefined||typeof s.budgetEnabled==='boolean');
  return {currency:s.currency,theme:s.theme,incomeEnabled:s.incomeEnabled,budgetEnabled:!!s.budgetEnabled,version:1,demo:false};
}
const types=['image/jpeg','image/png','image/webp','image/heic','image/heif','application/pdf'];
function validate(s,files=new Map(),batch=false,budgetKeys=new Set()){
  if(s.budgets===undefined)s.budgets=[]; // Accounts and backups predating budgets.
  check(kinds.every(k=>Array.isArray(s[k])&&s[k].length<=500000)&&(batch||s.categories.length>0));
  function attachments(record){
    if(record.note!=null)check(text(record.note,10000,true));
    const refs=record.attachments??[];
    check(Array.isArray(refs)&&refs.length<=5);
    for(const f of refs){
      check(uuid(f?.key)&&text(f.name,512)&&f.name.trim()&&types.includes(f.type)&&!f.data&&!f.blob&&!files.has(f.key));
      files.set(f.key,f.type);
    }
  }
  for(const k of kinds){
    const ids=new Set();
    for(const r of s[k]){
      check(validId(r?.id)&&!ids.has(r.id));
      ids.add(r.id);
      if(k==='budgets'){
        check((r.categoryId===''||validId(r.categoryId))&&['once','monthly'].includes(r.scope)
          &&typeof r.month==='string'&&/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(r.month)
          &&(r.amount===0||amount(r.amount))&&Object.keys(r).length===5);
        const key=r.month+':'+r.scope+':'+r.categoryId;
        check(!budgetKeys.has(key));
        budgetKeys.add(key);
        continue;
      }
      if(k!=='transactions')check(text(r.name,300)&&r.name.trim());
      if(k==='categories'){check(str(r.color,7)&&/^#[0-9a-f]{6}$/i.test(r.color)&&validId(r.icon));continue;}
      attachments(r);
      if(k==='transactions'){
        check(['income','expense'].includes(r.type)&&date(r.date)&&amount(r.amount)&&text(r.description??'',10000,true));
        check(optionalId(r.subscriptionId)&&optionalId(r.occurrence));
        check((r.automatic===undefined||typeof r.automatic==='boolean')&&(r.confirmed===undefined||typeof r.confirmed==='boolean'));
      }
      if(k==='subscriptions'||k==='transactions')check(optionalId(r.categoryId));
      if(k==='transactions')continue;
      check(['weekly','monthly','quarterly','yearly','once'].includes(r.frequency)&&(r.nextDue==null||r.nextDue===''||date(r.nextDue)));
      if(k==='subscriptions'){
        check(amount(r.amount)&&typeof r.paused==='boolean'&&typeof r.automatic==='boolean'&&(r.nextDue||r.frequency==='once'));
        if(r.anchorDay)check(Number.isInteger(r.anchorDay)&&r.anchorDay>=1&&r.anchorDay<=31);
      }else{
        check(amount(r.original)&&(r.installment===0||amount(r.installment))&&['owe','owed'].includes(r.direction)&&Array.isArray(r.payments)&&!r.archivedPaid);
        if(r.startDate!==undefined) check(date(r.startDate));
        if(r.schedule)check(date(r.schedule.date)&&Number.isSafeInteger(r.schedule.paid));
        let paid=0;
        for(const p of r.payments){
          check(validId(p?.id)&&amount(p.amount)&&date(p.date)&&(!r.startDate||p.date>=r.startDate));attachments(p);paid+=p.amount;
        }
        check(paid<=r.original);
      }
    }
  }
  return files;
}
// One marker per record, outside its financial body. A different due date
// starts unread. Only the authenticated state response includes read status.
const readMarker=(tag,day)=>mac('reminder:'+tag+':'+day);
async function readRecords(q,id,settings,filter=kinds,read){
  const s={...settings};
  for(const k of filter)s[k]=[];
  for(const r of await q('SELECT kind,id,body,reminder_read FROM records WHERE user_id=$1 AND kind=ANY($2) ORDER BY position',[id,filter])){
    const tag=id+':'+r.kind+':'+r.id,record=open(tag,r.body);
    s[r.kind].push(record);
    if(read&&r.reminder_read&&record.nextDue&&r.reminder_read===readMarker(tag,record.nextDue))
      read.push({kind:r.kind,id:r.id,date:record.nextDue});
  }
  return s;
}
async function save(q,id,b){
  const s=b.ledger,settings=preferences(s),refs=validate(s);
  const [updated]=await q('UPDATE preferences SET settings=$2,rev=rev+1 WHERE user_id=$1 AND rev=$3 RETURNING rev',[id,settings,b.rev]);
  if(!updated)fail('A newer version is available. Reload before editing.',409);
  check(Array.isArray(b.files));
  for(const file of b.files){
    check(uuid(file?.key)&&refs.has(file.key)&&str(file.bytes,13981016));
    const raw=Buffer.from(file.bytes,'base64');
    check(raw.length>0&&raw.length<=10485760&&raw.toString('base64')===file.bytes);
    const stored=await objects.store(id,file.key,raw,q).catch(error=>{
      logs.record('attachment_upload','error',{error,outcome:'failed'});throw error;
    });
    await q('INSERT INTO files(user_id,id,mime,locator,wrapped_key) VALUES($1,$2,$3,$4,$5)',[id,file.key,refs.get(file.key),stored.locator,stored.wrapped_key]);
  }
  if(b.files.length)logs.after(q,'attachment_upload',{count:b.files.length});
  const removed=await q('DELETE FROM files WHERE user_id=$1 AND NOT(id=ANY($2::uuid[])) RETURNING 1',[id,[...refs.keys()]]);
  if(removed.length)logs.after(q,'attachment_delete',{count:removed.length});
  const actual=await q('SELECT id,mime FROM files WHERE user_id=$1',[id]);
  check(actual.length===refs.size&&actual.every(r=>refs.get(r.id)===r.mime));
  const existing=await q('SELECT id,kind,position,fingerprint FROM records WHERE user_id=$1',[id]);
  const old=new Map(existing.map(r=>[r.kind+':'+r.id,r])),changed=[],automatic=[];
  let renewals=0,recurring=0,loans=0;
  for(const k of kinds){
    s[k].forEach((record,position)=>{
      const key=k+':'+record.id,prev=old.get(key),fingerprint=mac(id+':'+JSON.stringify(record));
      old.delete(key);
      if(prev?.fingerprint!==fingerprint){
        if(k==='debts')loans++;
        if(k==='transactions'&&record.subscriptionId&&!prev){
          renewals++;
          if(record.automatic&&record.occurrence)recurring++;
        }
      }
      if(prev?.fingerprint!==fingerprint||prev.position!==position){
        const scheduled=k==='transactions'&&!prev&&record.subscriptionId&&record.automatic&&record.occurrence;
        (scheduled?automatic:changed).push({kind:k,id:record.id,position,fingerprint,body:seal(id+':'+key,record),audit_state:audit.snapshot(id,k,record)});
      }
    });
  }
  if(renewals)logs.after(q,'subscription_renewal',{count:renewals});
  if(recurring)logs.after(q,'recurring_processing',{count:recurring});
  if(loans)logs.after(q,'installment_processing',{count:loans});
  logs.after(q,'ledger_saved');
  if(old.size)await q(`DELETE FROM records WHERE user_id=$1 AND (kind||':'||id)=ANY($2)`,[id,[...old.keys()]]);
  // Keep each statement bounded, but commit all batches and their triggers together.
  for(const rows of [changed,automatic]){
    if(!rows.length)continue;
    if(rows===automatic)await audit.source(q,'recurring');
    for(let i=0;i<rows.length;i+=512){
      await q(`INSERT INTO records(user_id,kind,id,position,body,fingerprint,audit_state)
        SELECT $1,r.* FROM jsonb_to_recordset($2)
        AS r(kind text,id text,position int,body text,fingerprint text,audit_state text)
        ON CONFLICT(user_id,kind,id) DO UPDATE SET position=excluded.position,body=excluded.body,
          fingerprint=excluded.fingerprint,audit_state=excluded.audit_state`,[id,JSON.stringify(rows.slice(i,i+512))]);
    }
  }
  return {rev:updated.rev};
}

// The session handler already holds the user row lock and sets the RLS
// account. Read bounded batches in the same transaction as the revision
// change. A failed conversion rolls back every batch, including the settings.
async function changeCurrency(q,id,p,b){
  if(b.rev!==p.rev||b.from!==p.settings.currency)fail('Your records changed. Reload before switching currency.',409);
  check(currencies.includes(b.to)&&b.from!==b.to&&['keep','convert'].includes(b.mode));
  await limit('currency:'+id,10,300);
  try{
    const change=conversion(b.from,b.to,b.mode==='keep'?'1':b.rate);
    if(!change.unchanged){
      await q(`DECLARE amounts NO SCROLL CURSOR FOR SELECT kind,id,body FROM records
        WHERE user_id=$1 AND kind IN ('transactions','subscriptions','debts','budgets')`,[id]);
      while(true){
        const batch=await q('FETCH FORWARD 256 FROM amounts');
        if(!batch.length)break;
        const updates=batch.map(({kind,id:key,body})=>{
          const tag=id+':'+kind+':'+key,record=open(tag,body);
          change.record(kind,record);
          return {kind,id:key,body:seal(tag,record),audit_state:audit.snapshot(id,kind,record),fingerprint:mac(id+':'+JSON.stringify(record))};
        });
        const written=await q(`UPDATE records r SET body=x.body,fingerprint=x.fingerprint,audit_state=x.audit_state
          FROM jsonb_to_recordset($2) AS x(kind text,id text,body text,fingerprint text,audit_state text)
          WHERE r.user_id=$1 AND r.kind=x.kind AND r.id=x.id RETURNING 1`,[id,JSON.stringify(updates)]);
        if(written.length!==batch.length)fail('Currency update interrupted. Reload and retry.',409);
      }
      await q('CLOSE amounts');
    }
  }catch(error){
    if(error instanceof RangeError)fail(error.message);
    throw error;
  }
  const [updated]=await q(`UPDATE preferences SET settings=$2,rev=rev+1
    WHERE user_id=$1 AND rev=$3 RETURNING rev`,[id,{...p.settings,currency:b.to},b.rev]);
  if(!updated)fail('Reload before switching currency.',409);
  return updated;
}

function reminders(b){
  if(!b||typeof b!=='object'||(b.telegram!==undefined&&typeof b.telegram!=='boolean'))fail('Check your reminder settings.');
  const {zone,lead,email,browser}=b;
  check(str(zone,80)&&[0,1,3,7].includes(lead)&&typeof email==='boolean'&&typeof browser==='boolean');
  try{new Intl.DateTimeFormat('en',{timeZone:zone});}catch{fail('Select a valid time zone.');}
  return {zone,lead,email,browser,telegram:b.telegram!==false};
}
function telegramCredentials(id,details){
  const {token,chat}=details;
  if(!str(token,160)||!/^\d{5,15}:[A-Za-z0-9_-]{30,120}$/.test(token)||!str(chat,18)||!/^\d{1,18}$/.test(chat))
    fail('Check your Telegram bot token and private chat ID.');
  return seal('telegram:'+id,{token,chat});
}
async function account(q,ctx,u,s,action,b){
  const id=u.id;
  const [p]=await q('SELECT * FROM preferences WHERE user_id=$1',[id]);
  if(action==='state'){
    const readReminders=[];
    const ledger=u.ready?await readRecords(q,id,p.settings,kinds,readReminders):null;
    return {id,email:u.email,name:u.username,twoFactor:!!u.factor,test:testMail,emailAvailable,
      minutes:s.pin?s.minutes:0,ready:u.ready,messages:p.messages,telegram:!!p.telegram,serverTelegram:!!serverTelegram(u.email),rev:p.rev,
      ledger,readReminders};
  }
  if(['save','currency','copy-restore','setup','messages','telegram','copy-plan'].includes(action))
    await audit.source(q,action==='save'?'manual':action);
  if(action==='setup'){
    if(u.ready)fail('Setup is already complete. Reload Centlet to continue.',409);
    const prefs=reminders(b.messages);
    check(b.ledger?.transactions?.length===0&&b.ledger?.subscriptions?.length===0&&b.ledger?.debts?.length===0);
    // Keep first-run credentials in the same transaction as the PIN and ledger.
    // Older clients may have connected their bot in a separate request.
    if(b.telegram!==undefined&&(!prefs.telegram||!b.telegram))fail('Check your Telegram settings.');
    const connected=b.telegram?telegramCredentials(id,b.telegram):p.telegram;
    await configurePin(q,ctx,b);
    await q('UPDATE users SET ready=true WHERE id=$1',[id]);
    await q('UPDATE preferences SET messages=$2,telegram=$3 WHERE user_id=$1',[id,prefs,connected]);
    return save(q,id,{ledger:b.ledger,files:[],rev:0});
  }
  if(action==='telegram'){
    const connected=b.remove?null:telegramCredentials(id,b);
    await q(`UPDATE preferences SET telegram=$2,tg_day=NULL,messages=CASE
      WHEN $2::text IS NULL THEN messages||'{"telegram":false}'::jsonb
      WHEN telegram IS NULL THEN messages||'{"telegram":true}'::jsonb ELSE messages END WHERE user_id=$1`,[id,connected]);
    return {};
  }
  if(!u.ready)fail('Finish setting up your account.');
  if(action==='reminder-read'){
    const {kind,id:key,date:day,read}=b;
    check(['subscriptions','debts'].includes(kind)&&validId(key)&&date(day)&&typeof read==='boolean');
    const tag=id+':'+kind+':'+key;
    const [row]=await q('SELECT body FROM records WHERE user_id=$1 AND kind=$2 AND id=$3 FOR UPDATE',[id,kind,key]);
    if(!row||open(tag,row.body).nextDue!==day)fail('This reminder changed. Reload Centlet to see the latest due date.',409);
    await q('UPDATE records SET reminder_read=$4 WHERE user_id=$1 AND kind=$2 AND id=$3',
      [id,kind,key,read?readMarker(tag,day):null]);
    return {read};
  }
  if(action==='messages'){
    const prefs=reminders(b);
    await q('UPDATE preferences SET messages=$2 WHERE user_id=$1',[id,prefs]);
    if(prefs.zone!==p.messages.zone&&p.copy_plan?.enabled)await require('./copies').schedule(q,id,{...p,messages:prefs});
    return {};
  }
  if(action.startsWith('copy-'))return require('./copies').action(q,ctx,id,p,action,b);
  if(action==='currency')return changeCurrency(q,id,p,b);
  if(action==='save'){
    // Allow clients opened before this release to save until an account
    // actually uses budgets. Never let an incomplete ledger erase rules.
    if(b.ledger?.budgets===undefined&&(p.settings.budgetEnabled||
       (await q("SELECT 1 FROM records WHERE user_id=$1 AND kind='budgets' LIMIT 1",[id])).length))
      fail('Reload Centlet before editing your budgets.',409);
    return save(q,id,b);
  }
  // Session and account ownership are checked before this handler. Pin
  // receipt downloads to the same revision as the exported ledger.
  if(action==='backup')return {rev:p.rev,ledger:await readRecords(q,id,p.settings)};
  if(action==='file'){
    if(b.rev!==undefined&&b.rev!==p.rev)fail('The account changed during export. Try again.',409);
    check(uuid(b.key));
    const [f]=await q('SELECT id,mime,locator,wrapped_key FROM files WHERE user_id=$1 AND id=$2',[id,b.key]);
    if(!f)fail('Attachment unavailable.',404);
    return {mime:f.mime,bytes:(await objects.load(id,f)).toString('base64')};
  }
  fail('Unknown action',404);
}
module.exports={account,readRecords,kinds,validate,preferences,reminders};
