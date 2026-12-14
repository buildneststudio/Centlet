const {pool,open,mailConfig,activeMail}=require('./db');
async function inbox(){
  if(mailConfig().mode!=='test')throw Error();
  const {rows}=await pool.query(`SELECT m.body,m.token ${activeMail} ORDER BY m.created DESC LIMIT 30`);
  const items=rows.map(r=>open('mail:'+r.token,r.body));
  if(process.argv[2]==='--test'){
    const item=items.find(m=>m.email===process.argv[3]&&m.email.endsWith('@example.test'));
    if(item)process.stdout.write(item.code);
    return;
  }
  console.log('Centlet local test inbox  |  Codes expire after 10 minutes\n');
  for(const m of items)console.log(m.email,'  ',m.purpose,'  ',m.code);
  if(!items.length)console.log('No pending verification codes.');
}
inbox().catch(()=>{console.error('Only available in local test mode.');process.exitCode=1;}).finally(()=>pool.end());
