'use strict';
const fs=require('node:fs');
const crypto=require('node:crypto');
const {Pool}=require('pg');
const logs=require('./logs');
const read=file=>fs.readFileSync('/keys/'+file,'utf8').trim();
const connection=require('./postgres').databaseSettings()||
  {host:'db',user:'centlet_app',database:'centlet',password:read('database')};
const options={...connection,
  max:10,connectionTimeoutMillis:5000,statement_timeout:15000,idle_in_transaction_session_timeout:30000};
const pool=new Pool(options);
// A login holding a transaction must not have to wait for another slot in the same pool.
const counters=new Pool({...options,max:3,allowExitOnIdle:true});
counters.on('error',e=>{
  logs.record('rate_limit_connection','error',{code:e.code});
  console.error('Rate limit connection interrupted');
});
pool.on('error',e=>{
  logs.record('database_connection','error',{code:e.code});
  console.error('Database connection interrupted');
});
const master=Buffer.from(read('master'),'hex');
if(master.length!==32) throw Error('Invalid key');
const key=purpose=>crypto.createHmac('sha256',master).update(purpose).digest();
const credentialPepper=key('credential-pepper-v1');
// These two domain keys depend only on the process's startup key. Derive
// them once, leaving each record's IV, authentication tag and AAD independent.
const lookupKey=key('lookup-v1'),sealKey=key('seal-v1');
const mac=value=>crypto.createHmac('sha256',lookupKey).update(value).digest('hex');
const secureEqual=(a,b)=>typeof a==='string' && typeof b==='string' && crypto.timingSafeEqual(key(a),key(b));
const random=()=>crypto.randomBytes(32).toString('hex');
function encrypt(tag,data,secret=sealKey){
  const iv=crypto.randomBytes(12);
  const cipher=crypto.createCipheriv('aes-256-gcm',secret,iv);
  cipher.setAAD(Buffer.from(tag));
  return Buffer.concat([iv,cipher.update(data),cipher.final(),cipher.getAuthTag()]);
}
function decrypt(tag,b,secret=sealKey){
  const cipher=crypto.createDecipheriv('aes-256-gcm',secret,b.subarray(0,12));
  cipher.setAAD(Buffer.from(tag));
  cipher.setAuthTag(b.subarray(-16));
  return Buffer.concat([cipher.update(b.subarray(12,-16)),cipher.final()]);
}
const seal=(tag,value)=>encrypt(tag,JSON.stringify(value)).toString('base64');
const open=(tag,body)=>JSON.parse(decrypt(tag,Buffer.from(body,'base64')).toString());
function fail(message='Check your details and try again.',status=400) {
  const error=new Error(message);error.status=status;throw error;
}
async function transaction(fn){
  const client=await pool.connect().catch(error=>{
    logs.record('database_connection','error',{error,outcome:'failed'});throw error;
  });
  const q=async(sql,params)=>{
    const start=performance.now();
    try{return (await client.query(sql,params)).rows;}
    catch(error){
      logs.record('query_failure','error',{error,outcome:'failed'});
      throw error;
    }finally{
      const ctx=logs.current();
      if(ctx){
        ctx.queryMs=(ctx.queryMs||0)+performance.now()-start;
        ctx.queries=(ctx.queries||0)+1;
      }
    }
  };
  const cleanup=[],after=[];
  q.afterCommit=fn=>after.push(fn);
  q.onRollback=fn=>cleanup.push(fn);
  let committing=false;
  try{
    await q('BEGIN');
    const result=await fn(q);
    committing=true;
    const resultCommit=await client.query('COMMIT').catch(error=>{
      logs.record('commit_failure','error',{error,outcome:'failed'});throw error;
    });
    if(resultCommit.command!=='COMMIT'){
      logs.record('commit_failure','error',{outcome:'failed'});
      fail('Changes were rolled back. Reload before trying again.',503);
    }
    for(const task of after)await Promise.resolve().then(task).catch(e=>{
      logs.record('storage_cleanup','error',{code:e.code});
      console.error('Storage cleanup interrupted');
    });
    return result;
  }catch(error){
    await q('ROLLBACK').catch(()=>{});
    // A lost COMMIT response is ambiguous. Never remove a possibly linked file.
    if(!committing)await Promise.allSettled(cleanup.map(fn=>fn()));
    throw error;
  }
  finally{client.release();}
}
const scope=(q,id)=>q("SELECT set_config('centlet.uid',$1,true)",[id]);
// Deliberately independent of the business transaction so rejected guesses count.
async function limit(name,max,seconds){
  const {rows:[row]}=await counters.query(`INSERT INTO limits VALUES($1,1,now()+$2*interval '1 second')
    ON CONFLICT(bucket) DO UPDATE SET hits=CASE WHEN limits.until_at<=now() THEN 1 ELSE limits.hits+1 END,
      until_at=CASE WHEN limits.until_at<=now() THEN EXCLUDED.until_at ELSE limits.until_at END RETURNING hits`,
    [mac(name),seconds]);
  if(row.hits>max) fail('Too many attempts. Wait a few minutes and try again.',429);
}
// Read once at startup so verification, inbox and reminders use the same settings.
const {smtpConfigured,deliveryConfig,telegramFor}=require('./smtp');
const delivery=deliveryConfig();
const mail=delivery.mail||JSON.parse(read('mail.json'));
if(!['test','smtp'].includes(mail.mode))throw Error('Invalid mail configuration');
const mailConfig=()=>mail;
const testMail=mail.mode==='test',emailAvailable=smtpConfigured(mail),mailFromEnv=!!delivery.mail;
const serverTelegram=email=>telegramFor(delivery,email);
// Leave older installations open. An explicitly empty or invalid value closes registration.
const allowSignups=(process.env.CENTLET_ALLOW_SIGNUPS??'true').trim().toLowerCase()==='true';
// Recheck eligibility at delivery time. Another tab or device may already
// have created the account or changed its credentials since the request.
const activeMail=`FROM mail m JOIN challenges c ON c.token=m.token
  LEFT JOIN users u ON u.email=c.email
  WHERE c.step='email' AND c.code IS NOT NULL AND c.expires>now()
    AND ((${allowSignups} AND c.purpose='signup' AND u.id IS NULL) OR (c.purpose='reset' AND u.generation=c.generation))`;
module.exports={pool,random,mac,secureEqual,encrypt,decrypt,seal,open,fail,transaction,scope,limit,mailConfig,testMail,smtpConfigured,emailAvailable,mailFromEnv,serverTelegram,credentialPepper,activeMail,allowSignups};
