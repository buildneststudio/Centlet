'use strict';
// Read-only operator diagnostics. All new configuration lives in .env.
const {mailConfig,emailAvailable,mailFromEnv,pool}=require('./db');
const {configuredSites}=require('./origins');
const {transport}=require('./smtp');

async function check(){
  const sites=configuredSites(process.env,emailAvailable,'/keys',mailFromEnv);
  console.log('PostgreSQL: '+(process.env.CENTLET_DB_HOST?'external':'bundled'));
  console.log('Email: '+(mailFromEnv?'SMTP from .env':emailAvailable?'SMTP from private file':'local test inbox'));
  if(sites.primary.local)console.log('Local address: '+sites.primary.url.origin);
  if(sites.auto)console.log('Cloudflare Tunnel: automatic. Use HTTP to 127.0.0.1:'+sites.primary.url.port+' on this host.');
  else if(sites.remote||!sites.primary.local)console.log('Allowed hostname: '+(sites.remote||sites.primary).url.host);
  else console.log('Cloudflare Tunnel: off. Set SMTP in .env for automatic access.');
  if(process.argv.includes('--verify')){
    if(!emailAvailable)throw Error();
    await transport(mailConfig()).verify();
    console.log('SMTP login verified. No message sent.');
  }
}
check().catch(()=>{
  console.error('Check the server settings, SMTP host, port and credentials in .env.');
  process.exitCode=1;
}).finally(()=>pool.end());
