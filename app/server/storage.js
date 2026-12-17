'use strict';
const fs=require('node:fs/promises');
const {constants}=require('node:fs');
const {dirname}=require('node:path');
const {fail}=require('./db');
const root='/storage';
const uuid=s=>typeof s==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(s);
// Docker Desktop can cache a negative lookup after a file is copied back
// from Windows. Refresh only the missing entry's parent, then retry once.
async function lookup(path,read){
  try{return await read(path);}
  catch(e){
    if(e.code!=='ENOENT')throw e;
    await fs.readdir(dirname(path));
    return read(path);
  }
}
async function directory(path,create){
  if(create)await fs.mkdir(path,{mode:0o700}).catch(e=>{if(e.code!=='EEXIST')throw e;});
  const st=await lookup(path,fs.lstat);
  if(!st.isDirectory())throw Error('Invalid storage directory');
  if(create&&process.getuid()===0&&st.uid!==1000)await fs.chown(path,1000,1000);
}
// IDs are not secrets. A database dump and a copy of the entire storage
// tree keep their pairing, even when the host path or container changes.
const marker=area=>root+(area?'/'+area:'')+'/centlet.storage-id';
const areas=['','uploads','backups'];
let expected=process.env.CENTLET_ACTIVE_STORAGE_ID,initializing=false;
async function readId(area){
  if(area)await directory(root+'/'+area,false);
  const file=await fs.open(marker(area),constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
  try{
    const stat=await file.stat();
    if(!stat.isFile()||stat.size!==37)throw Error();
    return (await file.readFile('utf8')).trim();
  }finally{await file.close();}
}
async function guard(area){
  try{
    if(!expected)expected=(await require('./db').pool.query('SELECT id FROM centlet_storage')).rows[0].id;
    const paths=area===undefined?areas:area==='temp'?['']:['',area];
    if(!uuid(expected)||(await Promise.all(paths.map(readId))).some(id=>id!==expected))throw Error();
  }catch{throw Object.assign(Error('Storage is unavailable. Ask the server owner to check the original storage folder.'),{status:503,code:'STORAGE_MISMATCH'});}
}
async function exists(path){
  try{return (await fs.lstat(path)).isFile();}
  catch(e){if(e.code==='ENOENT')return false;throw e;}
}
// Before an older database has a pairing, require evidence that each
// populated area is really present. No per-file scan on subsequent starts.
async function checkLegacy(db,pending){
  for(const area of areas){
    if(await exists(marker(area))&&(!pending||await readId(area)!==pending))throw Error();
  }
  // The schema owner may have FORCE RLS enabled on external PostgreSQL.
  // These changes are inside the migration and reversed before commit.
  await db.query('ALTER TABLE files NO FORCE ROW LEVEL SECURITY; ALTER TABLE account_copies NO FORCE ROW LEVEL SECURITY');
  const files=await db.query('SELECT DISTINCT user_id FROM files WHERE locator IS NOT NULL');
  const copies=await db.query("SELECT DISTINCT user_id FROM account_copies WHERE status='ready'");
  if((files.rowCount||copies.rowCount)&&!(await exists(root+'/centlet.config')))throw Error();
  for(const [area,rows] of [['uploads',files.rows],['backups',copies.rows]]){
    // Do not adopt another installation's populated area on a fresh setup.
    if(!rows.length){
      const names=await fs.readdir(root+'/'+area).catch(e=>{if(e.code!=='ENOENT')throw e;return [];});
      if(names.some(uuid)&&!(await db.query('SELECT 1 FROM users LIMIT 1')).rowCount)throw Error();
    }
    let evidence=false;
    for(const row of rows){
      // An individual receipt may already be missing. Look for the
      // matching account directory instead of requiring its latest file.
      try{await directory(root+'/'+area+'/'+row.user_id,false);evidence=true;break;}
      catch(e){if(e.code!=='ENOENT')throw e;}
    }
    if(rows.length&&!evidence)throw Error();
  }
}
async function bind(db){
  const {rows:[binding]}=await db.query('SELECT id,paired FROM centlet_storage');
  try{
    await directory(root,false);
    if(binding?.paired){
      expected=binding.id;
      await guard();
    }else{
      await checkLegacy(db,binding?.id);
      expected=binding?.id||require('node:crypto').randomUUID();
      if(!binding)await db.query('INSERT INTO centlet_storage VALUES(true,$1,false)',[expected]);
      initializing=true;
    }
  }catch{throw Object.assign(Error('Check storage mount'),{code:'STORAGE_MISMATCH'});}
  await prepare();
  return expected;
}
// Only publish markers after the schema commit. A failed migration leaves
// no orphan marker, and an interrupted first pairing resumes with the same ID.
async function finishBinding(db){
  if(initializing){
    for(const area of areas){
      if(await exists(marker(area)))continue;
      const file=await fs.open(marker(area),'wx',0o644);
      try{await file.writeFile(expected+'\n');await file.sync();}
      finally{await file.close();}
    }
    await guard();
    await db.query('UPDATE centlet_storage SET paired=true WHERE id=$1',[expected]);
    initializing=false;
  }
}
async function prepare(){
  await directory(root,false);
  await directory(root+'/logs',true).catch(()=>console.warn('Check host log directory permissions.'));
  for(const name of ['uploads','backups','temp','scripts'])await directory(root+'/'+name,true);
  const marker=root+'/centlet.config';
  const content='Centlet storage v1\nuploads = uploads\nbackups = backups\ntemporary = temp\n';
  await fs.writeFile(marker,content,{mode:0o600,flag:'wx'}).catch(e=>{if(e.code!=='EEXIST')throw e;});
}
async function accountDir(area,uid,create=false){
  if(!['uploads','backups','temp'].includes(area)||!uuid(uid))fail();
  if(create&&!initializing)await guard(area);
  const parent=root+'/'+area;
  await directory(parent,false);
  const path=parent+'/'+uid;
  await directory(path,create);
  return path;
}
async function archivePath(uid,cid,temp,create){
  if(!uuid(cid))fail();
  return await accountDir(temp?'temp':'backups',uid,create)+'/'+cid+'.zip.enc';
}
async function checkArchive(uid,cid,bytes){
  try{
    const stat=await lookup(await archivePath(uid,cid,false,false),fs.lstat);
    if(!stat.isFile()||stat.size!==bytes+28*Math.ceil(bytes/PART))throw Error();
  }catch{fail('This backup is missing or incomplete. Check the storage folder.',409);}
}
// Each fixed-size block has its own nonce and authentication tag. The server
// can read the ZIP directory without buffering or decrypting a whole archive.
const PART=1024*1024,STRIDE=PART+28;
async function writeBlock(uid,cid,n,buffer,temp){
  const path=await archivePath(uid,cid,temp,true);
  const handle=await fs.open(path,constants.O_CREAT|constants.O_WRONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK,0o600);
  try{
    const position=n*STRIDE;
    const stat=await handle.stat();
    if(!stat.isFile()||stat.size<position)throw Error('Incomplete archive');
    if(stat.size>position)await handle.truncate(position);
    let offset=0;
    while(offset<buffer.length){
      const {bytesWritten}=await handle.write(buffer,offset,buffer.length-offset,position+offset);
      if(!bytesWritten)throw Error('Storage write failed');
      offset+=bytesWritten;
    }
  }finally{await handle.close();}
}
async function sync(uid,cid){
  const h=await fs.open(await archivePath(uid,cid,false,false),constants.O_RDONLY|constants.O_NOFOLLOW);
  try{await h.sync();}finally{await h.close();}
}
async function readBlock(uid,cid,n,temp){
  const path=await archivePath(uid,cid,temp,false);
  const handle=await lookup(path,p=>fs.open(p,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK));
  try{
    const stat=await handle.stat(),position=n*STRIDE;
    if(!stat.isFile()||stat.size<=position)throw Error('Invalid archive');
    const buf=Buffer.allocUnsafe(Math.min(STRIDE,stat.size-position));
    let offset=0;
    while(offset<buf.length){
      const {bytesRead}=await handle.read(buf,offset,buf.length-offset,position+offset);
      if(!bytesRead)throw Error('Truncated archive');
      offset+=bytesRead;
    }
    return buf;
  }finally{await handle.close();}
}
async function remove(uid,cid,temp){
  await guard(temp?'temp':'backups');
  try{await fs.unlink(await archivePath(uid,cid,temp,false));}catch(e){if(e.code!=='ENOENT')throw e;}
}
function removeAfterCommit(q,uid,rows){
  for(const row of rows)q.afterCommit(()=>remove(uid,row.id,row.status==='upload'));
}
module.exports={lookup,bind,finishBinding,guard,accountDir,directory,writeBlock,sync,readBlock,remove,removeAfterCommit,archivePath,checkArchive,PART};
