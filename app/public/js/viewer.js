/* One media dialog for reports, saved receipts and unsaved attachments.
   Only the report generator can request a transaction appendix. */
window.CentletViewer=({load,report,names=[],index=0})=>{
  const {icon,glassButton}=window.CentletCloud;
  const multiple=names.length>1;
  const dialog=document.createElement('dialog');
  dialog.className='file-viewer';
  dialog.setAttribute('aria-labelledby','reader-title');
  dialog.innerHTML=`<div class="dialog-content">
    <header class="reader-head">
      ${glassButton('close','Close preview',{'data-close':''})}
      <h2 id="reader-title" aria-live="polite">${multiple?
        `<button type="button" aria-controls="reader-files" aria-expanded="false"><span></span>${icon('down')}<small></small></button>`:
        '<span></span>'}</h2>
      ${glassButton('share','Share or download',{'data-tool':'share',disabled:'','aria-expanded':false,'aria-controls':'reader-share'})}
      ${multiple?'<div class="reader-menu" id="reader-files" role="group" aria-label="Attachments" hidden></div>':''}
      <div class="reader-menu" id="reader-share" hidden>
        <button type="button" data-share-file hidden>${icon('share')}<span></span></button>
        <a data-download></a>
        <div class="reader-notice" role="status"></div>
      </div>
    </header>
    <div class="reader-scroll" tabindex="0" role="region" aria-label="${report?'Report pages':'Attachment preview'}">
      ${report?`<div class="reader-meta"><span></span>
        <label class="report-option">Transactions <span class="switch"><input type="checkbox" role="switch" id="include-entries"><span></span></span></label>
      </div>`:''}
      <div class="reader-status" role="status"></div>
      <div class="reader-pages"></div>
    </div>
  </div>`;
  const q=sel=>dialog.querySelector(sel);
  const control=name=>q('[data-tool="'+name+'"]');
  const stage=q('.reader-scroll'),stack=q('.reader-pages'),status=q('.reader-status');
  const title=q('#reader-title span'),chooser=q('#reader-title button'),choices=q('#reader-files');
  const options=control('share'),share=q('[data-share-file]'),download=q('[data-download]');
  const details=q('#include-entries'),notice=q('.reader-notice');
  let link,files,pages,picture,menuButton,version=0,zoom=1,rotation=0;

  function closeMenu(focus=false){
    if(!menuButton)return;
    q('#'+menuButton.getAttribute('aria-controls')).hidden=true;
    menuButton.setAttribute('aria-expanded','false');
    if(focus)menuButton.focus({preventScroll:true});
    menuButton=null;
  }
  function bindMenu(button){
    button.onclick=()=>{
      const opening=button!==menuButton;
      closeMenu();
      if(!opening)return;
      menuButton=button;
      const menu=q('#'+button.getAttribute('aria-controls'));
      menu.hidden=false;
      button.setAttribute('aria-expanded','true');
      (menu.querySelector('[aria-pressed=true]')||menu.querySelector('button:not([hidden]),a')).focus({preventScroll:true});
    };
  }
  bindMenu(options);
  if(multiple){
    bindMenu(chooser);
    names.forEach((name,i)=>{
      const button=document.createElement('button');
      button.type='button';
      button.innerHTML=`<span></span>${icon('check')}`;
      button.querySelector('span').textContent=name;
      button.onclick=()=>{
        closeMenu(true);
        if(i!==index){index=i;prepare();}
      };
      choices.append(button);
    });
  }
  dialog.addEventListener('click',e=>{
    if(!e.target.closest('.reader-menu,[aria-controls]'))closeMenu();
  });
  dialog.addEventListener('focusin',e=>{
    if(menuButton&&e.target!==menuButton&&!e.target.closest('.reader-menu'))closeMenu();
  });
  dialog.addEventListener('cancel',e=>{
    if(menuButton){e.preventDefault();e.stopImmediatePropagation();closeMenu(true);}
  });
  download.onclick=()=>closeMenu(true);
  share.onclick=async()=>{
    const stamp=version;
    try{
      await navigator.share({files,title:report?'Centlet financial report':title.textContent});
      if(stamp===version)closeMenu(true);
    }catch(e){
      if(stamp===version&&e.name!=='AbortError')notice.textContent='Couldn’t share this file. Download it to share a copy.';
    }
  };
  function offerFile({source,name},isPDF){
    link=URL.createObjectURL(source);
    download.href=link;download.download=name;
    const type=isPDF?'PDF':'image';
    download.classList.toggle('pdf-button',isPDF);
    download.innerHTML=icon(isPDF?'pdf':'download')+'Download '+type;
    files=[new File([source],name,{type:source.type})];
    share.querySelector('span').textContent='Share '+type;
    share.hidden=true;
    try{share.hidden=!(navigator.share&&navigator.canShare?.({files}));}catch{}
    options.title='Share or download '+type;
    options.setAttribute('aria-label',options.title);
    options.disabled=false;
  }
  function sizePicture(){
    if(!picture)return;
    const ratio=picture.naturalWidth/picture.naturalHeight,turned=rotation%180!==0;
    const aspect=turned?1/ratio:ratio;
    const room=stage.clientHeight-parseFloat(getComputedStyle(stage).paddingBottom)-12;
    stack.style.setProperty('--fit',Math.max(1,room*aspect)+'px');
    picture.parentElement.style.aspectRatio=String(aspect);
    picture.style.width=(turned?100*ratio:100)+'%';
    picture.style.transform='translate(-50%,-50%) rotate('+rotation+'deg)';
  }
  const resize=new ResizeObserver(sizePicture);
  function clear(){
    version++;
    closeMenu();
    pages?.destroy();
    pages=picture=files=null;
    if(link)URL.revokeObjectURL(link);
    link=null;download.removeAttribute('href');options.disabled=true;
    notice.textContent='';
    stack.replaceChildren();
    stack.style.removeProperty('--fit');
    stack.style.removeProperty('--zoom');
    stack.classList.remove('zoomed');
    zoom=1;rotation=0;
    tap=pinch=drag=null;
    stage.scrollTo(0,0);
  }
  async function prepare(initial=1){
    clear();
    const stamp=version;
    title.textContent=report?report.title:names[index]||'Attachment';
    title.title=title.textContent;
    if(multiple){
      q('#reader-title small').textContent=(index+1)+' of '+names.length;
      chooser.setAttribute('aria-label','Choose attachment, '+(index+1)+' of '+names.length+', '+title.textContent);
      Array.from(choices.children).forEach((b,i)=>b.setAttribute('aria-pressed',String(i===index)));
    }
    status.textContent=report?'Preparing report…':'Opening attachment…';
    try{
      const file=await load({index,details:!!details?.checked});
      if(stamp!==version)return;
      const isPDF=file.source.type==='application/pdf';
      offerFile(file,isPDF);
      if(isPDF){
        pages=window.CentletPDFPages(stage,stack);
        await pages.open(file,initial);
      }else{
        const img=new Image();
        img.alt=file.name;img.src=link;
        await img.decode();
        if(stamp!==version)return;
        const sheet=document.createElement('div');
        sheet.className='viewer-paper picture';
        sheet.append(img);stack.append(sheet);
        picture=img;sizePicture();
      }
      if(stamp!==version)return;
      status.textContent='';
    }catch(error){
      if(stamp!==version)return;
      status.textContent=link?'Preview unavailable. Use Share to download the file.':
        report?'Couldn’t prepare this report. Try a shorter period or reconnect.':
        error.status===404?'File unavailable. Run Check attachments in Settings → Backup & restore.':
        'Unable to open this file. Check your connection.';
    }
  }

  // Pinch, double-tap and desktop zoom keep the point being read under the pointer.
  const maximum=()=>report?4:6;
  function magnify(value,x,y){
    const next=Math.min(maximum(),Math.max(1,value));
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
  function changeView(action){
    if(action==='turn'||action==='fit'){
      magnify(1);
      const next=action==='fit'?0:(rotation+90)%360;
      if(rotation!==next){
        rotation=next;
        if(picture)sizePicture();
        else pages?.rotate(rotation);
      }
    }else magnify(zoom*(action==='in'?1.4:1/1.4));
  }
  let drag,pinch,tap,lastTouch=-Infinity;
  const distance=([a,b])=>Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY)||1;
  stage.addEventListener('touchstart',e=>{
    if(e.touches.length===2){tap=null;pinch={distance:distance(e.touches),zoom};}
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
    if(!e.ctrlKey&&!e.metaKey&&!picture)return;
    e.preventDefault();magnify(zoom*Math.exp(-e.deltaY*.004),e.clientX,e.clientY);
  },{passive:false});
  // Touch panning uses native momentum scrolling. Drag a zoomed sheet with a mouse.
  stage.onpointerdown=e=>{
    if(e.pointerType!=='mouse'||e.button||zoom===1||!e.target.closest('.viewer-paper')||e.target.closest('button'))return;
    stage.setPointerCapture(e.pointerId);
    drag={x:e.clientX+stage.scrollLeft,y:e.clientY+stage.scrollTop};
  };
  stage.onpointermove=e=>{
    if(drag&&stage.hasPointerCapture(e.pointerId))stage.scrollTo(drag.x-e.clientX,drag.y-e.clientY);
  };
  stage.onlostpointercapture=()=>{drag=null;};
  dialog.onkeydown=e=>{
    if(e.ctrlKey||e.metaKey||e.altKey||menuButton)return;
    if(!report&&e.key.toLowerCase()==='r'&&stack.children.length){
      e.preventDefault();changeView('turn');
    }else if(['=','+','-','0'].includes(e.key)){
      e.preventDefault();changeView(e.key==='0'?'fit':e.key==='-'?'out':'in');
    }else if(['ArrowLeft','ArrowRight'].includes(e.key)&&zoom===1){
      const direction=e.key==='ArrowLeft'?-1:1;
      if(pages&&stack.childElementCount>1)pages.step(direction);
      else if(multiple&&names[index+direction]){index+=direction;prepare();}
      else return;
      e.preventDefault();
    }else if(['PageDown','PageUp','Home','End'].includes(e.key))stage.focus({preventScroll:true});
  };
  if(report){
    q('.reader-meta > span').textContent=report.subtitle;
    details.onchange=()=>prepare();
  }
  dialog.addEventListener('close',()=>{resize.disconnect();clear();},{once:true});
  document.body.append(dialog);
  window.CentletMotion.show(dialog);
  resize.observe(stage);
  prepare(report?.initial);
  return dialog;
};
