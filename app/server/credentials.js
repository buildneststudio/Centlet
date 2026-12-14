'use strict';
const {argon2,randomBytes,scrypt,timingSafeEqual}=require('node:crypto');
const {promisify}=require('node:util');
const {availableParallelism}=require('node:os');
const {credentialPepper,fail}=require('./db');
const stretch=promisify(argon2);
const legacyStretch=promisify(scrypt);
const legacyFormat=/^[a-f0-9]{64}:[a-f0-9]{128}$/;
const currentFormat=/^a2id-v1:([a-f0-9]{32}):([a-f0-9]{64})$/;
const busy=()=>fail('Sign-in is busy. Please retry shortly.',429);

// Reserve a worker before taking a database connection. A cancelled waiter
// leaves the queue immediately. A running derivation keeps its slot until done.
function gate(lanes,limit,waitMs){
  const queue=new Set();
  let running=0;
  return async (run,signal)=>{
    if(signal?.aborted)fail('Request cancelled.',408);
    if(running<lanes)running++;
    else{
      if(queue.size>=limit)busy();
      const admitted=await new Promise(resolve=>{
        function settle(ok){
          if(!queue.delete(wake))return;
          clearTimeout(timer);
          signal?.removeEventListener('abort',cancel);
          resolve(ok);
        }
        const wake=()=>settle(true),cancel=()=>settle(false);
        const timer=setTimeout(cancel,waitMs);
        queue.add(wake);
        signal?.addEventListener('abort',cancel,{once:true});
      });
      if(!admitted){
        if(signal?.aborted)fail('Request cancelled.',408);
        busy();
      }
    }
    try{
      if(signal?.aborted)fail('Request cancelled.',408);
      return await run();
    }finally{
      const next=queue.values().next().value;
      if(next)next();else running--;
    }
  };
}
// Keep CPU headroom for the event loop on smaller deployments. The upper
// bound also caps Argon2 memory when a large host reports many logical CPUs.
const lanes=Math.max(1,Math.min(6,availableParallelism()-1));
const work=gate(lanes,1024,25000);
const legacyWork=gate(3,6,5000);
const passwordRoutes=new Set(['login','finish','enable','disable','renew','password','pin','unlock','setup']);
function withCapacity(action,run,signal){
  return passwordRoutes.has(action)?work(run,signal):run();
}

// a2id-v1 fixes the parameters and the domain-separated server key. A new
// profile must use a new version so older credentials remain verifiable.
function derive(value,nonce){
  return stretch('argon2id',{message:Buffer.from(value,'utf8'),nonce,secret:credentialPepper,
    memory:19456,passes:2,parallelism:1,tagLength:32});
}
async function secretHash(value){
  const nonce=randomBytes(16);
  return 'a2id-v1:'+nonce.toString('hex')+':'+(await derive(value,nonce)).toString('hex');
}
function isLegacy(hash){return legacyFormat.test(hash);}
async function matches(input,hash){
  const valid=typeof input==='string'&&input.length>0&&input.length<=256;
  const value=valid?input:'';
  if(isLegacy(hash)){
    const [salt,expected]=hash.split(':');
    const key=await legacyWork(()=>legacyStretch(value,salt,64,{N:131072,r:8,p:1,maxmem:192*1024*1024}));
    return timingSafeEqual(key,Buffer.from(expected,'hex'))&&valid;
  }
  // Even an unknown account performs a full derivation and fixed-length comparison.
  const parts=currentFormat.exec(hash);
  const nonce=parts?Buffer.from(parts[1],'hex'):randomBytes(16);
  const expected=parts?Buffer.from(parts[2],'hex'):randomBytes(32);
  return timingSafeEqual(await derive(value,nonce),expected)&&!!parts&&valid;
}
module.exports={secretHash,matches,isLegacy,withCapacity,lanes};
