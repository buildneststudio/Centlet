/* One continuous PDF surface for generated reports and uploaded files.
   Keep lightweight page boxes but only rasterize sheets near the viewport. */
window.CentletPDFPages=(stage,stack)=>{
  let job,doc,disposed=false,rotation=0,redraw;
  const active=new Map();

  function release(sheet){
    active.get(sheet)?.task?.cancel();
    active.delete(sheet);
    const canvas=sheet.querySelector('canvas');
    if(canvas){canvas.remove();canvas.width=canvas.height=0;}
  }
  async function paint(sheet){
    const width=Math.min(1850,Math.ceil(sheet.clientWidth*Math.max(devicePixelRatio,1.5)));
    if(!width||!doc||active.get(sheet)?.width===width)return;
    active.get(sheet)?.task?.cancel();
    const state={width};
    active.set(sheet,state);
    try{
      const page=await doc.getPage(+sheet.dataset.page);
      if(active.get(sheet)!==state)return;
      const angle=(page.rotate+rotation)%360;
      const base=page.getViewport({scale:1,rotation:angle});
      // A scan can mix portrait, landscape and long receipt pages in one file.
      sheet.style.aspectRatio=base.width+' / '+base.height;
      const viewport=page.getViewport({scale:Math.min(width/base.width,2600/base.height),rotation:angle});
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
      if(disposed||target.parentElement!==stack)continue;
      if(isIntersecting)paint(target);else release(target);
    }
  },{root:stage,rootMargin:'450px 0px'});
  const resize=new ResizeObserver(()=>{
    clearTimeout(redraw);
    redraw=setTimeout(()=>active.forEach((_,sheet)=>paint(sheet)),130);
  });
  function go(n){
    const sheet=stack.children[n-1];
    if(!sheet)return;
    stage.scrollTo({top:sheet.offsetTop-7,left:0,behavior:'instant'});
    stage.focus({preventScroll:true});
  }
  function current(){
    let n=1;
    while(n<stack.childElementCount&&stack.children[n].offsetTop<=stage.scrollTop+10)n++;
    return n;
  }
  function rotate(angle){
    const n=current();
    const swap=angle%180!==rotation%180;
    rotation=angle;
    const near=[...active.keys()];
    near.forEach(release);
    if(swap)for(const sheet of stack.children)sheet.style.aspectRatio=sheet.style.aspectRatio.split('/').reverse().join('/');
    near.forEach(paint);
    go(n);
  }
  async function open({source,contents=[],labels=[]},initial){
    const pdf=await import('/js/pdf.mjs');
    if(disposed)return;
    const data=await source.arrayBuffer();
    if(disposed)return;
    pdf.GlobalWorkerOptions.workerSrc='/js/pdf.worker.mjs';
    job=pdf.getDocument({data,isEvalSupported:false,useWasm:false,enableXfa:false,
      useSystemFonts:true,maxImageSize:24000000,disableAutoFetch:true});
    doc=await job.promise;
    if(disposed)return;
    const first=await doc.getPage(1);
    if(disposed)return;
    const base=first.getViewport({scale:1});
    const pages=document.createDocumentFragment();
    for(let n=1;n<=doc.numPages;n++){
      const sheet=document.createElement('section');
      sheet.className='viewer-paper';sheet.dataset.page=n;
      sheet.style.aspectRatio=base.width+' / '+base.height;
      sheet.setAttribute('aria-label',(labels[n-1]?labels[n-1]+' · ':'')+'Page '+n+' of '+doc.numPages);
      if(n===1)for(const entry of contents){
        const button=document.createElement('button');
        button.dataset.sheet=entry.number;button.style.top=entry.top+'%';
        button.setAttribute('aria-label',entry.label);button.onclick=()=>go(entry.number);
        sheet.append(button);
      }
      pages.append(sheet);
    }
    stack.append(pages);
    resize.observe(stack);
    if(initial>1)go(initial);
    for(const sheet of stack.children)visible.observe(sheet);
  }
  function destroy(){
    disposed=true;
    resize.disconnect();clearTimeout(redraw);
    visible.disconnect();
    active.forEach((_,sheet)=>release(sheet));
    job?.destroy().catch(()=>{});
    doc=null;
  }
  return {open,rotate,destroy,step:direction=>go(current()+direction)};
};
