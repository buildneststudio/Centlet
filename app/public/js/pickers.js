/* A second, short-lived dialog keeps the form, its draft and scroll position intact. */
window.createPickers = ({store, icon, esc, formatDate}) => {
  const {show,dismiss}=window.CentletMotion;
  const pad = n => String(n).padStart(2,'0');
  // Keep triggers visible. Prefer the space below and flip only when it is too short.
  function anchorPanel(d,button) {
    const events=new AbortController();
    const selected=()=>d.querySelector('[aria-pressed=true]');
    button.setAttribute('aria-expanded','true');
    const position=()=>{
      if(!button.isConnected) {d.close();return;}
      if(!matchMedia('(min-width: 641px)').matches) {
        d.removeAttribute('style');
        delete d.dataset.side;
        return;
      }
      const r=button.getBoundingClientRect();
      const w=document.documentElement.getBoundingClientRect().width,h=window.innerHeight;
      const topRoom=r.top-20,belowRoom=h-r.bottom-20;
      const calendar=d.classList.contains('date-sheet');
      const categories=d.classList.contains('category-sheet');
      const budget=d.classList.contains('budget-sheet');
      const minimum=budget?410:calendar?320:d.querySelector('.search-wrap')?226:166;
      const above=belowRoom<minimum && topRoom>belowRoom;
      const preferred=budget?348:d.classList.contains('period-sheet')?420:calendar?334:categories?326:d.classList.contains('searchable')?364:298;
      const width=Math.min(w-24,Math.max(Math.min(r.width,420),preferred));
      const rightAligned=r.left+r.width/2>w/2;
      const left=Math.max(12,Math.min(w-width-12,rightAligned?r.right-width:r.left));
      d.dataset.side=above?'above':'below';
      Object.assign(d.style,{left:left+'px',width:width+'px',bottom:above?(h-r.top+8)+'px':'auto',
        top:above?'auto':(r.bottom+8)+'px',maxHeight:Math.max(100,above?topRoom:belowRoom)+'px',
        transformOrigin:(rightAligned?'right':'left')+(above?' bottom':' top')});
    };
    d.addEventListener('close',()=>{
      events.abort();
      button.setAttribute('aria-expanded','false');
      if(button.isConnected && !document.body.classList.contains('is-locked')) button.focus({preventScroll:true});
    },{once:true});
    window.addEventListener('resize',position,{signal:events.signal});
    button.closest('dialog')?.addEventListener('scroll',position,{capture:true,signal:events.signal});
    position();
    for(const item of button.closest('dialog,main')?.getAnimations()||[]) item.finished.then(()=>{if(d.open)position();},()=>{});
    selected()?.scrollIntoView({block:'nearest'});
  }
  function panel(title, content, kind, trigger) {
    const d = document.createElement('dialog');
    d.className = 'picker-panel ' + kind;
    d.setAttribute('aria-label', title);
    d.innerHTML = `<div class="dialog-content"><div class="dialog-head"><h2>${esc(title)}</h2>
      ${window.CentletCloud.glassButton('close','Close picker',{'data-close':''})}</div>${content}</div>`;
    document.body.append(d);
    d.onclose = () => d.remove();
    show(d);
    anchorPanel(d,trigger);
    return d;
  }
  function categorySymbol(cat,cls){
    const style=cat?.id?store.categoryStyle(cat):{color:'var(--blue)',icon:'list'};
    return `<span class="${cls}" style="--tint:${style.color}">${icon(style.icon)}</span>`;
  }
  function categoryLabel(id) {
    const cat = store.get().categories.find(c=>c.id===id);
    return `${categorySymbol(cat,'picker-symbol')}
      <span${cat?'':' class="muted"'}>${esc(cat?.name || 'Choose category')}</span>${icon('down')}`;
  }
  function categoryField(id, name = 'categoryId', optional=false) {
    return `<button class="choice-field" type="button" aria-haspopup="dialog" data-choose-category ${optional?'data-optional':''} aria-label="Category, ${esc(store.get().categories.find(c=>c.id===id)?.name||'Choose category')}">${categoryLabel(id)}</button>
      <input type="hidden" name="${name}" value="${esc(id)}">`;
  }
  function categoryPicker(trigger,selected,select,{filter=false,cats=store.get().categories,sourceTabs=''}={}) {
    const empty=filter?'All categories':trigger.hasAttribute('data-optional')?'No category':'';
    const choices=empty?[{id:'',name:empty},...cats]:cats;
    const d = panel(sourceTabs?'Filter transactions':filter ? 'Filter by category' : 'Choose category',
      `${sourceTabs}<div class="search-wrap">${icon('search')}<input type="search" placeholder="Search categories" aria-label="Search categories"></div>
      <div class="choice-list">${choices.map(c=>`<button data-id="${esc(c.id)}" aria-pressed="${c.id===selected}">
        ${categorySymbol(c,'entry-icon')}
        <span>${esc(c.name)}</span>${c.id===selected ? icon('check') : ''}</button>`).join('')}
        <p class="empty" hidden>No matching categories.</p></div>`,'category-sheet',trigger);
    const buttons = [...d.querySelectorAll('[data-id]')];
    for(const b of d.querySelectorAll('[data-action="source"]')) b.onclick=()=>{dismiss(d);select(selected,b.dataset.tab);};
    for (const b of buttons) b.onclick = () => { dismiss(d); select(b.dataset.id); };
    navigate(d,buttons);
  }
  function navigate(d,buttons){
    const search=d.querySelector('input[type=search]');
    const visible = () => buttons.filter(b=>!b.hidden);
    if(search) search.oninput = () => {
      const q = search.value.trim().toLowerCase();
      for(const b of buttons)b.hidden=!(b.textContent+' '+(b.dataset.value||'')).toLowerCase().includes(q);
      d.querySelector('.choice-list').scrollTop=0;
      d.querySelector('.empty').hidden = visible().length > 0;
    };
    d.onkeydown = e => {
      const list = visible();
      if(e.key === 'Enter' && e.target===search) {e.preventDefault();list[0]?.click();}
      if(!['ArrowDown','ArrowUp'].includes(e.key)) return;
      e.preventDefault();
      const next = list.indexOf(e.target)+(e.key==='ArrowDown'?1:-1);
      (next < 0 ? search||list.at(-1) : list[Math.min(next,list.length-1)])?.focus();
    };
    if(!search) d.querySelector('[aria-pressed=true]')?.focus({preventScroll:true});
    else if (!matchMedia('(pointer: coarse)').matches) search.focus({preventScroll:true});
    else d.querySelector('[aria-pressed=true]')?.scrollIntoView({block:'nearest'});
  }
  function chooseDate(trigger, selected, commit) {
    const today = store.localDate();
    const d = panel('Choose date',`<div class="calendar-nav">
      <button class="icon-button" data-move="-1" aria-label="Previous month">${icon('left')}</button>
      <select aria-label="Month">${Array.from({length:12},(_,m)=>`<option value="${m}">${new Date(2026,m,1).toLocaleDateString('en',{month:'long'})}</option>`).join('')}</select>
      <input type="number" aria-label="Year" min="1000" max="9999" inputmode="numeric">
      <button class="icon-button" data-move="1" aria-label="Next month">${icon('right')}</button></div>
      <div class="calendar-grid"></div>
      <button class="btn" data-today>Today</button>`,'date-sheet',trigger);
    const year = d.querySelector('input'), month = d.querySelector('select');
    const grid = d.querySelector('.calendar-grid');
    let cursor = selected || today;
    function draw(day, focus = false) {
      if (!/^[1-9]\d{3}-\d\d-\d\d$/.test(day)) return;
      cursor = day;
      const date = store.parseDate(day);
      month.value = date.getMonth();
      year.value = date.getFullYear();
      month.refreshChoice?.();
      const start = day.slice(0,8);
      const last = new Date(+year.value,+month.value+1,0).getDate();
      const skip = store.parseDate(start+'01').getDay();
      grid.innerHTML = ['Su','Mo','Tu','We','Th','Fr','Sa'].map(s=>`<span>${s}</span>`).join('')+
        Array.from({length:last},(_,i)=>{
          const value = start+pad(i+1);
          return `<button data-day="${value}" aria-label="${formatDate(value)}" aria-pressed="${value===selected}"
            tabindex="${value===day?0:-1}" ${value===today?'aria-current="date"':''} ${i===0?`style="grid-column:${skip+1}"`:''}>${i+1}</button>`;
        }).join('');
      if(focus) grid.querySelector('[tabindex="0"]').focus();
    }
    const apply = () => {
      if (year.valueAsNumber >= 1000 && year.valueAsNumber <= 9999 && Number.isInteger(year.valueAsNumber))
        draw(year.value+'-'+pad(+month.value+1)+'-01');
      else draw(cursor);
    };
    year.onchange = month.onchange = apply;
    year.onkeydown = e => { if(e.key==='Enter'){ e.preventDefault();apply();grid.querySelector('[tabindex="0"]').focus(); } };
    d.addEventListener('click', e => {
      const b = e.target.closest('button');
      if(!b) return;
      if(b.dataset.move) draw(store.addMonths(cursor,+b.dataset.move));
      if(b.hasAttribute('data-today') || b.dataset.day) { dismiss(d);commit(b.dataset.day || today); }
    });
    grid.onkeydown = e => {
      const delta = {ArrowLeft:-1,ArrowRight:1,ArrowDown:7,ArrowUp:-7}[e.key];
      if(delta){e.preventDefault();draw(store.addDays(cursor,delta),true);}
      if(['PageUp','PageDown'].includes(e.key)){e.preventDefault();draw(store.addMonths(cursor,e.key==='PageUp'?-1:1),true);}
    };
    draw(cursor,true);
    bindSelects(d);
  }

  // Keep a real select for form submission, validation and the existing change handlers.
  function bindSelects(root) {
    for(const field of root.querySelectorAll('select')) {
      if(field.refreshChoice) continue;
      const label=field.labels?.[0];
      const title=field.getAttribute('aria-label')||label?.querySelector('.field-label')?.textContent.trim()||'Choose an option';
      const currency=field.id==='setting-currency',zone=field.name==='zone',direction=field.id==='debt-direction';
      function glyph(o){
        if(currency&&!o.value.startsWith('X')){
          const i=window.CentletCurrencies.codes.indexOf(o.value);
          return `<span class="currency-flag" aria-hidden="true" style="background-position:${i%15*100/14}% ${Math.floor(i/15)*10}%"></span>`;
        }
        const symbols={light:'sun',dark:'moon',system:'desktop',owe:'outgoing',owed:'incoming',once:'check',expense:'wallet',income:'income'};
          const sectionIcon={transactions:'wallet',subscriptions:'calendar',debts:'layers',payments:'wallet',warranties:'shield'};
          const symbol=field.id==='transfer-kind'?sectionIcon[o.value]:zone||currency?'globe':symbols[o.value]||(field.name==='minutes'?'lock':'calendar');
        return `<span class="entry-icon" style="--tint:var(--${direction?'flow':'blue'})">${icon(symbol)}</span>`;
      }
      const button=document.createElement('button');
      button.type='button';
      button.className='choice-field select-trigger';
      button.setAttribute('aria-haspopup','dialog');
      if(field.id) {
        button.id=field.id+'-trigger';
        if(label) label.htmlFor=button.id;
      }
      field.hidden=true;
      field.after(button);
      field.refreshChoice=()=>{
        button.disabled=field.disabled;
        const text=currency?field.value:zone?field.value.split('/').at(-1).replaceAll('_',' '):field.selectedOptions[0]?.textContent||'Choose';
        if(direction)button.dataset.direction=field.value;
        button.innerHTML=`${currency||direction?glyph(field.selectedOptions[0]):''}<span>${esc(text)}</span>${icon('down')}`;
        button.setAttribute('aria-label',title+', '+text);
      };
      field.refreshChoice();
      field.addEventListener('change',field.refreshChoice);
      button.onclick=()=>{
        const choices=Array.from(field.options);
        const showSearch=choices.length>6;
        const prompt=currency?'Search currency or code':zone?'Search city or region':'Search';
        const d=panel(title,`${showSearch?'<div class="search-wrap">'+icon('search')+'<input type="search" placeholder="'+prompt+'" aria-label="Search options"></div>':''}
          <div class="choice-list">${choices.map(o=>`<button type="button" data-value="${esc(o.value)}" aria-pressed="${o.selected}" ${o.disabled?'disabled':''}>
          ${glyph(o)}<span>${esc(o.text)}</span>${o.selected?icon('check'):''}</button>`).join('')}
          <p class="empty" hidden>No matching options.</p></div>`,showSearch?'option-sheet searchable':direction?'option-sheet direction-picker':'option-sheet',button);
        const buttons=[...d.querySelectorAll('button[data-value]:not(:disabled)')];
        for(const b of buttons) b.onclick=()=>{
          dismiss(d);
          field.value=b.dataset.value;
          field.dispatchEvent(new Event('change',{bubbles:true}));
        };
        navigate(d,buttons);
      };
      button.onkeydown=e=>{
        if(['ArrowDown','ArrowUp'].includes(e.key)){e.preventDefault();button.click();}
      };
    }
  }
  function bind(form) {
    bindSelects(form);
    for(const button of form.querySelectorAll('[data-choose-category]')) {
      const field = button.nextElementSibling;
      field.onchange=()=>{
        button.innerHTML = categoryLabel(field.value);
        button.setAttribute('aria-label','Category, '+button.textContent.trim());
        button.removeAttribute('aria-invalid');
      };
      button.onclick = () => categoryPicker(button,field.value, value => {
        field.value = value;
        field.dispatchEvent(new Event('change'));
      });
    }
    for(const field of form.querySelectorAll('input[type=date]')) {
      const button = document.createElement('button');
      const label = field.labels[0];
      button.type = 'button';
      button.className = 'choice-field date-trigger';
      button.setAttribute('aria-haspopup','dialog');
      button.id = field.id+'-trigger';
      if (label) label.htmlFor = button.id;
      field.type = 'hidden';
      const refresh = () => {
        button.innerHTML = `${icon('calendar')}<span>${field.value ? formatDate(field.value) : 'Choose date'}</span>${icon('down')}`;
        button.setAttribute('aria-label', (label?.textContent || 'Date')+', '+button.textContent);
      };
      button.onclick = () => chooseDate(button,field.value, value => {
        field.value=value;
        field.dispatchEvent(new Event('change',{bubbles:true}));
      });
      field.after(button);
      field.onchange = refresh;
      refresh();
    }
  }
  return { bind, bindSelects, categoryLabel, categoryField, categoryPicker, panel, navigate, dismiss };
};
