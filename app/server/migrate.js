'use strict';
const {Client}=require('pg');
const {readFileSync:read}=require('node:fs');
const {createHmac}=require('node:crypto');
const {setTimeout:wait}=require('node:timers/promises');

async function connect(password){
  const deadline=Date.now()+90000;
  while(true){
    const db=new Client({host:'db',user:'postgres',database:'centlet',password,connectionTimeoutMillis:3000});
    try{
      await db.connect();
      return db;
    }catch(error){
      await db.end().catch(()=>{});
      if(error.code==='28P01'||Date.now()>=deadline)throw error;
      await wait(1000);
    }
  }
}
async function migrate(dir){
  const db=await connect(read(dir+'/admin/password','utf8').trim());
  try{
    await applySchema(db);
  }catch(error){
    await db.query('ROLLBACK').catch(()=>{});
    throw error;
  }finally{
    await db.end();
  }
}
async function applySchema(db){
  const pw=read('/keys/database','utf8').trim();
  if(!/^[a-f0-9]{64}$/.test(pw)) throw Error();
  await db.query(`BEGIN;
    SET LOCAL lock_timeout='30s';
    SELECT pg_advisory_xact_lock(743191846);
    REVOKE CREATE ON SCHEMA public FROM PUBLIC;
    CREATE TABLE IF NOT EXISTS key_check(singleton boolean PRIMARY KEY CHECK(singleton),proof text NOT NULL);
    DO $$ BEGIN
      IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='centlet_app') THEN CREATE ROLE centlet_app; END IF;
    END $$;
    ALTER ROLE centlet_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD '${pw}';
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
    GRANT SELECT,INSERT,UPDATE,DELETE ON users,sessions,challenges,limits,mail,preferences,records,files,account_copies,copy_links,unused_files TO centlet_app;
  `);
  const proof=createHmac('sha256',Buffer.from(read('/keys/master','utf8').trim(),'hex')).update('centlet-key-check').digest('hex');
  await db.query('INSERT INTO key_check VALUES(true,$1) ON CONFLICT DO NOTHING',[proof]);
  if(!(await db.query('SELECT 1 FROM key_check WHERE proof=$1',[proof])).rowCount){
    throw Object.assign(Error(),{code:'RESTORE_ORIGINAL_MASTER_KEY'});
  }
  await require('./attachments').migrate(db);
  await db.query('ALTER TABLE files ALTER COLUMN locator SET NOT NULL, ALTER COLUMN wrapped_key SET NOT NULL');
  for(const table of ['preferences','records','files','account_copies','copy_links','unused_files']){
    const check="user_id = nullif(current_setting('centlet.uid', true),'')::uuid";
    await db.query(`ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY;
      ALTER TABLE ${table} FORCE ROW LEVEL SECURITY;
      DROP POLICY IF EXISTS private_account ON ${table};
      CREATE POLICY private_account ON ${table} TO centlet_app USING (${check}) WITH CHECK (${check});`);
  }
  await db.query(read(__dirname+'/audit.sql','utf8'));
  await db.query(`ALTER TABLE account_copies ADD COLUMN IF NOT EXISTS request_id uuid;
    ALTER TABLE mail ADD COLUMN IF NOT EXISTS request_id uuid;
    CREATE TABLE IF NOT EXISTS centlet_release(singleton boolean PRIMARY KEY CHECK(singleton),version text NOT NULL)`);
  const previous=await db.query('SELECT 1 FROM centlet_release');
  const updated=await db.query(`INSERT INTO centlet_release VALUES(true,$1)
    ON CONFLICT(singleton) DO UPDATE SET version=excluded.version WHERE centlet_release.version<>excluded.version`,
    [require('../package.json').version]);
  await db.query('COMMIT');
  if(previous.rowCount&&updated.rowCount&&process.send)process.send('updated');
}
module.exports={migrate};
