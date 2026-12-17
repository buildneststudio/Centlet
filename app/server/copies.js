'use strict';
const {transaction,scope,limit,fail}=require('./db');
const archive=require('./archives');
const storage=require('./storage');
const logs=require('./logs');
const {once}=require('node:events');
const {pipeline}=require('node:stream/promises');
const validId=v=>typeof v==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(v);
const defaults={enabled:false,frequency:'daily',hour:2,minute:0,keep:7};
// The public filename is derived from the creation instant. Storage and
// authorization always use the opaque account and copy IDs.
function filenameFormatter(zone){
  const format=new Intl.DateTimeFormat('en-GB',{timeZone:zone,year:'numeric',month:'2-digit',
    day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
  return created=>{
    const {year,month,day,hour,minute,second}=Object.fromEntries(format.formatToParts(created).map(p=>[p.type,p.value]));
    return 'backup_'+year+month+day+'_'+hour+minute+second+'.zip';
  };
}
function plan(b){
  const {enabled,frequency,hour,minute,keep}=b;
  if(typeof enabled!=='boolean'||!['hourly','daily','weekly'].includes(frequency)||
    ![hour,minute,keep].every(Number.isInteger)||hour<0||hour>23||minute<0||minute>59||keep<1||keep>100)
    fail('Choose a valid schedule and keep between 1 and 100 automatic backups.');
  return {enabled,frequency,hour,minute,keep};
}
async function schedule(q,id,p){
  const {enabled,frequency,hour,minute}=p.copy_plan||defaults;
  if(!enabled)return q('UPDATE users SET copy_due=NULL WHERE id=$1',[id]);
  const unit={hourly:'hour',daily:'day',weekly:'week'}[frequency];
  await q(`WITH slot AS (SELECT date_trunc($2,now() AT TIME ZONE $3)+make_interval(hours=>$4,mins=>$5) AS t)
    UPDATE users SET copy_due=(CASE WHEN (t AT TIME ZONE $3)>now() THEN t
      ELSE t+('1 '||$2)::interval END) AT TIME ZONE $3 FROM slot WHERE id=$1`,
    [id,unit,p.messages.zone,unit==='hour'?0:hour,minute]);
}
async function list(q,id,p){
  const items=await q(`SELECT id,created,automatic,attachments,verified,status,bytes,entries,receipts,
    failure,request_id AS "requestId",progress,updated FROM account_copies c
    LEFT JOIN copy_progress j ON c.user_id=j.user_id AND c.id=j.copy_id AND c.status='queued'
    WHERE c.user_id=$1 AND c.status<>'upload' ORDER BY created DESC`,[id]);
  const [u]=await q('SELECT copy_due FROM users WHERE id=$1',[id]);
  const filename=filenameFormatter(p.messages.zone);
  for(const item of items)item.filename=filename(item.created);
  return {items,plan:p.copy_plan||defaults,next:u.copy_due,zone:p.messages.zone,
    check:p.last_check,restore:p.last_restore};
}
async function enqueue(q,id,automatic){
  const [row]=await q('INSERT INTO account_copies(user_id,automatic,attachments,request_id) VALUES($1,$2,true,$3) RETURNING id',[id,automatic,logs.current()?.requestId]);
  await q('UPDATE users SET copy_pending=true WHERE id=$1',[id]);
  return row.id;
}
async function clearUpload(q,id){
  storage.removeAfterCommit(q,id,await q("DELETE FROM account_copies WHERE user_id=$1 AND status='upload' RETURNING id,status",[id]));
  await q('UPDATE users SET copy_expiry=NULL WHERE id=$1',[id]);
}
async function action(q,ctx,id,p,action,b,progress){
  if(action==='copy-list')return list(q,id,p);
  await storage.guard();
  if(action==='copy-plan'){
    // A quick switch on another device must preserve the latest schedule.
    p.copy_plan=plan(b.toggleOnly===true?{...(p.copy_plan||defaults),enabled:b.enabled}:b);
    await q('UPDATE preferences SET copy_plan=$2 WHERE user_id=$1',[id,p.copy_plan]);
    await schedule(q,id,p);
    return list(q,id,p);
  }
  if(action==='copy-new'){
    await limit('new-zip:'+id,12,600);
    const {items}=await list(q,id,p);
    if(items.some(i=>i.status==='queued'))fail('Another backup is in progress.');
    if(items.filter(i=>!i.automatic).length>=20)fail('Delete a manual backup before adding another. You can keep 20.');
    return {id:await enqueue(q,id,false)};
  }
  if(action==='copy-start'){
    await limit('zip-upload:'+id,10,600);
    if(!Number.isSafeInteger(b.size)||b.size<1||b.size>archive.MAX)fail('Choose a Centlet ZIP up to 16 GiB.');
    await clearUpload(q,id);
    const [row]=await q("INSERT INTO account_copies(user_id,automatic,attachments,status) VALUES($1,false,false,'upload') RETURNING id",[id]);
    await q("UPDATE users SET copy_expiry=now()+interval '1 hour' WHERE id=$1",[id]);
    return row;
  }
  if(!validId(b.id))fail();
  const [copy]=await q('SELECT * FROM account_copies WHERE user_id=$1 AND id=$2',[id,b.id]);
  if(!copy)fail('Backup unavailable.',404);
  if(action==='copy-part'&&copy.status==='upload'){
    const bytes=Number(copy.bytes);
    if(bytes!==b.offset||bytes%archive.PART||!Buffer.isBuffer(b.data)||!b.data.length||b.data.length>archive.PART)fail('Upload interrupted. Try again.');
    await archive.put(q,id,b.id,bytes/archive.PART,b.data,true);
    await q('UPDATE account_copies SET bytes=bytes+$3 WHERE user_id=$1 AND id=$2',[id,b.id,b.data.length]);
    await q("UPDATE users SET copy_expiry=now()+interval '1 hour' WHERE id=$1",[id]);
    return {};
  }
  if(action==='copy-delete'&&copy.status!=='queued'){
    await q('DELETE FROM account_copies WHERE user_id=$1 AND id=$2',[id,b.id]);
    storage.removeAfterCommit(q,id,[copy]);
    return {};
  }
  if(action==='copy-restore'&&['ready','upload'].includes(copy.status)){
    if(['queued','running'].includes(p.last_check?.status))fail('Wait for the attachment check to finish before restoring.',409);
    if(!progress)await limit('restore-zip:'+id,10,600);
    if(b.rev!==p.rev)fail('Your account has changed. Reload before restoring.',409);
    if(b.confirm!==true)fail('Confirm the restore first.');
    if(b.taskId!==undefined)return require('./maintenance').enqueue(q,id,p,'restore',b);
    const start=performance.now();
    const details=()=>({phase:'restore',bytes:Number(copy.bytes),format:'zip',durationMs:Math.ceil(performance.now()-start)});
    let restored;
    try{restored=await archive.restore(q,id,copy,p,progress);}
    catch(e){
      logs.record('restore_result','error',{...details(),outcome:'failed',error:e,code:e.code||'INVALID_ARCHIVE'});
      if(e.status)throw e;
      fail('Could not restore this ZIP. Check the file and try again. Your data is unchanged.');
    }
    if(copy.status==='upload')await clearUpload(q,id);
    const [prefs]=await q('SELECT messages,copy_plan FROM preferences WHERE user_id=$1',[id]);
    await schedule(q,id,prefs);
    logs.after(q,'restore_result',{...details(),...restored});
    return progress?restored:{restored:true};
  }
  if(action==='copy-download'&&copy.status==='ready'){
    const bytes=Number(copy.bytes);
    await storage.checkArchive(id,b.id,bytes);
    return {bytes,filename:filenameFormatter(p.messages.zone)(copy.created),verified:copy.verified};
  }
  fail('Backup unavailable.',404);
}

// Called only after session, lock, origin and account checks. Do not hold
// database locks while waiting for a slow browser to drain the socket.
async function download(res,uid,cid,info,include){
  const headers={'Content-Type':'application/zip','Content-Disposition':'attachment; filename="'+info.filename+'"'};
  const query=fn=>transaction(async q=>{await scope(q,uid);return fn(q);});
  if(include&&!info.verified){
    res.writeHead(200,headers);
    return pipeline(archive.complete(uid,cid,info.bytes,query),res);
  }
  res.writeHead(200,{...headers,'Content-Length':info.bytes});
  const abort=new AbortController();
  res.once('close',()=>abort.abort());
  for(let i=0;i*archive.PART<info.bytes;i++){
    if(res.destroyed)return;
    const bytes=await archive.get(uid,cid,i);
    if(!res.write(bytes))await once(res,'drain',{signal:abort.signal});
  }
  res.end();
}

const running=new Set();
async function claim(q){
  const [u]=await q(`SELECT id,maintenance,copy_pending,copy_due<=now() AS due,copy_expiry<=now() AS expired FROM users
    WHERE (maintenance IS NOT NULL OR copy_pending OR copy_due<=now() OR copy_expiry<=now()) AND NOT (id=ANY($1::uuid[]))
    ORDER BY copy_due NULLS LAST LIMIT 1 FOR UPDATE SKIP LOCKED`,[[...running]]);
  if(!u)return;
  const {id}=u;
  await scope(q,id);
  if(u.maintenance)return require('./maintenance').claim(q,id,u.maintenance);
  if(u.expired)await clearUpload(q,id);
  if(u.copy_pending){
    const [copy]=await q("SELECT id,request_id FROM account_copies WHERE user_id=$1 AND status='queued' LIMIT 1",[id]);
    if(copy)return {id,cid:copy.id,requestId:copy.request_id};
    await q('UPDATE users SET copy_pending=false WHERE id=$1',[id]);
  }
  if(u.due){
    const [p]=await q('SELECT messages,copy_plan FROM preferences WHERE user_id=$1',[id]);
    await schedule(q,id,p);
    if(p.copy_plan?.enabled){
      logs.bind(id);logs.after(q,'backup_scheduled');
      return {id,cid:await enqueue(q,id,true),requestId:logs.current()?.requestId};
    }
  }
}
// Publish on a separate connection so refreshes can read progress before
// the repeatable-read transaction commits the verified, downloadable ZIP.
function publish(id,cid,progress){
  return transaction(async q=>{
    await scope(q,id);
    await q(`INSERT INTO copy_progress(user_id,copy_id,progress) VALUES($1,$2,$3)
      ON CONFLICT(user_id,copy_id) DO UPDATE SET progress=excluded.progress,updated=now()`,[id,cid,progress]);
  });
}
function failureCode(error,phase){
  if(['ENOSPC','EDQUOT','53100'].includes(error.code))return 'SPACE';
  if(['EACCES','EROFS','EPERM'].includes(error.code))return 'PERMISSION';
  if(error.status===503)return 'STORAGE_MISMATCH';
  if(error.code==='ZIP_LIMIT')return 'ZIP_LIMIT';
  if(error.status===404||phase==='files')return 'ATTACHMENT';
  if(phase==='verify')return 'VERIFY_FAILED';
  if(error.status===400)return 'RECORD_INVALID';
  return 'BACKUP_FAILED';
}
async function work({id,cid,job}){
  const start=performance.now();
  logs.bind(id);
  if(job)return require('./maintenance').work(id,job);
  let event='backup_job',pruned=0,last={phase:'queued'};
  try{
    const completed=await transaction(async q=>{
      await q('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
      await scope(q,id);
      // Allow the progress row's foreign-key check, while keeping other workers out.
      const [copy]=await q("SELECT * FROM account_copies WHERE user_id=$1 AND id=$2 AND status='queued' FOR NO KEY UPDATE SKIP LOCKED",[id,cid]);
      if(!copy)return;
      event=copy.automatic?'automatic_backup':'manual_backup';
      const [p]=await q('SELECT settings,messages,copy_plan FROM preferences WHERE user_id=$1',[id]);
      const summary=await archive.write(q,id,copy,p,async progress=>{
        if(progress.phase!==last.phase)logs.record('backup_stage','info',{outcome:'started',...progress});
        last=progress;
        await publish(id,cid,progress);
      });
      if(copy.automatic){
        const removed=await q(`DELETE FROM account_copies WHERE user_id=$1 AND automatic AND status='ready' AND id IN
          (SELECT id FROM account_copies WHERE user_id=$1 AND automatic AND status='ready' ORDER BY created DESC OFFSET $2) RETURNING id,status`,[id,p.copy_plan.keep]);
        storage.removeAfterCommit(q,id,removed);
        pruned=removed.length;
      }
      return summary;
    });
    if(completed)logs.record(event,'info',{outcome:'ok',durationMs:Math.ceil(performance.now()-start),pruned,...completed});
  }catch(e){
    const retry=e.code==='40001';
    const failure=failureCode(e,last.phase);
    logs.record(event,retry?'warn':'error',{outcome:retry?'retry':'failed',durationMs:Math.ceil(performance.now()-start),
      error:e,code:e.code||failure,reason:failure,...last});
    if(retry)return;
    console.error('Account backup failed');
    await transaction(async q=>{
      await scope(q,id);
      await q("UPDATE account_copies SET status='failed',failure=$3 WHERE user_id=$1 AND id=$2 AND status='queued'",[id,cid,failure]);
    });
  }
  await transaction(async q=>{
    await scope(q,id);
    await q('SELECT id FROM users WHERE id=$1 FOR UPDATE',[id]);
    await q("DELETE FROM account_copies WHERE user_id=$1 AND automatic AND status='failed' AND id<>$2",[id,cid]);
    await q("UPDATE users SET copy_pending=EXISTS(SELECT 1 FROM account_copies WHERE user_id=$1 AND status='queued') WHERE id=$1",[id]);
  });
}
async function runWorker(stopping){
  let delay=1500;
  try{
    // Bound CPU and memory use, but allow a second account to progress
    // when the first one has a large archive. Never overlap one user's jobs.
    while(!stopping()&&running.size<2){
      const job=await logs.trace(()=>transaction(claim));
      if(!job)break;
      running.add(job.id);
      logs.trace(()=>work(job).catch(e=>{
        logs.record('backup_job','error',{outcome:'failed',code:e.code});
        console.error('Backup job interrupted');
      }),job.requestId).finally(()=>running.delete(job.id));
      delay=400;
    }
  }catch(e){
    logs.record('backup_worker','error',{outcome:'failed',code:e.code});
    console.error('Backup worker unavailable');delay=5000;
  }
  if(!stopping())setTimeout(()=>{if(!stopping())runWorker(stopping);},delay).unref();
}
module.exports={action,runWorker,schedule,download};
