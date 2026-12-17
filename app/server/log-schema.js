'use strict';
const version=require('../package.json').version;
const events={
  application:['started','stopping','requests','ledger_saved','subscription_renewal','installment_processing','debt_saved','recurring_processing','request_detail'],
  request:['request'],
  system:['startup_checks','application_update','configuration','slow_request','log_cleanup','logging_recovered'],
  error:['storage_cleanup','unhandled_request','events_dropped','runtime_failure','storage_failure'],
  security:['unauthorized','rate_limited','lock','unlock','others','enable','disable','renew','pin','password','confirm-factor','security','debug_enabled','debug_expired','debug_disabled','log-download','archive_download','password_reset'],
  authentication:['signup','reset','login','verify','finish','factor-login','logout','session_created','session_expired','session_revoked'],
  database:['database_connection','rate_limit_connection','migration','query_failure','commit_failure'],
  backups:['backup','copy-list','copy-plan','copy-new','copy-start','copy-part','copy-delete','copy-restore','copy-download','zip-download','manual_backup','automatic_backup','backup_job','backup_worker','backup_stage','restore_result'],
  transfers:['import-template','import-preview','import-commit','export-data','export-status','import_result','export_result','export_download'],
  email:['verification_email','email_reminder'],
  telegram:['telegram','telegram_reminder'],
  scheduler:['maintenance','reminder_check','delivery_worker','delivery_paused','messages','backup_scheduled'],
  integrations:['integration_failure'],
  attachments:['attachment_upload','attachment_delete','attachment_read','attachment_cleanup','attachment_check','upload_wait','upload_received']
};
const categories=new Map(Object.entries(events).flatMap(([group,names])=>names.map(name=>[name,group])));
const routes=new Set(['config','state','poll','active','profile','setup','currency','save','file','file-previews','cache-preview',
  'attachment-check','copy-progress','log-list','log-preview','log-debug',
  ...events.security,...events.authentication,...events.backups,...events.transfers,'telegram','messages','reminder-read']);
const outcomes=new Set(['ok','failed','denied','retry','cancelled','limited','factor_required','signed_in','recovered','signed_out','started','paused']);
const reasons=new Set(['SPACE','PERMISSION','VERIFY_FAILED','BACKUP_FAILED','ATTACHMENT','ZIP_LIMIT','RECORD_INVALID','INVALID_ARCHIVE',
  'UPLOAD_BUSY','UPLOAD_CANCELLED','FILE_MISSING','FILE_UNREADABLE','FILE_DAMAGED','FILE_DECRYPT','FILE_REFERENCE',
  'EACCES','EPERM','ENOENT','ENOSPC','EDQUOT','EROFS','EIO','EMFILE','ECONNRESET','ECONNREFUSED',
  'ETIMEDOUT','EAI_AGAIN','ENOTFOUND','EAUTH','EENVELOPE','ESOCKET','ETLS','ECONNECTION','EPIPE','ENETUNREACH',
  '40001','40P01','23505','23503','57014','53300','57P01','08006','53100','42501','28P01','RESTORE_ORIGINAL_MASTER_KEY','STORAGE_MISMATCH']);
const levels=['debug','info','warn','error','fatal','off'];
const route=action=>routes.has(action)?action:'unknown';
const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(v);
const tag=v=>typeof v==='string'&&/^[a-f0-9]{32}$/.test(v);
const frame=/(?:^|\/)((?:start|init|migrate|logs|log-files|diagnostics|worker|server|db|archives|copies|auth|credentials|attachments|storage|ledger|exports|imports|csv|workbook|xlsx-reader)\.js:\d{1,6}:\d{1,5})\)?$/;
const details={ENOSPC:'No space left',EDQUOT:'Storage quota reached',EROFS:'Read-only storage',EACCES:'Permission denied',
  ECONNREFUSED:'Connection refused',ETIMEDOUT:'Connection timed out','40001':'Transaction conflict','23505':'Duplicate key','57014':'Query cancelled'};
const day=t=>new Date(t).toISOString().slice(0,10);
// Both write and read paths rebuild the same strict projection. No free text,
// arbitrary context objects, exception messages, headers or URLs pass through.
function project(v){
  if(!v||!categories.has(v.event)||!levels.slice(0,-1).includes(v.level)||!['web','worker','init'].includes(v.service)||
    typeof v.time!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(v.time)||!Number.isFinite(Date.parse(v.time)))return;
  const row={time:v.time,level:v.level,service:v.service,event:v.event};
  if(uuid(v.requestId))row.requestId=v.requestId;
  if(v.action!==undefined)row.action=route(v.action);
  if(outcomes.has(v.outcome))row.outcome=v.outcome;
  if(reasons.has(v.code))row.code=v.code;
  if(reasons.has(v.reason))row.reason=v.reason;
  if(['queued','records','files','verify','restore','upload','download','preview','commit'].includes(v.phase))row.phase=v.phase;
  if(['transactions','subscriptions','payments','debts','warranties'].includes(v.kind))row.kind=v.kind;
  if(['xlsx','csv','zip'].includes(v.format))row.format=v.format;
  if(Number.isInteger(v.status)&&v.status>=100&&v.status<600)row.status=v.status;
  for(const k of ['durationMs','count','maxMs','avgMs','over2s','windowSeconds','pruned','minutes','days','fileMB','totalMB','compressionDays',
    'records','files','bytes','skipped','completed','total']){
    if(Number.isSafeInteger(v[k])&&v[k]>=0)row[k]=v[k];
  }
  if(levels.includes(v.threshold))row.threshold=v.threshold;
  if(typeof v.version==='string'&&/^\d{1,5}\.\d{1,5}\.\d{1,5}$/.test(v.version))row.version=v.version;
  if(row.level==='error'||row.level==='fatal'){
    row.message=details[row.code]||row.event.replaceAll('_',' ')+' failed';
    if(Array.isArray(v.frames)){
      const frames=v.frames.slice(0,8).map(f=>typeof f==='string'&&frame.exec(f)?.[1]).filter(Boolean);
      if(frames.length)row.frames=frames;
    }
  }
  return row;
}
function frames(error){
  try{return error?.stack?.split('\n').filter(s=>/^\s+at /.test(s)).slice(0,8);}catch{return undefined;}
}
module.exports={project,version,categories,route,levels,uuid,tag,day,frames};
