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
  try{await fs.unlink(await archivePath(uid,cid,temp,false));}catch(e){if(e.code!=='ENOENT')throw e;}
}
function removeAfterCommit(q,uid,rows){
  for(const row of rows)q.afterCommit(()=>remove(uid,row.id,row.status==='upload'));
}
module.exports={lookup,prepare,accountDir,directory,writeBlock,sync,readBlock,remove,removeAfterCommit,archivePath,PART};
