// Run on the host with Docker Compose installed. No server or containers required.
'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const {mkdtempSync,writeFileSync,readFileSync,unlinkSync,rmdirSync}=require('node:fs');
const {join,resolve}=require('node:path');
const {tmpdir}=require('node:os');
const {databaseSettings}=require('../../app/server/postgres');
const root=resolve(__dirname,'../..');
const template=readFileSync(join(root,'.env.example'),'utf8');
const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>
  !/^(CENTLET_|SMTP_|TELEGRAM_|COMPOSE_)/i.test(k)));
function render(t,settings,isolated=false){
  const dir=mkdtempSync(join(tmpdir(),'centlet-compose-'));
  const file=join(dir,'test.env');
  writeFileSync(file,settings);
  t.after(()=>{unlinkSync(file);rmdirSync(dir);});
  const args=['compose','-p','centlet-config-test','--env-file',file,'-f','compose.yaml'];
  if(isolated)args.push('-f','tests/load/compose.yaml');
  return JSON.parse(execFileSync('docker',[...args,'config','--format','json'],
    {cwd:root,env,encoding:'utf8',windowsHide:true,timeout:15000})).services;
}
const external=template.replace(/^CENTLET_DB_HOST=.*$/m,'CENTLET_DB_HOST=host.docker.internal')
  .replace(/^CENTLET_DB_PORT=.*$/m,'CENTLET_DB_PORT=5432')
  .replace(/^CENTLET_DB_NAME=.*$/m,'CENTLET_DB_NAME=centlet')
  .replace(/^CENTLET_DB_USER=.*$/m,'CENTLET_DB_USER=centlet')
  .replace(/^CENTLET_DB_PASSWORD=.*$/m,()=>"CENTLET_DB_PASSWORD='sample$literal# :@/'");
test('blank and legacy .env files keep the same database, keys and uploads',t=>{
  for(const contents of [template,'CENTLET_ALLOW_SIGNUPS=false\n']){
    const {db,web}=render(t,contents);
    assert.equal(db.scale??1,1);
    assert.equal(databaseSettings(web.environment),null);
    const mounts=Object.fromEntries(web.volumes.map(v=>[v.target,v.source.replaceAll('\\','/')]));
    assert.ok(mounts['/keys'].endsWith('/.centlet/centlet-config-test/app'));
    assert.ok(mounts['/storage'].endsWith('/storage'));
  }
});
test('editing only five fields selects external mode with one host backup folder',t=>{
  const {db,web}=render(t,external);
  assert.equal(db.scale,0);
  const config=databaseSettings(web.environment);
  assert.equal(config.host,'host.docker.internal');
  // Compose may re-escape dollar signs for another round of interpolation
  // in config output. The running container gets a single literal dollar.
  assert.equal(config.password.replaceAll('$$','$'),'sample$literal# :@/');
  const paths=Object.fromEntries(web.volumes.map(v=>[v.target,v.source.replaceAll('\\','/')]));
  assert.ok(paths['/storage'].endsWith('/storage/files'));
  assert.equal(paths['/keys'],paths['/storage'].replace(/files$/,'private/app'));
  assert.equal(web.volumes.find(v=>v.target==='/keys').read_only,true);
});
test('capacity tests cannot inherit an external database or its credentials',t=>{
  const {db,web}=render(t,external,true);
  assert.equal(db.scale??1,1);
  assert.equal(databaseSettings(web.environment),null);
  assert.ok(web.volumes.every(v=>!v.source.includes('storage/private')));
});
