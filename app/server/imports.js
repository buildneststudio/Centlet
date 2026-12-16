'use strict';
const {fail,mac,limit}=require('./db');
const {parse}=require('./csv');
const {example,fields}=require('../public/js/transfer-data');
const logs=require('./logs');
const {readRecords,validate,kinds,save}=require('./ledger');
const {money}=require('../public/js/currencies');
const {valid,debtPurchase}=require('../public/js/warranty-data');
const {updateSchedule}=require('../public/js/store');
const dates=s=>/^[1-9]\d{3}-\d\d-\d\d$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().startsWith(s);
const idOK=s=>/^[a-zA-Z0-9:_-]{1,128}$/.test(s)&&!['__proto__','constructor','prototype'].includes(s);
const nameKey=s=>s.trim().normalize().toLowerCase();
const frequencies=['monthly','weekly','quarterly','yearly'];
async function action(q,uid,p,b,commit){
  await limit('csv:'+uid,30,300);
  const {kind,csv,rev,xlsx}=b;
  if(typeof kind!=='string'||!Object.hasOwn(fields,kind)||(csv===undefined)===(xlsx===undefined))fail('Choose one Excel or CSV file.');
  const start=Date.now();
  const format=xlsx===undefined?'csv':'xlsx';
  if(rev!==p.rev)fail('Your account changed. Reload and preview the file again.',409);
  let rows;
  try{rows=format==='xlsx'?await require('./xlsx-reader').read(kind,xlsx):parse(kind,csv);}catch(e){fail(e.message);}
  const proof=mac(JSON.stringify(['import-v2',uid,rev,kind,format,csv??xlsx]));
  if(commit&&b.proof!==proof)fail('Preview the same file before importing.',409);
  const s=await readRecords(q,uid,p.settings),currency=s.currency,unit=money(currency);
  const ids=Object.fromEntries(kinds.map(k=>[k,new Map(s[k].map(r=>[r.id,r]))]));
  const cats=new Map();
  for(const c of s.categories){
    const key=nameKey(c.name);
    cats.set(key,cats.has(key)?null:c.id);
  }
  const totals={added:0,skipped:0,examples:0,automatic:0,reminders:0,sample:[],currency};
  const demo=example(kind,currency);
  const matchesDemo=r=>Object.entries(r).every(([k,v],i)=>{
    if(v===demo[i])return true;
    if(['paused','automatic','historical','record_lending'].includes(k))return v.toLowerCase()===demo[i];
    return ['amount','installment','original'].includes(k)&&v!==''&&unit.parse(v)===unit.parse(demo[i]);
  });
  const seen=new Set(),repeat=new Map(),payments=new Map();
  let n=1;
  const error=message=>fail('Row '+n+' · '+message);
  function amount(raw){
    const value=unit.parse(raw);
    if(!(value>0&&value<=100000000000))error('Use a positive '+currency+' amount without thousands separators.');
    return value;
  }
  function flag(raw,field){
    const s=raw.trim().toLowerCase();
    if(!['','true','false'].includes(s))error('Enter true or false in '+field+'.');
    return s==='true';
  }
  function day(value,field){
    if(!dates(value))error('Enter '+field+' as YYYY-MM-DD.');
    return value;
  }
  function category(raw){
    if(!raw.trim())return '';
    const found=cats.get(nameKey(raw))||ids.categories.get(raw)?.id;
    if(!found)error('Use an existing category name or its category ID.');
    return found;
  }
  function add(label,detail){
    totals.added++;
    if(totals.sample.length<3)totals.sample.push([label,detail]);
  }
  function rowId(r){
    if(r.id){
      if(!idOK(r.id))error('Check the ID or leave it empty.');
      return r.id;
    }
    // Repeating a file after a lost response must not book the entries twice.
    const fingerprint=mac(JSON.stringify([uid,kind,r])),ordinal=repeat.get(fingerprint)||0;
    repeat.set(fingerprint,ordinal+1);
    return 'csv-'+fingerprint+'-'+ordinal;
  }
  const base=Object.fromEntries(kinds.map(k=>[k,[]]));
  for(const r of rows){
    n=r.rowNumber||n+1;
    for(const key of Object.keys(r))if(!['notes','claim_notes'].includes(key))r[key]=r[key].trim();
    if(matchesDemo(r)){totals.skipped++;totals.examples++;continue;}
    if(r.currency&&r.currency.toUpperCase()!==currency)error('Currency must match '+currency+'. No conversion is performed.');
    const id=kind==='warranties'?r.purchase_type+'/'+r.purchase_id:rowId(r);
    const key=kind==='payments'?r.debt_id+'/'+id:id;
    if(seen.has(key))error('This ID appears more than once in the file.');
    seen.add(key);
    if(ids[kind]?.has(id)){totals.skipped++;continue;}
    if(kind==='warranties'){
      const debt=r.purchase_type==='debt';
      if(!debt&&r.purchase_type!=='transaction')error('Choose transaction or debt as the purchase type.');
      const owner=(debt?ids.debts:ids.transactions).get(r.purchase_id);
      if(!owner||(debt?owner.direction!=='owe':owner.type!=='expense'||owner.subscriptionId))
        error('Enter the ID of an existing purchase or a debt you owe.');
      if(owner.warranty){totals.skipped++;continue;}
      if(!['','0','7','30'].includes(r.reminder_days))error('Reminder days must be 0, 7 or 30.');
      const w={name:r.item,seller:r.seller,expiry:day(r.expiry,'expiry'),months:0,lead:Number(r.reminder_days)};
      if(r.claim_status||r.claim_date||r.claim_reference||r.claim_notes)
        w.claim={status:r.claim_status,filed:day(r.claim_date,'claim date'),reference:r.claim_reference,note:r.claim_notes};
      owner.warranty=w;
      if(!valid(debt?debtPurchase(owner):owner))error('Check the item, purchase date, expiry, reminder and claim details.');
      if(w.lead)totals.reminders++;
      add(w.name,w.expiry);continue;
    }
    if(kind==='payments'){
      const debt=ids.debts.get(r.debt_id);
      if(!debt)error('Use an existing debt ID.');
      let balance=payments.get(debt.id);
      if(!balance){
        balance={ids:new Set(debt.payments.map(p=>p.id)),paid:debt.payments.reduce((a,p)=>a+p.amount,0)};
        payments.set(debt.id,balance);
      }
      if(balance.ids.has(id)){totals.skipped++;continue;}
      const historical=flag(r.historical,'historical');
      if(!balance.changed){
        balance.historical=historical;
        updateSchedule(debt);
      }else if(balance.historical!==historical)error('Import historical and new payments separately.');
      const payment={id,amount:amount(r.amount),date:day(r.date,'date'),note:r.notes,attachments:[]};
      if(payment.date<debt.startDate||(balance.paid+=payment.amount)>debt.original)error('Check the start date and remaining balance.');
      debt.payments.push(payment);balance.changed=true;
      add(debt.name,unit.format(payment.amount));continue;
    }
    const categoryId=category(r.category);
    let record={id,categoryId,attachments:[]};
    if(kind==='transactions'){
      if(!['income','expense'].includes(r.type))error('Type must be expense or income.');
      Object.assign(record,{date:day(r.date,'date'),type:r.type,amount:amount(r.amount),title:r.title,description:r.notes});
      if(r.subscription_id){
        const subscription=ids.subscriptions.get(r.subscription_id);
        if(!subscription||r.type!=='expense')error('Use an existing subscription ID for an expense.');
        Object.assign(record,{subscriptionId:subscription.id,description:r.title||subscription.name,note:r.notes});
        if(r.occurrence)record.occurrence=r.occurrence;
      }else if(r.occurrence)error('An occurrence needs its subscription ID.');
    }else{
      if(!r.name)error('Enter a name.');
      Object.assign(record,{name:r.name,frequency:r.frequency||'monthly',nextDue:r.next_due?day(r.next_due,'next due'):'',note:r.notes});
      if(kind==='subscriptions'){
        if(![...frequencies,'once','lifetime'].includes(record.frequency)||(!record.nextDue&&frequencies.includes(record.frequency)))
          error('Choose a valid frequency and a next due date for recurring subscriptions.');
        Object.assign(record,{amount:amount(r.amount),paused:flag(r.paused,'paused'),automatic:flag(r.automatic,'automatic')});
        if(record.nextDue)record.anchorDay=Number(record.nextDue.slice(-2));
        if(record.automatic&&!record.paused)totals.automatic++;
      }else{
        if(!['owe','owed'].includes(r.direction))error('Direction must be owe or owed.');
        Object.assign(record,{direction:r.direction,original:amount(r.original),startDate:day(r.start_date,'start date'),
          installment:r.installment&&unit.parse(r.installment)!==0?amount(r.installment):0,payments:[]});
        if(!frequencies.includes(record.frequency)||record.installment>record.original||!!record.installment!==!!record.nextDue||
          (record.nextDue&&record.nextDue<record.startDate))error('Check installment, frequency and next due date.');
        if(record.installment)record.schedule={date:record.nextDue,paid:0};
        if(flag(r.record_lending,'record_lending')){
          if(record.direction!=='owed')error('Only money lent can be recorded as lending.');
          record.recordLending=true;
        }
      }
    }
    try{validate({...base,[kind]:[record]},new Map(),true);}catch{error('Check names, lengths and dates against the template.');}
    s[kind].push(record);
    add(record.name||r.title||r.category||r.type,unit.format(record.amount??record.original));
  }
  if(kind==='payments'){
    for(const [id,balance] of payments)if(balance.changed)updateSchedule(ids.debts.get(id),balance.historical);
  }
  validate(s);
  const result=()=>logs.after(q,'import_result',{records:totals.added,skipped:totals.skipped,durationMs:Date.now()-start,phase:commit?'commit':'preview',kind,format});
  if(!commit){result();return {...totals,proof};}
  if(!totals.added)fail('No new rows to import.');
  await require('./audit').source(q,'manual');
  const saved=await save(q,uid,{rev,ledger:s,files:[]});
  result();
  return {...totals,...saved};
}
module.exports={action};
