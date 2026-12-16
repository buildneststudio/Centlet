'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const {initialize}=require('../../app/server/init');

function fixture(t){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'centlet-init-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  for(const name of ['app','admin'])fs.mkdirSync(path.join(root,name));
  for(const name of ['admin/password','app/master','app/database']){
    fs.writeFileSync(path.join(root,name),'a'.repeat(64));
  }
  fs.writeFileSync(path.join(root,'app/mail.json'),'{"mode":"test"}');
  return root;
}

test('a restart keeps the same credentials and mail configuration',t=>{
  const root=fixture(t);
  initialize(root);
  for(const name of ['admin/password','app/master','app/database']){
    assert.equal(fs.readFileSync(path.join(root,name),'utf8'),'a'.repeat(64));
  }
  assert.equal(fs.readFileSync(path.join(root,'app/mail.json'),'utf8'),'{"mode":"test"}');
});

test('a partial restore cannot silently replace a missing master key',t=>{
  const root=fixture(t),master=path.join(root,'app/master');
  fs.unlinkSync(master);
  assert.throws(()=>initialize(root));
  assert.equal(fs.existsSync(master),false);
});

test('external mode needs the original encryption key but no bundled database credentials',t=>{
  const root=fixture(t);
  for(const pathName of ['admin/password','app/database'])fs.unlinkSync(path.join(root,pathName));
  initialize(root,true);
  assert.equal(fs.readFileSync(path.join(root,'app/master'),'utf8'),'a'.repeat(64));
  assert.equal(fs.existsSync(path.join(root,'admin/password')),false);
  assert.throws(()=>initialize(root));
  fs.unlinkSync(path.join(root,'app/master'));
  assert.throws(()=>initialize(root,true));
});

test('setup rejects corrupt keys and unknown mail modes',t=>{
  const root=fixture(t);
  fs.writeFileSync(path.join(root,'app/database'),'broken');
  assert.throws(()=>initialize(root),/Invalid key/);
  fs.writeFileSync(path.join(root,'app/database'),'a'.repeat(64));
  fs.writeFileSync(path.join(root,'app/mail.json'),'{"mode":"invalid"}');
  assert.throws(()=>initialize(root),/Invalid mail mode/);
});
