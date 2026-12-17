'use strict';

// Bound application buffers, including while a transaction commits. Leave a
// little room for ordinary edits while a large upload is waiting its turn.
function uploadQueue({budget=96*1024*1024,small=256*1024,waitMs=150000,limit=16}={}){
  const queue=[];
  let used=0;
  function drain(){
    while(queue.length&&queue[0].bytes+used<=budget)queue[0].enter();
  }
  function admit(bytes){
    used+=bytes;
    let released=false;
    return ()=>{
      if(released)return;
      released=true;
      used-=bytes;
      drain();
    };
  }
  function acquire(bytes,owner,signal,timeout=waitMs){
    const busy=()=>Object.assign(Error('Uploads are busy. Wait a moment and try again.'),{status:503,code:'UPLOAD_BUSY'});
    const stopped=()=>Object.assign(Error('Upload cancelled.'),{status:408,code:'UPLOAD_CANCELLED'});
    if(signal.aborted)return Promise.reject(stopped());
    if(bytes+used<=budget&&(!queue.length||bytes<=small))return Promise.resolve(admit(bytes));
    if(bytes>budget||queue.length>=limit||queue.filter(t=>t.owner===owner).length>=2)return Promise.reject(busy());
    return new Promise((resolve,reject)=>{
      const ticket={bytes,owner,enter:()=>finish()};
      const cancel=()=>finish(stopped());
      const timer=setTimeout(()=>finish(busy()),Math.min(waitMs,timeout));
      function finish(error){
        const index=queue.indexOf(ticket);
        if(index<0)return;
        queue.splice(index,1);
        clearTimeout(timer);
        signal.removeEventListener('abort',cancel);
        if(error){
          reject(error);
          if(index===0)drain();
        }else resolve(admit(bytes));
      }
      queue.push(ticket);
      signal.addEventListener('abort',cancel,{once:true});
    });
  }
  return {acquire};
}
module.exports=uploadQueue;
