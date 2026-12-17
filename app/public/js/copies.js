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
  </div>`;
  const active=el=>el.getAttribute('aria-checked')==='true';
  const change=el=>el.setAttribute('aria-checked',String(!active(el)));
  const dateOptions={month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit'};
  // Two copies made in the same minute should be distinguishable before restoring or deleting.
  const timestamp=new Intl.DateTimeFormat('en',{...dateOptions,second:'2-digit'});
  const date=value=>timestamp.format(new Date(value));
  const lastCheck=new Intl.DateTimeFormat('en',{...dateOptions,year:undefined});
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
  function health(job){
    const area=document.querySelector('#settings-backups [data-file-health]');
    if(!area)return;
    const busy=['queued','running'].includes(job?.status);
    const check=area.querySelector('button'),note=area.querySelector('[role=status]');
    check.disabled=busy;
    check.textContent=busy?'Checking…':job?'Check again':'Check';
    if(busy){
      note.textContent=job.total?job.completed.toLocaleString()+' of '+job.total.toLocaleString()+' files checked':'Waiting for the backup worker…';
    }else if(job?.status==='failed'){
      note.textContent=problems[job.reason]||'Check interrupted. Review the logs and try again.';
    }else if(job){
      const n=job.files-job.skipped;
      note.textContent=job.files?n.toLocaleString()+' of '+job.files.toLocaleString()+' files verified':'No attachments to check';
      note.append(document.createElement('br'),lastCheck.format(new Date(job.at)));
      if(job.skipped)note.append(' · '+job.skipped.toLocaleString()+' unavailable. Check the original uploads folder or recover the files from a verified backup.');
      else if(job.rev!==c.user.rev)note.append(' · Records have changed since this check.');
    }
    return busy;
  }
  function summary(data){
    const node=document.querySelector('#settings-backups [data-copy-summary]');
    if(!node)return;
    const toggle=document.querySelector('#settings-backups [data-copy=schedule]');
    toggle.setAttribute('aria-checked',String(data.plan.enabled));
    toggle.disabled=false;
    const latest=data.items.find(i=>i.status==='queued')||data.items[0];
    const short=new Intl.DateTimeFormat('en-GB',{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',timeZone:data.zone});
    document.querySelector('[data-copy-note]').textContent=latest?.status==='failed'?'Last backup failed · See backup list':
      latest?.status==='ready'?'Last backup · '+short.format(new Date(latest.created)):
      data.next?'Next backup · '+short.format(new Date(data.next)):'';
    node.innerHTML=latest?.status==='queued'?progressCard(latest):'';
    if(data.restore){
      const result=node.appendChild(document.createElement('p'));
      result.className='settings-row-note';
      result.textContent=(data.restore.status==='done'?'Last restore completed':'Last restore stopped · Check the logs')+' · '+date(data.restore.at);
    }
    return health(data.check)||latest?.status==='queued';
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
    return `${row('Automatic backups','<span data-copy-note></span>',
      `<div class="pin-controls copy-actions">
        ${c.settingsAction('folder','Open backup manager',{'data-copy':'manage','aria-haspopup':'dialog'})}
        ${switchButton('Automatic backups',false,'data-copy="schedule" disabled')}
      </div>`)}
      <div data-copy-summary></div>
      <div data-file-health>${row('Attachment health','<span role="status"></span>',
        '<button type="button" class="btn btn-small" data-check-files aria-label="Check attachments">Check</button>')}</div>${locationNote()}`;
  };
  c.showBackups=tab=>start(tab);
  document.addEventListener('click',async event=>{
    const check=event.target.closest('#settings-backups [data-check-files]');
    if(check&&!check.disabled){
      clearTimeout(summaryTimer);summaryVersion++;
      try{
        const job=await c.withSaveButton(check,()=>api('attachment-check',{taskId:crypto.randomUUID()}),
          {pending:'Starting check…',success:'Check requested'});
        health(job);
      }catch(e){notify(e.message);}
      c.watchBackups();
      return;
    }
    const btn=event.target.closest('#settings-backups [data-copy]');
    if(!btn||btn.disabled)return;
    if(btn.dataset.copy==='manage')return start();
    if(btn.dataset.copy==='schedule'){
      clearTimeout(summaryTimer);
      const version=++summaryVersion;
      const controls=btn.closest('.copy-actions');
      btn.disabled=true;
      controls.querySelector('[data-copy=manage]').disabled=true;
      try{
        const data=await api('copy-plan',{toggleOnly:true,enabled:!active(btn)});
        if(version===summaryVersion&&btn.isConnected&&summary(data))summaryTimer=setTimeout(c.watchBackups,2200);
      }catch(e){
        notify(e.message);
        c.watchBackups();
      }finally{
        controls.querySelector('[data-copy=manage]').disabled=false;
        btn.disabled=false;
      }
    }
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
        <p class="settings-row-note">Keep 1–100 automatic backups. Manual backups stay until you delete them.</p>
      </div>
      <div class="copy-save"><p class="settings-row-note" data-next></p>
        <button class="btn btn-primary" type="button" data-copy="save">Save schedule</button></div>`;
  }
  function item(i,createdAt){
    const ready=i.status==='ready',pending=i.status==='queued';
    const stamp=createdAt.format(new Date(i.created));
    const action=(key,label)=>`<button class="icon-button" data-copy="${key}" type="button"
      title="${label}" aria-label="${label} backup from ${stamp}">${icon(key)}</button>`;
    if(pending)return `<article data-archive="${i.id}">${progressCard(i)}</article>`;
    if(!ready)return `<article data-archive="${i.id}" class="copy-failed">
      <div><strong>Backup failed · ${stamp}</strong><div class="settings-row-note">${problems[i.failure]||'Check the backup logs and try again.'}
        ${i.requestId?' Reference '+esc(i.requestId.slice(0,8)):''}</div></div>
      <div class="copy-tools">${action('delete','Delete')}</div></article>`;
    const detail=(i.automatic?'Automatic':'Manual')+' · '+i.entries.toLocaleString()+' records · '+i.receipts.toLocaleString()+(i.verified?' files':' links');
    return `<article data-archive="${i.id}" class="copy-row" aria-label="${esc(i.filename)}, ${detail}">
      <strong title="${detail}"><span class="copy-mark" role="img" aria-label="${i.verified?'Verified':'Legacy'}" title="${i.verified?'Verified':'Legacy backup'}">${icon(i.verified?'check':'clock')}</span>${esc(i.filename)}</strong>
      <span class="copy-size">${size(i.bytes)}</span>
      <time datetime="${i.created}" title="${esc(createdAt.resolvedOptions().timeZone)}">${stamp}</time>
      <div class="copy-tools">${action('restore','Restore')+action('download','Download')+action('delete','Delete')}</div>
    </article>`;
  }
  // Let the browser stream a large response directly to disk.
  async function download(item,include){
    const {path}=await api('copy-download',{id:item.id,include});
    const a=document.createElement('a');
    a.href='/cloud-api/'+path;
    a.download=item.filename;a.click();
  }
  function requestBackup(button){
    return c.withSaveButton(button,()=>c.backupAction(()=>api('copy-new')),
      {pending:'Requesting backup…',success:'Backup requested'});
  }
  async function start(tab='saved'){
    const button=document.querySelector('#settings-backups .copy-actions');
    if(!button||button.inert)return;
    clearTimeout(summaryTimer);summaryVersion++;
    button.inert=true;
    try{
      const data=await api('copy-list');
      if(!button.isConnected||c.locked||document.querySelector('#dialog-root dialog[open]'))return;
      dialog('Backup manager',`<div class="copies">
        <div class="segmented" role="group" aria-label="Backup manager"><button data-copy="saved" class="active" aria-pressed="true">Backup list</button><button data-copy="automatic" aria-pressed="false">Settings</button></div>
        <div data-saved><div data-legacy hidden>${include()}<p class="settings-row-note">For older two-part ZIPs, extract the archive and restore database.zip with the matching uploads folder.</p></div>
          <div class="copy-buttons">
            ${c.settingsAction('refresh','Refresh backup list',{'data-copy':'refresh'})}
            <button type="button" class="btn" data-copy="upload">Restore from file</button>
            ${create()}
            <input type="file" accept=".zip,.json,application/zip,application/json" hidden>
          </div>
          <div class="copy-list"></div>
          <p class="settings-row-note">Restore a verified ZIP up to 16 GiB. Keep downloads private.</p>
        </div>
        <div data-automatic hidden>${schedule(data)}</div>
      </div><div role="status" aria-live="polite" class="copy-status"></div>
      <button type="button" class="btn btn-small" data-restore-logout hidden>Sign out</button>`,el=>bind(el,data,tab));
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
      const list=find('.copy-list'),focused=document.activeElement;
      const previous=focused?.closest('[data-archive]')?.dataset.archive,key=focused?.dataset.copy;
      const scroll=list.scrollTop;
      const createdAt=new Intl.DateTimeFormat('en-GB',{...dateOptions,timeZone:data.zone,hour:'2-digit',second:'2-digit'});
      const header=data.items.some(i=>i.status==='ready')?`<div class="copy-row copy-head">
        <span>Backup name</span><span>File size</span><span title="${esc(data.zone)}">Created at</span><span>Actions</span></div>`:'';
      list.innerHTML=header+data.items.map(i=>item(i,createdAt)).join('')||'<p class="copy-empty">Your first backup will appear here.</p>';
      list.scrollTop=scroll;
      if(previous&&key)list.querySelector('[data-archive="'+previous+'"] [data-copy="'+key+'"]')?.focus({preventScroll:true});
      summary(data);
      find('[data-next]').textContent=data.next?'Next backup · '+new Date(data.next).toLocaleString('en-GB',{...dateOptions,timeZone:data.zone}):'';
      find('[data-next]').hidden=!active(btn('enabled'));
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
      const source=local?'“'+local.name+'”':item.filename;
      if(!await ask({title:'Restore backup?',action:'Restore',
        message:'This replaces your records, attachments and preferences with '+source+'.',
        detail:'Back up your current records first. Verified ZIPs include attachments. Older backups still need the original uploads folder.'}))return;
      await c.backupAction(async rev=>{
        let id=item?.id,submitted=false;
        const taskId=crypto.randomUUID();
        const close=find('[data-close]'),logout=find('[data-restore-logout]');
        close.hidden=true;
        el.dataset.saving='';
        find('.copies').hidden=true;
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
          submitted=true;
          try{
            await api('copy-restore',{id,rev,confirm:true,taskId});
            c.user.restoring=true;
          }
          catch(error){
            if(error.status&&error.status<500)throw error;
            status.textContent='Checking whether the restore started…';
          }
          logout.onclick=c.logout;
          logout.hidden=false;
          await c.trackRestore(status,taskId);
        }catch(e){
          if(local&&id&&!submitted)await api('copy-delete',{id}).catch(()=>{});
          throw e;
        }finally{
          delete c.user.restoring;
          close.hidden=false;
          logout.hidden=true;
          delete el.dataset.saving;
          if(find('.copies'))find('.copies').hidden=false;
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
      if(key==='download')return run(()=>download(item,active(btn('include'))));
      if(key==='upload')return file.click();
      if(['include','enabled'].includes(key)){
        change(button);
        find('.copy-options').hidden=!active(btn('enabled'));
        find('[data-next]').hidden=!active(btn('enabled'));
        return;
      }
      if(key==='automatic'||key==='saved')return selectTab(key);
      run(async()=>{
        if(key==='restore')return restore(item);
        if(key==='save'){
          const frequency=find('#copy-frequency').value;
          const [hour,minute]=find('#copy-time').value.split(':').map(Number);
          const plan=active(btn('enabled'))?{enabled:true,frequency,hour:frequency==='hourly'?0:hour,
            minute:frequency==='hourly'?find('#copy-minute').valueAsNumber:minute,keep:find('#copy-keep').valueAsNumber}:
            {toggleOnly:true,enabled:false};
          paint(await c.withSaveButton(button,()=>api('copy-plan',plan)));
          status.textContent='Schedule saved.';return;
        }
        if(key==='create')await requestBackup(button);
        if(key==='delete'){
          if(!await ask({title:'Delete backup?',message:'This permanently deletes '+item.filename+'.',
            detail:'Your current records, attachments and other backups will stay unchanged.'}))return;
          await api('copy-delete',{id});
        }
        await refresh();
      });
    });
    timing();paint(data);selectTab(initialTab);
  }
})();
