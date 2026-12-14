'use strict';
// Initialization uses /provision before the web service starts.
const fs=require('node:fs');
const {randomBytes}=require('node:crypto');
const {join}=require('node:path');
const root='/provision/data';

function initialize(dir){
  const files=['admin/password','app/master','app/database','app/mail.json'];
  for(const subdir of ['app','admin']){
    const path=join(dir,subdir);
    fs.mkdirSync(path,{recursive:true});
    if(!fs.lstatSync(path).isDirectory())throw Error('Unexpected key directory');
  }
  const existing=files.filter(name=>fs.existsSync(join(dir,name)));
  if(existing.length===0){
    // Publish the password last so PostgreSQL never reads a half-written file.
    const create=(name,content,uid)=>{
      const path=join(dir,name),tmp=path+'.'+randomBytes(10).toString('hex');
      fs.writeFileSync(tmp,content,{flag:'wx',mode:0o600});
      fs.chmodSync(tmp,name.endsWith('json')?0o600:0o400);
      fs.chownSync(tmp,uid,uid);
      fs.renameSync(tmp,path);
    };
    create('app/master',randomBytes(32).toString('hex'),1000);
    create('app/database',randomBytes(32).toString('hex'),1000);
    create('app/mail.json',JSON.stringify({mode:'test',host:'',port:465,user:'',password:'',from:''},null,2),1000);
    create('admin/password',randomBytes(32).toString('hex'),0);
  }
  for(const name of files){
    const path=join(dir,name);
    if(!fs.lstatSync(path).isFile())throw Error('Expected a private file');
    const text=fs.readFileSync(path,'utf8').trim();
    if(name.endsWith('json')){
      if(!['test','smtp'].includes(JSON.parse(text).mode)) throw Error('Invalid mail mode');
    }else if(!/^[a-f0-9]{64}$/.test(text)) throw Error('Invalid key');
  }
}

if(require.main===module){
  try{
    initialize(root);
    if(process.argv[2]!=='--keys-only')require('./migrate').migrate(root).catch(err=>{
      process.send?.({migrationCode:err.code});
      const reason=err.code==='RESTORE_ORIGINAL_MASTER_KEY'||err.code==='28P01'
        ? 'Restore the original private folder for this database.'
        : 'Check the PostgreSQL service and database logs.';
      console.error('Database setup failed.',reason);
      process.exitCode=1;
    });
  }catch(error){
    const reason=['EACCES','EPERM','ENOENT','EROFS'].includes(error.code)?error.code:'invalid configuration';
    console.error('Private folder error ('+reason+'). Check permissions and restore any missing files.');
    process.exitCode=1;
  }
}
module.exports={initialize};
