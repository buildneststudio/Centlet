'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {databaseSettings}=require('../../app/server/postgres');
const ext={CENTLET_DB_HOST:'host.docker.internal',CENTLET_DB_NAME:'centlet',
  CENTLET_DB_USER:'ledger_app',CENTLET_DB_PASSWORD:'p@$$:?# /% '};
const split={...ext,CENTLET_DB_OWNER:'ledger_owner',CENTLET_DB_OWNER_PASSWORD:'owner-secret'};

test('the original installation stays bundled and never guesses between two databases',()=>{
  assert.equal(databaseSettings({}),null);
  assert.equal(databaseSettings({CENTLET_BUNDLED_DB:'1',CENTLET_DB_PASSWORD:'',CENTLET_DB_HOST:''}),null);
  assert.throws(()=>databaseSettings({...ext,CENTLET_BUNDLED_DB:'1'}),/automatic/);
  assert.throws(()=>databaseSettings({CENTLET_DB_NAME:'centlet'}),/HOST/);
  for(const mode of ['0','2','false'])assert.throws(()=>databaseSettings({CENTLET_BUNDLED_DB:mode}),/automatic/);
});

test('setting only the external host and database credentials selects a single dedicated login',()=>{
  const config=databaseSettings(ext);
  assert.equal(config.ssl,false);
  assert.equal(config.port,5432);
  assert.deepEqual(databaseSettings(ext,true),config);
  assert.deepEqual(databaseSettings({...ext,CENTLET_BUNDLED_DB:'0'}),config);
  assert.throws(()=>databaseSettings({...ext,CENTLET_DB_OWNER_PASSWORD:'stray'}),/OWNER/);
});

test('external PostgreSQL preserves literal passwords and separates setup and app permissions',()=>{
  const env={...split,CENTLET_DB_SSL:'disable',CENTLET_DB_PORT:'6543'};
  const runtime=databaseSettings({...env,CENTLET_DB_OWNER_PASSWORD:undefined});
  assert.deepEqual(runtime,{host:'host.docker.internal',port:6543,database:'centlet',ssl:false,
    options:'-c search_path=public',user:'ledger_app',password:ext.CENTLET_DB_PASSWORD});
  assert.deepEqual(databaseSettings(env,true),{...runtime,user:'ledger_owner',password:split.CENTLET_DB_OWNER_PASSWORD});
  const secure=databaseSettings({...ext,CENTLET_DB_HOST:'db.example.test'});
  assert.equal(secure.port,5432);
  assert.equal(secure.ssl.rejectUnauthorized,true);
  assert.equal(secure.ssl.servername,'db.example.test');
});

test('missing or invalid connection settings fail closed and keep credentials out of errors',()=>{
  const invalid=[{HOST:''},{HOST:'postgres://user:secret@server/db'},{HOST:'/tmp'},{HOST:'10.0.0.1'},
    {PORT:'0'},{PORT:'65536'},{PORT:'3.14'},{NAME:'postgres'},{NAME:'template1'},{NAME:''},
    {USER:'postgres'},{USER:'public'},{USER:'pg_read_all_data'},{OWNER:ext.CENTLET_DB_USER},
    {USER:'demo";--'},{PASSWORD:' '},{OWNER_PASSWORD:''},{SSL:'require'}];
  for(const entry of invalid){
    const [[key,value]]=Object.entries(entry);
    const env={...split,['CENTLET_DB_'+key]:value};
    assert.throws(()=>{databaseSettings(env);databaseSettings(env,true);},error=>{
      assert.ok(!error.message.includes('secret')&&!error.message.includes(ext.CENTLET_DB_PASSWORD));
      return true;
    });
  }
});
