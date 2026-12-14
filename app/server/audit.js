'use strict';
const {seal}=require('./db');
const logs=require('./logs');
// Keep only approved fields in the financial history. No notes, original
// filenames, attachment bodies, credentials or contact details.
function snapshot(uid,kind,row){
  const state={};
  for(const key of ['type','date','month','scope','amount','categoryId','subscriptionId','occurrence','automatic','frequency',
    'startDate','nextDue','paused','original','installment','direction','color','icon']){
    const value=row[key];
    if(['string','boolean','number'].includes(typeof value))state[key]=value;
  }
  if(kind==='categories')state.name=row.name;
  if(kind==='debts')state.payments=row.payments.map(({id,amount,date})=>({id,amount,date}));
  return seal('audit:'+uid+':'+kind+':'+row.id,state);
}
async function source(q,action){
  await q("SELECT set_config('centlet.source',$1,true),set_config('centlet.request',$2,true)",
    [action,logs.current()?.requestId||'']);
}
module.exports={snapshot,source};
