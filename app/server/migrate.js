'use strict';
const {Client,escapeIdentifier}=require('pg');
const {readFileSync:read,existsSync}=require('node:fs');
const {createHmac}=require('node:crypto');
const {setTimeout:wait}=require('node:timers/promises');
const {databaseSettings}=require('./postgres');

async function connect(options){
  const deadline=Date.now()+90000;
  while(true){
    const db=new Client({...options,connectionTimeoutMillis:5000});
    try{
      await db.connect();
      return db;
    }catch(error){
      await db.end().catch(()=>{});
      if(['28P01','28000','3D000','42501'].includes(error.code)||Date.now()>=deadline)throw error;
      await wait(1000);
    }
  }
}
function rejectSetup(code){throw Object.assign(Error(),{code});}

// PostgreSQL roles belong to the whole cluster. Never create, change or grant
// membership of a role on an operator's server, even during an upgrade.
async function verifyLogin(db,options,owner){
  const {rows:[login]}=await db.query(`SELECT current_user AS role, current_database() AS name,
      d.datdba=r.oid AS owns, r.rolsuper OR r.rolcreaterole OR r.rolcreatedb OR
      r.rolreplication OR r.rolbypassrls OR EXISTS(
        SELECT FROM pg_auth_members WHERE member=r.oid
      ) AS privileged
    FROM pg_roles r JOIN pg_database d ON d.datname=current_database()
    WHERE r.rolname=current_user`);
  if(!login||login.role!==options.user||login.name!==options.database||login.privileged||login.owns!==owner)
    rejectSetup('UNSAFE_ROLE');
}
async function prepareExternal(db,owner,app,initialize){
  await verifyLogin(db,owner,true);
  if(app.user!==owner.user){
    const runtime=await connect(app);
    try{await verifyLogin(runtime,app,false);}finally{await runtime.end();}
  }
  const {rows:[target]}=await db.query(`SELECT to_regclass('public.key_check') IS NOT NULL AS installed,
    EXISTS(SELECT FROM pg_class WHERE relnamespace='public'::regnamespace)
    OR EXISTS(SELECT FROM pg_proc WHERE pronamespace='public'::regnamespace)
    OR EXISTS(SELECT FROM pg_namespace WHERE nspname <> 'public'
      AND nspname <> 'information_schema' AND left(nspname,3)<>'pg_') AS occupied`);
  if(!target.installed&&target.occupied)rejectSetup('UNSAFE_DATABASE');
  if(target.installed){
    if(!existsSync('/keys/master'))rejectSetup('RESTORE_ORIGINAL_MASTER_KEY');
    await verifyKey(db);
    // The owner cannot read legacy rows protected by forced RLS.
    if((await db.query("SELECT FROM pg_attribute WHERE attrelid=to_regclass('public.files') AND attname='body' AND NOT attisdropped")).rowCount)
      rejectSetup('LEGACY_FILES');
  }
  initialize();
}
function keyProof(){
  return createHmac('sha256',Buffer.from(read('/keys/master','utf8').trim(),'hex')).update('centlet-key-check').digest('hex');
}
async function verifyKey(db){
  if(!(await db.query('SELECT 1 FROM public.key_check WHERE proof=$1',[keyProof()])).rowCount)
    rejectSetup('RESTORE_ORIGINAL_MASTER_KEY');
}
async function migrate(dir,initialize){
  const app=databaseSettings();
  const owner=databaseSettings(process.env,true)||{host:'db',user:'postgres',database:'centlet',
    password:read(dir+'/admin/password','utf8').trim()};
  const db=await connect(owner);
  try{
    await db.query(`BEGIN;
      SET LOCAL lock_timeout='30s';
      SELECT pg_advisory_xact_lock(743191846);`);
    if(app)await prepareExternal(db,owner,app,initialize);
    else await setupBundledLogin(db);
    await applySchema(db,escapeIdentifier(app?.user||'centlet_app'),app?.user===owner.user);
  }catch(error){
    await db.query('ROLLBACK').catch(()=>{});
    throw error;
  }finally{
    await db.end();
  }
}
async function setupBundledLogin(db){
  const pw=read('/keys/database','utf8').trim();
  if(!/^[a-f0-9]{64}$/.test(pw)) throw Error();
  await db.query(`DO $$ BEGIN
      IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='centlet_app') THEN CREATE ROLE centlet_app; END IF;
    END $$;
    ALTER ROLE centlet_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD '${pw}';`);
}
async function applySchema(db,role,singleLogin){
  await db.query(`REVOKE CREATE ON SCHEMA public FROM PUBLIC;
    GRANT USAGE ON SCHEMA public TO ${role};
    CREATE TABLE IF NOT EXISTS key_check(singleton boolean PRIMARY KEY CHECK(singleton),proof text NOT NULL);
    CREATE TABLE IF NOT EXISTS users(
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text UNIQUE NOT NULL, username text NOT NULL,
      pass text NOT NULL, factor text, last_step bigint NOT NULL DEFAULT -1, recovery text[] NOT NULL DEFAULT '{}',
      generation int NOT NULL DEFAULT 1, ready boolean NOT NULL DEFAULT false, created timestamptz DEFAULT now());
    CREATE TABLE IF NOT EXISTS sessions(
      token text PRIMARY KEY,user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
      created timestamptz NOT NULL DEFAULT now(), touched timestamptz NOT NULL DEFAULT now(),
      active timestamptz NOT NULL DEFAULT now(),pin text,minutes int DEFAULT 5,locked boolean DEFAULT false,
      strikes integer NOT NULL DEFAULT 0);
    CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);
    CREATE TABLE IF NOT EXISTS challenges(
      token text PRIMARY KEY, purpose text NOT NULL,email text NOT NULL, code text, step text NOT NULL,
      generation int, expires timestamptz NOT NULL DEFAULT now()+interval '10 minutes', payload text);
    CREATE TABLE IF NOT EXISTS limits(bucket text PRIMARY KEY,hits integer NOT NULL,until_at timestamptz NOT NULL);
    CREATE TABLE IF NOT EXISTS mail(
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), token text REFERENCES challenges ON DELETE CASCADE,
      body text NOT NULL, created timestamptz DEFAULT now(), next_attempt timestamptz DEFAULT now(), attempts int DEFAULT 0);
    CREATE TABLE IF NOT EXISTS preferences(
      user_id uuid PRIMARY KEY REFERENCES users ON DELETE CASCADE, rev integer NOT NULL DEFAULT 0,
      settings jsonb NOT NULL DEFAULT '{}', messages jsonb NOT NULL DEFAULT '{}', telegram text,
      email_day date, tg_day date);
    CREATE TABLE IF NOT EXISTS records(
      user_id uuid REFERENCES users ON DELETE CASCADE, kind text, id text, position int NOT NULL,
      body text NOT NULL, fingerprint text NOT NULL, PRIMARY KEY(user_id,kind,id));
    CREATE INDEX IF NOT EXISTS records_by_position ON records(user_id,kind,position);
    ALTER TABLE records ADD COLUMN IF NOT EXISTS reminder_read text;
    ALTER TABLE records ADD COLUMN IF NOT EXISTS warranty_due text;
    ALTER TABLE records ADD COLUMN IF NOT EXISTS warranty_read text;
    ALTER TABLE records ADD COLUMN IF NOT EXISTS warranty_email_sent text;
    ALTER TABLE records ADD COLUMN IF NOT EXISTS warranty_tg_sent text;
    CREATE INDEX IF NOT EXISTS warranty_reminders ON records(user_id,warranty_due) WHERE warranty_due IS NOT NULL;
    CREATE TABLE IF NOT EXISTS files(
      user_id uuid REFERENCES users ON DELETE CASCADE, id uuid, mime text NOT NULL,
      locator text NOT NULL, wrapped_key bytea NOT NULL, PRIMARY KEY(user_id,id));
    ALTER TABLE files ADD COLUMN IF NOT EXISTS locator text;
    ALTER TABLE files ADD COLUMN IF NOT EXISTS wrapped_key bytea;
    ALTER TABLE files ADD COLUMN IF NOT EXISTS thumbnail bytea;
    ALTER TABLE preferences ADD COLUMN IF NOT EXISTS last_restore jsonb;
    ALTER TABLE preferences ADD COLUMN IF NOT EXISTS last_check jsonb;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS maintenance text;
    CREATE INDEX IF NOT EXISTS pending_maintenance ON users(id) WHERE maintenance IS NOT NULL;
    CREATE INDEX IF NOT EXISTS object_lookup ON files(user_id,locator);
    ALTER TABLE users ADD COLUMN IF NOT EXISTS copy_due timestamptz;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS copy_pending boolean NOT NULL DEFAULT false;
    CREATE INDEX IF NOT EXISTS scheduled_copies ON users(copy_due) WHERE copy_due IS NOT NULL;
    CREATE INDEX IF NOT EXISTS pending_copies ON users(id) WHERE copy_pending;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS copy_expiry timestamptz;
    CREATE INDEX IF NOT EXISTS expiring_uploads ON users(copy_expiry) WHERE copy_expiry IS NOT NULL;
    ALTER TABLE preferences ADD COLUMN IF NOT EXISTS copy_plan jsonb;
    CREATE TABLE IF NOT EXISTS account_copies(
      user_id uuid REFERENCES users ON DELETE CASCADE, id uuid DEFAULT gen_random_uuid(),
      created timestamptz NOT NULL DEFAULT now(), automatic boolean NOT NULL,
      attachments boolean NOT NULL, status text NOT NULL DEFAULT 'queued',
      bytes bigint NOT NULL DEFAULT 0, entries integer NOT NULL DEFAULT 0, receipts integer NOT NULL DEFAULT 0,
      PRIMARY KEY(user_id,id));
    ALTER TABLE account_copies ADD COLUMN IF NOT EXISTS failure text;
    CREATE TABLE IF NOT EXISTS copy_progress(
      user_id uuid,copy_id uuid,progress jsonb NOT NULL,updated timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY(user_id,copy_id),FOREIGN KEY(user_id,copy_id) REFERENCES account_copies ON DELETE CASCADE);
    CREATE TABLE IF NOT EXISTS copy_links(
      user_id uuid,copy_id uuid,locator text NOT NULL,PRIMARY KEY(user_id,copy_id,locator),
      FOREIGN KEY(user_id,copy_id) REFERENCES account_copies ON DELETE CASCADE);
    CREATE INDEX IF NOT EXISTS copy_lookup ON copy_links(user_id,locator);
    CREATE TABLE IF NOT EXISTS unused_files(
      user_id uuid,locator text,removal timestamptz DEFAULT now()+interval '1 day',PRIMARY KEY(user_id,locator));
    CREATE INDEX IF NOT EXISTS unused_expiry ON unused_files(removal);
    CREATE OR REPLACE FUNCTION mark_unused() RETURNS trigger LANGUAGE plpgsql AS $cleanup$
    BEGIN
      INSERT INTO unused_files(user_id,locator) VALUES(OLD.user_id,OLD.locator)
      ON CONFLICT(user_id,locator) DO UPDATE SET removal=excluded.removal;
      RETURN OLD;
    END $cleanup$;
    DROP TRIGGER IF EXISTS detach ON files;
    CREATE TRIGGER detach AFTER DELETE ON files FOR EACH ROW EXECUTE FUNCTION mark_unused();
    GRANT SELECT,INSERT,UPDATE,DELETE ON users,sessions,challenges,limits,mail,preferences,records,files,account_copies,copy_progress,copy_links,unused_files TO ${role};
  `);
  await db.query('INSERT INTO key_check VALUES(true,$1) ON CONFLICT DO NOTHING',[keyProof()]);
  await verifyKey(db);
  await db.query(`CREATE TABLE IF NOT EXISTS centlet_storage(singleton boolean PRIMARY KEY CHECK(singleton),id uuid NOT NULL);
    ALTER TABLE centlet_storage ADD COLUMN IF NOT EXISTS paired boolean NOT NULL DEFAULT true;
    GRANT SELECT ON centlet_storage TO ${role};
    ALTER TABLE account_copies ADD COLUMN IF NOT EXISTS verified boolean NOT NULL DEFAULT false`);
  const storageId=await require('./storage').bind(db);
  await require('./attachments').migrate(db);
  await db.query('ALTER TABLE files ALTER COLUMN locator SET NOT NULL, ALTER COLUMN wrapped_key SET NOT NULL');
  for(const table of ['preferences','records','files','account_copies','copy_progress','copy_links','unused_files']){
    const check="user_id = nullif(current_setting('centlet.uid', true),'')::uuid";
    await db.query(`ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY;
      ALTER TABLE ${table} FORCE ROW LEVEL SECURITY;
      DROP POLICY IF EXISTS private_account ON ${table};
      CREATE POLICY private_account ON ${table} TO ${role} USING (${check}) WITH CHECK (${check});`);
  }
  await db.query(read(__dirname+'/audit.sql','utf8').replaceAll('centlet_app',role));
  // With one external login, the trigger and the app run as the same role.
  // Limit writes to the trigger's columns and enforce its context with RLS.
  // A separate owner remains the stronger option against schema changes.
  await db.query('DROP POLICY IF EXISTS audit_trigger_insert ON public.financial_audit');
  if(singleLogin){
    await db.query(`ALTER TABLE public.financial_audit FORCE ROW LEVEL SECURITY;
      GRANT INSERT(user_id,operation,kind,record_id,source,request_id,previous,current_value)
        ON public.financial_audit TO ${role};
      CREATE POLICY audit_trigger_insert ON public.financial_audit FOR INSERT TO ${role}
        WITH CHECK (pg_trigger_depth() > 0);`);
  }else{
    await db.query('ALTER TABLE public.financial_audit NO FORCE ROW LEVEL SECURITY');
  }
  await db.query(`ALTER TABLE account_copies ADD COLUMN IF NOT EXISTS request_id uuid;
    ALTER TABLE mail ADD COLUMN IF NOT EXISTS request_id uuid;
    CREATE TABLE IF NOT EXISTS centlet_release(singleton boolean PRIMARY KEY CHECK(singleton),version text NOT NULL)`);
  const previous=await db.query('SELECT 1 FROM centlet_release');
  const updated=await db.query(`INSERT INTO centlet_release VALUES(true,$1)
    ON CONFLICT(singleton) DO UPDATE SET version=excluded.version WHERE centlet_release.version<>excluded.version`,
    [require('../package.json').version]);
  await db.query('COMMIT');
  await require('./storage').finishBinding(db);
  process.send?.({storageId});
  if(previous.rowCount&&updated.rowCount&&process.send)process.send('updated');
}
module.exports={migrate};
