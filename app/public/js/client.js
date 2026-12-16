'use strict';
// Run in the head so a reload paints the current tab in the right palette.
window.CentletCloud=(()=>{
  const bus=typeof BroadcastChannel==='function'?new BroadcastChannel('centlet-account'):null;
  let sync;
  document.addEventListener('DOMContentLoaded',()=>{sync=document.getElementById('sync');},{once:true});

  // Keep the native scrollbar and only change its paint. Page and nested scrolls
  // have independent timeouts, even when a list is replaced during an edit.
  const scrollTimers=new WeakMap();
  document.addEventListener('scroll',event=>{
    const area=event.target===document?document.documentElement:event.target;
    if(!scrollTimers.has(area))area.classList.add('is-scrolling');
    clearTimeout(scrollTimers.get(area));
    scrollTimers.set(area,setTimeout(()=>{
      area.classList.remove('is-scrolling');
      scrollTimers.delete(area);
    },650));
  },{capture:true,passive:true});

  function setAppearance(theme){
    const dark=theme==='dark'||(theme==='system'&&matchMedia('(prefers-color-scheme: dark)').matches);
    const palette=dark?'dark':'light';
    document.documentElement.dataset.theme=palette;
    document.querySelector('meta[name="color-scheme"]').content=palette;
    document.querySelector('meta[name="theme-color"]').content=dark?'#000000':'#e8f2ff';
  }
  // This hint contains no identity or credentials. Account state remains gated by the server.
  if(performance.getEntriesByType('navigation')[0]?.type==='reload')setAppearance(history.state?.centlet?.theme);
  let stopped=false,queue=Promise.resolve(),pending=0,stage,committing=false,blocked=false;
  const cloud={user:null,setAppearance};
  let step='',ending=false;
  const lifetime=new AbortController();
  function retire(){
    if(stopped)return;
    stopped=true;
    lifetime.abort();
    document.body.replaceChildren();
    location.replace('/closed.html');
  }
  function reload(broadcast=false){
    if(stopped)return;
    stopped=true;
    lifetime.abort();
    document.body.replaceChildren();
    if(broadcast)bus?.postMessage('reload');
    location.replace('/');
  }
  if(bus)bus.onmessage=retire;
  // An authenticator may take the browser away from a guest verification
  // form. Restore only that form from the back/forward cache, never a ledger.
  const waitingForCode=()=>!stopped&&cloud.user?.guest&&step&&document.querySelector('form[data-factor-login]:not([inert])');
  window.addEventListener('pageshow',e=>{
    if(!e.persisted)return;
    if(waitingForCode())document.documentElement.style.visibility='';
    else retire();
  });
  window.addEventListener('pagehide',e=>{
    document.documentElement.style.visibility='hidden';
    const form=e.persisted&&waitingForCode();
    if(form)form.reset();
    else lifetime.abort();
  });
  window.addEventListener('beforeunload',e=>{if((committing||pending)&&!stopped){e.preventDefault();e.returnValue=true;}});
  // Fetch doesn't expose upload progress. Use the same account, lifetime and
  // response handling for the one route that carries new receipt bytes.
  function upload(url,headers,body,signal,progress){
    return new Promise((resolve,reject)=>{
      const request=new XMLHttpRequest();
      const abort=()=>request.abort();
      signal.throwIfAborted();
      request.open('POST',url);
      for(const [name,value] of Object.entries(headers))request.setRequestHeader(name,value);
      request.upload.onprogress=e=>{if(e.lengthComputable&&e.total)progress('upload',e.loaded/e.total);};
      request.upload.onload=()=>progress('save');
      request.onload=()=>{
        // An interrupted or empty proxy response cannot confirm a save.
        if(!request.status)return reject(new TypeError('Connection interrupted.'));
        resolve(new Response(request.responseText||null,{status:request.status}));
      };
      request.onerror=()=>reject(new TypeError('Connection interrupted.'));
      request.onabort=()=>reject(signal.reason||new DOMException('Upload cancelled','AbortError'));
      request.onloadend=()=>signal.removeEventListener('abort',abort);
      signal.addEventListener('abort',abort,{once:true});
      progress('upload');
      request.send(body);
    });
  }
  async function api(route,values={},progress){
    if(stopped)throw Error('Session ended.');
    const headers={'Content-Type':'application/json','X-Centlet':'1','X-Account':cloud.user?.id||''};
    if(step&&['verify','finish','factor-login','confirm-factor'].includes(route))headers['X-Centlet-Step']=step;
    if(route==='copy-part')Object.assign(headers,{'Content-Type':'application/octet-stream','X-Copy':values.id,'X-Offset':values.offset});
    const url='/cloud-api/'+route;
    const signal=AbortSignal.any([lifetime.signal,AbortSignal.timeout(route==='copy-restore'?1800000:route==='currency'||route.startsWith('import-')?180000:route==='save'?60000:35000)]);
    const body=route==='copy-part'?values.data:JSON.stringify(values);
    const response=route==='save'&&values.files?.length&&progress
      ?await upload(url,headers,body,signal,progress)
      :await fetch(url,{method:'POST',cache:'no-store',headers,signal,body});
    if(stopped)throw Error('Session ended.');
    if(!response.ok){
      if(response.status===401)retire();
      if(response.status===423)reload();
      const message=(await response.json().catch(()=>null))?.error;
      const ref=response.headers.get('X-Request-Id')?.slice(0,8);
      const reference=ref&&response.status>=500?' Reference '+ref:'';
      throw Object.assign(Error((message||'Request failed. Please try again.')+reference),{status:response.status});
    }
    const data=await response.json();
    if(stopped)throw Error('Session ended.');
    if(response.headers.has('X-Centlet-Step'))step=response.headers.get('X-Centlet-Step');
    if(data.signedIn||data.codes)step='';
    return data;
  }
  function toData(blob){
    return new Promise((resolve,reject)=>{
      const reader=new FileReader();
      reader.onload=()=>resolve(reader.result.split(',')[1]);
      reader.onabort=()=>reject(new DOMException('Attachment read cancelled','NotReadableError'));
      reader.onerror=()=>reject(reader.error||new Error('Could not read the attachment.'));reader.readAsDataURL(blob);
    });
  }
  async function currency(request,accept){
    if(blocked||committing)throw Error('Wait for the previous change to finish.');
    committing=true;
    pending++;
    let applied=false;
    try{
      await queue;
      if(blocked)throw Error('Check the sync status and reload.');
      const {rev}=await api('currency',{...request,rev:cloud.user.rev});
      applied=true;
      const snapshot=await api('backup');
      if(snapshot.rev!==rev||snapshot.ledger.currency!==request.to)throw Error('Reload to see your latest records.');
      cloud.user.rev=rev;
      accept(snapshot.ledger);
    }catch(e){
      // Never repeat a conversion after an ambiguous network result.
      if(applied||!e.status||e.status===409||e.status>=500){
        blocked=true;
        reload();
      }
      throw e;
    }finally{committing=false;pending--;}
  }
  async function backupAction(fn){
    if(blocked||committing)throw Error('Wait for the previous change to finish.');
    await queue;
    if(blocked||pending||committing)throw Error('Wait for your changes to finish saving.');
    pending++;committing=true;
    try{return await fn(cloud.user.rev);}
    finally{pending--;committing=false;}
  }
  async function download(key,rev){
    const {bytes,mime}=await api('file',{key,rev});
    return new Blob([Uint8Array.from(atob(bytes),c=>c.charCodeAt(0))],{type:mime});
  }
  function problem(error){
    blocked=true;
    sync.hidden=false;
    sync.textContent=error instanceof TypeError||error.name==='TimeoutError'
      ?'Save could not be confirmed. Reconnect and check your records before repeating the change. '
      :'Not saved. '+error.message+' ';
    const button=document.createElement('button');
    button.textContent='Reload saved data';
    button.onclick=()=>reload();
    sync.append(button);
  }
  function enqueue(ledger,files=[],accept=null,progress,transaction){
    pending++;
    // Modal editors show progress in the active sheet, including during
    // upload. Only background changes need a separate status banner.
    sync.textContent='Saving…';sync.hidden=!!progress;
    queue=queue.then(async()=>{
      if(blocked)throw Error('Reload to continue.');
      const change=transaction?{transaction}:{ledger};
      const {rev}=await api('save',{...change,files,rev:cloud.user.rev},progress);
      if(!Number.isSafeInteger(rev)||rev!==cloud.user.rev+1)throw Error('Save not confirmed.');
      cloud.user.rev=rev;
      accept?.(ledger);
    }).catch(e=>{
      // A staged form hasn't changed local state. Leave the draft open and
      // allow a manual retry at this same revision. A lost acknowledgement
      // will result in a conflict instead of replaying an accepted write.
      if(accept&&!blocked&&!stopped&&(!e.status||[400,413,429].includes(e.status)||e.status>=500)){
        e.retryable=![400,413].includes(e.status);
        queue=Promise.resolve();
      }else problem(e);
      throw e;
    }).finally(()=>{
      pending--;if(!pending&&!blocked)sync.hidden=true;
    });
    queue.catch(()=>{});
    return queue;
  }
  // Synchronous UI edits are serialized. A form with receipts commits
  // both metadata and bytes together before displaying the new record.
  function change(next,accept,transaction){
    if(blocked)throw Error('Reload to continue.');
    if(stage){stage.next=next;stage.accept=accept;stage.transaction=transaction;return;}
    if(committing)throw Error('Wait for the previous change.');
    enqueue(next);
    return accept(next);
  }
  async function commit(additions,apply,progress){
    if(committing||blocked)throw Error('Wait for the previous change.');
    committing=true;
    try{
      const files=await Promise.all(additions.map(async f=>({key:f.key,bytes:await toData(f.source)})));
      const draft={};
      stage=draft;
      try{apply();}finally{stage=null;}
      if(!draft.next)throw Error('Missing update.');
      await enqueue(draft.next,files,draft.accept,progress,draft.transaction);
    }finally{committing=false;}
  }
  async function endSession(action){
    if(stopped||ending)return;
    ending=true;cloud.locked=true;
    const signingOut=action==='logout';
    const screen=document.createElement('main');
    screen.className='privacy-screen';
    screen.setAttribute('role','status');
    screen.textContent=signingOut?'Signing out…':'Locking Centlet…';
    // Immediately remove sensitive content. A delayed response must never
    // put the previous page back on screen or sign a new account out.
    document.body.replaceChildren(screen);
    document.documentElement.style.visibility='';
    bus?.postMessage('closing');
    try{
      await queue.catch(()=>{});
      await api(action);reload(true);
    }catch{
      if(stopped)return;
      ending=false;
      screen.textContent=signingOut?'Sign-out is not confirmed. Reconnect and retry.':'Lock is not confirmed. Reconnect and retry.';
      const retry=document.createElement('button');
      retry.className='btn btn-primary';retry.textContent='Try again';
      retry.onclick=()=>endSession(action);screen.append(retry);
    }
  }
  const logout=()=>endSession('logout');
  function monitor(){
    let last=Date.now(),ping=last,previous=last;
    const cover=()=>{document.documentElement.style.visibility='hidden';};
    const notice=document.createElement('div');
    notice.className='privacy-screen reconnect';notice.hidden=true;
    notice.setAttribute('role','status');
    notice.textContent='Reconnecting to Centlet…';
    const retry=document.createElement('button');
    retry.className='btn btn-primary';retry.textContent='Retry';
    retry.onclick=()=>poll();notice.append(retry);
    document.body.append(notice);
    const lock=()=>{if(!cloud.locked)return endSession('lock');};
    cloud.lock=lock;
    function expired(){return cloud.user.minutes&&Date.now()-last>=cloud.user.minutes*60000;}
    function active(e){
      if(!e.isTrusted||stopped||cloud.locked)return;
      if(expired())return lock();
      last=Date.now();
      if(last-ping>10000){
        ping=last;
        api('active').then(v=>{previous=Date.now();cloud.user.minutes=v.minutes;}).catch(()=>{
          // Confirm session ownership promptly after an interrupted heartbeat.
          // Never replay an edit or password submission.
          if(!stopped&&!cloud.locked)poll();
        });
      }
    }
    let validation=0;
    async function poll(){
      if(stopped||cloud.locked||document.hidden)return;
      if(expired())return lock();
      const ticket=++validation;
      try{
        previous=Date.now();
        const v=await api('poll');
        if(ticket!==validation||cloud.locked||document.hidden)return;
        if(v.locked)return reload();
        cloud.user.minutes=v.minutes;
        notice.hidden=true;
        document.documentElement.style.visibility='';
      }catch{if(ticket===validation&&!cloud.locked&&!stopped){cover();notice.hidden=false;}}
    }
    for(const e of ['pointerdown','keydown','wheel','touchstart'])document.addEventListener(e,active,{passive:true});
    document.addEventListener('visibilitychange',()=>{if(cloud.locked)return;if(document.hidden){validation++;cover();}else poll();});
    window.addEventListener('online',poll);
    setInterval(()=>{if(expired())lock();else if(Date.now()-previous>=20000)poll();},1000);
  }
  return Object.assign(cloud,{api,toData,reload,retire,logout,currency,backupAction,download,change,commit,monitor,announce:()=>bus?.postMessage('reload')});
})();
