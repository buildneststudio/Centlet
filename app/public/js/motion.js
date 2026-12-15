/* One persistent dock and one native modal surface, including nested forms. */
(() => {
  'use strict';
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const phone = matchMedia('(max-width: 640px)');
  const ease = 'cubic-bezier(.2,.8,.2,1)';
  const settle = 'cubic-bezier(.19,1,.3,1)';
  let lastPage, leaving;

  function animate(node, id, frames, duration, easing = ease) {
    if (reduced.matches || !node.animate) return null;
    return node.animate(frames, { id, duration, easing });
  }

  // Measure the actual label widths. A finger can change targets again
  // mid-flight without resetting the glass highlight to the last button.
  function alignLens(nav, slide) {
    const lens = nav.querySelector('.nav-lens');
    const active = nav.querySelector('.active');
    if (!active) { lens.style.opacity = '0'; return; }
    const x = active.offsetLeft, width = active.offsetWidth;
    const target = 'translateX(' + x + 'px)';
    if (!slide && lens.style.opacity === '1' && lens.style.width === width + 'px' && lens.style.transform === target) return;
    const from = lens.getBoundingClientRect();
    lens.getAnimations().forEach(animation => animation.cancel());
    lens.style.opacity = '1';
    lens.style.width = width + 'px';
    lens.style.transform = target;
    if (!slide || !from.width || !width) return;
    const travel = from.left - lens.getBoundingClientRect().left;
    if (Math.abs(travel) < 1) return;
    const overshoot = Math.sign(travel) * Math.min(4, Math.abs(travel) * .025);
    animate(lens, 'glass-selection', [
      { transform: `translateX(${x + travel}px) scaleX(${from.width/width})`, easing: 'cubic-bezier(.22,.72,.2,1)' },
      { transform: `translateX(${x - overshoot}px) scaleX(1.012)`, offset: .72, easing: ease },
      { transform: lens.style.transform }
    ], 385, 'linear');
    animate(active.querySelector('svg'), 'tab-icon', [
      {transform:'scale(.92)'}, {transform:'scale(1.075)',offset:.45}, {transform:'scale(1)'}
    ], 330);
  }

  function transitionPage(oldMain, main, direction) {
    leaving?.remove();
    const rect = oldMain.getBoundingClientRect();
    const list = oldMain.querySelector(':scope > :is(.ledger-panel,.records)');
    const listHeight = list?.offsetHeight;
    const inset = getComputedStyle(oldMain).getPropertyValue('--inset');
    oldMain.replaceWith(main);
    window.scrollTo(0, 0);
    if (reduced.matches || !main.animate) return;
    // Preserve the outgoing viewport while the new page starts at its top.
    // The old content cannot receive focus or intercept the next tap.
    const outgoing = document.createElement('div');
    leaving = outgoing;
    outgoing.inert = true;
    outgoing.className = 'outgoing';
    outgoing.setAttribute('aria-hidden','true');
    oldMain.querySelectorAll('[id]').forEach(node => node.removeAttribute('id'));
    Object.assign(outgoing.style, {left:rect.left+'px', top:Math.max(0,rect.top)+'px', width:rect.width+'px'});
    outgoing.style.setProperty('--inset',inset);
    if(list) list.style.minHeight=listHeight+'px';
    outgoing.append(oldMain);
    // Keep a viewport-sized slice even when leaving the end of a long page.
    if(rect.top<0)outgoing.style.paddingBottom='calc(var(--dock-h) + var(--dock-b) + var(--inset))';
    document.body.append(outgoing);
    if(rect.top<0)outgoing.scrollTop=-rect.top;
    const distance = phone.matches ? 18 : 12;
    const fade = animate(outgoing, 'page-out', [
      {opacity:1,transform:'translateX(0)'}, {opacity:0,transform:`translateX(${-direction*distance/2}px)`}
    ], 140, 'ease-out');
    fade.onfinish = fade.oncancel = () => {
      outgoing.remove();
      if (leaving === outgoing) leaving = null;
    };
    animate(main, 'page-in', [
      {opacity:0,transform:`translateX(${direction * distance}px)`},
      {opacity:1,transform:'translateX(0)'}
    ], 290, 'cubic-bezier(.23,.72,.26,1)');
  }

  // Month changes share the dock, arrow buttons and card surfaces. Only values
  // and rows travel. Keep the previous month's content for a short crossfade.
  let monthLayer;
  function changeMonth(header, nextHeader, oldMain, main, direction) {
    const date=header.querySelector('.month-picker span');
    const nextDate=nextHeader.querySelector('.month-picker span');
    const layer=document.createElement('div');
    monthLayer=layer;
    layer.className='month-layer';
    layer.inert=true;
    layer.setAttribute('aria-hidden','true');
    const moving='.dial, .metrics, .legend, .activity-panel .entry-list, .matches .entry-list, .activity-panel .unit';
    const capture=node=>{
      const r=node.getBoundingClientRect();
      if(!r.width || r.bottom<0 || r.top>innerHeight) return;
      const clone=node.cloneNode(true);
      clone.querySelectorAll('[id]').forEach(el=>el.removeAttribute('id'));
      const style=getComputedStyle(node);
      Object.assign(clone.style,{position:'absolute',left:r.left+'px',top:r.top+'px',width:r.width+'px',
        height:r.height+'px',fontSize:style.fontSize,fontWeight:style.fontWeight,margin:0,
        paddingLeft:style.paddingLeft,paddingRight:style.paddingRight});
      if(node===date) {
        clone.className='past-month';
        clone.style.letterSpacing=style.letterSpacing;
      }
      layer.append(clone);
      clone.scrollTop=node.scrollTop;
    };
    capture(date);
    oldMain.querySelectorAll(moving).forEach(capture);
    const before=['.dashboard','.overview-bottom','.activity-panel','.upcoming'].map(selector=>[
      selector,oldMain.querySelector(selector)?.getBoundingClientRect()
    ]);
    date.replaceWith(nextDate);
    oldMain.replaceWith(main);
    document.body.append(layer);
    const travel=direction*(phone.matches?28:38);
    const incoming=[
      {opacity:0,transform:'translate3d('+travel+'px,0,0)'},
      {opacity:1,transform:'translate3d(0,0,0)'}
    ];
    const out=animate(layer,'month-out',[
      {opacity:1,transform:'translateX(0)'},
      {opacity:0,transform:'translateX('+(-travel*.78)+'px)'}
    ],185,'cubic-bezier(.4,0,.75,.65)');
    out.onfinish=out.oncancel=()=>{layer.remove();if(monthLayer===layer)monthLayer=null;};
    animate(nextDate,'month-title',incoming,350);
    for(const el of main.querySelectorAll(moving)) animate(el,'month-in',incoming,370,'cubic-bezier(.25,.62,.22,1)');
    for(const [selector,r] of before) {
      const el=main.querySelector(selector);
      if(!r || !el) continue;
      const after=el.getBoundingClientRect();
      if(selector==='.overview-bottom') {
        const shift=r.top-after.top;
        if(shift) animate(el,'month-position',[{transform:'translateY('+shift+'px)'},{transform:'none'}],345);
      } else if(Math.abs(r.height-after.height)>1) {
        animate(el,'month-size',[{height:r.height+'px',overflow:'clip'},{height:after.height+'px',overflow:'clip'}],345);
      }
    }
  }

  function selectTab(group,current) {
    group.querySelectorAll('button').forEach(button=>{
      const selected=button.dataset.tab===current;
      button.classList.toggle('active',selected);
      button.setAttribute('aria-pressed',String(selected));
    });
  }
  function animateList(list) {
    animate(list, 'table-in', [{opacity:.25,transform:'translateY(5px)'},{opacity:1,transform:'none'}],200);
  }

  function detail(main,back=false) {
    animate(main,'navigate',[{transform:`translateX(${back?-16:21}px)`,opacity:.25},{transform:'none',opacity:1}],255,settle);
  }
  function changes(before,main){
    if(reduced.matches)return;
    const collect=(el,selector,key)=>new Map([...el.querySelectorAll(selector)].map(node=>[node.dataset[key],node]));
    const figures=collect(before,'[data-figure]','figure');
    for(const [key,node] of collect(main,'[data-figure]','figure')){
      const old=figures.get(key);
      if(old&&old.textContent!==node.textContent)animate(node,'amount',[{opacity:.36,transform:'translateY(4px)'},{opacity:1,transform:'none'}],280);
    }
    const paths=collect(before,'[data-segment]','segment');
    for(const [key,node] of collect(main,'[data-segment]','segment')){
      if(paths.get(key)?.getAttribute('d')!==node.getAttribute('d'))animate(node,'segment',[{opacity:.22},{}],340);
    }
  }
  function update(root, html, page, order, monthDirection, preserving=false) {
    monthLayer?.remove();
    const changed = lastPage !== page;
    const rank = id => id === 'settings' ? order.length : order.indexOf(id);
    const previous = lastPage;
    lastPage = page;
    if (!root.querySelector('.app-shell')) {
      root.innerHTML = html;
      const nav = root.querySelector('.bottom-nav');
      alignLens(nav,false);
      new ResizeObserver(() => alignLens(nav,false)).observe(nav);
      return;
    }
    const template = document.createElement('template');
    template.innerHTML = html;
    const next = template.content;
    const header = root.querySelector('.topbar');
    const nextHeader = next.querySelector('.topbar');
    const oldMain = root.querySelector('main');
    const main = next.querySelector('main');
    if(monthDirection && !changed && !reduced.matches && main.animate &&
       header.querySelector('.month-picker') && nextHeader.querySelector('.month-picker')) {
      changeMonth(header,nextHeader,oldMain,main,monthDirection);
      return;
    }
    if (!header.isEqualNode(nextHeader)) {
      header.replaceWith(nextHeader);
      const date = nextHeader.querySelector('.month-picker span, .current-label');
      if (date) animate(date, 'date-in', [{opacity:0,transform:'translateY(4px)'},{opacity:1,transform:'none'}],210);
    }
    if (!changed) {
      // Keep the segmented control in place when only its selection changes.
      const groups=main.querySelectorAll('.segmented[data-group]');
      const focused=oldMain.querySelector('.segmented[data-group] button:focus');
      for(const after of groups) {
        const prev=oldMain.querySelector('[data-group="'+after.dataset.group+'"]');
        if(!prev) continue;
        selectTab(prev,after.querySelector('.active').dataset.tab);
        after.replaceWith(prev);
      }
      // Start animations on the live document, after leaving the template's inert timeline.
      oldMain.replaceWith(main);
      if(focused?.isConnected) focused.focus({preventScroll:true});
      if(preserving)changes(oldMain,main);
      else if(groups.length)main.querySelectorAll('.entry-list').forEach(animateList);
      return;
    }
    const nav = root.querySelector('.bottom-nav');
    for (const button of nav.querySelectorAll('button')) {
      const selected = button.dataset.page === page;
      button.classList.toggle('active',selected);
      if (selected) button.setAttribute('aria-current','page');
      else button.removeAttribute('aria-current');
    }
    const add = root.querySelector('.dock-add');
    const nextAdd = next.querySelector('.dock-add');
    if (add.dataset.action !== nextAdd.dataset.action) {
      add.dataset.action = nextAdd.dataset.action;
      add.setAttribute('aria-label',nextAdd.getAttribute('aria-label'));
      const label = add.querySelector('span');
      label.textContent = nextAdd.textContent;
      animate(label,'action-label',[{opacity:0},{opacity:1}],200);
    }
    transitionPage(oldMain,main,Math.sign(rank(page)-rank(previous)));
    alignLens(nav,previous !== 'settings');
  }

  function resize(dialog, mutate) {
    const height = dialog.offsetHeight;
    dialog.getAnimations().filter(a => a.id === 'resize').forEach(a=>a.cancel());
    mutate();
    const target = dialog.offsetHeight;
    if (height !== target) animate(dialog,'resize',[{height:height+'px'},{height:target+'px'}],285,ease);
  }

  // Stack the two panels on the same backdrop while the new sheet rises.
  // Keep the previous scroll position and disable interaction with the old panel.
  function liftSheet(dialog, replace) {
    const previous = dialog.firstElementChild;
    const offset = previous.scrollTop;
    previous.inert = true;
    previous.setAttribute('aria-hidden', 'true');
    previous.querySelectorAll('[id]').forEach(node => node.removeAttribute('id'));
    replace();
    const panel = dialog.firstElementChild;
    dialog.classList.add('sheet-stack');
    dialog.append(previous);
    previous.scrollTop = offset;
    const out = animate(previous,'sheet-out',[
      {opacity:1,transform:'none'}, {opacity:0,transform:'translateY(14px) scale(.965)'}
    ],260,ease);
    const lift = animate(panel,'sheet-in',[
      {transform:'translateY(101%)'}, {transform:'none'}
    ],420,settle);
    // Keep the outgoing layer faded until the stack is dismantled.
    out.effect.updateTiming({fill:'forwards'});
    const finish = () => {
      lift.onfinish = lift.oncancel = null;
      lift.cancel();
      out.cancel();
      previous.remove();
      dialog.classList.remove('sheet-stack');
      delete dialog.finishLift;
    };
    dialog.finishLift = lift.onfinish = lift.oncancel = finish;
  }

  function dismiss(dialog, afterClose) {
    if (!dialog.open || dialog.hasAttribute('data-saving') || dialog.classList.contains('closing')) return;
    const close = () => {
      dialog.close();
      dialog.finishLift?.();
      dialog.remove();
      afterClose?.();
    };
    if (!phone.matches && dialog.classList.contains('picker-panel')) return close();
    // Dismissing mid-transition must start from the frame on screen.
    dialog.getAnimations({subtree:true}).forEach(animation => {
      if (['sheet-in','sheet-out','resize','detail-in'].includes(animation.id)) animation.pause();
    });
    const { transform, opacity } = getComputedStyle(dialog);
    dialog.classList.add('closing');
    // The native close event can run after an immediate page refresh.
    dialog.dispatchEvent(new Event('centlet-dismiss'));
    dialog.querySelector('.dialog-content').inert = true;
    const exit = animate(dialog, 'dismiss', [
      {transform,opacity},
      phone.matches ? {transform:'translateY(103%)',opacity:1} : {transform:'scale(.968) translateY(12px)',opacity:0}
    ],phone.matches ? 225 : 165,'cubic-bezier(.32,0,.7,.35)');
    if (exit) exit.onfinish = exit.oncancel = close;
    else close();
  }

  function addDrag(dialog) {
    let drag;
    dialog.addEventListener('pointerdown', event => {
      if (!phone.matches || !event.isPrimary || event.button !== 0 || event.target.closest('button,a,input,select,textarea,label,[role="button"]') ||
          !event.target.closest('.sheet-handle,.dialog-head')) return;
      drag = {id:event.pointerId, start:event.clientY, time:event.timeStamp};
      dialog.setPointerCapture(event.pointerId);
    });
    dialog.addEventListener('pointermove', event => {
      if (drag?.id !== event.pointerId) return;
      const distance = event.clientY - drag.start;
      dialog.style.transform = 'translateY(' + Math.max(distance,distance*.05) + 'px)';
    });
    function release(event) {
      if (drag?.id !== event.pointerId) return;
      const distance = event.clientY - drag.start;
      const speed = distance / Math.max(1,event.timeStamp-drag.time);
      drag = null;
      if (event.type === 'pointerup' && (distance > dialog.offsetHeight*.26 || (distance > 60 && speed > .62))) {
        dismiss(dialog);
        return;
      }
      const from = dialog.style.transform;
      dialog.style.transform = '';
      if (from) animate(dialog,'snap-back',[{transform:from},{transform:'none'}],290,settle);
    }
    dialog.addEventListener('pointerup', release);
    dialog.addEventListener('pointercancel', release);
  }

  function aboveAdd(dialog,button) {
    const place=()=>{
      const rect=button.getBoundingClientRect();
      dialog.style.setProperty('--button-right',Math.max(14,document.documentElement.getBoundingClientRect().right-rect.right)+'px');
      dialog.style.setProperty('--button-bottom',(window.innerHeight-rect.top+14)+'px');
    };
    dialog.classList.add('dock-form');
    place();
    window.addEventListener('resize',place);
    const observer=new ResizeObserver(place);
    observer.observe(button);
    dialog.addEventListener('close',()=>{
      observer.disconnect();
      window.removeEventListener('resize',place);
    },{once:true});
  }
  function present(host, content, setup, dockButton) {
    let dialog = host.querySelector('dialog[open]');
    const nested = !!dialog;
    if (nested) {
      if (dialog.classList.contains('closing')) return;
      dialog.finishLift?.();
      dialog.releaseFiles?.();
      // Bind controls and thumbnails before measuring the new panel.
      const replace = () => {
        dialog.innerHTML = content;
        dialog.querySelector('[data-close]').focus({preventScroll:true});
        setup?.(dialog);
      };
      if (phone.matches && !reduced.matches && dialog.animate) {
        liftSheet(dialog,replace);
        return;
      }
      resize(dialog,replace);
      animate(dialog.firstElementChild,'detail-in',[
        {opacity:0,transform:'translateX(20px)'},{opacity:1,transform:'none'}
      ],280);
    } else {
      dialog = document.createElement('dialog');
      dialog.setAttribute('aria-labelledby','dialog-title');
      dialog.innerHTML = content;
      host.replaceChildren(dialog);
      show(dialog,dockButton);
      setup?.(dialog);
    }
  }
  function show(dialog,dockButton) {
    dialog.addEventListener('scroll', ({target}) => {
      if (target.classList.contains('dialog-content')) {
        target.classList.toggle('scrolled', target.scrollTop > 1);
      }
    }, {capture:true, passive:true});
    dialog.addEventListener('cancel',event => { event.preventDefault(); dismiss(dialog); });
    dialog.addEventListener('click',event => {
      if (event.target.closest('[data-close]')) return dismiss(dialog);
      if (event.target !== dialog) return;
      const rect = dialog.getBoundingClientRect();
      if (event.clientY < rect.top || event.clientY > rect.bottom || event.clientX < rect.left || event.clientX > rect.right) dismiss(dialog);
    });
    addDrag(dialog);
    if(dockButton) aboveAdd(dialog,dockButton);
    dialog.showModal();
    // Anchored desktop pickers animate from the trigger using their CSS origin.
    if (!phone.matches && dialog.classList.contains('picker-panel')) return;
    animate(dialog,'present',[
      phone.matches ? {transform:'translateY(101%)',opacity:1} : {transform:'scale(.945) translateY(16px)',opacity:0},
      {transform:'none',opacity:1}
    ],phone.matches ? 420 : 285,settle);
  }

  // A separate modal keeps the original form, unsaved edits and scroll position intact.
  function decision(content) {
    if (document.querySelector('dialog.decision[open]')) return Promise.resolve(false);
    const dialog = document.createElement('dialog');
    dialog.className = 'decision';
    dialog.setAttribute('role','alertdialog');
    dialog.setAttribute('aria-labelledby','decision-title');
    dialog.setAttribute('aria-describedby','decision-message');
    dialog.innerHTML = content;
    document.body.append(dialog);
    return new Promise(resolve => {
      let accepted = false;
      dialog.querySelector('[data-accept]').onclick = () => {
        if (dialog.classList.contains('closing')) return;
        accepted = true;
        dismiss(dialog);
      };
      dialog.addEventListener('close', () => resolve(accepted), {once:true});
      show(dialog);
    });
  }
  window.CentletMotion = {update, detail, selectTab, animateList, present, show, dismiss, decision};
})();
