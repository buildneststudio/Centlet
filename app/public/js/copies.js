'use strict';
(()=>{
  const c=window.CentletCloud,{api,esc,switchButton}=c;
  let dialog,notify,icon,rememberTab,ask,importBackup;
  const row=(name,note,control)=>`<div class="settings-row"><div><div class="settings-row-title">${name}</div>
    <div class="settings-row-note">${note}</div></div>${control}</div>`;
  const toggle=(name,on,key)=>switchButton(name,on,'data-copy="'+key+'"');
  const include=()=>row('Include files in older downloads','Older copies only saved links. Files must still exist on this host.',toggle('Include files in older downloads',true,'include'));
  const locationNote=()=>`<div class="copy-location">
    <strong>Encrypted storage</strong>
    <code dir="ltr">storage/uploads/${esc(c.user.id)}/</code>
    <p class="settings-row-note">Keep the original storage folder when updating Centlet. Download a verified backup and save a copy outside this server.</p>
  </div>`;
  const active=el=>el.getAttribute('aria-checked')==='true';
  const change=el=>el.setAttribute('aria-checked',String(!active(el)));
  const dateOptions={month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit'};
  // Two copies made in the same minute should be distinguishable before restoring or deleting.
  const timestamp=new Intl.DateTimeFormat('en',{...dateOptions,second:'2-digit'});
  const date=value=>timestamp.format(new Date(value));
  const size=n=>n<1024?n+' B':n<1048576?(n/1024).toFixed(1)+' KiB':n<1073741824?(n/1048576).toFixed(1)+' MiB':(n/1073741824).toFixed(2)+' GiB';
  const problems={
    SPACE:'Free some space on the backup drive and try again.',
    PERMISSION:'Check write access to the backup folder.',
    STORAGE_MISMATCH:'Reconnect the original storage folder before trying again.',
    ATTACHMENT:'A file could not be verified. Check the original uploads folder.',
    RECORD_INVALID:'A saved record did not pass validation. Check the logs.',
    ZIP_LIMIT:'The complete backup exceeds 16 GiB. Contact your host.',
    VERIFY_FAILED:'The saved ZIP did not pass verification. Check the drive and retry.'
  };
  function progressCard(job){
    const p=job.progress;
    const title={records:'Saving records',files:'Checking and copying files',verify:'Verifying the ZIP'}[p?.phase]||'Backup queued';
    const value=p?.total?Math.min(100,Math.floor(100*p.completed/p.total)):null;
    const format=p?.phase==='verify'?size:n=>n.toLocaleString();
    const detail=value===null?'Waiting for the backup worker':format(p.completed)+' of '+format(p.total);
    return `<div class="copy-progress">
      <div><strong>${title}</strong><span>${value===null?'':value+'%'}</span></div>
      <progress aria-label="${title}" max="100" ${value===null?'':'value="'+value+'"'}></progress>
      <div class="settings-row-note">${detail} · You can leave or sign out.</div>
    </div>`;
  }
  // The server owns the job. Reopen the manager or sign in on another
  // device to see the same job, without storing anything in the browser.
  let summaryTimer,summaryVersion=0;
  function summary(data){
    const node=document.querySelector('#settings-backups [data-copy-summary]');
    if(!node)return;
    const latest=data.items.find(i=>i.status==='queued')||data.items[0];
    node.innerHTML=latest?.status==='queued'?progressCard(latest):latest?
      '<p class="settings-row-note">'+(latest.status==='failed'?'Last backup failed · Check Manage backups':(latest.verified?'Last verified backup':'Last backup')+' · '+date(latest.created))+'</p>':'';
    document.querySelector('#settings-backups [data-copy=create]').disabled=latest?.status==='queued';
    return latest?.status==='queued';
  }
  c.watchBackups=async()=>{
    clearTimeout(summaryTimer);
    const version=++summaryVersion;
    if(!document.querySelector('#settings-backups:not([inert])')||document.querySelector('dialog[open] .copies')||c.locked)return;
    try{
      const data=await api('copy-list');
      if(version===summaryVersion&&summary(data))summaryTimer=setTimeout(c.watchBackups,2200);
    }catch{
      if(version===summaryVersion)summaryTimer=setTimeout(c.watchBackups,7000);
    }
  };
  const create=()=>`<button type="button" class="btn btn-primary" data-copy="create">${icon('plus')}New backup</button>`;
  c.backupSettings=options=>{
    ({dialog,notify,icon,rememberTab,ask,importBackup}=options);
    queueMicrotask(c.watchBackups);
    return `<p class="section-description">Save records, preferences and attachments together. Centlet checks every file and verifies the saved ZIP.</p>
      <div class="settings-actions copy-actions">${create()}<button type="button" class="btn action-glyph" data-copy="manage" title="Manage backups" aria-label="Manage backups">${icon("settings")}</button></div>
      <div data-copy-summary></div>${locationNote()}`;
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
        <p class="settings-row-note">Keep 1–100 verified backups. Each includes the files and needs its own disk space. Manual backups stay until you delete them.</p>
      </div>
      ${row('Sync to cloud storage','Coming soon',switchButton('Sync to cloud storage',false,'disabled'))}
      <button class="btn btn-primary" type="button" data-copy="save">Save schedule</button>`;
  }
  function item(i){
    const ready=i.status==='ready',pending=i.status==='queued';
    const stamp=date(i.created);
    const action=(key,label)=>`<button class="icon-button" data-copy="${key}" type="button"
      title="${label}" aria-label="${label} backup from ${stamp}">${icon(key)}</button>`;
    const note=ready?`${size(i.bytes)} · ${i.entries.toLocaleString()} records · ${i.receipts.toLocaleString()} ${i.verified?'files':'links'}`:
      'Backup failed. '+(problems[i.failure]||'Check the backup logs and try again.')+(i.requestId?' Reference '+esc(i.requestId.slice(0,8)):'');
    return `<article data-archive="${i.id}">
      <div class="copy-info">
        <div class="copy-heading"><strong>${stamp}</strong><span>${i.verified?'Verified':ready?'Legacy':''}${ready?' · ':''}${i.automatic?'Automatic':'Manual'}</span></div>
        ${pending?progressCard(i):'<div class="settings-row-note">'+note+'</div>'}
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
    clearTimeout(summaryTimer);summaryVersion++;
    button.inert=true;
    try{
      if(make)await requestBackup(button.querySelector('[data-copy=create]'));
      const data=await api('copy-list');
      if(!button.isConnected||c.locked||document.querySelector('#dialog-root dialog[open]'))return;
      dialog('Backup manager',`<div class="copies">
        <div class="segmented"><button data-copy="saved" class="active" aria-pressed="true">Saved</button><button data-copy="automatic" aria-pressed="false">Automatic</button></div>
        <div data-saved><div data-legacy hidden>${include()}<p class="settings-row-note">For older two-part ZIPs, extract the archive and restore database.zip with the matching uploads folder.</p></div>
          <div class="copy-buttons">${create()}
            <button type="button" class="btn" data-copy="upload">Restore from file</button>
            <input type="file" accept=".zip,.json,application/zip,application/json" hidden>
          </div>
          <div class="copy-heading"><strong data-count></strong><button type="button" class="text-link" data-copy="refresh">Refresh</button></div>
          <div class="copy-list"></div>
          <p class="settings-row-note">Restore a verified ZIP directly, up to 16 GiB. Downloads include the keys to open the files. Keep them private.</p>
        </div>
        <div data-automatic hidden>${schedule(data)}<p class="settings-row-note" data-next></p></div>
        <div role="status" aria-live="polite" class="copy-status"></div>
      </div>`,el=>bind(el,data,tab));
    }catch(e){notify(e.message);}
    finally{button.inert=false;c.watchBackups();}
  }
  function bind(el,data,initialTab){
    const find=s=>el.querySelector(s),btn=k=>find('[data-copy="'+k+'"]'),status=find('.copy-status'),file=find('input[type=file]');
    let busy=false,timer,serial=0;
    function selectTab(key){
      for(const tab of ['automatic','saved']){
        btn(tab).classList.toggle('active',tab===key);btn(tab).setAttribute('aria-pressed',String(tab===key));
        find('[data-'+tab+']').hidden=tab!==key;
      }
      status.textContent='';
      rememberTab(key);
    }
    el.addEventListener('centlet-dismiss',()=>{serial++;clearTimeout(timer);rememberTab(null);},{once:true});
    el.addEventListener('close',()=>{clearTimeout(timer);c.watchBackups();},{once:true});
    function paint(result){
      data=result;
      find('[data-legacy]').hidden=!data.items.some(i=>i.status==='ready'&&!i.verified);
      find('[data-count]').textContent='Saved copies ('+data.items.length+')';
      const list=find('.copy-list'),focused=document.activeElement;
      const previous=focused?.closest('[data-archive]')?.dataset.archive,key=focused?.dataset.copy;
      const scroll=list.scrollTop;
      list.innerHTML=data.items.map(item).join('')||'<p class="settings-row-note">Your first backup will appear here.</p>';
      list.scrollTop=scroll;
      if(previous&&key)list.querySelector('[data-archive="'+previous+'"] [data-copy="'+key+'"]')?.focus({preventScroll:true});
      summary(data);
      find('[data-next]').textContent=data.next?'Next backup · '+new Date(data.next).toLocaleString('en',dateOptions)+' (device time)':'';
      btn('create').disabled=data.items.some(i=>i.status==='queued');
      clearTimeout(timer);
      if(btn('create').disabled)timer=setTimeout(poll,1800);
    }
    async function poll(){
      if(!el.isConnected||!el.open||!find('.copies')||c.locked)return;
      if(busy||document.hidden){timer=setTimeout(poll,2000);return;}
      const token=++serial;
      try{
        const result=await api('copy-list');
        if(token!==serial||!el.open||!find('.copies'))return;
        paint(result);
        status.textContent=btn('create').disabled?'':result.items[0]?.verified?'Backup verified. Ready to download.':'Check the backup details.';
      }catch{
        if(token!==serial)return;
        status.textContent='Reconnecting to check your backup…';
        timer=setTimeout(poll,5000);
      }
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
      busy=true;serial++;clearTimeout(timer);
      status.textContent='';
      const panel=find('.copies'),trigger=document.activeElement;
      panel.inert=true;
      try{await fn();}
      catch(e){status.textContent=e.message||'Try again.';}
      finally{
        busy=false;panel.inert=false;
        if(el.open&&btn('create')?.disabled){clearTimeout(timer);timer=setTimeout(poll,1800);}
        if(el.open && panel.contains(trigger))trigger.focus({preventScroll:true});
      }
    }
    async function restore(item,local){
      const source=local?'“'+local.name+'”':'the backup from '+date(item.created);
      if(!await ask({title:'Restore backup?',action:'Restore',
        message:'This replaces your records, attachments and preferences with '+source+'.',
        detail:'Back up your current records first. Verified ZIPs include attachments. Older backups still need the original uploads folder.'}))return;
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
          try{await api('copy-restore',{id,rev,confirm:true});}
          catch(error){
            if(error.name==='TimeoutError'||error instanceof TypeError)
              throw Error('Restore could not be confirmed. Reconnect and check your records and backup logs before retrying.');
            throw error;
          }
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
