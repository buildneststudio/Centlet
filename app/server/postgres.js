'use strict';
const {isIP}=require('node:net');
const {existsSync,readFileSync}=require('node:fs');

// An incomplete external configuration must never select a different database.
function databaseSettings(env=process.env,owner=false){
  const external=!!env.CENTLET_DB_HOST;
  if(env.CENTLET_BUNDLED_DB&&env.CENTLET_BUNDLED_DB!==(external?'0':'1'))
    throw Error('Restore the automatic database settings below CENTLET_DB_HOST from .env.example.');
  if(!external){
    if(Object.keys(env).some(k=>k.startsWith('CENTLET_DB_')&&env[k]))
      throw Error('Set CENTLET_DB_HOST for external PostgreSQL or clear the remaining CENTLET_DB_ settings.');
    return null;
  }
  const get=name=>{
    const value=env['CENTLET_DB_'+name];
    if(!value?.trim())throw Error('Set CENTLET_DB_'+name+' for external PostgreSQL.');
    return value;
  };
  const host=get('HOST'),port=env.CENTLET_DB_PORT||'5432',database=get('NAME');
  if(!isIP(host)&&(!/^[a-z0-9][a-z0-9._-]*$/i.test(host)||host.length>253))
    throw Error('Use a server name or IP address in CENTLET_DB_HOST.');
  if(!/^\d{1,5}$/.test(port)||Number(port)<1||Number(port)>65535)
    throw Error('Invalid CENTLET_DB_PORT.');
  if(!/^[a-zA-Z0-9_-]{1,63}$/.test(database)||/^(postgres|template[01])$/i.test(database))
    throw Error('Use a dedicated database in CENTLET_DB_NAME.');
  const user=get('USER'),setup=env.CENTLET_DB_OWNER;
  if(!setup&&env.CENTLET_DB_OWNER_PASSWORD)throw Error('Set CENTLET_DB_OWNER for the separate setup login.');
  for(const role of [user,setup]){
    if(!role)continue;
    if(!/^[a-z_][a-z0-9_-]{0,62}$/.test(role)||/^(postgres$|public$|pg_)/.test(role))
      throw Error('Use dedicated PostgreSQL logins with lowercase names.');
  }
  if(user===setup)throw Error('Use separate PostgreSQL logins for CENTLET_DB_USER and CENTLET_DB_OWNER.');
  const sslMode=env.CENTLET_DB_SSL||(host==='host.docker.internal'?'disable':'verify-full');
  if(!['verify-full','disable'].includes(sslMode))
    throw Error('CENTLET_DB_SSL must be verify-full or disable.');
  let ssl=false;
  if(sslMode==='verify-full'){
    if(isIP(host))throw Error('Use a DNS name matching the server certificate for verify-full.');
    ssl={rejectUnauthorized:true,servername:host};
    if(existsSync('/keys/db-ca.crt'))ssl.ca=readFileSync('/keys/db-ca.crt','utf8');
  }
  return {host,port:Number(port),database,ssl,options:'-c search_path=public',
    user:owner&&setup?setup:user,password:get(owner&&setup?'OWNER_PASSWORD':'PASSWORD')};
}
module.exports={databaseSettings};
