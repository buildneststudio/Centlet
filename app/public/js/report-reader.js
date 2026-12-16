/* The print export is the source of the preview. Only rasterize sheets near the viewport. */
window.CentletReportReader=({icon,load,period,scope,initial=1})=>{
  const dialog=document.createElement('dialog');
  dialog.className='file-viewer month-preview';
  dialog.setAttribute('aria-labelledby','reader-title');
  dialog.innerHTML=`<div class="dialog-content">
    <header class="reader-head">
      <button class="icon-button" data-close aria-label="Close preview">${icon('close')}</button>
      <h2 id="reader-title">${scope?'Filtered report':'Full financial report'}</h2>
      <button class="icon-button" data-tool="share" disabled aria-expanded="false" aria-controls="reader-share" aria-label="Share or download PDF" title="Share or download PDF">${icon('share')}</button>
      <div id="reader-share" hidden>
        <button data-share-file>${icon('share')}Share PDF</button>
        <a class="pdf-button" data-download>${icon('pdf')}Download PDF</a>
        <div class="reader-notice" role="status"></div>
      </div>
    </header>
    <div class="reader-scroll" tabindex="0" role="region" aria-label="Report pages">
      <div class="reader-meta"><span></span>
        <label class="report-option">Transactions <span class="switch"><input type="checkbox" role="switch" id="include-entries"><span></span></span></label>
      </div>
      <div class="reader-status" role="status"></div>
      <div class="reader-pages"></div>
    </div>
  </div>`;
  const q=sel=>dialog.querySelector(sel);
  const stage=q('.reader-scroll'),stack=q('.reader-pages'),status=q('.reader-status');
  const menu=q('#reader-share'),options=q('[data-tool=share]'),share=q('[data-share-file]'),download=q('[data-download]');
  const details=q('#include-entries');
  q('.reader-meta > span').textContent=scope?scope.name+' · '+period:period;
  let job,documentPDF,link,files,version=0,zoom=1,redraw;
  const active=new Map();

  function setMenu(open){
    menu.hidden=!open;
    options.setAttribute('aria-expanded',String(open));
    if(open)(share.hidden?download:share).focus({preventScroll:true});
  }
  options.onclick=()=>setMenu(menu.hidden);
  dialog.addEventListener('click',e=>{
    if(!e.target.closest('#reader-share,[data-tool=share]'))setMenu(false);
  });
  dialog.addEventListener('cancel',e=>{
    if(!menu.hidden){
      e.preventDefault();e.stopImmediatePropagation();setMenu(false);options.focus();
    }
  });
  download.onclick=()=>{setMenu(false);options.focus();};
  share.onclick=async()=>{
    try{
      await navigator.share({files,title:'Centlet financial report'});
      setMenu(false);options.focus();
    }catch(e){
      if(e.name!=='AbortError')q('.reader-notice').textContent='Couldn’t share the report. Download the PDF to share a copy.';
    }
  };
  function release(sheet){
    active.get(sheet)?.task?.cancel();
    active.delete(sheet);
    const canvas=sheet.querySelector('canvas');
    if(canvas){canvas.remove();canvas.width=canvas.height=0;}
  }
  async function paint(sheet){
    const width=Math.min(1850,Math.ceil(sheet.clientWidth*Math.max(devicePixelRatio,1.5)));
    if(!width||!documentPDF||active.get(sheet)?.width===width)return;
    active.get(sheet)?.task?.cancel();
    const state={width};
    active.set(sheet,state);
    try{
      const page=await documentPDF.getPage(+sheet.dataset.page);
      if(active.get(sheet)!==state)return;
      const viewport=page.getViewport({scale:width/page.getViewport({scale:1}).width});
      const canvas=document.createElement('canvas');
      canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);
      canvas.setAttribute('aria-label',sheet.getAttribute('aria-label'));
      state.task=page.render({canvasContext:canvas.getContext('2d'),viewport});
      await state.task.promise;
      if(active.get(sheet)!==state)return;
      page.cleanup();
      sheet.querySelector('canvas')?.remove();
      sheet.prepend(canvas);
      sheet.classList.remove('unavailable');
    }catch{
      if(active.get(sheet)===state)sheet.classList.add('unavailable');
    }
  }
  const visible=new IntersectionObserver(entries=>{
    for(const {target,isIntersecting} of entries){
      if(target.parentElement!==stack)continue;
      if(isIntersecting)paint(target);else release(target);
    }
  },{root:stage,rootMargin:'450px 0px'});
  const resize=new ResizeObserver(()=>{
    clearTimeout(redraw);
    redraw=setTimeout(()=>active.forEach((_,sheet)=>paint(sheet)),130);
  });
  function clear(){
    version++;
    visible.disconnect();
    active.forEach((_,sheet)=>release(sheet));
    job?.destroy().catch(()=>{});
    job=documentPDF=files=null;
    if(link)URL.revokeObjectURL(link);
    link=null;download.removeAttribute('href');options.disabled=true;
    setMenu(false);q('.reader-notice').textContent='';
    stack.replaceChildren();
  }
  function go(n){
    const sheet=stack.children[n-1];
    if(!sheet)return;
    stage.scrollTo({top:sheet.offsetTop-7,left:0,behavior:'instant'});
    stage.focus({preventScroll:true});
  }
  async function prepare(first=1){
    clear();
    const stamp=version;
    status.textContent='Preparing report…';
    stage.scrollTo(0,0);zoom=1;stack.style.removeProperty('--zoom');
    stack.classList.remove('zoomed');
    try{
      const {name,source,contents,labels}=await load(details.checked);
      if(stamp!==version)return;
      link=URL.createObjectURL(source);download.href=link;download.download=name;
      files=[new File([source],name,{type:'application/pdf'})];
      share.hidden=true;
      try{share.hidden=!(navigator.share&&navigator.canShare?.({files}));}catch{}
      options.disabled=false;
      const pdf=await import('/js/pdf.mjs'),data=await source.arrayBuffer();
      if(stamp!==version)return;
      pdf.GlobalWorkerOptions.workerSrc='/js/pdf.worker.mjs';
      job=pdf.getDocument({data,isEvalSupported:false,useWasm:false,enableXfa:false,
        useSystemFonts:true,maxImageSize:24000000,disableAutoFetch:true});
      const result=await job.promise;
      if(stamp!==version)return;
      documentPDF=result;
      status.textContent='';
      const pages=document.createDocumentFragment();
      for(let n=1;n<=result.numPages;n++){
        const sheet=document.createElement('section');
        sheet.className='viewer-paper';sheet.dataset.page=n;
        sheet.setAttribute('aria-label',labels[n-1]+' · Page '+n+' of '+result.numPages);
        if(n===1)for(const entry of contents){
          const button=document.createElement('button');
          button.dataset.sheet=entry.number;button.style.top=entry.top+'%';
          button.setAttribute('aria-label',entry.label);button.onclick=()=>go(entry.number);
          sheet.append(button);
        }
        pages.append(sheet);
      }
      stack.append(pages);
      if(first>1)go(first);
      for(const sheet of stack.children)visible.observe(sheet);
    }catch{
      if(stamp===version)status.textContent=link?'Preview unavailable. Use Share to download the PDF.':'Couldn’t prepare this report. Try a shorter period or reconnect.';
    }
  }
  // Zoom the document around the pointer. A single finger keeps native momentum scrolling.
  function magnify(value,x,y){
    const next=Math.min(4,Math.max(1,value));
    if(next===zoom||!stack.children.length)return;
    const frame=stage.getBoundingClientRect(),before=stack.getBoundingClientRect();
    x??=frame.left+frame.width/2;y??=frame.top+frame.height/2;
    const ax=(x-before.left)/before.width,ay=(y-before.top)/before.height;
    stack.style.setProperty('--zoom',next);
    stack.classList.toggle('zoomed',next>1);
    zoom=next;
    const after=stack.getBoundingClientRect();
    stage.scrollBy({left:after.left+ax*after.width-x,top:after.top+ay*after.height-y,behavior:'instant'});
  }
  const toggle=(x,y)=>magnify(zoom>1?1:2.3,x,y);
  let pinch,tap,lastTouch=-Infinity;
  const distance=([a,b])=>Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY);
  stage.addEventListener('touchstart',e=>{
    if(e.touches.length===2){
      tap=null;pinch={distance:distance(e.touches),zoom};
    }
  },{passive:true});
  stage.addEventListener('touchmove',e=>{
    if(!pinch||e.touches.length!==2)return;
    e.preventDefault();
    const [a,b]=e.touches;
    magnify(pinch.zoom*distance(e.touches)/pinch.distance,(a.clientX+b.clientX)/2,(a.clientY+b.clientY)/2);
  },{passive:false});
  stage.ontouchcancel=()=>{pinch=tap=null;};
  stage.ontouchend=e=>{
    lastTouch=performance.now();
    if(pinch||e.touches.length||!e.target.closest('.viewer-paper')||e.target.closest('button')){
      if(!e.touches.length)pinch=null;
      tap=null;return;
    }
    const {clientX:x,clientY:y}=e.changedTouches[0];
    if(tap&&lastTouch-tap.time<310&&Math.hypot(x-tap.x,y-tap.y)<26){toggle(x,y);tap=null;}
    else tap={time:lastTouch,x,y};
  };
  stage.ondblclick=e=>{
    if(performance.now()-lastTouch>500&&e.target.closest('.viewer-paper')&&!e.target.closest('button'))toggle(e.clientX,e.clientY);
  };
  stage.addEventListener('wheel',e=>{
    if(!e.ctrlKey&&!e.metaKey)return;
    e.preventDefault();magnify(zoom*Math.exp(-e.deltaY*.004),e.clientX,e.clientY);
  },{passive:false});
  dialog.onkeydown=e=>{
    if(e.ctrlKey||e.metaKey||e.altKey||!menu.hidden)return;
    if(['=','+','-','0'].includes(e.key)){
      e.preventDefault();magnify(e.key==='0'?1:zoom*(e.key==='-' ? .8 : 1.25));
    }else if(['ArrowLeft','ArrowRight'].includes(e.key)&&zoom===1&&stack.firstElementChild){
      e.preventDefault();
      const n=Math.round((stage.scrollTop-stack.offsetTop)/(stack.firstElementChild.offsetHeight+8))+1;
      go(n+(e.key==='ArrowLeft'?-1:1));
    }else if(['PageDown','PageUp','Home','End'].includes(e.key))stage.focus({preventScroll:true});
  };
  details.onchange=()=>prepare();
  dialog.addEventListener('close',()=>{resize.disconnect();clearTimeout(redraw);clear();},{once:true});
  document.body.append(dialog);
  window.CentletMotion.show(dialog);
  resize.observe(stack);prepare(initial);
};
