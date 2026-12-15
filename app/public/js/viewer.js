/* One local surface for saved attachments, unsaved files and generated
   reports. Render one page at a time. No embedded HTML or document scripts. */
window.CentletViewer=({icon,load,count=1,index=0,report=false,initial=1})=>{
  const d=document.createElement('dialog');
  d.className='file-viewer'+(report?' month-preview':'');
  d.setAttribute('aria-label',report?'PDF preview':'Attachment preview');
  const control=(id,glyph,label)=>`<button type="button" class="icon-button" data-tool="${id}" aria-label="${label}" title="${label}">${icon(glyph)}</button>`;
  d.innerHTML=`<div class="dialog-content">
    <div class="sheet-handle" aria-hidden="true"></div>
    <div class="dialog-head">
      ${count>1?control('prev','left','Previous attachment'):''}
      <div class="viewer-name"><h2></h2><small></small></div>
      ${count>1?control('next','right','Next attachment'):''}
      ${report?control('share','share','Share PDF'):''}
      <a class="icon-button" data-download hidden></a>
      <button class="icon-button" data-close aria-label="Close preview">${icon('close')}</button>
    </div>
    ${report?`<label class="report-option"><span class="switch"><input type="checkbox" role="switch" id="include-entries"><span></span></span> Include transaction details</label>`:''}
    <div class="viewer-stage"><div class="viewer-paper"></div><span class="viewer-message" role="status"></span></div>
    <div class="viewer-footer">
      <div class="paper-pages" role="group" aria-label="Report pages" hidden></div>
      <div class="viewer-tools">${control('out','minus','Zoom out')}<output>100%</output>${control('in','plus','Zoom in')}
        ${control('fit','fit','Fit to screen')}${control('turn','rotate','Rotate clockwise')}</div>
    </div><div class="viewer-notice" role="status" hidden></div></div>`;
  const q=selector=>d.querySelector(selector),tool=name=>q('[data-tool="'+name+'"]');
  const stage=q('.viewer-stage'),paper=q('.viewer-paper'),msg=q('.viewer-message'),pager=q('.paper-pages'),download=q('[data-download]');
  const title=q('h2'),subtitle=q('small'),notice=q('.viewer-notice');
  let documentTask,renderTask,doc,link,file,selected=initial,serial=0,drawId=0;
  let zoom=1,angle=0,dx=0,dy=0,width=0,height=0;
  const clamp=(n,max)=>Math.min(max,Math.max(-max,n));
  function transform(){
    if(!width||!stage.clientWidth)return;
    const rotated=angle%180!==0,w=rotated?height:width,h=rotated?width:height;
    const fit=Math.min((stage.clientWidth-20)/w,(stage.clientHeight-20)/h);
    dx=clamp(dx,Math.max(0,(w*fit*zoom-stage.clientWidth)/2+10));
    dy=clamp(dy,Math.max(0,(h*fit*zoom-stage.clientHeight)/2+10));
    paper.style.width=width*fit+'px';paper.style.height=height*fit+'px';
    paper.style.transform=`translate(-50%,-50%) translate(${dx}px,${dy}px) scale(${zoom}) rotate(${angle}deg)`;
    stage.classList.toggle('enlarged',zoom>1);
    q('output').textContent=Math.round(zoom*100)+'%';
    tool('out').disabled=zoom<=1;tool('in').disabled=zoom>=6;
  }
  function reset(){zoom=1;dx=dy=angle=0;transform();}
  function magnify(value,x,y){
    const rect=stage.getBoundingClientRect(),next=Math.max(1,Math.min(6,value));
    const ax=x==null?0:x-rect.left-rect.width/2,ay=y==null?0:y-rect.top-rect.height/2;
    dx=ax+(dx-ax)*next/zoom;dy=ay+(dy-ay)*next/zoom;zoom=next;transform();
  }
  function clear(){
    serial++;drawId++;
    renderTask?.cancel();documentTask?.destroy().catch(()=>{});
    renderTask=documentTask=doc=file=null;
    paper.replaceChildren();width=height=0;
    if(link)URL.revokeObjectURL(link);
    link=null;download.hidden=true;download.removeAttribute('href');
    pager.hidden=true;notice.hidden=true;
    if(report)tool('share').disabled=true;
  }
  function pages(){
    const total=doc.numPages;
    pager.hidden=total===1&&!report;
    if(pager.hidden)return;
    const jump=(n,label,glyph)=>`<button class="icon-button" aria-label="${label}" data-sheet="${n}" ${n<1||n>total?'disabled':''}>${icon(glyph)}</button>`;
    const numbers=total>6?`<span aria-live="polite">${selected} / ${total}</span>`:
      Array.from({length:total},(_,i)=>`<button data-sheet="${i+1}" aria-label="Page ${i+1}" ${i+1===selected?'aria-current="page"':''}>${i+1}</button>`).join('');
    pager.innerHTML=jump(selected-1,'Previous page','left')+numbers+jump(selected+1,'Next page','right');
  }
  async function page(n){
    if(!doc||n<1||n>doc.numPages)return;
    const ticket=++drawId;
    const fromPager=pager.contains(document.activeElement);
    selected=n;renderTask?.cancel();pages();
    if(fromPager||paper.contains(document.activeElement)){
      (pager.querySelector('[aria-current="page"]')||pager.querySelector('button:enabled')||q('[data-close]')).focus({preventScroll:true});
    }
    const busy=setTimeout(()=>{if(ticket===drawId)msg.textContent='Loading page…';},180);
    try{
      const pdfPage=await doc.getPage(n);
      if(ticket!==drawId)return;
      const base=pdfPage.getViewport({scale:1});
      const scale=Math.min(2500/Math.max(base.width,base.height),4);
      const viewport=pdfPage.getViewport({scale});
      const canvas=document.createElement('canvas');
      canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);
      const description=file?.labels?.[n-1]||'Page '+n;
      canvas.setAttribute('aria-label',description);
      renderTask=pdfPage.render({canvasContext:canvas.getContext('2d'),viewport});
      await renderTask.promise;
      if(ticket!==drawId)return;
      pdfPage.cleanup();
      paper.replaceChildren(canvas);
      if(report){
        subtitle.textContent=description+' · '+n+' / '+doc.numPages;
        if(n===1)for(const entry of file.contents){
          const jump=document.createElement('button');
          jump.dataset.sheet=entry.number;
          jump.setAttribute('aria-label',entry.label);
          jump.style.top=entry.top+'%';
          paper.append(jump);
        }
      }
      width=base.width;height=base.height;
      msg.textContent='';reset();
    }catch{
      if(ticket===drawId){paper.replaceChildren();msg.textContent='Preview unavailable. Download the PDF to open it.';}
    }finally{clearTimeout(busy);}
  }
  async function open(i,n=1){
    if(i<0||i>=count)return;
    clear();index=i;
    const ticket=serial;
    if(count>1){tool('prev').disabled=!i;tool('next').disabled=i===count-1;}
    title.textContent=report?'PDF preview':'Attachment';
    subtitle.textContent='';
    msg.textContent=report?'Preparing report…':'Opening attachment…';
    try{
      const result=await load(i,!!q('#include-entries')?.checked);
      if(ticket!==serial||!d.isConnected)return;
      file=result;
      const {source,name}=file;
      if(!report)title.textContent=name;
      subtitle.textContent=report?name:(i+1)+' of '+count;
      link=URL.createObjectURL(source);
      const isPDF=source.type==='application/pdf';
      download.classList.toggle('pdf-button',isPDF);
      download.innerHTML=icon(isPDF?'pdf':'download');
      download.title=isPDF?'Download PDF':'Download';
      download.setAttribute('aria-label',download.title);
      download.href=link;download.download=name;download.hidden=false;
      if(report)tool('share').disabled=false;
      if(isPDF){
        const pdf=await import('/js/pdf.mjs');
        const data=await source.arrayBuffer();
        if(ticket!==serial)return;
        pdf.GlobalWorkerOptions.workerSrc='/js/pdf.worker.mjs';
        const task=pdf.getDocument({data,isEvalSupported:false,useWasm:false,enableXfa:false,
          useSystemFonts:true,maxImageSize:24000000,disableAutoFetch:true});
        documentTask=task;
        const pdfDoc=await task.promise;
        if(ticket!==serial)return;
        doc=pdfDoc;
        await page(Math.min(n,doc.numPages));
      }else{
        const img=new Image();
        img.alt=name;img.src=link;
        await img.decode();
        if(ticket!==serial)return;
        paper.replaceChildren(img);
        width=img.naturalWidth;height=img.naturalHeight;msg.textContent='';reset();
      }
    }catch(e){
      if(ticket!==serial)return;
      msg.textContent=link?'Preview unavailable. Download the file to open it.':e.status===404?'File not available. Restore it to the uploads folder and try again.':
        report?'Unable to prepare this PDF. Try a shorter period or reconnect.':'Unable to open this file. Check your connection.';
    }
  }
  async function share(){
    const files=[new File([file.source],file.name,{type:'application/pdf'})];
    try{
      if(navigator.canShare?.({files})){await navigator.share({files,title:'Centlet report'});return;}
    }catch(e){if(e.name==='AbortError')return;}
    notice.hidden=false;
    notice.textContent='File sharing is unavailable here. Download the PDF and share the saved file.';
  }
  const observer=new ResizeObserver(transform);
  d.addEventListener('click',e=>{
    const button=e.target.closest('button');
    if(!button)return;
    if(button.dataset.sheet){page(+button.dataset.sheet);return;}
    switch(button.dataset.tool){
      case 'in':magnify(zoom*1.4);break;
      case 'out':magnify(zoom/1.4);break;
      case 'turn':angle=(angle+90)%360;dx=dy=0;transform();break;
      case 'fit':reset();break;
      case 'prev':open(index-1);break;
      case 'next':open(index+1);break;
      case 'share':share();break;
    }
  });
  d.onkeydown=e=>{
    if(['ArrowRight','ArrowLeft'].includes(e.key)){
      const dir=e.key==='ArrowLeft'?-1:1;
      if(doc)page(selected+dir);else open(index+dir);
    }else if(['=','+','-','0'].includes(e.key)&&!e.ctrlKey&&!e.metaKey){
      if(e.key==='0')reset();else magnify(zoom*(e.key==='-'?1/1.4:1.4));
    }else return;
    e.preventDefault();
  };
  stage.addEventListener('wheel',e=>{
    if(e.ctrlKey||e.metaKey)return;
    e.preventDefault();magnify(zoom*Math.exp(clamp(-e.deltaY*.002,1)),e.clientX,e.clientY);
  },{passive:false});
  stage.ondblclick=e=>{if(!e.target.closest('button'))magnify(zoom>1?1:2.5,e.clientX,e.clientY);};
  const pointers=new Map();
  const distance=()=>{
    const [a,b]=pointers.values();return Math.hypot(a.x-b.x,a.y-b.y)||1;
  };
  stage.onpointerdown=e=>{
    if(e.button||e.target.closest('button')||pointers.size>=2)return;
    stage.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
  };
  stage.onpointermove=e=>{
    const p=pointers.get(e.pointerId);
    if(!p)return;
    const before=pointers.size===2?distance():0;
    dx+=(e.clientX-p.x)/pointers.size;dy+=(e.clientY-p.y)/pointers.size;
    p.x=e.clientX;p.y=e.clientY;
    if(before){
      const [a,b]=pointers.values();
      magnify(zoom*distance()/before,(a.x+b.x)/2,(a.y+b.y)/2);
    }else transform();
  };
  stage.onpointerup=stage.onpointercancel=stage.onlostpointercapture=e=>pointers.delete(e.pointerId);
  if(report)q('#include-entries').onchange=()=>open(index,selected);
  d.addEventListener('close',()=>{observer.disconnect();clear();},{once:true});
  document.body.append(d);
  window.CentletMotion.show(d);
  observer.observe(stage);open(index,initial);
};
