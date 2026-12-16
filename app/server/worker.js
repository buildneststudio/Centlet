'use strict';
const {transport}=require('./smtp');
const {pool,transaction,open,scope,mailConfig,serverTelegram,activeMail}=require('./db');
const {readRecords,pendingWarranties}=require('./ledger');
const {digest}=require('../public/js/warranty-data');
const logs=require('./logs');
async function deliver(event,fn){
  const start=performance.now();
  try{
    await fn();
    logs.record(event,'info',{outcome:'ok',durationMs:Math.ceil(performance.now()-start)});
  }catch(error){
    logs.record(event,'error',{outcome:'failed',code:error.code||error.cause?.code,
      error,status:error.status||error.responseCode,durationMs:Math.ceil(performance.now()-start)});
    logs.record('integration_failure','error',{error,outcome:'failed'});
    throw error;
  }
}
function mailer(config){
  const smtp=transport(config);
  return (to,subject,text,html)=>smtp.sendMail({from:config.from,to,subject,text,html});
}
async function pendingMail(send){
  const {rows}=await pool.query(`WITH due AS (
    SELECT m.id ${activeMail} AND m.next_attempt<=now() AND m.attempts<4
    ORDER BY m.created LIMIT 4 FOR UPDATE OF m SKIP LOCKED
  ) UPDATE mail m SET attempts=m.attempts+1,next_attempt=now()+interval '1 minute'
    FROM due WHERE m.id=due.id RETURNING m.id,m.token,m.body,m.request_id`);
  await Promise.all(rows.map(r=>logs.trace(async()=>{
    const m=open('mail:'+r.token,r.body);
    try{
      const purpose=m.purpose==='signup'?'verify your email':'reset your password';
      await deliver('verification_email',()=>send(m.email,'Your Centlet verification code','Use '+m.code+' to '+purpose+' in Centlet. It expires in 10 minutes. Never share this code. If you did not request it, ignore this email.'));
      await pool.query('DELETE FROM mail WHERE id=$1',[r.id]);
    }catch{console.error('Verification delivery failed. Check SMTP.');}
  },r.request_id)));
  return rows.length;
}
async function remind(q,user,send){
  const id=user.id;
  logs.bind(id);
  await scope(q,id);
  const [prefs]=await q(`SELECT messages,telegram,email_day::text,tg_day::text FROM preferences WHERE user_id=$1 FOR UPDATE SKIP LOCKED`,[id]);
  if(!prefs)return;
  const {zone,email,lead}=prefs.messages;
  const fallback=serverTelegram(user.email);
  const telegram=prefs.messages.telegram!==false&&(prefs.telegram||fallback);
  if(!email&&!telegram)return;
  const [day]=await q(`SELECT (now() AT TIME ZONE $1)::date::text AS today,
    ((now() AT TIME ZONE $1)::date+$2::int)::text AS cutoff, EXTRACT(hour FROM now() AT TIME ZONE $1) AS hour`,[zone,lead]);
  if(Number(day.hour)<8)return;
  let payment='';
  if((email&&prefs.email_day!==day.today)||(telegram&&prefs.tg_day!==day.today)){
    const {debts,subscriptions}=await readRecords(q,id,{},['debts','subscriptions']);
    const due=[...subscriptions.filter(s=>!s.paused),...debts.filter(d=>d.installment&&d.original>d.payments.reduce((sum,p)=>sum+p.amount,0))]
      .filter(r=>r.nextDue&&r.nextDue<=day.cutoff);
    if(due.length)payment='You have '+due.length+' payment'+(due.length===1?'':'s')+' coming up or overdue. Open Centlet to review.';
  }
  const pending=await pendingWarranties(q,id,day.today,email,telegram);
  async function notify(channel,sendMessage){
    const isEmail=channel==='email';
    const dayColumn=isEmail?'email_day':'tg_day';
    const marker=isEmail?'warranty_email_sent':'warranty_tg_sent';
    const text=prefs[dayColumn]===day.today?'':payment;
    const items=pending.filter(row=>row[channel]);
    if(!items.length&&!text)return;
    const message=items.length?digest(items.map(row=>row.item),text):{subject:'Centlet payment reminder',text,summary:text};
    try{
      await deliver(channel+'_reminder',()=>sendMessage(message));
    }catch{
      console.error(isEmail?'Email reminder delivery failed.':'Telegram reminder delivery failed.');
      return;
    }
    if(text)await q(`UPDATE preferences SET ${dayColumn}=$2 WHERE user_id=$1`,[id,day.today]);
    if(items.length)await q(`UPDATE records r SET ${marker}=r.warranty_due
      FROM jsonb_to_recordset($2::jsonb) AS sent(kind text,id text,due text)
      WHERE r.user_id=$1 AND r.kind=sent.kind AND r.id=sent.id AND r.warranty_due=sent.due`,
      [id,JSON.stringify(items.map(row=>({kind:row.kind,id:row.id,due:row.warranty_due})))]);
  }
  if(email)await notify('email',m=>send(user.email,m.subject,m.text,m.html));
  if(telegram)await notify('telegram',async message=>{
    const {token,chat}=prefs.telegram?open('telegram:'+id,prefs.telegram):fallback;
    const result=await fetch('https://api.telegram.org/bot'+token+'/sendMessage',{method:'POST',redirect:'error',
      signal:AbortSignal.timeout(6000),headers:{'Content-Type':'application/json'},body:JSON.stringify({chat_id:chat,text:message.summary})});
    if(!result.ok)throw Object.assign(Error(),{status:result.status});
  });
}
// Keep verification off the reminder scan's critical path. Bounded pages
// avoid retaining a list of all customer email addresses in the worker.
async function reminderPages(send){
  let cursor='00000000-0000-0000-0000-000000000000';
  while(true){
    const {rows}=await pool.query('SELECT id,email FROM users WHERE ready AND id>$1 ORDER BY id LIMIT 200',[cursor]);
    if(!rows.length)return;
    for(const user of rows)await logs.trace(()=>transaction(q=>remind(q,user,send)).catch(e=>{
      logs.record('reminder_check','error',{code:e.code});
      console.error('Reminder check failed.');
    }));
    cursor=rows.at(-1).id;
  }
}
let stopping=false;
let maintenanceTimer,verificationTimer;
async function maintenance(){
  const start=performance.now();
  try{
    await pool.query(`DELETE FROM challenges WHERE expires<=now();
      DELETE FROM limits WHERE until_at<=now()`);
    while(!stopping){
      const {rows}=await pool.query(`DELETE FROM sessions WHERE token IN (SELECT token FROM sessions
        WHERE touched<=now()-interval '12 hours' OR created<=now()-interval '7 days' LIMIT 500) RETURNING user_id`);
      for(const r of rows)logs.trace(()=>{logs.bind(r.user_id);logs.record('session_expired');});
      if(rows.length<500)break;
    }
    const config=mailConfig();
    if(config.mode==='smtp')await reminderPages(mailer(config));
    let last='00000000-0000-0000-0000-000000000000';
    while(!stopping){
      const {rows}=await pool.query('SELECT id FROM users WHERE ready AND id>$1 ORDER BY id LIMIT 200',[last]);
      if(!rows.length)break;
      for(const {id} of rows)await logs.trace(()=>transaction(async q=>{
        logs.bind(id);
        await scope(q,id);
        await require('./attachments').collect(q,id);
      }));
      last=rows.at(-1).id;
    }
    logs.record('maintenance','info',{outcome:'ok',durationMs:Math.ceil(performance.now()-start)});
  }catch(e){
    logs.record('maintenance','error',{outcome:'failed',code:e.code});
    console.error('Maintenance unavailable. Check mail and database configuration.');
  }
  if(!stopping)maintenanceTimer=setTimeout(()=>logs.trace(maintenance),300000);
}
let paused;
async function verification(){
  let delay=4000;
  try{
    const config=mailConfig(),send=config.mode==='smtp'?mailer(config):null;
    if(!send&&!paused)logs.record('delivery_paused','info',{outcome:'paused'});
    paused=!send;
    if(send)delay=await pendingMail(send)===4?100:1000;
  }catch(e){
    logs.record('delivery_worker','error',{code:e.code});
    console.error('Worker unavailable. Check mail and database configuration.');
  }
  if(!stopping)verificationTimer=setTimeout(verification,delay);
}
if(require.main===module){
  logs.start('worker');
  process.on('SIGTERM',()=>{
    stopping=true;
    clearTimeout(maintenanceTimer);
    clearTimeout(verificationTimer);
    pool.end().catch(()=>{process.exitCode=1;}).finally(async()=>{await logs.close();if(process.connected)process.disconnect();});
  });
  require('./copies').runWorker(()=>stopping);
  verification();
  logs.trace(maintenance);
}
module.exports={pendingMail,remind,reminderPages,deliver};
