// Executed only in the internal capacity stack. Files under /qa are read-only.
'use strict';
const {spawnSync}=require('node:child_process');
const {readFileSync}=require('node:fs');
const os=require('node:os');
const env=process.env;
if(env.CENTLET_TEST_ONLY!=='capacity'||env.SITE!=='http://localhost:4195'||env.CENTLET_LISTEN_PORT!=='4195'||
  JSON.parse(readFileSync('/keys/mail.json','utf8')).mode!=='test')throw Error('Run in centlet-capacity only.');
console.log('Logical CPUs',os.availableParallelism(),'runtime memory MiB',Math.round(os.totalmem()/1048576));
function run(file,flags={}){
  console.log('\nRunning',file,flags);
  const r=spawnSync(process.execPath,[],{
    input:readFileSync(file),stdio:['pipe','inherit','inherit'],
    env:{...env,CENTLET_SYNTHETIC:'yes',...flags}
  });
  if(r.status!==0)throw Error('Check failed in '+file);
}
run('/qa-account.cjs');
run('/qa/population.cjs');
run('/qa/session-load.cjs');
run('/qa/signins.cjs',{QA_HTTP:'yes'});
run('/qa/signins.cjs',{QA_LARGE:'yes'});
run('/qa/concurrency.cjs',{QA_HTTP:'yes'});
run('/qa/concurrency.cjs',{QA_HTTP:'yes',QA_MIXED:'yes'});
run('/qa/concurrency.cjs',{QA_HTTP:'yes',QA_MIXED:'yes',QA_PEAK:'yes'});
console.log('Checks completed. Review latency, any busy responses, and hardware limits before choosing a launch target.');
