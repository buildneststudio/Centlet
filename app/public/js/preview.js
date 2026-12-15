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
    if(!id||!(source instanceof Blob)||!['image/png','image/jpeg','image/webp','application/pdf'].includes(source.type))return c.retire();
    c.user={id};
    try{
      const state=await c.api('poll');
      if(state.locked)return c.retire();
      c.user.minutes=state.minutes;
      c.monitor();
      const url=URL.createObjectURL(source);
      window.addEventListener('pagehide',()=>URL.revokeObjectURL(url),{once:true});
      const download=document.querySelector('.preview a');
      const isPDF=source.type==='application/pdf';
      if(isPDF){
        download.className='icon-button pdf-button';
        download.title='Download PDF';
        download.setAttribute('aria-label',download.title);
        download.innerHTML=c.icon('pdf');
      }
      download.href=url;download.download=name;download.hidden=false;
      const media=document.createElement(isPDF?'iframe':'img');
      media.title='Attachment';media.src=url;
      document.querySelector('.preview p').replaceWith(media);
    }catch{c.retire();}
  }
  window.addEventListener('message',receive);
  sourceWindow.postMessage('preview-ready',location.origin);
})();
