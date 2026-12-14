'use strict';
(()=>{
  const c=window.CentletCloud,{api,esc}=c;
  const labels={request:'Requests',application:'Application',system:'System',error:'Errors',security:'Security',
    authentication:'Authentication',database:'Database',backups:'Backups',notifications:'Notifications',
    email:'Email',telegram:'Telegram',scheduler:'Scheduled tasks',integrations:'Integrations',attachments:'Attachments'};
  const bytes=n=>n<1024?n+' B':n<1048576?(n/1024).toFixed(1)+' KB':(n/1048576).toFixed(1)+' MB';
  const total=list=>list.reduce((sum,f)=>sum+f.bytes,0);
  const plural=n=>n+' file'+(n===1?'':'s');
  const check=(type,key,name)=>`<label class="log-check"><input type="checkbox" data-${type}="${key}" aria-label="Select ${esc(name)}"></label>`;
  const modified=new Intl.DateTimeFormat('en-GB',{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',timeZone:'UTC'});
  c.showLogs=(dialog,icon)=>{
    const range=(id,title)=>`<div><label class="field-label" for="log-${id}">${title}</label><input type="date" id="log-${id}"></div>`;
    dialog('Account logs',`<div class="log-manager">
      <div data-browser>
        <div class="log-bar log-info"><span data-summary aria-live="polite">Loading files…</span>
          <button class="text-link" data-refresh>${icon('refresh')}Refresh</button></div>
        <div class="log-filters">
          <div class="search-wrap">${icon('search')}
            <input id="log-query" type="search" aria-label="Search log files" placeholder="Search log files" maxlength="100"></div>
          <button data-dates aria-expanded="false" aria-controls="log-dates" class="btn btn-small">${icon('calendar')}<span>Dates</span>${icon('down')}</button>
        </div>
        <div id="log-dates" hidden>
          ${range('from','From · UTC')}${range('to','To · UTC')}
        </div>
        <div class="log-tree" role="group" aria-label="Log files">
          <div class="log-tools">
            <button data-root aria-label="All log folders" aria-expanded="true" aria-controls="log-branches" disabled><span class="log-mark"></span></button>
            <label><span class="log-check"><input type="checkbox" data-group="all" aria-label="Select all" disabled></span>Select all</label>
            <button class="text-link" data-reset hidden>Clear filters</button>
            <button class="text-link" data-expand disabled>Expand all</button>
          </div>
          <div id="log-branches" class="log-items"></div>
        </div>
        <div class="log-bar log-foot">
          <button class="btn btn-primary" data-export disabled>${icon('download')}Download (.tar.gz)</button>
          <span data-count aria-live="polite">0 selected</span></div>
        <p class="settings-row-note">Only your account’s events are included. Review the archive before sharing.</p>
        <p data-warning class="settings-row-note"></p>
        <div data-admin hidden class="settings-row">
          <div><div class="settings-row-title">Temporary DEBUG</div><div class="settings-row-note" data-level></div></div>
          <select aria-label="Installation debug duration" id="log-minutes">
            <option value="0">Off</option><option value="15">15 minutes</option><option value="30">30 minutes</option>
            <option value="60">1 hour</option><option value="1440">24 hours</option>
          </select>
          <button data-apply class="btn btn-small">Apply</button>
        </div>
      </div>
      <div data-preview hidden>
        <div class="log-bar"><button class="text-link" data-back>${icon('left')}Files</button><strong data-name></strong></div>
        <div class="settings-row-note" data-meta></div>
        <div class="log-lines" tabindex="0"></div>
        <div class="log-bar"><button class="text-link" data-prev>Previous</button>
          <span data-page></span><button class="text-link" data-next>Next</button></div>
      </div>
      <div class="form-error" role="alert"></div></div>`,d=>setup(d.querySelector('.log-manager'),icon));
  };
  function setup(root,icon){
    const find=s=>root.querySelector(s),tree=find('#log-branches'),error=find('.form-error');
    const query=find('#log-query'),from=find('#log-from'),to=find('#log-to');
    const opened=new Set(),selected=new Set(),groups=new Map(),limits=new Map();
    let files=[],visible=[],current,offset=0,serial=0,initial=true,exporting=false,beforeFilter;
    function showBranches(on){
      tree.hidden=!on;
      find('[data-root]').setAttribute('aria-expanded',String(on));
      find('[data-expand]').textContent=allOpen()?'Collapse all':'Expand all';
    }
    find('[data-root]').onclick=()=>showBranches(tree.hidden);
    find('[data-dates]').onclick=e=>{
      const panel=find('#log-dates');
      panel.hidden=!panel.hidden;
      e.currentTarget.setAttribute('aria-expanded',String(!panel.hidden));
    };
    function update(){
      for(const input of root.querySelectorAll('[data-group]')){
        const list=groups.get(input.dataset.group)||[],n=list.filter(f=>selected.has(f.id)).length;
        input.checked=n>0&&n===list.length;
        input.indeterminate=n>0&&n<list.length;
        input.disabled=!list.length;
      }
      for(const input of tree.querySelectorAll('[data-file]'))input.checked=selected.has(input.dataset.file);
      const picked=files.filter(f=>selected.has(f.id));
      find('[data-count]').textContent=picked.length+' selected'+(picked.length?' · '+bytes(total(picked)):'');
      find('[data-export]').disabled=!picked.length||exporting;
      find('[data-expand]').textContent=allOpen()?'Collapse all':'Expand all';
    }
    function branches(){return [...groups.keys()].filter(k=>k!=='all'&&groups.get(k).length);}
    function allOpen(){return !tree.hidden&&visible.length>0&&branches().every(k=>opened.has(k));}
    function render(){
      const filter=query.value.toLowerCase().trim();
      const invalid=from.value&&to.value&&from.value>to.value;
      visible=files.filter(f=>(f.name.toLowerCase().includes(filter)||labels[f.category]?.toLowerCase().includes(filter)||
        (['email','telegram'].includes(f.category)&&'notifications'.includes(filter)))&&(!from.value||f.date>=from.value)&&(!to.value||f.date<=to.value));
      groups.clear();groups.set('all',visible);
      const filtered=!!(filter||from.value||to.value);
      find('[data-reset]').hidden=!filtered;
      find('[data-dates]').classList.toggle('active',!!(from.value||to.value));
      find('[data-dates] span').textContent=from.value||to.value?'Dates •':'Dates';
      find('[data-expand]').disabled=!visible.length;
      find('[data-root]').disabled=!visible.length;
      if(!visible.length)showBranches(true);
      function item(f){
        const time=new Date(f.modified).toISOString().slice(0,16).replace('T',' ');
        return `<div class="log-file">${check('file',f.id,f.name)}
          <button data-read="${f.id}" title="${esc(f.name)} · Modified ${time} UTC" aria-label="Preview ${esc(f.name)}">
            ${icon('file')}<span class="log-filename">${esc(f.name)}</span>
            <time datetime="${new Date(f.modified).toISOString()}">${modified.format(f.modified)} UTC</time>
            <span class="log-size">${bytes(f.bytes)}</span>
          </button></div>`;
      }
      function folder(k){
        const list=visible.filter(f=>k==='notifications'?['telegram','email'].includes(f.category):f.category===k);
        if(!list.length)return '';
        groups.set(k,list);
        const expanded=opened.has(k);
        const limit=limits.get(k)||40;
        const body=k==='notifications'?folder('email')+folder('telegram'):expanded?
          list.slice(0,limit).map(item).join('')+(list.length>limit?
            `<button class="text-link" data-more="${k}">Show more · ${list.length-limit} left</button>`:''):'';
        return `<div class="log-branch"><div class="log-folder">
          <button aria-expanded="${expanded}" aria-controls="logs-${k}" data-folder="${k}" aria-label="${labels[k]}, ${plural(list.length)}">
            <span class="log-mark"></span>${icon('folder')}${labels[k]}<span class="log-number">${list.length}</span>
          </button>${check('group',k,labels[k])}</div>
          <div id="logs-${k}" class="log-items" ${expanded?'':'hidden'}>${body}</div></div>`;
      }
      const last=tree.scrollTop;
      tree.innerHTML=Object.keys(labels).filter(k=>k!=='email'&&k!=='telegram').map(folder).join('')||
        `<div class="empty">${invalid?'Choose an end date on or after the start date.':filtered?'No matching files.':'No account logs yet. Refresh after your next action.'}</div>`;
      tree.scrollTop=last;
      update();
    }
    function filters(){
      limits.clear();
      selected.clear();
      if(query.value.trim()||from.value||to.value){
        beforeFilter??=new Set(opened);
        for(const k of Object.keys(labels))opened.add(k);
      }else if(beforeFilter){
        opened.clear();
        for(const k of beforeFilter)opened.add(k);
        beforeFilter=undefined;
      }
      showBranches(true);
      tree.scrollTop=0;
      render();
    }
    query.oninput=filters;
    for(const field of [from,to])field.addEventListener('change',filters);
    find('[data-reset]').onclick=()=>{
      query.value='';
      for(const field of [from,to]){field.value='';field.dispatchEvent(new Event('change'));}
    };
    find('[data-expand]').onclick=()=>{
      if(allOpen())opened.clear();else for(const key of branches())opened.add(key);
      showBranches(true);
      render();
    };
    root.addEventListener('change',event=>{
      const {file,group}=event.target.dataset;
      if(!file&&!group)return;
      for(const id of file?[file]:groups.get(group).map(f=>f.id)){
        if(event.target.checked)selected.add(id);else selected.delete(id);
      }
      update();
    });
    tree.onclick=e=>{
      const btn=e.target.closest('button');
      if(!btn)return;
      const {folder,read,more}=btn.dataset;
      if(more){
        limits.set(more,(limits.get(more)||40)+40);
        render();
      }else if(folder){
        if(opened.has(folder))opened.delete(folder);else opened.add(folder);
        render();find('[data-folder="'+folder+'"]').focus({preventScroll:true});
      }else if(read){current=files.find(f=>f.id===read);preview(0);}
    };
    async function preview(start){
      const token=++serial;
      error.textContent='';
      find('[data-prev]').disabled=find('[data-next]').disabled=true;
      try{
        const {lines,count}=await api('log-preview',{id:current.id,offset:start});
        if(token!==serial||!root.isConnected)return;
        offset=start;
        find('[data-browser]').hidden=true;find('[data-preview]').hidden=false;
        find('[data-name]').textContent=current.name;
        find('[data-meta]').textContent='Modified '+modified.format(current.modified)+' UTC · '+bytes(current.bytes);
        const body=find('.log-lines');
        body.textContent=lines.map(line=>JSON.stringify(line,null,2)).join('\n\n');
        body.scrollTop=0;
        find('[data-page]').textContent=(start+1)+'–'+(start+lines.length)+' of '+count;
        find('[data-prev]').disabled=!start;find('[data-next]').disabled=start+lines.length>=count;
        find('[data-back]').focus({preventScroll:true});
      }catch(e){
        if(token!==serial)return;
        error.textContent=e.message;
        find('[data-prev]').disabled=!offset;
        find('[data-next]').disabled=offset+50>=current.count;
      }
    }
    find('[data-prev]').onclick=()=>preview(Math.max(0,offset-50));
    find('[data-next]').onclick=()=>preview(offset+50);
    find('[data-back]').onclick=()=>{
      serial++;error.textContent='';find('[data-preview]').hidden=true;find('[data-browser]').hidden=false;
      find('[data-read="'+current.id+'"]')?.focus();
    };
    async function run(btn,fn){
      btn.disabled=true;error.textContent='';
      try{await fn();}
      catch(e){error.textContent=e.message;}
      finally{btn.disabled=false;update();}
    }
    function refresh(){
      return run(find('[data-refresh]'),async()=>{
        const data=await api('log-list');
        files=data.files;
        // Size once from the whole list so filtering and folding keep the controls still.
        const folders=new Set(files.map(f=>f.category));
        if(folders.has('email')||folders.has('telegram'))folders.add('notifications');
        const rows=folders.size+files.length;
        tree.style.setProperty('--log-rows',Math.max(3,Math.min(rows,11)));
        if(initial&&files.length){
          const defaults=beforeFilter??opened;
          if(rows<=8)for(const folder of folders)defaults.add(folder);
          else{
            defaults.add(files[0].category);
            if(['email','telegram'].includes(files[0].category))defaults.add('notifications');
          }
          initial=false;
        }
        const existing=new Set(files.map(f=>f.id));
        for(const id of selected)if(!existing.has(id))selected.delete(id);
        find('[data-summary]').textContent=plural(files.length)+' · '+bytes(total(files))+' · Up to '+data.days+' days';
        find('[data-warning]').textContent=data.degraded?'Some events could not be recorded. Contact the host operator.':
          data.nearLimit?'Storage is nearly full. Older logs may be removed early.':'';
        if(data.debug){
          find('[data-admin]').hidden=false;
          find('[data-level]').textContent='Entire installation · '+(data.debug.until>Date.now()?
            'DEBUG until '+new Date(data.debug.until).toLocaleString():data.debug.level.toUpperCase());
        }
        render();
      });
    }
    find('[data-refresh]').onclick=refresh;
    find('[data-apply]').onclick=e=>run(e.currentTarget,async()=>{
      await api('log-debug',{minutes:Number(find('#log-minutes').value)});
      await refresh();
    });
    find('[data-export]').onclick=e=>run(e.currentTarget,async()=>{
      exporting=true;
      try{
        const {path}=await api('log-download',{ids:[...selected]});
        if(!root.isConnected||c.locked)return;
        const a=document.createElement('a');
        a.href='/cloud-api/'+path;a.download='centlet-logs.tar.gz';a.click();
      }finally{exporting=false;}
    });
    refresh();
  }
})();
