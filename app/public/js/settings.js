'use strict';
(()=>{
  const c=window.CentletCloud,{api,user:u,esc,field,password,rules,factor,pin,timing,zoneOptions,formBody,bind}=c;
  let dialog,render,notify;
  function btn(key,text,cls=''){
    const actions={profile:['edit','Edit username'],password:['key','Change password'],pin:['lock','Change PIN'],
      devices:['desktop','Review signed-in devices'],factors:['shield','Manage two-factor authentication'],
      enable:['shield','Set up two-factor authentication'],'manage-tg':['edit','Edit Telegram']};
    if(actions[key]){
      const [glyph,label]=actions[key];
      return `<button class="btn action-glyph" type="button" data-cloud="${key}" title="${label}" aria-label="${label}">${c.icon(glyph)}</button>`;
    }
    return `<button class="btn btn-small ${cls}" type="button" data-cloud="${key}">${text}</button>`;
  }
  const row=(name,note,action)=>`<div class="settings-row"><div><div class="settings-row-title">${esc(name)}</div><div class="settings-row-note">${esc(note)}</div></div>${action}</div>`;
  function toggle(name,on,action){
    return `<button type="button" class="switch" role="switch" aria-label="${name}" aria-checked="${on}" ${action}><span></span></button>`;
  }
  c.switchButton=toggle;
  function form(title,fields,submit,onSubmit){
    dialog(title,formBody(fields,submit),el=>bind(el.querySelector('form'),async b=>onSubmit(b,el)));
  }
  function done(el,message){
    return ()=>{window.CentletMotion.dismiss(el);render();notify(message);};
  }
  const verify=()=>password('password',false,'Current password')+(u.twoFactor?factor():'');
  function showCodes(data){
    return ()=>{
      u.twoFactor=true;render();
      form('Save recovery codes',c.codes(data),'I saved my codes',(_,el)=>done(el,'Two-factor authentication is on'));
    };
  }
  function connect(){
    const edit=u.telegram;
    const help=edit?'Enter both details to replace the saved bot. Your reminder switch will stay as it is.':'Only a count of upcoming payments is sent. The bot token is stored encrypted on the server.';
    const remove=edit?'<button type="button" class="btn btn-danger" data-cloud="disconnect-tg">Disconnect bot</button>':'';
    form(edit?'Edit Telegram':'Connect Telegram',c.telegramFields()+'<p class="cloud-help">'+help+'</p>'+remove,edit?'Save changes':'Connect',async(b,el)=>{
      await api('telegram',b);u.telegram=true;if(!edit)u.messages.telegram=true;return done(el,'Telegram settings saved');
    });
  }
  function lockSettings(){
    form(u.minutes?'Change app lock':'Set up app lock',password('password',false,'Account password')+
      '<div class="cloud-pair">'+pin()+timing(u.minutes)+'</div><p class="cloud-help">Your PIN protects this signed-in browser. Signing out removes it.</p>','Save PIN',async(b,el)=>{
      await api('pin',b);u.minutes=Number(b.minutes);return done(el,'App lock enabled');
    });
  }
  window.CentletLock={
    get enabled(){return !!u.minutes;},get locked(){return !!c.locked;},
    lock:c.lock,configure:(open,draw,toast)=>{dialog=open;render=draw;notify=toast;lockSettings();},
    settings:()=>row('App lock',u.minutes?'Locks this browser after '+u.minutes+' min':'Optional PIN for this browser',
      `<div class="pin-controls">${u.minutes?btn('pin','Change PIN'):''}
      ${toggle('App lock',!!u.minutes,u.minutes?'data-cloud="remove-pin"':'data-cloud="pin"')}</div>`)
  };
  c.accountCard=(card,open,draw,toast)=>{
    dialog=open;render=draw;notify=toast;
    return card('cloud-account','Account &amp; security','lock',u.email,
      row(u.name,u.email,btn('profile','Edit'))+
      row('Password','Use a unique password',btn('password','Change'))+
      row('Two-factor authentication',u.twoFactor?'Authenticator enabled':'Optional · Recommended',btn(u.twoFactor?'factors':'enable',u.twoFactor?'Manage':'Set up'))+
      row('Signed-in devices','Review and end other sessions',btn('devices','Review'))+
      '<div class="settings-actions">'+btn('logout','Sign out','btn-danger')+'</div>');
  };
  const localPrefs={};
  c.reminderPrefs=()=>({...localPrefs,lead:u.messages.lead,muted:!u.messages.browser});
  c.reminderHint=()=>u.emailAvailable?'Email and Telegram work even when Centlet is closed. Browser reminders run while open.':
    (u.test?'Local test mode. ':'')+'Email and Telegram delivery are paused. Browser reminders work while Centlet is open.';
  let saving=Promise.resolve();
  function update(change){
    const job=saving.then(async()=>{
      const messages={...u.messages,...change};
      await api('messages',messages);u.messages=messages;render?.();
    });
    saving=job.catch(()=>{});
    return job;
  }
  c.setReminder=async(change,draw,toast)=>{
    Object.assign(localPrefs,change);
    try{
      if('muted' in change)await update({browser:!change.muted});
      if('lead' in change)await update({lead:change.lead});
      if('zone' in change)await update({zone:change.zone});
    }catch{draw();toast('Unable to save reminders.');}
  };
  c.channels=icon=>{
    const linked=u.telegram||u.serverTelegram;
    const channel=(glyph,label,note,control)=>`<div class="settings-row">
      <div class="setting-icon">${icon(glyph)}<div><b>${label}</b>${note?'<div class="settings-row-note">'+esc(note)+'</div>':''}</div></div>${control}</div>`;
    const zone=`<select name="zone" id="reminder-zone" aria-label="Time zone">${zoneOptions(u.messages.zone).map(([v,l])=>`<option value="${esc(v)}" ${u.messages.zone===v?'selected':''}>${esc(l)}</option>`).join('')}</select>`;
    return channel('globe','Time zone','',zone)+
      channel('mail','Email',u.emailAvailable?u.email:'SMTP is not configured on this server.',
        toggle('Email reminders',u.emailAvailable&&u.messages.email,'data-cloud="email"'+(u.emailAvailable?'':' disabled')))+
      channel('send','Telegram',u.telegram?'Personal bot linked':u.serverTelegram?'Server bot for this account':'Use your own bot',
        `<div class="channel-controls">${linked?btn('manage-tg','Manage'):''}${toggle('Telegram reminders',!!linked&&u.messages.telegram!==false,linked?'data-cloud="telegram"':'data-cloud="connect"')}</div>`);
  };
  const actions={
    pin:lockSettings,connect,logout:c.logout,
    'remove-pin':()=>form('Remove PIN',password(),'Remove PIN',async(b,el)=>{
      await api('pin',b);u.minutes=0;return done(el,'App lock removed');
    }),
    email:async()=>{await update({email:!u.messages.email});notify('Email preference saved');},
    telegram:async()=>{await update({telegram:u.messages.telegram===false});notify('Telegram preference saved');},
    'manage-tg':connect,
    'disconnect-tg':()=>form('Disconnect Telegram?','<p class="cloud-help">Disconnect to remove your bot credentials. You can pause reminders using the switch without removing your bot.</p>','Disconnect bot',async(_,el)=>{
      await api('telegram',{remove:true});u.telegram=false;u.messages.telegram=false;return done(el,'Telegram disconnected');
    }),
    profile:()=>form('Edit username',field('Username','name','text','value="'+esc(u.name)+'" maxlength="48"'),'Save changes',async(b,el)=>{
      await api('profile',b);u.name=b.name.trim();return done(el,'Username updated');
    }),
    password:()=>form('Change password',verify()+password('next',true,'New password')+rules+password('repeat',true,'Confirm password'),'Change password',async(b,el)=>{
      if(b.next!==b.repeat)throw Error('Passwords do not match.');
      delete b.repeat;await api('password',b);return done(el,'Password updated. Other devices signed out.');
    }),
    enable:()=>form('Set up authenticator',password(),'Continue',async b=>{
      const result=await api('enable',b);
      return ()=>form('Link authenticator','<p class="cloud-help">Scan with your authenticator app and enter its current code. Other sessions will end.</p>'+c.qr(result),'Turn on two-factor authentication',async values=>showCodes(await api('confirm-factor',values)));
    }),
    factors:async()=>{
      const data=await api('security');
      dialog('Two-factor authentication','<p class="section-description">Authenticator enabled · '+data.count+' recovery codes left</p><div class="settings-actions">'+btn('renew','Replace recovery codes')+btn('disable','Turn off 2FA','btn-danger')+'</div>');
    },
    renew:()=>form('Replace recovery codes',verify()+'<p class="cloud-help">All previous codes will expire and other sessions will end.</p>','Replace codes',async b=>showCodes(await api('renew',b))),
    disable:()=>form('Turn off 2FA',verify()+'<p class="cloud-help">Only your password will be needed to sign in. Other sessions will end.</p>','Turn off 2FA',async(b,el)=>{
      await api('disable',b);u.twoFactor=false;return done(el,'Two-factor authentication is off');
    }),
    devices:async()=>{
      const data=await api('security');
      form('Signed-in devices',data.devices.map(d=>row(d.current?'This browser':'Other session','Last active · '+new Date(d.active).toLocaleString(),'')).join(''),
        'Sign out other devices',async(_,el)=>{await api('others');return done(el,'Other sessions ended');});
    }
  };
  document.addEventListener('click',async e=>{
    const button=e.target.closest('button[data-cloud]');
    if(!button)return;
    button.disabled=true;
    try{await actions[button.dataset.cloud]();}
    catch(error){notify(error.message);}
    finally{button.disabled=false;}
  });
})();
