'use strict';
(()=>{
  const c=window.CentletCloud,{api}=c;
  const root=document.querySelector('#access');
  c.licenseNotice=document.querySelector('#centlet-license').innerHTML;
  const loading=document.querySelector('#splash').cloneNode(true);
  c.logo=loading.querySelector('.centlet-logo').outerHTML;
  // Use the visible animation's clock, including for a fresh splash after login.
  c.reveal=ready=>{
    const splash=document.querySelector('#splash');
    if(!splash)return ready?.();
    if(splash.dataset.revealing)return;
    splash.dataset.revealing='true';
    const sweep=splash.querySelector('.centlet-sweep').getAnimations?.()[0];
    const delay=sweep?Math.max(0,540-(sweep.currentTime||0)):0;
    setTimeout(()=>{
      if(!splash.isConnected)return;
      splash.classList.add('loaded');
      setTimeout(()=>splash.remove(),220);
      ready?.();
    },delay);
  };
  const esc=v=>String(v??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
  const field=(label,name,type='text',attrs='',action='')=>{
    const input=`<input ${action?'id="gate-'+name+'" ':''}name="${name}" type="${type}" required ${attrs}>`;
    if(!action)return `<label class="cloud-field"><span class="field-label">${esc(label)}</span>${input}</label>`;
    return `<div class="cloud-field"><div class="field-label gate-links"><label for="gate-${name}">${esc(label)}</label>${action}</div>${input}</div>`;
  };
  const email=(value='')=>field('Email address','email','email',`autocomplete="username" placeholder="you@example.com" maxlength="254" value="${esc(value)}"`);
  const accountEmail=address=>`<input type="email" autocomplete="username" hidden readonly value="${esc(address)}">`;
  const password=(name='password',fresh=false,label='Password',action='')=>field(label,name,'password','maxlength="128" autocomplete="'+(fresh?'new':'current')+'-password"',action);
  const rules='<p class="cloud-help">At least 8 characters with uppercase, lowercase, a number and a symbol. A longer, unique password is safer.</p>';
  const factor=()=>field('Authenticator or recovery code','code','text','autocomplete="one-time-code" maxlength="24" autocapitalize="characters"');
  const digits=(action='')=>field('Verification code','code','text','class="digits" inputmode="numeric" pattern="[0-9]{6}" autocomplete="one-time-code" maxlength="6" placeholder="000000"',action);
  const pin=()=>field('Six-digit PIN','pin','password','inputmode="numeric" minlength="6" maxlength="6" pattern="[0-9]{6}" autocomplete="off"');
  const button=(name,label)=>`<button type="button" class="text-link" data-go="${name}">${label}</button>`;
  const select=(name,label,options,value)=>`<label class="cloud-field"><span class="field-label">${label}</span><select name="${name}" aria-label="${esc(label)}">${options.map(x=>{
    const [v,l]=Array.isArray(x)?x:[x,x];return `<option value="${esc(v)}" ${v===value?'selected':''}>${esc(l)}</option>`;
  }).join('')}</select></label>`;
  const toggle=(name,label,checked=false,icon='')=>`<label class="setup-option">${icon?c.icon(icon):''}${label}
    <span class="switch"><input type="checkbox" role="switch" name="${name}" ${checked?'checked':''}><span></span></span></label>`;
  const timing=minutes=>select('minutes','Lock after',[1,5,15,30].map(m=>[m,m+' min']),minutes||5);
  const zoneOptions=zone=>[...new Set([zone,'UTC',...Intl.supportedValuesOf('timeZone')])].map(value=>{
    const parts=value.replaceAll('_',' ').split('/');
    const city=parts.pop();
    return [value,parts.length?city+' · '+parts.join(' / '):city];
  });
  const zones=zone=>select('zone','Time zone',zoneOptions(zone),zone);
  const qr=data=>`<div class="cloud-key"><img src="${data.qr}" alt="Authenticator setup QR code"><details><summary>Enter a setup key instead</summary><code>${data.secret}</code></details></div>${digits()}`;
  const codes=data=>`<p class="cloud-help">Keep these codes in a safe place. Each works once. You won’t see them again.</p><div class="codes">${data.codes.map(v=>'<code>'+esc(v)+'</code>').join('')}</div>`;
  const formBody=(body,submit,footer='',mode='')=>`<form class="form-stack cloud-form${mode?' '+mode+'-form':''}" method="post">${body}<div class="form-error" role="alert"></div><button type="submit" class="btn btn-primary">${submit}</button>${footer}</form>`;
  // Keep the original label in layout. Only a confirmed write earns the tick.
  async function withSaveButton(button,work,{attachments=0,leaving=false,pending='Saving…',success='Saved'}={}){
    const dialog=button.closest('dialog');
    dialog?.finishLift?.();
    const content=dialog?.querySelector('.dialog-content');
    const controls=content?content.querySelectorAll('button:enabled,input:enabled,select:enabled,textarea:enabled'):[button];
    const indicator=document.createElement('span');
    indicator.className='save-indicator';
    indicator.setAttribute('aria-hidden','true');
    indicator.innerHTML=`<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">
      <g transform="rotate(-90 16 16)">
        <circle cx="16" cy="16" r="12.6" opacity=".29"/>
        <circle cx="16" cy="16" r="12.6" pathLength="100" stroke-dasharray="100 100" stroke-dashoffset="72"/>
      </g>
      <path d="M6.2 16.6 12.75 23.1 26 9.2" pathLength="1" stroke-width="3.35"/>
    </svg>`;
    const arc=indicator.querySelector('circle:last-child');
    const live=document.createElement('span');
    live.className='save-status';
    live.setAttribute('role','status');
    live.setAttribute('aria-atomic','true');
    // Keep announcements outside the inert form, inside the active modal.
    (dialog||document.body).append(live);
    const what=attachments===1?'attachment':'attachments';
    function progress(phase,fraction){
      const label=phase==='prepare'?'Preparing '+what+'…':phase==='upload'?'Uploading '+what+'…':pending;
      if(live.textContent!==label)live.textContent=label;
      // Upload completion only means the bytes arrived. Wait for the response.
      if(phase==='save'&&attachments)fraction=1;
      if(Number.isFinite(fraction)){
        arc.setAttribute('stroke-dashoffset',100*(1-Math.min(1,Math.max(0,fraction))));
        button.dataset.savePhase=fraction>=1?'confirm':'upload';
      }else button.dataset.savePhase='pending';
    }
    button.append(indicator);
    progress(attachments?'prepare':'save');
    if(dialog){
      // Keyboard submission can happen with the action below the fold.
      const bounds=content.getBoundingClientRect(),rect=button.getBoundingClientRect();
      if(rect.bottom>bounds.bottom||rect.top<bounds.top)button.scrollIntoView({block:'nearest',behavior:'instant'});
      dialog.dataset.saving='';
      content.inert=true;
      content.setAttribute('aria-busy','true');
    }
    for(const control of controls)control.disabled=true;
    let confirmed=false;
    try{
      const result=await work(progress);
      if(success&&button.isConnected){
        confirmed=true;
        button.dataset.savePhase='saved';
        live.textContent=success;
        if(!matchMedia('(prefers-reduced-motion: reduce)').matches)
          await new Promise(resolve=>setTimeout(resolve,160));
      }
      return result;
    }finally{
      live.remove();
      // Leave the tick in place through the sheet's exit animation.
      if(!confirmed||!leaving){
        delete button.dataset.savePhase;
        indicator.remove();
      }
      for(const control of controls)control.disabled=false;
      if(dialog){
        content.inert=false;
        content.removeAttribute('aria-busy');
        delete dialog.dataset.saving;
      }
    }
  }
  c.withSaveButton=withSaveButton;
  function bind(form,onSubmit){
    form.onsubmit=async e=>{
      e.preventDefault();
      const panel=form.closest('.gate-panel');
      if(form.inert||panel?.inert)return;
      const error=form.querySelector('.form-error');
      error.textContent='';
      const values=Object.fromEntries(new FormData(form));
      form.inert=true;form.setAttribute('aria-busy','true');
      if(panel)panel.inert=true;
      const submit=form.querySelector('[type=submit]');
      try{
        const options=panel?{pending:submit.textContent==='Sign in'?'Signing in…':'Please wait…',success:''}:{leaving:true};
        const next=await withSaveButton(submit,()=>onSubmit(values,form),options);
        // A dialog can dismiss or open the next step only after it unlocks.
        if(typeof next==='function')next();
      }
      catch(e){error.textContent=e.message==='Failed to fetch'?'Check your connection and try again.':e.message;}
      finally{
        form.inert=false;form.removeAttribute('aria-busy');
        if(panel)panel.inert=false;
      }
    };
  }
  Object.assign(c,{esc,field,password,rules,factor,digits,pin,select,toggle,timing,zones,zoneOptions,qr,codes,formBody,bind});
  let test=false,allowSignups=true,deadline=0,expiryTimer,welcome;
  function expiredSignIn(){
    show('Sign-in expired','For your security, enter your email and password again to start a new sign-in.','','Back to sign in',()=>login());
  }
  function checkDeadline(){
    if(deadline&&Date.now()>=deadline&&root.querySelector('form[data-factor-login]:not([inert])'))expiredSignIn();
  }
  function setPasswordVisible(visible){
    const group=root.querySelector('.gate-secret');
    if(!group)return;
    group.querySelector('input').type=visible?'text':'password';
    group.querySelector('button').setAttribute('aria-pressed',String(visible));
  }
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden)setPasswordVisible(false);
    checkDeadline();
  });
  window.addEventListener('pageshow',checkDeadline);
  function closeWelcome(){
    welcome?.destroy();
    welcome=undefined;
  }
  function show(title,note,body,submit,action,links={},footer='',mode=''){
    clearTimeout(expiryTimer);
    deadline=0;
    document.title=title+' · Centlet';
    root.hidden=false;
    const step=`<h1 tabindex="-1">${esc(title)}</h1>${note?'<p class="gate-note">'+note+'</p>':''}
      ${formBody(body,submit,footer,mode)}`;
    if(mode!=='error'&&c.user&&!c.user.locked&&(c.user.guest||!c.user.ready)){
      welcome??=c.mountWelcome(root);
      welcome.update(step,mode,allowSignups);
    }else{
      closeWelcome();
      root.innerHTML=`<main class="gate"><div class="brand">${c.logo}</div>
        <section class="panel gate-panel"><div class="gate-step">${step}</div></section>${c.licenseNotice}</main>`;
    }
    bind(root.querySelector('form'),action);
    const panel=root.querySelector('.gate-panel');
    const address=()=>panel.querySelector('input[type=email]')?.value||'';
    const routes={login:()=>login(address()),signup:()=>begin('signup',address()),reset:()=>begin('reset',address()),logout:c.logout,...links};
    root.querySelectorAll('[data-go]').forEach(b=>b.onclick=async()=>{
      if(panel.inert||b.getAttribute('aria-pressed')==='true')return;
      // Touch browsers don't always focus a button on tap. Show the reason
      // without replacing the sign-in form or losing the entered credentials.
      if(b.getAttribute('aria-disabled')==='true'){b.focus({preventScroll:true});return;}
      panel.inert=true;
      try{await routes[b.dataset.go]();}
      catch(e){panel.querySelector('.form-error').textContent=e.message;}
      finally{panel.inert=false;}
    });
    root.querySelector('h1').focus({preventScroll:true});
    window.scrollTo({top:0,behavior:'instant'});
    c.reveal();
    return root.querySelector('form');
  }
  function factorLogin(){
    const form=show('Two-factor verification','Use the current code from your authenticator or an unused recovery code. This sign-in stays open for 10 minutes.',factor(),'Verify and sign in',async values=>{
      try{return await complete(await api('factor-login',values));}
      catch(e){
        if(e.status!==410)throw e;
        expiredSignIn();
      }
    },{},button('login','Back to sign in'));
    form.dataset.factorLogin='';
    deadline=Date.now()+600000;
    expiryTimer=setTimeout(checkDeadline,600000);
  }
  async function signIn(values){
    const result=await api('login',values);
    if(result.needsFactor)return factorLogin();
    return complete(result);
  }
  function login(address=''){
    c.setAppearance('light');
    const note='Sign in to your Centlet account.';
    const form=show('Welcome back',allowSignups?note:
      '<span>'+note+'</span><span id="signup-closed" role="tooltip">The administrator has disabled sign-ups.</span>',
      email(address)+password('password',false,'Password',button('reset','Forgot password?')),'Sign in',signIn,{},'','login');
    const input=form.elements.password;
    input.placeholder='Enter your password';
    const group=document.createElement('div');
    group.className='gate-secret';
    input.replaceWith(group);
    group.append(input);
    group.insertAdjacentHTML('beforeend','<button type="button" aria-label="Show password" aria-pressed="false">'+c.icon('eye')+'</button>');
    group.querySelector('button').onclick=()=>setPasswordVisible(input.type==='password');
    form.addEventListener('submit',()=>setPasswordVisible(false),{capture:true});
    if(address&&form.elements.email.validity.valid)input.focus({preventScroll:true});
  }
  function complete(result){
    c.announce();
    function resume(){
      // Destroy the credential fields and reuse only public assets. Confirm
      // the newly issued session before displaying any account information.
      closeWelcome();
      root.replaceChildren();
      root.hidden=true;
      document.title='Centlet';
      document.querySelector('#splash')?.remove();
      document.body.prepend(loading.cloneNode(true));
      return start(result.accountId).catch(loadError);
    }
    if(result.recovered)show('Recovery code used','You can manage your authenticator and replace recovery codes under Settings → Account & security.','','Continue',resume);
    else return resume();
  }
  function begin(kind,address=''){
    const signup=kind==='signup';
    const note=signup?'Enter your email to get started.':'Enter your account email to request a reset code.';
    show(signup?'Create your account':'Reset password',note+(test?'<br>Local test mode · No email will be sent.':''),email(address),signup?'Continue':'Request reset code',async b=>{
      await api(kind,b);verify(kind,b.email);
    },{},signup?'':button('login','Back to sign in'),signup?'signup':'');
  }
  function verify(kind,address,resent=false){
    const signup=kind==='signup';
    const hint=test?'<details class="inbox-hint"><summary>How to open the test inbox</summary>On Windows, open <b>scripts → Centlet Test Inbox.bat</b>. For other systems, see the inbox command in the README.</details>':'';
    const note=signup?'Only new addresses get a code.':'Only registered addresses get a reset code.';
    const help=`<p class="cloud-help" role="status">${resent?'Request received. Use the latest code. ':''}${note} It expires in 10 minutes.</p>`;
    const contact=`<span class="gate-address"><bdi>${esc(address)}</bdi>${button('change','Change')}</span>`;
    // Both new and registered addresses see this same choice. Only the
    // person using the form decides whether to switch to password sign-in.
    const signInLink=signup?'<div class="gate-return">Already registered? '+button('login','Sign in')+'</div>':button('login','Back to sign in');
    show(signup?'Verify your email':'Reset password',contact,digits(button('resend','Resend code'))+help+hint,'Verify email',async b=>{
      const {needsFactor}=await api('verify',b);
      show(signup?'Set up your account':'Choose a new password',signup?'You’ll sign in with your email address.':'Other devices will be signed out.',
        accountEmail(address)+(signup?field('Username','name','text','minlength="2" maxlength="48" autocomplete="nickname"'):'')+
        password('password',true,signup?'Password':'New password')+rules+password('repeat',true,'Confirm password')+(needsFactor?factor():''),
        signup?'Create account':'Reset and sign in',async v=>{
          if(v.password!==v.repeat)throw Error('Passwords do not match.');
          delete v.repeat;
          return complete(await api('finish',v));
        },{login:()=>login(address)},button('login','Back to sign in'));
    },{change:()=>begin(kind,address),login:()=>login(address),resend:async()=>{await api(kind,{email:address});verify(kind,address,true);}},
    signInLink,'verify');
  }
  function security(){
    if(c.user.twoFactor)return preferences();
    show('Protect your account','An authenticator app adds a second check when you sign in. We recommend it, especially with a shorter password.',
      '<div class="factor-mark"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65"><path d="M12 2 3.5 5v6q0 7 8.5 11 8.5-4 8.5-11V5Z"/><path d="m8 12 3 3 5-6"/></svg>Two-factor authentication</div>',
      'Set up authenticator',()=>{
        show('Confirm your password','Verify it’s you before linking an authenticator.',password(),'Continue',async b=>{
          const result=await api('enable',b);
          show('Link your authenticator','Scan this QR code with your authenticator app, then enter its six-digit code.',qr(result),'Turn on two-factor authentication',async form=>{
            const data=await api('confirm-factor',form);c.user.twoFactor=true;
            show('Save your recovery codes','',codes(data),'I saved my codes',preferences);
          },{skip:preferences},button('skip','Skip for now'));
        },{skip:preferences},button('skip','Skip for now'));
      },{skip:preferences},button('skip','Skip for now'));
  }

  const telegramFields=()=>field('Bot token','token','password','autocomplete="off" maxlength="160"')+field('Private chat ID','chat','text','inputmode="numeric" autocomplete="off" maxlength="18" pattern="[0-9]+"')+'<p class="cloud-help">Start a chat with your bot before connecting. Use your own private chat.</p>';
  c.telegramFields=telegramFields;
  function preferences(){
    const defaults=window.CentletStore.initialState();
    c.setAppearance(defaults.theme);
    const zone=Intl.DateTimeFormat().resolvedOptions().timeZone||'UTC';
    const canNotify=window.isSecureContext&&typeof window.Notification?.requestPermission==='function';
    const options='<div class="setup-options">'+toggle('income','Show income summaries',defaults.incomeEnabled,'income')+toggle('lock','Use a PIN on this device',false,'lock')+
      '<div class="cloud-pair setup-extra" id="pin-options" hidden>'+pin()+timing()+'</div>'+
      toggle('email','Email reminders',c.user.emailAvailable,'mail')+
      (canNotify?toggle('browser','Browser reminders',false,'desktop'):'')+
      (c.user.serverTelegram?toggle('tg','Telegram reminders',true,'send'):
        toggle('tg','Connect Telegram',false,'send')+'<div id="tg-options" class="form-stack setup-extra" hidden>'+telegramFields()+'</div>')+
      (c.user.emailAvailable?'':'<p id="delivery-note" class="cloud-help">Email and Telegram are paused until the host sets up SMTP.</p>')+'</div>';
    const form=show('Make Centlet yours','You can change these preferences in Settings.',
      '<div class="cloud-pair">'+select('currency','Currency',window.CentletCurrencies.options,defaults.currency)+
      select('theme','Appearance',[['system','System'],['light','Light'],['dark','Dark']],defaults.theme)+'</div>'+zones(zone)+options,'Open Centlet',async b=>{
        const browser=!!b.browser&&canNotify&&await Notification.requestPermission()==='granted';
        const telegram=b.tg&&!c.user.serverTelegram?{token:b.token,chat:b.chat}:undefined;
        const ledger={...defaults,theme:b.theme,currency:b.currency,incomeEnabled:!!b.income};
        await api('setup',{ledger,pin:b.pin,minutes:b.minutes,telegram,messages:{browser,email:!!b.email,telegram:!!b.tg,lead:3,zone:b.zone}});
        c.reload(true);
      },{},button('logout','Sign out'),'setup');
    for(const field of form.querySelectorAll('select'))field.id=field.name==='currency'?'setting-currency':'setup-'+field.name;
    window.createPickers({store:window.CentletStore,icon:c.icon,esc}).bindSelects(form);
    form.elements.email.disabled=!c.user.emailAvailable;
    if(!c.user.emailAvailable){
      for(const name of ['email','tg'])form.elements[name].setAttribute('aria-describedby','delivery-note');
    }
    for(const [name,id] of [['lock','pin-options'],['tg','tg-options']]){
      const input=form.elements[name],group=document.getElementById(id);
      if(!group)continue;
      input.setAttribute('aria-controls',id);
      input.onchange=()=>{
        group.hidden=!input.checked;
        group.querySelectorAll('input,select').forEach(el=>{
          el.disabled=group.hidden;
          el.refreshChoice?.();
          if(group.hidden&&el.matches('input'))el.value='';
        });
      };input.onchange();
    }
    form.elements.theme.onchange=()=>{
      const t=form.elements.theme.value;
      c.setAppearance(t);
    };
  }
  function script(src){
    return new Promise((resolve,reject)=>{
      const el=document.createElement('script');el.src=src;el.onload=resolve;
      el.onerror=()=>reject(Error('Could not load Centlet.'));document.head.append(el);
    });
  }
  async function start(expectedAccount){
    const user=await api('state');
    if(expectedAccount&&user.id!==expectedAccount)return c.retire();
    c.user=user;
    if(c.user.guest){
      // A sign-in after an expired session starts with a fresh view.
      if(history.state?.centlet)history.replaceState(null,'');
      const config=await api('config');
      test=config.test;
      allowSignups=config.allowSignups!==false;
      login();return;
    }
    if(c.user.locked){
      show('Centlet is locked','Enter your PIN to continue.',pin(),'Unlock',async b=>{
        const result=await api('unlock',b);
        if(result.wrong)throw Error('Incorrect PIN. Five incorrect attempts sign you out.');
        c.reload(true);
      },{},button('logout','Sign out instead'));return;
    }
    if(user.restoring){
      const form=show('Restoring backup','','<div role="status" data-restore></div>','Sign out',()=>c.logout());
      try{await c.trackRestore(form.querySelector('[data-restore]'));}
      catch(e){show('Restore stopped',esc(e.message),'','Open Centlet',()=>c.reload());}
      return;
    }
    // A delayed initial response must still belong to this browser session.
    const status=await api('poll');
    if(status.locked)return c.reload();
    // The validated account preference supersedes the tab's paint hint.
    c.setAppearance(user.ledger?.theme);
    test=c.user.test;
    if(!c.user.ready){
      await Promise.all(['store','motion','pickers'].map(f=>script('/js/'+f+'.js')));
      return security();
    }
    closeWelcome();
    root.remove();
    c.monitor();
    await script('/js/workspace.js');
  }
  function loadError(){
    if(!root.isConnected)document.body.append(root);
    show('Centlet couldn’t load','Check your connection and try again.','','Try again',()=>c.reload(),{},'','error');
  }
  start().catch(loadError);
})();
