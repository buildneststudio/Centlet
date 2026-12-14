// Add index and session volume without inventing a shared password. These
// dormant synthetic accounts cannot sign in. Real logins use signins.cjs.
'use strict';
const {pool,mailConfig,transaction}=require('./server/db');
if(process.env.SITE!=='http://localhost:4195'||mailConfig().mode!=='test'||process.env.CENTLET_SYNTHETIC!=='yes')throw Error('Disposable QA only');
async function main(){
  const t=Date.now();
  for(let i=0;i<100;i++){
    await transaction(async q=>{
      await q(`DO $fixtures$
        DECLARE uid uuid;
        BEGIN
          FOR uid IN
            INSERT INTO users(email,username,pass)
              SELECT 'population-'||n||'@example.test','Test account '||n,'disabled-'||gen_random_uuid()||gen_random_uuid()||gen_random_uuid()
              FROM generate_series(${i*1000+1},${(i+1)*1000}) n
              ON CONFLICT(email) DO NOTHING RETURNING id
          LOOP
            PERFORM set_config('centlet.uid',uid::text,true);
            INSERT INTO preferences(user_id) VALUES(uid);
            INSERT INTO sessions(token,user_id) VALUES(encode(sha256(gen_random_uuid()::text::bytea),'hex'),uid);
          END LOOP;
        END $fixtures$`);
    });
  }
  const {rows:[stats]}=await pool.query(`SELECT count(*)::int AS accounts,count(s.token)::int AS sessions
    FROM users u LEFT JOIN sessions s ON s.user_id=u.id WHERE u.email LIKE 'population-%@example.test'`);
  if(stats.accounts!==100000||stats.sessions!==100000)throw Error('Fixture counts');
  console.log(stats,'ms',Date.now()-t);
}
main().catch(e=>{console.error('Population check failed',e.code||e.name);process.exitCode=1;}).finally(()=>pool.end());
