'use strict';
const fs=require('node:fs/promises');
const {constants}=require('node:fs');
const {randomBytes,createHash}=require('node:crypto');
const {encrypt,decrypt,fail}=require('./db');
const {lookup,directory,accountDir}=require('./storage');
const digest=b=>createHash('sha256').update(b).digest('hex');
const tag=(uid,id,ref)=>'object-key:'+uid+':'+id+':'+ref;
const wrap=(uid,id,ref,key)=>encrypt(tag(uid,id,ref),key);
const unwrap=(uid,row)=>decrypt(tag(uid,row.id,row.locator),row.wrapped_key);
// Keep the public error uniform. Only a short allowlisted cause is logged.
function unavailable(code){
  throw Object.assign(Error('File not available. Check attachments in Backup & restore.'),{status:404,code});
}
const valid=ref=>typeof ref==='string'&&/^\d{4}\/(?:0[1-9]|1[0-2])\/[a-f0-9]{64}$/.test(ref);
function relative(ref){
  if(!valid(ref))fail('Invalid attachment reference.');
  const [year,month,hash]=ref.split('/');
  return year+'/'+month+'/'+hash.slice(0,2)+'/'+hash+'.enc';
}
async function filename(uid,ref,create=false){
  const parts=relative(ref).split('/');
  let parent=await accountDir('uploads',uid,create);
  for(const sub of parts.slice(0,-1)){
    parent+='/'+sub;await directory(parent,create);
  }
  return parent+'/'+parts.at(-1);
}
async function read(uid,ref){
  try{
    const file=await lookup(await filename(uid,ref),p=>fs.open(p,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK));
    try{
      const st=await file.stat();
      if(!st.isFile()||st.size<=28||st.size>10485760+28)unavailable('FILE_DAMAGED');
      const data=await file.readFile();
      if(digest(data)!==ref.slice(-64))unavailable('FILE_DAMAGED');
      return data;
    }finally{await file.close();}
  }catch(e){
    if(e.status===404)throw e;
    unavailable(e.code==='ENOENT'?'FILE_MISSING':'FILE_UNREADABLE');
  }
}
async function load(uid,row){
  const body=await read(uid,row.locator);
  try{return decrypt('receipt:'+row.id,body,unwrap(uid,row));}catch{unavailable('FILE_DECRYPT');}
}
function unlock(id,locator,key,sealed,mime){
  if(digest(sealed)!==locator.slice(-64))throw Error('Invalid encrypted attachment');
  const raw=decrypt('receipt:'+id,sealed,key);
  if(!require('./receipt-format')(raw,mime))fail('A file is damaged or its format does not match the record.');
  return raw;
}
async function verified(uid,row){
  const sealed=await read(uid,row.locator);
  try{unlock(row.id,row.locator,unwrap(uid,row),sealed,row.mime);}
  catch(e){unavailable(e.status===400?'FILE_DAMAGED':'FILE_DECRYPT');}
  return sealed;
}
async function recover(q,uid,id,locator,key,sealed,mime){
  const raw=unlock(id,locator,key,sealed,mime);
  // Reuse a healthy immutable object. For a different account, missing file
  // or damaged object, create a fresh one and let SQL rollback clean it up.
  try{await read(uid,locator);}
  catch(e){if(e.status!==404)throw e;return store(uid,id,raw,q);}
  return {id,locator,wrapped_key:wrap(uid,id,locator,key)};
}
async function store(uid,id,data,q){
  const key=randomBytes(32),sealed=encrypt('receipt:'+id,data,key);
  const locator=new Date().toISOString().slice(0,7).replace('-','/')+'/'+digest(sealed),path=await filename(uid,locator,true);
  const file=await fs.open(path,'wx',0o600);
  try{
    if(process.getuid()===0)await file.chown(1000,1000);
    await file.writeFile(sealed);
    await file.sync();
  }catch(e){await fs.unlink(path).catch(()=>{});throw e;}
  finally{await file.close();}
  q?.onRollback(()=>fs.unlink(path));
  return {id,locator,wrapped_key:wrap(uid,id,locator,key)};
}
async function migrate(db){
  const old=await db.query("SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='files' AND column_name='body'");
  if(!old.rowCount)return;
  // Older installations kept the encrypted payload in bytea. Verify each
  // write off disk before dropping that column in the schema transaction.
  await db.query('DECLARE migrate_files NO SCROLL CURSOR FOR SELECT user_id,id,body FROM files WHERE body IS NOT NULL');
  while(true){
    const {rows}=await db.query('FETCH 8 FROM migrate_files');
    if(!rows.length)break;
    const moved=await Promise.all(rows.map(async({user_id:uid,id,body})=>{
      const raw=decrypt(uid+':file:'+id,body);
      const row=await store(uid,id,raw);
      if(!(await load(uid,row)).equals(raw))throw Error('Attachment verification failed');
      return {...row,uid};
    }));
    for(const r of moved)await db.query('UPDATE files SET locator=$3,wrapped_key=$4 WHERE user_id=$1 AND id=$2',[r.uid,r.id,r.locator,r.wrapped_key]);
  }
  await db.query('CLOSE migrate_files');
  await db.query('ALTER TABLE files DROP COLUMN body');
}
// Keep objects for legacy linked backups. A grace period also protects a ZIP
// that is still being built while a receipt is removed.
async function collect(q,uid){
  const candidates=await q(`SELECT locator FROM unused_files WHERE user_id=$1 AND removal<now() LIMIT 100`,[uid]);
  if(!candidates.length)return;
  await require('./storage').guard('uploads');
  const [locked]=await q('SELECT id FROM users WHERE id=$1 FOR UPDATE SKIP LOCKED',[uid]);
  if(!locked)return;
  for(const {locator} of candidates){
    const args=[uid,locator];
    if((await q('SELECT 1 FROM files WHERE user_id=$1 AND locator=$2',args)).length){
      await q('DELETE FROM unused_files WHERE user_id=$1 AND locator=$2',args);
    }else if((await q('SELECT 1 FROM copy_links WHERE user_id=$1 AND locator=$2',args)).length){
      await q("UPDATE unused_files SET removal=now()+interval '1 day' WHERE user_id=$1 AND locator=$2",args);
    }else{
      try{await fs.unlink(await filename(uid,locator));require('./logs').record('attachment_cleanup');}catch(e){if(e.code!=='ENOENT')throw e;}
      await q('DELETE FROM unused_files WHERE user_id=$1 AND locator=$2',args);
    }
  }
}
module.exports={collect,store,load,read,valid,wrap,unwrap,relative,migrate,filename,verified,recover};
