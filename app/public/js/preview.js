'use strict';
(()=>{
  const c=window.CentletCloud,sourceWindow=window.opener;
  window.opener=null;
  if(!sourceWindow)return c.retire();
  const timeout=setTimeout(c.retire,25000);
  async function receive(e){
    if(e.origin!==location.origin||e.source!==sourceWindow)return;
    window.removeEventListener('message',receive);clearTimeout(timeout);
    const {id,name,source}=e.data||{};
    if(!id||typeof name!=='string'||!(source instanceof Blob)||!['image/png','image/jpeg','image/webp','application/pdf'].includes(source.type))return c.retire();
    c.user={id};
    try{
      const state=await c.api('poll');
      if(state.locked)return c.retire();
      c.user.minutes=state.minutes;
      c.monitor();
      document.querySelector('main').remove();
      const dialog=window.CentletReceipts.preview([{name,type:source.type,blob:source}],0);
      dialog.addEventListener('close',c.retire,{once:true});
    }catch{c.retire();}
  }
  window.addEventListener('message',receive);
  sourceWindow.postMessage('preview-ready',location.origin);
})();
