'use strict';
const {randomInt,randomBytes}=require('node:crypto');
const logs=require('./logs');
const OTP=require('otpauth');
const QR=require('qrcode');
const {ZxcvbnFactory}=require('@zxcvbn-ts/core');
const common=require('@zxcvbn-ts/language-common');
const strength=new ZxcvbnFactory({dictionary:common.dictionary,graphs:common.adjacencyGraphs});
const {pool,transaction,random,mac,secureEqual,seal,open,fail,scope,limit,allowSignups}=require('./db');
const {secretHash,matches,isLegacy,withCapacity}=require('./credentials');

function emailAddress(value){
  if(typeof value!=='string'||/[\u0000-\u001f\u007f]/.test(value))fail('Enter a valid email address.');
  const email=value.trim().toLowerCase();
  if(email.length>254||!/^[a-z0-9_+.'%-]{1,64}@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(email)||email.includes('..'))fail('Enter a valid email address.');
  return email;
}
function username(value){
  if(typeof value!=='string'||/[\u0000-\u001f\u007f]/.test(value)||!/^[\p{L}\p{M}\p{N} ._'-]{2,48}$/u.test(value.trim()))fail('Use 2–48 characters for your name.');
  return value.trim();
}
function checkPassword(password,email,name){
  if(typeof password!=='string'||!password.isWellFormed()||/[\u0000-\u001f\u007f]/.test(password)||password.length>128||[...password].length<8||!/[a-z]/.test(password)||!/[A-Z]/.test(password)||!/[0-9]/.test(password)||!/[^\p{L}\p{N}\s]/u.test(password))
    fail('Use 8–128 characters with uppercase, lowercase, a number and a symbol.');
  if(strength.check(password,[name,email.split('@')[0],'centlet']).score<2)
    fail('This password is easy to guess. Try a longer, less predictable one.');
}
const totp=(email,secret)=>new OTP.TOTP({issuer:'Centlet',label:email,period:30,digits:6,algorithm:'SHA1',secret:OTP.Secret.fromBase32(secret)});
function validStep(user,secret,token){
  if(typeof token!=='string'||!/^\d{6}$/.test(token))return null;
  const timestamp=Date.now(), delta=totp(user.email,secret).validate({token,window:1,timestamp});
  const step=Math.floor(timestamp/30000)+delta;
  return delta!==null && step>Number(user.last_step)?step:null;
}
async function verifyFactor(q,user,code){
  if(!user.factor)return false;
  await limit('factor:'+user.id,8,300);
  const step=validStep(user,open('otp:'+user.id,user.factor),code);
  if(step!==null){
    await q('UPDATE users SET last_step=$2 WHERE id=$1',[user.id,step]);
    return false;
  }
  if(typeof code==='string'){
    const digest=mac(user.id+':'+code.replace(/[- ]/g,'').toUpperCase());
    if(user.recovery.some(v=>secureEqual(v,digest))){
      await q('UPDATE users SET recovery=array_remove(recovery,$2) WHERE id=$1',[user.id,digest]);
      return true;
    }
  }
  fail('Use a fresh authenticator code or an unused recovery code.');
}
async function codes(q,user){
  const list=Array.from({length:8},()=>randomBytes(10).toString('hex').toUpperCase());
  await q('UPDATE users SET recovery=$2 WHERE id=$1',[user.id,list.map(c=>mac(user.id+':'+c))]);
  return list.map(c=>c.match(/.{4}/g).join('-'));
}
async function challenge(q,ctx,purpose,email,step,{generation=null,secret=null,code=null}={}){
  const raw=random(),id=(ctx.cookieKey||mac)(raw);
  if(step!=='otp')await q('DELETE FROM challenges WHERE token=$1',[ctx.pending]);
  await q(`INSERT INTO challenges(token,purpose,email,code,step,generation,payload)
    VALUES($1,$2,$3,$4,$5,$6,$7)`,[id,purpose,email,code&&mac(id+':'+code),step,generation,secret&&seal(id,secret)]);
  // Correlate the form in this tab with its HttpOnly challenge cookie.
  // The form reference alone never authenticates a request.
  ctx.flow=mac('form:'+id);
  // Each password-verified form uses its own HttpOnly cookie. Starting a
  // second sign-in must not replace the first tab's authenticator step.
  if(step==='otp')ctx.clearAttempts?.(3);
  ctx.cookie(step==='otp'?'otp-'+ctx.flow.slice(0,24):'pending',raw,600);
  ctx.flowChanged=true;
  return id;
}
function checkRegistration(purpose){
  if(purpose==='signup'&&!allowSignups)fail('The administrator has disabled sign-ups.',403);
}
async function pending(q,ctx,step){
  const expired=()=>step==='otp'
    ?fail('Your sign-in request has expired. Sign in again to continue.',410)
    :fail('This verification step changed or expired. Start again in one tab.');
  if(!secureEqual(ctx.flow,mac('form:'+ctx.pending)))expired();
  await limit('attempt:'+ctx.pending,6,600);
  const [c]=await q('SELECT * FROM challenges WHERE token=$1 AND step=$2 AND expires>now() FOR UPDATE',[ctx.pending,step]);
  if(!c)expired();
  checkRegistration(c.purpose);
  return c;
}
async function newSession(q,ctx,user,recovered=false){
  logs.bind(user.id);
  logs.after(q,'session_created');
  const raw=random();
  await q('DELETE FROM challenges WHERE token=$1',[ctx.pending]);
  await q('DELETE FROM sessions WHERE token=$1',[ctx.sid]);
  await q('INSERT INTO sessions(token,user_id) VALUES($1,$2)',[(ctx.cookieKey||mac)(raw),user.id]);
  ctx.cookie('pending','',0);
  ctx.clearAttempts?.(0);
  ctx.cookie('session',raw,7*86400);
  return {signedIn:true,recovered,accountId:user.id};
}
// The slow part borrows neither a PostgreSQL connection nor a row lock.
// A password change, factor change or reset during verification invalidates
// the snapshot before a session or second-factor challenge can be issued.
async function signIn(ctx,b,signal){
  const email=emailAddress(b.email);
  await limit('login:'+email,10,600);
  return withCapacity('login',async()=>{
    const {rows:[snapshot]}=await pool.query('SELECT id,pass,generation FROM users WHERE email=$1',[email]);
    if(snapshot)logs.bind(snapshot.id);
    if(!await matches(b.password,snapshot?.pass))fail('Check your email and password.');
    const upgraded=isLegacy(snapshot.pass)?await secretHash(b.password):null;
    if(signal?.aborted)fail('Request cancelled.',408);
    return transaction(async q=>{
      const [u]=await q('SELECT id,pass,generation,factor IS NOT NULL AS needs_factor FROM users WHERE id=$1 AND email=$2 FOR UPDATE',[snapshot.id,email]);
      if(!u||u.generation!==snapshot.generation||!secureEqual(u.pass,snapshot.pass))fail('Check your email and password.');
      if(signal?.aborted)fail('Request cancelled.',408);
      if(u.needs_factor){
        await challenge(q,ctx,'login',email,'otp',{generation:u.generation,secret:upgraded});
        return {needsFactor:true};
      }
      if(upgraded)await q('UPDATE users SET pass=$2 WHERE id=$1',[u.id,upgraded]);
      return newSession(q,ctx,u);
    });
  },signal);
}
async function publicAuth(q,ctx,action,b){
  if(action==='signup'||action==='reset'){
    checkRegistration(action);
    const email=emailAddress(b.email);
    await limit('email:'+action+':'+email,5,600);
    const [u]=await q('SELECT generation FROM users WHERE email=$1 FOR UPDATE',[email]);
    // Keep the response, form cookie and database round trips the same for
    // both cases. An ineligible request has no code and can never verify.
    const eligible=action==='signup'?!u:!!u;
    const code=eligible?String(randomInt(100000,1000000)):null;
    const id=await challenge(q,ctx,action,email,'email',{generation:u?.generation,code});
    const body=eligible?seal('mail:'+id,{email,code,purpose:action}):null;
    await q('INSERT INTO mail(token,request_id,body) SELECT $1,$2,$3::text WHERE $3::text IS NOT NULL',
      [id,logs.current()?.requestId,body]);
    return {accepted:true};
  }
  if(action==='verify'){
    const c=await pending(q,ctx,'email');
    const [u]=await q('SELECT * FROM users WHERE email=$1',[c.email]);
    if(typeof b.code!=='string'||!/^\d{6}$/.test(b.code)||!secureEqual(c.code,mac(c.token+':'+b.code))||
        (c.purpose==='signup'?!!u:!u||u.generation!==c.generation))fail('Code unavailable or incorrect. Check your email or start again.');
    await challenge(q,ctx,c.purpose,c.email,'verified',{generation:c.generation});
    return {needsFactor:!!u?.factor};
  }
  if(action==='factor-login'||action==='finish'){
    const c=await pending(q,ctx,action==='finish'?'verified':'otp');
    const [u]=await q('SELECT * FROM users WHERE email=$1 FOR UPDATE',[c.email]);
    if(c.purpose==='signup'){
      const name=username(b.name);
      checkPassword(b.password,c.email,name);
      const [created]=await q('INSERT INTO users(email,username,pass) VALUES($1,$2,$3) ON CONFLICT DO NOTHING RETURNING id',
        [c.email,name,await secretHash(b.password)]);
      if(!created)fail('Please sign in or reset your password.');
      await scope(q,created.id);
      await q('INSERT INTO preferences(user_id) VALUES($1)',[created.id]);
      return newSession(q,ctx,created);
    }
    if(!u||c.generation!==u.generation)fail('Sign-in details changed. Please start again.');
    logs.bind(u.id);
    const recovered=await verifyFactor(q,u,b.code);
    if(c.purpose==='login'&&c.payload&&isLegacy(u.pass)){
      await q('UPDATE users SET pass=$2 WHERE id=$1',[u.id,open(c.token,c.payload)]);
    }
    if(c.purpose==='reset'){
      checkPassword(b.password,u.email,u.username);
      await q('UPDATE users SET pass=$2,generation=generation+1 WHERE id=$1',[u.id,await secretHash(b.password)]);
      logs.after(q,'password_reset');
      logs.after(q,'session_revoked');
      await q('DELETE FROM sessions WHERE user_id=$1',[u.id]);
    }
    return newSession(q,ctx,u,recovered);
  }
  fail('Unknown action',404);
}

async function configurePin(q,ctx,b){
  const minutes=b.minutes??5;
  if(![1,5,15,30,'1','5','15','30'].includes(minutes))fail('Select a lock time.');
  let hash=null;
  if(b.pin!==undefined&&b.pin!==null){
    if(typeof b.pin!=='string'||!/^\d{6}$/.test(b.pin))fail('Use a six-digit PIN.');
    hash=await secretHash(b.pin);
  }
  await q('UPDATE sessions SET pin=$2,minutes=$3,active=now(),locked=false,strikes=0 WHERE token=$1',[ctx.sid,hash,Number(minutes)]);
}
const alive="created>now()-interval '7 days' AND touched>now()-interval '12 hours'";
const locked="(pin IS NOT NULL AND (locked OR active+minutes*interval '1 minute'<=now()))";
const fields=`CASE WHEN pin IS NULL THEN 0 ELSE minutes END AS minutes, ${locked} AS is_locked`;
async function oneCheck(ctx,action){
  const sql=action==='active'
    ?`UPDATE sessions SET active=now(),touched=now() WHERE token=$1 AND user_id::text=$2 AND ${alive} AND NOT ${locked} RETURNING ${fields}`
    :`SELECT ${fields} FROM sessions WHERE token=$1 AND user_id::text=$2 AND ${alive}`;
  // Reuse the query plan on each connection. Every request still checks
  // the current session row, including revocation, PIN and expiry.
  const {rows:[s]}=await pool.query({name:action==='active'?'session-active':'session-poll',
    text:sql,values:[ctx.sid,ctx.account]});
  return s;
}
// Share a database round trip during bursts, never a cached authorization.
// A busy row falls back to an individual update rather than holding up other users.
function checks(action){
  const updating=action==='active';
  const match=`FROM sessions JOIN unnest($1::text[],$2::text[]) AS wanted(sid,owner_id)
    ON token=sid AND user_id::text=owner_id WHERE ${alive}`;
  const text=updating
    ?`WITH available AS (SELECT token AS key ${match} AND NOT ${locked} FOR UPDATE OF sessions SKIP LOCKED)
      UPDATE sessions SET active=now(),touched=now() FROM available WHERE token=key
      RETURNING token,user_id,${fields}`
    :`SELECT token,user_id,${fields} ${match}`;
  let queue=[],timer,last=0;
  async function flush(){
    clearTimeout(timer);
    const batch=queue;
    queue=[];
    try{
      const values=[batch.map(i=>i.ctx.sid),batch.map(i=>i.ctx.account)];
      const {rows}=await pool.query({name:'sessions-'+action,text,values});
      const byKey=new Map(rows.map(row=>[row.token+':'+row.user_id,row]));
      for(const {ctx,resolve} of batch){
        const row=byKey.get(ctx.sid+':'+ctx.account);
        resolve(!row&&updating?oneCheck(ctx,action):row);
      }
    }catch(error){
      for(const item of batch)item.reject(error);
    }
  }
  return ctx=>{
    const now=Date.now(),idle=!queue.length&&now-last>10;
    last=now;
    if(idle)return oneCheck(ctx,action);
    return new Promise((resolve,reject)=>{
      queue.push({ctx,resolve,reject});
      if(queue.length===1)timer=setTimeout(flush,5);
      if(queue.length===64)flush();
    });
  };
}
const pollSession=checks('poll'),touchSession=checks('active');
async function heartbeat(ctx,action){
  if(!ctx.account||!ctx.sid)fail('Please sign in again.',401);
  const updating=action==='active';
  let s=await (updating?touchSession:pollSession)(ctx);
  if(!s&&updating)s=await oneCheck(ctx,'poll');
  if(!s)fail('Please sign in again.',401);
  if(s.is_locked&&updating)fail('Centlet is locked.',423);
  return s.is_locked?{locked:true,id:ctx.account}:{minutes:s.minutes};
}
async function session(q,ctx,action,b,handle){
  const [s]=await q(`SELECT *, ${locked} AS is_locked,
    (SELECT maintenance FROM users WHERE id=sessions.user_id) AS maintenance
    FROM sessions WHERE token=$1 AND ${alive} FOR UPDATE`,[ctx.sid]);
  if(!s&&action==='state')return {guest:true};
  if(!s)fail('Please sign in again.',401);
  if(action!=='state' && ctx.account!==s.user_id)fail('Account changed. Reload Centlet.',401);
  logs.bind(s.user_id);
  const logout=async()=>{
    logs.after(q,'session_revoked');
    await q('DELETE FROM sessions WHERE token=$1',[ctx.sid]);
    ctx.cookie('session','',0);
    return {signedOut:true};
  };
  if(action==='logout')return logout();
  if(s.is_locked){
    if(action==='unlock'){
      await limit('pin:'+ctx.sid,5,300);
      if(!await matches(b.pin,s.pin)){
        if(s.strikes>=4)return logout();
        await q('UPDATE sessions SET strikes=strikes+1,locked=true WHERE token=$1',[ctx.sid]);
        return {wrong:true};
      }
      if(isLegacy(s.pin))await q('UPDATE sessions SET pin=$2 WHERE token=$1',[ctx.sid,await secretHash(b.pin)]);
      await q('UPDATE sessions SET locked=false,strikes=0,active=now(),touched=now() WHERE token=$1',[ctx.sid]);
      return {unlocked:true};
    }
    if(['state','poll'].includes(action))return {locked:true,id:s.user_id};
    fail('Centlet is locked.',423);
  }
  if(action==='unlock')return {unlocked:true};
  if(action==='lock'){
    if(!s.pin)fail('Set a PIN first.');
    await q('UPDATE sessions SET locked=true WHERE token=$1',[ctx.sid]);
    return {locked:true};
  }
  if(action==='copy-progress'){
    await scope(q,s.user_id);
    return require('./maintenance').status(q,s.user_id);
  }
  if(s.maintenance==='restore'){
    if(action==='state')return {id:s.user_id,ready:true,restoring:true};
    fail('Your backup is being restored. Reload after it finishes.',409);
  }
  if(!['state','poll'].includes(action))await q('UPDATE sessions SET active=now(),touched=now() WHERE token=$1',[ctx.sid]);
  if(['poll','active'].includes(action))return {minutes:s.pin?s.minutes:0};
  const sensitive=['security','enable','disable','renew','password','pin','confirm-factor'].includes(action);
  const fields=sensitive?'*':'id,email,username,ready,factor IS NOT NULL AS factor';
  const [u]=await q('SELECT '+fields+' FROM users WHERE id=$1 FOR UPDATE',[s.user_id]);
  await scope(q,u.id);
  if(action==='security'){
    return {devices:(await q('SELECT created,active,token=$2 AS current FROM sessions WHERE user_id=$1 AND created>now()-interval \'7 days\' AND touched>now()-interval \'12 hours\' ORDER BY active DESC',[u.id,ctx.sid])),
      count:u.recovery.length,enabled:!!u.factor};
  }
  if(action==='others'){
    logs.after(q,'session_revoked');
    await q('DELETE FROM sessions WHERE user_id=$1 AND token<>$2',[u.id,ctx.sid]);return {};
  }
  if(action==='profile'){
    await q('UPDATE users SET username=$2 WHERE id=$1',[u.id,username(b.name)]);return {};
  }
  if(['enable','disable','renew','password','pin','confirm-factor'].includes(action)){
    await limit('security:'+u.id,15,600);
    if(action==='confirm-factor'){
      const c=await pending(q,ctx,'enroll');
      if(c.email!==u.email||u.factor||c.generation!==u.generation||c.purpose!==ctx.sid)fail('Please start setup again.');
      const secret=open(c.token,c.payload),step=validStep(u,secret,b.code);
      if(step===null)fail('Check the code and your phone’s clock.');
      await q('UPDATE users SET factor=$2,last_step=$3 WHERE id=$1',[u.id,seal('otp:'+u.id,secret),step]);
      await q('DELETE FROM challenges WHERE token=$1',[ctx.pending]);
      ctx.cookie('pending','',0);
    }else{
      if(!await matches(b.password,u.pass))fail('Check your current password.');
      if(action==='pin'){await configurePin(q,ctx,b);return {};}
      if(action==='enable'){
        if(u.factor)fail('Two-factor authentication is already on.');
        const secret=new OTP.Secret({size:20}).base32;
        await challenge(q,ctx,ctx.sid,u.email,'enroll',{generation:u.generation,secret});
        return {secret,qr:await QR.toDataURL(totp(u.email,secret).toString(),{width:290,margin:3})};
      }
      if(!u.factor&&action!=='password')fail('Enable two-factor authentication first.');
      await verifyFactor(q,u,b.code);
      if(action==='disable')await q("UPDATE users SET factor=NULL,recovery='{}',last_step=-1 WHERE id=$1",[u.id]);
      if(action==='password'){
        checkPassword(b.next,u.email,u.username);
        await q('UPDATE users SET pass=$2 WHERE id=$1',[u.id,await secretHash(b.next)]);
      }
    }
    await q('UPDATE users SET generation=generation+1 WHERE id=$1',[u.id]);
    await q('DELETE FROM sessions WHERE user_id=$1 AND token<>$2',[u.id,ctx.sid]);
    logs.after(q,'session_revoked');
    const fresh=random();
    await q('UPDATE sessions SET token=$2 WHERE token=$1',[ctx.sid,(ctx.cookieKey||mac)(fresh)]);
    ctx.cookie('session',fresh,7*86400);
    return ['renew','confirm-factor'].includes(action)?{codes:await codes(q,u)}:{};
  }
  return handle(q,ctx,u,s,action,b);
}
module.exports={session,signIn,publicAuth,configurePin,withCapacity,heartbeat};
