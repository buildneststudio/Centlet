window.createReminders = ({store,esc,icon,notify,render,openDialog,upcomingItems,upcomingRow,openItem,topbarPopover,warranties}) => {
  const cloud=window.CentletCloud;
  const prefs=()=>cloud.reminderPrefs();
  const set=change=>cloud.setReminder(change,render,notify);
  const permission=()=>window.isSecureContext && typeof window.Notification?.requestPermission==='function' ? Notification.permission : 'unsupported';
  let later=false, busy=false, lastCheck='', retryAfter=0;
  const due = () => {
    const end=store.addDays(store.localDate(),Number(prefs().lead??3));
    return upcomingItems().filter(item=>item.date<=end).concat(warranties.alerts()).sort((a,b)=>a.date.localeCompare(b.date));
  };
  const status=()=>({
    granted: prefs().muted ? 'Off' : 'Allowed',default:'Ask first',denied:'Blocked in browser',unsupported:'In-app only'
  })[permission()];
  const kind=item=>item.type==='Warranty'?(window.CentletWarranty.fromDebt(item.tx.id)?'debt-warranty':'transactions'):
    item.type==='Subscription'?'subscriptions':'debts';
  const key=item=>kind(item)+':'+item.id;
  const read=new Map(cloud.user.readReminders.map(r=>[r.kind+':'+r.id,r.date]));
  const pending=new Set();
  const seen=item=>read.get(key(item))===item.date;
  const unread=()=>due().filter(item=>!seen(item)).length;
  const bellLabel=count=>'Reminders, '+count+' unread';
  function bell() {
    const count=unread();
    return `<button class="icon-button alert-bell" aria-haspopup="dialog" aria-expanded="false" data-action="alerts" aria-label="${bellLabel(count)}">${icon('bell')}<i ${count?'':'hidden'}></i></button>`;
  }
  function reminderRows(items){
    return `<div class="entry-list reminder-rows">${items.map(item=>`
      <div class="reminder-line">${item.type==='Warranty'?warranties.row(item.tx):upcomingRow(item)}
        <button type="button" class="read-tick"><span>${icon('check')}</span></button>
      </div>`).join('')}</div>`;
  }
  function bindRows(panel,items){
    const ticks=panel.querySelectorAll('.read-tick');
    function refresh(){
      ticks.forEach((tick,i)=>{
        const item=items[i],done=seen(item);
        tick.title=done?'Mark as unread':'Mark as read';
        tick.setAttribute('aria-label',tick.title+' · '+item.name);
        tick.setAttribute('aria-busy',String(pending.has(key(item))));
        tick.closest('.reminder-line').classList.toggle('is-read',done);
      });
    }
    refresh();
    panel.querySelector('.reminder-rows').addEventListener('readchange',refresh);
    ticks.forEach((tick,i)=>tick.onclick=async()=>{
      const item=items[i],id=key(item);
      if(pending.has(id))return;
      pending.add(id);
      refresh();
      try{
        const result=await cloud.api('reminder-read',{kind:kind(item),id:item.id,date:item.date,read:!seen(item)});
        if(result.read)read.set(id,item.date);else read.delete(id);
        const button=document.querySelector('.alert-bell');
        if(button){
          const count=unread();
          button.setAttribute('aria-label',bellLabel(count));
          button.querySelector('i').hidden=!count;
        }
      }catch(e){
        notify(e.status===409?e.message:'Could not update the reminder. Please try again.');
      }finally{
        pending.delete(id);
        // A slow response may arrive after the user has reopened the popover.
        document.querySelectorAll('.reminder-rows').forEach(list=>list.dispatchEvent(new Event('readchange')));
      }
    });
  }
  function prompt() {
    const p=permission();
    if(later || p==='granted' || (p==='unsupported' && prefs().appOnly)) return '';
    const blocked=p==='denied';
    return `<div class="ask-alerts">
      ${icon('bell')}<span>${blocked?'Browser notifications are blocked.':'Get reminders before payments are due?'}</span>
      <button data-action="allow-alerts">${blocked?'How to allow':p==='unsupported'?'Enable in app':'Enable'}</button>
      <button aria-label="Ask next time" data-action="later" class="icon-button">${icon('close')}</button></div>`;
  }
  function settings() {
    const p=permission(), lead=prefs().lead??3;
    const enabled=p==='granted'&&!prefs().muted;
    return `<p class="section-description">${cloud.reminderHint()}</p>
      <div class="settings-row"><div class="setting-icon">${icon('calendar')}<b>Remind me</b></div>
        <select aria-label="Reminder timing" id="reminder-days">${[0,1,3,7].map(n=>`<option value="${n}" ${n===lead?'selected':''}>${n?n+' day'+(n===1?'':'s')+' before':'On due date'}</option>`).join('')}</select></div>
      <div class="settings-row"><div class="setting-icon">${icon('bell')}<b>In app</b></div><button class="btn action-glyph" title="Test reminder" aria-label="Test reminder" data-action="test-alert">${icon('send')}</button></div>
      <div class="settings-row"><div class="setting-icon">${icon('desktop')}<div><b>Browser</b><div class="settings-row-note">${status()}</div></div></div>
        <div class="channel-controls">${p==='granted'&&!prefs().muted?`<button class="btn action-glyph" title="Test browser reminder" aria-label="Test browser reminder" data-action="test-browser">${icon("send")}</button>`:''}${cloud.switchButton('Browser reminders',enabled,'data-action="allow-alerts"')}</div></div>
      ${cloud.channels(icon)}`;
  }
  function underBell(button) {
    const items=due();
    const panel=document.createElement('section');
    panel.className='reminder-popover';
    panel.id='reminder-popover';
    panel.setAttribute('aria-label','Reminders');
    panel.setAttribute('role','dialog');
    panel.innerHTML=`<div class="panel-header"><h2>Reminders</h2>
      <button class="icon-button" aria-label="Close reminders">${icon('close')}</button></div>
      <p class="section-description">${items.length?'Due soon or overdue':'No reminders due right now.'}</p>
      ${reminderRows(items)}`;
    const close=topbarPopover(button,panel);
    if(!close)return;
    bindRows(panel,items);
    panel.querySelector('.icon-button').onclick=()=>close(true);
    panel.querySelectorAll('[data-action]').forEach(b=>b.onclick=()=>{
      close(true);
      openItem(b.dataset.action,b.dataset.id);
    });
  }
  function inbox(test=false) {
    if(document.querySelector('dialog[open]')) return;
    const items=due();
    openDialog('Reminders',`${test?`<div role="status" class="test-card">${icon('check')}<div><strong>Test reminder</strong><p>Your in-app alerts are working.</p></div></div>`:''}
      <p class="section-description">${items.length?'Due soon or overdue':'No reminders due right now.'}</p>
      ${reminderRows(items)}`,dialog=>{
      bindRows(dialog,items);
      dialog.querySelectorAll('[data-action]').forEach(b=>b.onclick=()=>openItem(b.dataset.action,b.dataset.id));
    });
  }
  async function browserNotice(text,test=false) {
    const options={body:text,tag:test?'centlet-test':'centlet-due',icon:new URL('assets/favicon.svg',location.href).href};
    if('serviceWorker' in navigator && location.protocol!=='file:') {
      try {
        await navigator.serviceWorker.register('/notify-worker.js');
        const registration=await Promise.race([navigator.serviceWorker.ready,new Promise((_,reject)=>setTimeout(reject,4000))]);
        await registration.showNotification('Centlet',options);
        return;
      } catch { /* Some desktop browsers only implement the constructor. */ }
    }
    const n=new Notification('Centlet',options);
    n.onclick=()=>{window.focus();inbox();};
  }
  async function check() {
    if(busy||window.CentletLock.locked) return;
    busy=true;
    try {
      // Keep warranties in the bell through expiry, but notify only on the chosen day.
      const rows=due().filter(item=>item.type!=='Warranty'||item.notifyToday),day=warranties.report().today;
      if(!rows.length)return;
      const signature=day+'|'+rows.map(r=>key(r)+':'+r.date).sort().join('|');
      const expiring=rows.filter(item=>item.type==='Warranty').length,count=rows.length-expiring;
      const text=[count?`${count} payment${count===1?' is':'s are'} due soon or overdue.`:'',
        expiring?`${expiring} warrant${expiring===1?'y expires':'ies expire'} soon.`:''].filter(Boolean).join(' ');
      const opts=prefs();
      if(opts.appOnly && permission()==='unsupported' && lastCheck!==signature) notify(text);
      lastCheck=signature;
      if(Date.now()<retryAfter||permission()!=='granted'||opts.muted||opts['sent-browser']===signature)return;
      try {
        await browserNotice(text);
        set({'sent-browser':signature});
      } catch {
        retryAfter=Date.now()+900000;
        notify('Could not deliver browser reminders. Check Settings.');
      }
    } finally {busy=false;}
  }
  function schedule() {
    if (navigator.locks) navigator.locks.request('centlet-check',{ifAvailable:true},lock=>lock&&check()).catch(()=>check());
    else check();
  }
  async function action(action,b) {
    if(action==='alerts') return underBell(b);
    if(action==='test-alert') return inbox(true);
    if(action==='later') {later=true;render();return;}
    if(action==='allow-alerts') {
      const p=permission();
      if(p==='denied') return openDialog('Allow notifications','<p class="section-description">Open the site controls next to the address, set Notifications to Allow, then reload Centlet. Your reminders are always available under the bell.</p>');
      if(p==='unsupported' && b.closest('.reminders')) return openDialog('In-app reminders','<p class="section-description">This browser cannot show system alerts here. Use the bell to review reminders, or open Centlet directly in a supported browser.</p>');
      later=true;
      if(p==='unsupported') set({appOnly:true});
      if(p==='granted') await set({muted:!prefs().muted});
      if(p==='default') {
        try {if(await Notification.requestPermission()==='granted') await set({muted:false});}
        catch {notify('Browser alerts unavailable. You can still use the bell.');}
      }
      render();schedule();return;
    }
    if(action==='test-browser') {
      try {await browserNotice('Your test reminder from Centlet.',true);notify('Test sent to your browser');}
      catch {notify('Browser notification unavailable. Check site permissions.');}
      return;
    }
  }
  function start() {
    schedule();
    setInterval(schedule,60000);
    window.addEventListener('focus',schedule);
    navigator.serviceWorker?.addEventListener('message',e=>{if(e.data==='open-reminders') inbox();});
    if(location.hash==='#reminders'){history.replaceState(history.state,'',location.pathname);inbox();}
  }
  return { settings,bell,prompt,action,start,schedule,changeZone:zone=>set({zone}),changeDays:async days=>{await set({lead:Number(days)});schedule();} };
};
