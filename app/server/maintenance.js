'use strict';
// The existing two-slot backup worker also owns restores and on-demand
// verification. Only a scheduling flag is on users. Job data stays under RLS.
const {transaction,scope,fail}=require('./db');
const logs=require('./logs');
const storage=require('./storage');
const objects=require('./attachments');
const column=kind=>kind==='restore'?'last_restore':'last_check';
const stamp=()=>new Date().toISOString();
async function status(q,id){
  const [result]=await q('SELECT last_restore AS restore,last_check AS "check" FROM preferences WHERE user_id=$1',[id]);
  return result;
}
async function enqueue(q,id,p,kind,b){
  if(!require('./log-schema').uuid(b.taskId))fail('Invalid task identifier.');
  const previous=p[column(kind)];
  if(previous?.taskId===b.taskId)return previous;
  if(!(await q('UPDATE users SET maintenance=$2 WHERE id=$1 AND maintenance IS NULL RETURNING id',[id,kind])).length)
    fail('Wait for the current attachment check or restore to finish.',409);
  const job={kind,taskId:b.taskId,requestId:logs.current().requestId,rev:p.rev,status:'queued',phase:'queued',at:stamp()};
  if(kind==='restore')job.copy=b.id;
  await q('UPDATE preferences SET '+column(kind)+'=$2 WHERE user_id=$1',[id,job]);
  return job;
}
async function claim(q,id,kind){
  const job=(await status(q,id))[kind];
  job.attempt=(job.attempt||0)+1;
  Object.assign(job,{status:'running',phase:'queued',completed:0,total:0,at:stamp()});
  await q('UPDATE preferences SET '+column(kind)+'=$2 WHERE user_id=$1',[id,job]);
  return {id,job,requestId:job.requestId};
}
async function scoped(id,fn){
  return transaction(async q=>{await scope(q,id);return fn(q);});
}
// Match both the task and attempt. A lost COMMIT acknowledgement must
// never turn a completed restore into a failure or initiate a second restore.
async function update(q,id,job,final=false){
  const col=column(job.kind);
  const rows=await q(`UPDATE preferences SET ${col}=$2 WHERE user_id=$1
    AND ${col}->>'status'='running' AND ${col}->>'taskId'=$3 AND ${col}->>'attempt'=$4 RETURNING user_id`,
    [id,{...job,at:stamp()},job.taskId,String(job.attempt)]);
  if(!rows.length)fail('Task superseded.',409);
  if(final)await q('UPDATE users SET maintenance=NULL WHERE id=$1',[id]);
}
async function verify(id,publish){
  await storage.guard('uploads');
  const result=await scoped(id,async q=>{
    // One immutable view of the file index, without holding an account
    // edit lock or pulling the whole index into application memory.
    await q("SET LOCAL idle_in_transaction_session_timeout='2min'");
    await q('DECLARE receipt_index NO SCROLL CURSOR FOR SELECT id,mime,locator,wrapped_key,count(*) OVER() AS total FROM files WHERE user_id=$1',[id]);
    let files=0,skipped=0,code;
    for(;;){
      const batch=await q('FETCH 16 FROM receipt_index');
      if(!batch.length)break;
      for(const file of batch){
        try{await objects.verified(id,file);}
        catch(e){
          if(e.status!==404)throw e;
          code??=e.code;
          skipped++;
        }
        await publish('files',++files,Number(file.total));
      }
    }
    return {files,skipped,code};
  });
  await storage.guard('uploads');
  return result;
}
async function work(id,job){
  const start=performance.now(),restore=job.kind==='restore';
  let last=-Infinity;
  const publish=async(phase,completed=0,total=0)=>{
    if(job.phase===phase&&completed!==total&&performance.now()-last<750)return;
    last=performance.now();
    Object.assign(job,{phase,completed,total});
    await scoped(id,q=>update(q,id,job));
  };
  const finish=async(q,status,details)=>{
    const result={...job,status,...details};
    delete result.copy;
    await update(q,id,result,true);
  };
  try{
    if(job.attempt>3)throw Error('Task interrupted');
    if(restore){
      await scoped(id,async q=>{
        await q('SELECT id FROM users WHERE id=$1 FOR NO KEY UPDATE',[id]);
        const [p]=await q('SELECT * FROM preferences WHERE user_id=$1',[id]);
        await require('./audit').source(q,'copy-restore');
        const result=await require('./copies').action(q,null,id,p,'copy-restore',
          {id:job.copy,rev:job.rev,confirm:true},publish);
        await finish(q,'done',result);
      });
    }else{
      const result=await verify(id,publish);
      await scoped(id,async q=>{
        await q('SELECT id FROM users WHERE id=$1 FOR UPDATE',[id]);
        await finish(q,'done',result);
      });
      logs.record('attachment_check',result.skipped?'warn':'info',{...result,durationMs:Math.ceil(performance.now()-start),
        outcome:result.skipped?'failed':'ok'});
    }
  }catch(error){
    const reason=error.code==='STORAGE_MISMATCH'?'STORAGE_MISMATCH':error.status===409?'CHANGED':
      error.status===400?'INVALID_ARCHIVE':'INTERRUPTED';
    await scoped(id,async q=>{
      await q('SELECT id FROM users WHERE id=$1 FOR UPDATE',[id]);
      const current=(await status(q,id))[job.kind];
      if(current?.taskId!==job.taskId||current.status!=='running'||current.attempt!==job.attempt)return;
      await finish(q,'failed',{reason});
      logs.record(restore?'backup_job':'attachment_check','error',{phase:job.phase,outcome:'failed',
        durationMs:Math.ceil(performance.now()-start),error});
    });
  }
}
module.exports={enqueue,claim,work,status};
