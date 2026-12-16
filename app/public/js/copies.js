'use strict';
(()=>{
  const c=window.CentletCloud,{api,esc,switchButton}=c;
  let dialog,notify,icon,rememberTab,ask,importBackup;
  const row=(name,note,control)=>`<div class="settings-row"><div><div class="settings-row-title">${name}</div>
    <div class="settings-row-note">${note}</div></div>${control}</div>`;
  const toggle=(name,on,key)=>switchButton(name,on,'data-copy="'+key+'"');
  const include=()=>row('Include attachments','Add the encrypted files when downloading a ZIP',toggle('Include attachments',false,'include'));
  const locationNote=()=>`<div class="copy-location">
    <strong>Attachments on the host</strong>
    <code dir="ltr">storage/uploads/${esc(c.user.id)}/</code>
    <p class="settings-row-note">Files are grouped by year and month. Save this folder with your account ZIP, or enable Include attachments when downloading. Keep both parts private.</p>
  </div>`;
  const active=el=>el.getAttribute('aria-checked')==='true';
  const change=el=>el.setAttribute('aria-checked',String(!active(el)));
  const dateOptions={month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit'};
  // Two copies made in the same minute should be distinguishable before restoring or deleting.
  const timestamp=new Intl.DateTimeFormat('en',{...dateOptions,second:'2-digit'});
  const date=value=>timestamp.format(new Date(value));
  const size=n=>n<1024?n+' B':n<1048576?(n/1024).toFixed(1)+' KB':n<1073741824?(n/1048576).toFixed(1)+' MB':(n/1073741824).toFixed(2)+' GB';
  const create=()=>`<button type="button" class="btn btn-primary" data-copy="create">${icon('plus')}New backup</button>`;
  c.backupSettings=options=>{
    ({dialog,notify,icon,rememberTab,ask,importBackup}=options);
    return `<p class="section-description">New backups save your records, payment history, preferences and attachment links. The files stay in a separate folder on the host.</p>
      <div class="settings-actions copy-actions">${create()}<button type="button" class="btn action-glyph" data-copy="manage" title="Manage backups" aria-label="Manage backups">${icon("settings")}</button></div>
      ${locationNote()}`;
  };
  c.showBackups=tab=>start(false,tab);
  document.addEventListener('click',event=>{
    const btn=event.target.closest('#settings-backups [data-copy]');
    if(!btn)return;
    start(btn.dataset.copy==='create');
  });
  function select(label,key,options,value){
    return `<label class="field"><span class="field-label">${label}</span><select id="copy-${key}" aria-label="${label}">${options.map(([v,l])=>
      `<option value="${v}" ${v===value?'selected':''}>${l}</option>`).join('')}</select></label>`;
  }
  function schedule(data){
    const p=data.plan;
    return row('Automatic backups',esc(data.zone.replaceAll('_',' ')),toggle('Automatic backups',p.enabled,'enabled'))+
      `<div class="copy-options" ${p.enabled?'':'hidden'}>
        ${select('Repeat','frequency',[['hourly','Hourly'],['daily','Daily'],['weekly','Every Monday']],p.frequency)}
        <div class="cloud-pair">
          <label class="field"><span class="field-label" data-time-label>Time</span>
            <input id="copy-time" type="time" value="${[p.hour,p.minute].map(n=>String(n).padStart(2,'0')).join(':')}">
            <input id="copy-minute" type="number" min="0" max="59" value="${p.minute}" hidden></label>
          <label class="field"><span class="field-label">Copies to keep</span><input id="copy-keep" type="number" min="1" max="100" value="${p.keep}"></label>
        </div>
        <p class="settings-row-note">Keeps 1–100 account backups, including links to files on the host. Copy your attachments folder separately. Manual backups stay until you delete them.</p>
      </div>
      ${row('Sync to cloud storage','Coming soon',switchButton('Sync to cloud storage',false,'disabled'))}
      <button class="btn btn-primary" type="button" data-copy="save">Save schedule</button>`;
  }
  function item(i){
    const ready=i.status==='ready',pending=i.status==='queued';
    const stamp=date(i.created);
    const action=(key,label)=>`<button class="icon-button" data-copy="${key}" type="button"
      title="${label}" aria-label="${label} backup from ${stamp}">${icon(key)}</button>`;
    const note=ready?`${size(i.bytes)} · ${i.entries.toLocaleString()} records · ${i.receipts?i.receipts.toLocaleString()+(i.receipts===1?' linked file':' linked files'):'No files'}`:
      pending?'Creating ZIP…':'Backup failed. Check server storage and try again.';
    return `<article data-archive="${i.id}">
      <div class="copy-info">
        <div class="copy-heading"><strong>${stamp}</strong><span>${i.automatic?'Automatic':'Manual'}</span></div>
        <div class="settings-row-note">${note}</div>
      </div>
      ${pending?'':`<div class="copy-tools">${ready?action('download','Download')+action('restore','Restore'):''}${action('delete','Delete')}</div>`}
    </article>`;
  }
  // Let the browser stream a large response directly to disk.
  async function download(id,include){
    const {path}=await api('copy-download',{id,include});
    const a=document.createElement('a');
    a.href='/cloud-api/'+path;
    a.download='Centlet.zip';a.click();
  }
  function requestBackup(button){
    return c.withSaveButton(button,()=>c.backupAction(()=>api('copy-new')),
      {pending:'Requesting backup…',success:'Backup requested'});
  }
  async function start(make,tab='saved'){
    const button=document.querySelector('#settings-backups .copy-actions');
    if(!button||button.inert)return;
    button.inert=true;
    try{
      if(make)await requestBackup(button.querySelector('[data-copy=create]'));
      const data=await api('copy-list');
      if(!button.isConnected||c.locked||document.querySelector('#dialog-root dialog[open]'))return;
      dialog('Backup manager',`<div class="copies">
        <div class="segmented"><button data-copy="saved" class="active" aria-pressed="true">Saved</button><button data-copy="automatic" aria-pressed="false">Automatic</button></div>
        <div data-saved>${include()}
          <div class="copy-buttons">${create()}
            <button type="button" class="btn" data-copy="upload">Restore from file</button>
            <input type="file" accept=".zip,.json,application/zip,application/json" hidden>
          </div>
          <div class="copy-heading"><strong data-count></strong><button type="button" class="text-link" data-copy="refresh">Refresh</button></div>
          <div class="copy-list"></div>
          <p class="settings-row-note">For a complete ZIP, extract it and select database.zip. Copy the contents of attachments into this host folder now or later.</p><p class="settings-row-note"><code>storage/uploads/${esc(c.user.id)}/</code></p>
        </div>
        <div data-automatic hidden>${schedule(data)}<p class="settings-row-note" data-next></p></div>
        <div role="status" aria-live="polite" class="copy-status"></div>
      </div>`,el=>bind(el,data,tab));
    }catch(e){notify(e.message);}
    finally{button.inert=false;}
  }
  function bind(el,data,initialTab){
    const find=s=>el.querySelector(s),btn=k=>find('[data-copy="'+k+'"]'),status=find('.copy-status'),file=find('input[type=file]');
    let busy=false,timer;
    function selectTab(key){
      for(const tab of ['automatic','saved']){
        btn(tab).classList.toggle('active',tab===key);btn(tab).setAttribute('aria-pressed',String(tab===key));
        find('[data-'+tab+']').hidden=tab!==key;
      }
      status.textContent='';
      rememberTab(key);
    }
    el.addEventListener('centlet-dismiss',()=>{clearTimeout(timer);rememberTab(null);},{once:true});
    function paint(result){
      data=result;
      find('[data-count]').textContent='Saved copies ('+data.items.length+')';
      find('.copy-list').innerHTML=data.items.map(item).join('')||'<p class="settings-row-note">Your first backup will appear here.</p>';
      find('[data-next]').textContent=data.next?'Next backup · '+new Date(data.next).toLocaleString('en',dateOptions)+' (device time)':'';
      btn('create').disabled=data.items.some(i=>i.status==='queued');
      clearTimeout(timer);
      if(btn('create').disabled)timer=setTimeout(poll,1800);
    }
    function poll(){
      if(!el.isConnected||!el.open)return;
      if(busy)timer=setTimeout(poll,1800);
      else run(refresh);
    }
    function timing(){
      const hourly=find('#copy-frequency').value==='hourly';
      find('[data-time-label]').textContent=hourly?'Minute (0–59)':'Time';
      find('#copy-time').hidden=hourly;
      find('#copy-minute').hidden=!hourly;
    }
    const refresh=async()=>paint(await api('copy-list'));
    async function run(fn){
      if(busy)return;
      busy=true;
      status.textContent='';
      const panel=find('.copies'),trigger=document.activeElement;
      panel.inert=true;
      try{await fn();}
      catch(e){status.textContent=e.message||'Try again.';}
      finally{
        busy=false;panel.inert=false;
        if(el.open && panel.contains(trigger))trigger.focus({preventScroll:true});
      }
    }
    async function restore(item,local){
      const source=local?'“'+local.name+'”':'the backup from '+date(item.created);
      if(!await ask({title:'Restore backup?',action:'Restore',
        message:'This replaces your records, attachment links and preferences with '+source+'.',
        detail:'Back up your current records first if you want to keep them. Files on disk stay unchanged. Missing attachments will be available when you copy them back.'}))return;
      await c.backupAction(async rev=>{
        let id=item?.id;
        try{
          if(local){
            id=(await api('copy-start',{size:local.size})).id;
            const part=1024*1024;
            for(let offset=0;offset<local.size;offset+=part){
              status.textContent='Uploading · '+Math.floor(offset*100/local.size)+'%';
              await api('copy-part',{id,offset,data:local.slice(offset,offset+part)});
            }
          }
          status.textContent='Checking and restoring your backup…';
          await api('copy-restore',{id,rev,confirm:true});
          c.reload(true);
        }catch(e){
          if(local&&id)await api('copy-delete',{id}).catch(()=>{});
          throw e;
        }
      });
    }
    find('#copy-frequency').onchange=timing;
    file.onchange=()=>{
      const local=file.files[0];file.value='';
      if(!local)return;
      run(()=>/\.json$/i.test(local.name)?importBackup(local,el):restore(null,local));
    };
    el.addEventListener('click',e=>{
      const button=e.target.closest('[data-copy]');if(!button||busy)return;
      const key=button.dataset.copy;
      const id=button.closest('[data-archive]')?.dataset.archive;
      const item=data.items.find(i=>i.id===id);
      if(key==='download')return run(()=>download(id,active(btn('include'))));
      if(key==='upload')return file.click();
      if(['include','enabled'].includes(key)){
        change(button);
        find('.copy-options').hidden=!active(btn('enabled'));
        return;
      }
      if(key==='automatic'||key==='saved')return selectTab(key);
      run(async()=>{
        if(key==='restore')return restore(item);
        if(key==='save'){
          const frequency=find('#copy-frequency').value;
          const [hour,minute]=find('#copy-time').value.split(':').map(Number);
          const plan={enabled:active(btn('enabled')),frequency,hour:frequency==='hourly'?0:hour,
            minute:frequency==='hourly'?find('#copy-minute').valueAsNumber:minute,keep:find('#copy-keep').valueAsNumber};
          paint(await c.withSaveButton(button,()=>api('copy-plan',plan)));
          status.textContent='Schedule saved.';return;
        }
        if(key==='create')await requestBackup(button);
        if(key==='delete'){
          if(!await ask({title:'Delete backup?',message:'This permanently deletes the backup from '+date(item.created)+'.',
            detail:'Your current records, attachments and other backups will stay unchanged.'}))return;
          await api('copy-delete',{id});
        }
        await refresh();
      });
    });
    timing();paint(data);selectTab(initialTab);
  }
})();
