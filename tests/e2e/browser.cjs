'use strict';
// Playwright local browser checks. Never print request bodies, credentials or cookies.
const {chromium}=require('playwright');
const {randomBytes}=require('node:crypto'),{execFileSync}=require('node:child_process');
const project='centlet-check',site='http://localhost:4195/';
const run=randomBytes(4).toString('hex');
const profiles=['Amber','Basil','Coral'].map((name,i)=>({
  name,email:'demo.'+name.toLowerCase()+'.'+run+'@example.test',
  pass:randomBytes(18).toString('hex')+'Aa_7',currency:['SAR','USD','EUR'][i],
  desc:["Amber's <gift> & savings",'Basil bakery','Coral pharmacy'][i],price:['21.81','32.25','43.19'][i]
}));
let issues=[],logged=0,external=0,responses=0,checked=0;
const sensitive=profiles.flatMap(a=>[a.pass,a.email,a.desc]);
function assert(ok,label){if(!ok)throw Object.assign(Error(),{safe:label});checked++;}
const codeFor=email=>execFileSync('docker',['compose','-f','compose.yaml','-p',project,'exec','-T','--user','node','web','node','server/inbox.js','--test',email],{encoding:'utf8',windowsHide:true}).trim();
const get=(p,s)=>p.locator(s).last(),click=(p,s)=>get(p,s).click(),fill=(p,k,v)=>get(p,'[name="'+k+'"]').fill(v);
const submit=p=>click(p,'form [type=submit]'),text=(p,s)=>p.getByText(s,{exact:true}).last().waitFor();
const pause=n=>new Promise(r=>setTimeout(r,n));
const ready=async p=>{await p.waitForSelector('.topbar');await p.waitForSelector('#splash',{state:'detached'});};
async function checkGlass(p,selector){
  assert(await p.locator(selector).evaluateAll(buttons=>buttons.length>0&&buttons.every(button=>{
    const style=getComputedStyle(button);
    return button.classList.contains('glass-action')&&button.offsetWidth===button.offsetHeight&&
      button.offsetWidth>=40&&style.borderRadius==='50%'&&style.backgroundImage.includes('gradient')&&
      button.getAttribute('aria-label');
  })),selector+' has round, labelled glass controls');
}
async function downloadPreview(p){
  await click(p,'.file-viewer [data-tool=share]');
  assert(!await p.locator('#reader-share [data-tool],.reader-tools').count(),'the Share menu contains only file actions');
  assert(await p.getByRole('link',{name:'Download PDF'}).isVisible(),'PDF available from Share');
  const [download]=await Promise.all([p.waitForEvent('download'),click(p,'.file-viewer [data-download]')]);
  const stream=await download.createReadStream(),chunks=[];
  for await(const chunk of stream)chunks.push(chunk);
  return Buffer.concat(chunks);
}
async function checkPdfIcon(p,selector){
  assert(await get(p,selector).evaluate(el=>
    el.matches('.pdf-button')&&!el.textContent.trim()&&el.getAttribute('aria-label')?.includes('PDF')&&
    el.title&&window.CentletCloud.icon('pdf').includes(el.querySelector('svg path').getAttribute('d'))&&el.clientWidth>=34
  ),selector+' uses the shared, labelled PDF icon');
}
const emptyBrowser=async p=>{
  const clean=await p.evaluate(async()=>!document.cookie&&!localStorage.length&&!sessionStorage.length&&!(await indexedDB.databases()).length&&!(await caches.keys()).length);
  assert(clean,'client storage');
  const cookies=await p.context().cookies();
  assert(cookies.length===1&&cookies.every(x=>x.httpOnly&&x.secure&&x.sameSite==='Strict'&&x.path==='/cloud-api/'),'cookie scope');
};
async function open(context){
  const p=await context.newPage();p.setDefaultTimeout(12000);
  await p.addInitScript(()=>{
    window.sawDarkTheme=false;
    new MutationObserver(changes=>{
      if(document.documentElement.dataset.theme==='dark'||changes.some(c=>c.oldValue==='dark'))window.sawDarkTheme=true;
    }).observe(document,{subtree:true,attributes:true,attributeFilter:['data-theme'],attributeOldValue:true});
  });
  p.on('console',e=>{if(sensitive.some(v=>e.text().includes(v)))logged++;});
  p.on('pageerror',e=>issues.push(e.name));
  p.on('dialog',async d=>{issues.push('browser '+d.type());await d.dismiss();});
  p.on('request',r=>{
    if(!r.url().startsWith(site)&&!r.url().startsWith('data:')&&!r.url().startsWith('blob:'))external++;
    if(sensitive.some(v=>r.url().includes(v)))issues.push('address');
  });
  p.on('response',async r=>{
    if(!r.url().startsWith(site+'cloud-api/'))return;
    responses++;
    if(!r.headers()['cache-control']?.includes('no-store'))issues.push('cache');
    if(!r.url().endsWith('/state')||r.status()!==200)return;
    try{
      const payload=await r.json();
      if(Object.keys(payload).some(k=>['pass','hash','pin','secret','token','recovery','factor','password','last_step'].includes(k)))issues.push('state fields');
    }catch{}
  });
  return p;
}
async function requestSignup(p,a){
  await click(p,'[data-go=signup]');
  await text(p,'Create your account');await fill(p,'email',a.email);await submit(p);
  await text(p,'Verify your email');
  assert(await get(p,'.verify-form [name=code]').isVisible()&&await get(p,'.gate-return [data-go=login]').isVisible(),'verification and sign-in switch');
  assert(!await p.locator('[name=password]').count()&&await p.locator('.gate-panel form').count()===1,'one form at a time');
  assert(await get(p,'.gate-address bdi').textContent()===a.email,'verification address');
}
async function signInInstead(p,a){
  await click(p,'.gate-return [data-go=login]');
  await text(p,'Welcome back');
  assert(await get(p,'[name=email]').inputValue()===a.email,'login keeps email');
  assert(await get(p,'[name=password]').evaluate(el=>el===document.activeElement&&el.type==='password'&&!el.value),'empty masked password focused');
  assert(!await p.locator('[name=code]').count(),'discard previous verification form');
}
async function checkWelcome(p){
  const wide=p.viewportSize().width>900;
  await p.waitForSelector('#welcome-stage.ready');
  await p.waitForSelector('#splash',{state:'detached'});
  assert(await p.locator('.tour img').evaluateAll(images=>images.length===4&&images.every(img=>img.naturalWidth>=1024&&img.src.startsWith(location.origin+'/assets/'))),'local high-resolution illustrations');
  const [art,card]=await Promise.all(['.tour','.gate-panel'].map(s=>p.locator(s).boundingBox()));
  assert(wide?art.x+art.width<=card.x:art.y+art.height<=card.y,'welcome columns or stack');
  assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'welcome fits viewport');
  await click(p,'#tour-play');
  assert(await get(p,'#tour-play').getAttribute('aria-label')==='Play tour','pause tour');
  await click(p,'[data-slide="1"]');
  await p.keyboard.press('ArrowRight');
  assert(await get(p,'#welcome-stage').getAttribute('data-scene')==='2','tour keyboard');
  await click(p,'#tour-play');
  await fill(p,'password','temporary');
  assert(await p.locator('.gate-welcome.paused').count()===1,'tour pauses during input');
  await click(p,'.gate-secret button');
  assert(await get(p,'[name=password]').getAttribute('type')==='text','explicit password visibility');
  await click(p,'[data-go=signup]');
  assert(!await p.locator('[name=password]').count(),'switching screens removes previous password');
  assert(await get(p,'#welcome-stage').getAttribute('data-scene')==='2','tour survives tab switch');
  await click(p,'[data-go=login]');
}
async function checkCompactWelcome(browser){
  const context=await browser.newContext({viewport:{width:320,height:660},reducedMotion:'reduce'});
  const p=await open(context);
  await p.goto(site);
  await p.waitForSelector('#welcome-stage.ready');
  assert(await get(p,'#tour-play').getAttribute('aria-label')==='Play tour','reduced motion starts paused');
  await click(p,'[data-slide="3"]');
  assert(await get(p,'#welcome-stage').getAttribute('data-scene')==='3','manual tour with reduced motion');
  assert(await p.locator('.gate-panel').evaluate(el=>el.scrollWidth<=el.clientWidth+1),'small phone card fits');
  await p.route('**/assets/centlet-wallet.webp',r=>r.abort());
  await p.reload();
  await p.waitForSelector('.gate-welcome.no-art');
  assert(await p.locator('.artwork').isHidden()&&await p.locator('[name=password]').isVisible(),'sign-in available without artwork');
  await click(p,'[data-go=signup]');
  await text(p,'Create your account');
  await p.route('**/cloud-api/config',async route=>{
    const response=await route.fetch();
    await route.fulfill({response,json:{...await response.json(),allowSignups:false}});
  });
  await p.reload();
  await text(p,'Welcome back');
  const closed=get(p,'[data-go=signup]');
  assert(await closed.isDisabled()&&await closed.locator('svg').isVisible(),'locked sign-up tab');
  await fill(p,'password','temporary');
  await closed.focus();
  await p.keyboard.press('Enter');
  assert(await get(p,'#signup-closed').isVisible()&&await get(p,'[name=password]').inputValue()==='temporary','signup notice preserves sign-in inputs');
  await click(p,'[data-go=reset]');
  await text(p,'Reset password');
  await context.close();
}
async function setupChoice(p,id,value,search){
  await click(p,'#'+id+'-trigger');
  if(search)await get(p,'.option-sheet input[type=search]').fill(search);
  await click(p,'.option-sheet [data-value="'+value+'"]');
  await p.waitForSelector('.option-sheet',{state:'detached'});
  assert(await get(p,'#'+id).inputValue()===value,'setup picker '+id);
}
async function signup(p,a){
  await p.goto(site);await text(p,'Welcome back');
  assert(await p.evaluate(()=>!window.sawDarkTheme&&document.documentElement.dataset.theme==='light'),'light sign-in');
  assert(await p.locator('.gate .centlet-license a[href="/assets/AGPL-3.0.txt"]').isVisible(),'sign-in license');
  await checkWelcome(p);
  await requestSignup(p,a);
  const code=codeFor(a.email);assert(/^\d{6}$/.test(code),'test code');sensitive.push(code);
  await fill(p,'code',code);await click(p,'.verify-form [type=submit]');await text(p,'Set up your account');
  await fill(p,'name',a.name+' Demo');await fill(p,'password',a.pass);await fill(p,'repeat',a.pass);await submit(p);
  await text(p,'Protect your account');await click(p,'[data-go=skip]');await text(p,'Make Centlet yours');
  assert(await get(p,'#setup-theme').inputValue()==='light'&&await p.locator('html').getAttribute('data-theme')==='light','setup defaults to Light, including on dark devices');
  assert(await p.locator('.artwork').isVisible()===(p.viewportSize().width>900),'compact setup for narrow screens');
  if(a===profiles[0]){
    const size=p.viewportSize();
    await p.setViewportSize({width:1280,height:720});
    assert(await p.locator('.gate-side footer').evaluate(el=>el.getBoundingClientRect().bottom<=innerHeight),'full setup fits a short laptop');
    await setupChoice(p,'setup-theme','dark');
    assert(await p.locator('html').getAttribute('data-theme')==='dark','dark setup preview');
    await setupChoice(p,'setup-theme','light');
    await p.setViewportSize(size);
  }
  assert(await p.locator('select[name=currency] option').count()===165,'ISO currency choices');
  await setupChoice(p,'setting-currency',a.currency,a.currency);
  assert((await get(p,'.tour .cash span').textContent()).includes(a.currency),'tour uses selected example currency');
  await setupChoice(p,'setup-zone','Asia/Riyadh','Riyadh');
  // Leave Appearance untouched in the dark-device profile to test the real default.
  const emailSwitch=get(p,'[name=email]');
  assert(await emailSwitch.isDisabled()&&!await emailSwitch.isChecked(),'test mode has no outbound email');
  const switches=p.getByRole('switch');
  assert(await switches.count()>=4,'setup switches');
  await click(p,'.setup-option:has([name=income])');
  assert(!await get(p,'[name=income]').isChecked(),'income switch toggles from the label');
  await click(p,'.setup-option:has([name=income]) .switch');
  for(const [name,field] of [['lock','pin'],['tg','token']]){
    const target='.setup-option:has([name='+name+']) .switch';
    await click(p,target);
    const input=get(p,'[name='+field+']');
    assert(await input.isVisible()&&await input.isEnabled(),'optional setup fields enabled');
    if(name==='lock')await setupChoice(p,'setup-minutes','15');
    await input.fill('425731');
    await click(p,target);
    assert(await input.isHidden()&&await input.isDisabled()&&!await input.inputValue(),'hidden credentials cleared');
  }
  await submit(p);await ready(p);
  assert(await p.evaluate(()=>!window.sawDarkTheme&&document.documentElement.dataset.theme==='light'&&history.state.centlet.theme==='light'),'first dashboard opens in Light without a dark flash');
  assert(!await p.locator('.gate-welcome').count(),'tour removed after setup');
}
async function startEntry(p,a,description=a.desc,attach=true){
  await click(p,'.dock-add');await click(p,'[data-action=add-entry]');
  await fill(p,'amount',a.price);await fill(p,'title',description);await fill(p,'description',description);
  assert(await get(p,'#entry-form [name=categoryId]').inputValue()==='','new expenses start without a category');
  await click(p,'#entry-form [data-choose-category]');
  await click(p,'.category-sheet [data-id=groceries]');
  await p.waitForSelector('.category-sheet',{state:'detached'});
  if(attach)await get(p,'#receipt-files').setInputFiles({name:'receipt.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64')});
  await click(p,'#entry-form [type=submit]');
}
async function logout(p){
  await click(p,'.topbar [data-page=settings]');await click(p,'.cloud-account .section-toggle');await click(p,'[data-cloud=logout]');
  await text(p,'Welcome back');
}
async function accountMenu(p,a){
  const lock='.topbar .lock-now',panel='#account-popover';
  await get(p,lock).focus();await p.keyboard.press('ArrowDown');
  await text(p,'Set up app lock');
  await p.keyboard.press('ArrowDown');
  assert(await p.evaluate(()=>document.activeElement.textContent.trim()==='Sign out'),'keyboard sign out');
  await p.keyboard.press('Escape');
  assert(await get(p,lock).evaluate(el=>el.getAttribute('aria-expanded')==='false'&&el===document.activeElement),'menu returns focus');
  await click(p,lock);await click(p,'.alert-bell');
  assert(await get(p,panel).isHidden()&&await get(p,'#reminder-popover').isVisible(),'only one topbar panel');
  await click(p,lock);
  assert(await get(p,panel).isVisible()&&await get(p,'#reminder-popover').isHidden(),'account menu replaces reminders');
  await click(p,panel+' button:first-child');
  await p.waitForSelector('dialog [name=pin]');
  const pin=String(require('node:crypto').randomInt(100000,1000000));sensitive.push(pin);
  await fill(p,'password',a.pass);await fill(p,'pin',pin);await submit(p);
  await p.waitForSelector('dialog[open]',{state:'detached'});
  await click(p,lock);await text(p,'Lock now');await click(p,panel+' button:first-child');
  await text(p,'Centlet is locked');
  assert(!await p.locator('.app-shell').count(),'private page removed on lock');
  await fill(p,'pin',pin);await submit(p);await ready(p);
  await click(p,lock);await click(p,panel+' button:last-child');
  await text(p,'Welcome back');
  assert(!await p.locator('.app-shell').count(),'private page removed on sign-out');
  await requestSignup(p,a);
  assert(!codeFor(a.email),'no new code for existing account');
  await signInInstead(p,a);
  await click(p,'[data-go=reset]');
  assert(await get(p,'[name=email]').inputValue()===a.email,'reset address carried over');
  await click(p,'[data-go=login]');
  assert(await get(p,'[name=email]').inputValue()===a.email,'login address carried over');
  await requestSignup(p,a);
  await signInInstead(p,a);
  await fill(p,'password',a.pass);await p.keyboard.press('Enter');await ready(p);
  assert(!await p.evaluate(()=>window.CentletLock.enabled),'signing out removes the PIN');
}
async function login(p,a){
  await fill(p,'email',a.email);await fill(p,'password',a.pass);await submit(p);await ready(p);
}
async function own(p,a){
  await text(p,a.desc);
  const body=await p.locator('body').innerText();
  assert(body.includes(a.currency)&&profiles.filter(x=>x!==a).every(x=>!body.includes(x.desc)),'own records');
  await emptyBrowser(p);
}
async function checkCategoryScroll(p){
  const fixture=await p.evaluate(()=>{
    const store=window.CentletStore,date=store.localDate();
    const categories=store.categoryIcons.slice(0,18).map(({label,icon,color},i)=>({id:'cat'+i,name:label,icon,color}));
    const transactions=categories.map(({id,name},i)=>({
      id:'row'+i,categoryId:id,description:name,date,type:'expense',amount:1000*(18-i),attachments:[]
    }));
    return {categories,transactions};
  });
  for(const tracking of [false,true]){
    // Load a long list in this browser only, leaving the saved account untouched.
    await p.route('**/cloud-api/state',async route=>{
      const response=await route.fetch(),json=await response.json();
      Object.assign(json.ledger,fixture,{budgetEnabled:tracking});
      await route.fulfill({response,json});
    },{times:1});
    await p.reload();await ready(p);
    assert(await p.locator('.activity-panel .entry-row').count()>1,'several entries before filtering');
    const last=get(p,'#app .legend-row');
    const label=await last.locator('.label').innerText();
    await last.evaluate(row=>{
      const list=row.closest('.budget-scroll,.legend');
      list.scrollTop=list.scrollHeight;
      if(innerWidth<=900)row.closest('main').scrollBy(0,row.getBoundingClientRect().bottom-innerHeight*.64);
    });
    const position=()=>last.evaluate(row=>({scroll:row.closest('.budget-scroll,.legend').scrollTop,y:row.getBoundingClientRect().top}));
    const start=await position();
    async function stayed(){
      const now=await position();
      return now.scroll===start.scroll&&Math.abs(now.y-start.y)<1;
    }
    assert(start.scroll>0,'spending list has overflow');
    if(tracking){
      const list=get(p,'.budget-scroll');
      const indicators=p.locator('.budget-scroll.is-scrolling');
      await indicators.waitFor({state:'attached'});
      const width=await list.evaluate(el=>el.clientWidth);
      await indicators.waitFor({state:'detached'});
      assert(await list.evaluate(el=>el.clientWidth)===width&&await stayed(),'idle indicator keeps rows stationary');
      assert(await get(p,'.budget-legend').evaluate(el=>{
        const bounds=s=>el.querySelector(s).getBoundingClientRect();
        const amount=bounds('.legend-row b'),spent=bounds('.budget-head span:last-child');
        const share=bounds('.legend-row .share'),label=bounds('.budget-head span:nth-child(2)');
        return Math.abs(amount.right-spent.right)<1&&Math.abs(share.left+share.right-label.left-label.right)<2;
      }),'spending headers align with scrollable rows');
    }
    await last.click();
    assert(await last.isVisible()&&await stayed(),'selecting the last category preserves scrolling');
    assert(await get(p,'.dial-copy span').innerText()===label&&await get(p,'.matches h2').innerText()===label,'category updates chart and activity');
    await last.click();
    assert(await stayed()&&await get(p,'.activity-panel').isVisible(),'toggling off preserves scrolling');
    await last.press('Enter');
    assert(await last.evaluate(row=>row===document.activeElement),'category keeps keyboard focus');
    await p.keyboard.press('Escape');
    assert(await stayed()&&await last.getAttribute('aria-pressed')==='false','Escape clears the category in place');
    if(tracking){
      for(const view of ['Budget','Spending']){
        await click(p,'.budget-toggle');
        assert((await position()).scroll===start.scroll&&await last.locator('.label').innerText()===label,
          'switching to '+view+' preserves the last category');
      }
    }
  }
  await p.reload();await ready(p);
}
async function checkRowScale(p,selector){
  const matches=await p.locator(selector).first().evaluate(row=>{
    const font=s=>getComputedStyle(row.querySelector(s)).fontSize;
    const size=innerWidth<=900?'14px':'15px';
    const tile=row.querySelector('.entry-icon'),glyph=tile.querySelector('.icon');
    return font('.entry-title,.label')===size&&font('.entry-amount,.legend-row b')===size&&
      font('.entry-meta,.share,.group-count')==='12px'&&tile.offsetWidth===34&&tile.offsetHeight===34&&
      getComputedStyle(glyph).width==='19px'&&getComputedStyle(glyph).height==='19px';
  });
  assert(matches,'shared list typography and category icon size in '+selector);
}
async function selectReport(p,key){
  if(await get(p,'.ins-switch').isVisible()){
    await click(p,'.ins-switch');
    assert(await get(p,'.report-sheet [aria-pressed=true]').getAttribute('data-value')===
      await get(p,'.ins-tabs [aria-pressed=true]').getAttribute('data-report-tab'),'picker shows the active report');
    await click(p,`.report-sheet [data-value="${key}"]`);
    await p.waitForSelector('.report-sheet',{state:'detached'});
  }else await click(p,`[data-report-tab="${key}"]`);
  assert(await get(p,`[data-report-tab="${key}"]`).getAttribute('aria-pressed')==='true','switched to '+key);
}
async function checkNavigation(p){
  assert(await get(p,'.entry-row .cash-out').isVisible(),'outgoing transaction has a direction cue');
  await checkRowScale(p,'.legend-row');
  await checkRowScale(p,'.compact-row');
  await click(p,'.expand-report');
  await p.waitForSelector('.ins-plot rect:visible');
  assert(await get(p,'[data-report-tab=spend]').getAttribute('aria-pressed')==='true','Home opens the relevant report');
  assert((await get(p,'#ins-period-trigger').innerText()).trim()==='This month'&&
    (await get(p,'.ins-columns span:first-child').innerText())==='Day','reports start with a daily breakdown for this month');
  assert(await p.locator('.ins-list .ins-row:not(.ins-columns)').evaluateAll(rows=>
    rows.every(row=>Number(row.children[1].textContent)>0)),'daily spending list skips dates without entries');
  assert(await get(p,'.ins-switch').isVisible()===(p.viewportSize().width<=850)&&
    await get(p,'.ins-tabs').isVisible()===(p.viewportSize().width>850),'one report chooser per screen size');
  const report=get(p,'#dialog-root dialog[open]');
  const layout=await report.evaluate(el=>{
    const chart=el.querySelector('.ins-plot').getBoundingClientRect();
    const table=el.querySelector('.ins-list').getBoundingClientRect();
    return {width:el.clientWidth/innerWidth,height:el.clientHeight/innerHeight,beside:table.left>=chart.right};
  });
  const desktop=p.viewportSize().width>=1020;
  assert(layout.width>=.86 && layout.height>=.88,'reports use the available viewport');
  assert(layout.beside===desktop,'report table placement adapts to screen width');
  const motion=selector=>get(p,selector).evaluate(el=>getComputedStyle(el).animationName);
  assert(await motion('.ins-plot rect:visible')==='ins-grow','spending bars animate on entry');
  await selectReport(p,'income');
  assert(await motion('.ins-plot .ins-draw')==='ins-reveal','income charts draw on tab change');
  await selectReport(p,'flow');
  await p.waitForSelector('.ins-target .ins-node');
  assert(await motion('.ins-target svg')==='ins-reveal','cash flow ribbons animate');
  await p.emulateMedia({reducedMotion:'reduce'});
  assert(await motion('.ins-target svg')==='none','reduced motion skips ribbon animations');
  await p.emulateMedia({reducedMotion:'no-preference'});
  assert(await get(p,'.ins-source').innerText().then(t=>t.includes('Shortfall')),'cash flow accounts for missing income');
  assert(await get(p,'.ins-body').evaluate(el=>el.scrollWidth<=el.clientWidth+1),'report fits the viewport');
  await selectReport(p,'prices');
  await p.waitForSelector('.ins-empty');
  await click(p,'#dialog-root [data-close]');
  await p.waitForSelector('dialog[open]',{state:'detached'});
  await click(p,'.dock-add');await click(p,'[data-action=add-subscription]');
  await fill(p,'name','Monthly plan');await fill(p,'amount','9');
  await click(p,'dialog form [type=submit]');
  await p.waitForSelector('dialog[open]',{state:'detached'});
  await click(p,'.alert-bell');
  assert(await p.locator('.alert-bell i').isVisible(),'new reminder badge');
  await click(p,'#reminder-popover .read-tick');
  await p.waitForSelector('#reminder-popover .is-read');
  assert(!await p.locator('.alert-bell i').isVisible(),'badge clears when all reminders are read');
  await click(p,'[aria-label="Close reminders"]');
  const homeLayout=()=>p.evaluate(()=>['.topbar','.dial','.chart-tools','.pager','.legend','.metrics','.month-insight'].map(s=>{
    const el=document.querySelector(s);
    return el&&[el.offsetLeft,el.offsetTop,el.offsetWidth,el.offsetHeight];
  }));
  const lightLayout=await homeLayout();
  await click(p,'.topbar [data-action=theme]');
  await p.waitForSelector('html[data-theme="dark"]');
  await p.waitForSelector('#sync',{state:'hidden'});
  assert(JSON.stringify(await homeLayout())===JSON.stringify(lightLayout),'theme switch keeps the header, chart and Home sections in place');
  await checkRowScale(p,'.legend-row');
  await checkRowScale(p,'.compact-row');
  await p.reload();await ready(p);
  assert(await p.evaluate(()=>history.state.centlet.theme==='dark'&&document.documentElement.dataset.theme==='dark'),'dark preference survives refresh');
  assert(await p.evaluate(()=>{
    const canvas=getComputedStyle(document.documentElement);
    const style=s=>getComputedStyle(document.querySelector(s));
    return canvas.backgroundImage==='none'&&canvas.backgroundColor==='rgb(0, 0, 0)'&&
      document.querySelector('meta[name=theme-color]').content==='#000000'&&
      style('.slice .polish').display!=='none'&&
      (innerWidth>900||style('.ticks').display!=='none'&&style('.dashboard').backgroundColor==='rgba(0, 0, 0, 0)')&&
      style(innerWidth<=900?'.dashboard .legend':'.dashboard').backgroundColor==='rgb(28, 28, 30)';
  }),'dark page, browser chrome and charcoal summary after reload');
  await click(p,'.alert-bell');
  assert(await p.locator('#reminder-popover .is-read').isVisible(),'reminder stays read and still due after refresh');
  await click(p,'#reminder-popover .read-tick');
  await p.waitForSelector('.alert-bell i');
  await click(p,'[aria-label="Close reminders"]');
  await click(p,'.topbar [data-action=theme]');
  await p.waitForSelector('html[data-theme="light"]');
  assert(await p.locator('meta[name=theme-color]').getAttribute('content')==='#e8f2ff','light browser chrome restored');
  await p.waitForSelector('#sync',{state:'hidden'});
  await click(p,'.nav-link[data-page=debts]');
  await click(p,'[data-action=debt-direction][data-tab=owed]');
  await click(p,'[data-action=debt-tab][data-tab=settled]');
  await p.reload();await ready(p);
  assert(await p.locator('.nav-link.active[data-page=debts]').isVisible(),'refresh keeps page');
  for(const tab of ['owed','settled']){
    assert(await p.locator('[data-tab='+tab+'][aria-pressed=true]').isVisible(),'refresh keeps '+tab);
  }
  await click(p,'.topbar [data-page=settings]');
  assert(await p.locator('.centlet-license').isVisible()&&(await p.locator('.centlet-license').innerText()).includes('Centlet contributors'),'settings credit');
  await click(p,'[aria-controls=settings-backups]');
  await click(p,'#settings-backups [data-check-files]');
  await p.locator('[data-file-health] [role=status]').filter({hasText:/files verified|No attachments/}).waitFor();
  assert(await get(p,'[data-check-files]').isEnabled(),'verification finishes and releases the check button');
  assert(!await p.locator('#settings-backups [data-copy=create]').count(),'no one-click backup on the Settings card');
  const schedule='#settings-backups [data-copy=schedule]';
  await click(p,schedule);
  await p.waitForSelector(schedule+'[aria-checked=true]');
  await p.reload();await ready(p);
  await p.waitForSelector(schedule+'[aria-checked=true]');
  await click(p,schedule);
  await p.waitForSelector(schedule+'[aria-checked=false]');
  await click(p,'#settings-backups [data-copy=manage]');
  await p.waitForSelector('dialog .copy-empty');
  await click(p,'dialog [data-copy=create]');
  await p.waitForSelector('dialog [data-copy=download]');
  assert(!await p.locator('.copy-empty').count(),'empty state disappears with first backup');
  await click(p,'dialog [data-copy=automatic]');
  assert(await get(p,'dialog [data-copy=enabled]').getAttribute('aria-checked')==='false','switch updates manager schedule');
  await p.reload();await ready(p);
  await p.waitForSelector('dialog [data-copy=automatic][aria-pressed=true]');
  await click(p,'dialog [data-copy=saved]');
  const rows=p.locator('dialog .copy-list article');
  assert(await rows.count()===1,'refresh did not repeat backup');
  const name=(await rows.locator('strong').innerText()).trim();
  assert(/^backup_\d{8}_\d{6}\.zip$/.test(name),'compact backup filename');
  const [zip]=await Promise.all([p.waitForEvent('download'),click(p,'dialog [data-copy=download]')]);
  assert(zip.suggestedFilename()===name&&!await zip.failure(),'backup download uses the displayed filename');
  await zip.delete();
  assert(await rows.locator('.copy-tools button[aria-label] svg').count()===3,'backup actions have labels and icons');
  assert(await rows.evaluate(el=>el.scrollWidth<=el.clientWidth),'backup fits row');
  for(const action of ['restore','delete']){
    const trigger=rows.locator('[data-copy='+action+']');
    await trigger.click();
    const box=p.getByRole('alertdialog');
    await box.waitFor();
    assert((await box.locator('h2').innerText()).toLowerCase()===action+' backup?','in-app '+action);
    assert(await box.locator('[data-close]').evaluate(el=>el===document.activeElement),'safe initial focus');
    if(action==='delete')await p.keyboard.press('Escape');
    else await box.locator('[data-close]').click();
    await box.waitFor({state:'detached'});
    assert(await trigger.isVisible()&&await rows.count()===1,'cancel preserves backup manager');
  }
  await p.keyboard.press('Escape');await p.waitForSelector('dialog[open]',{state:'detached'});
  await p.reload();await ready(p);
  assert(await p.locator('#settings-backups [data-copy=manage]').isVisible(),'expanded backup section');
  assert(!await p.locator('dialog[open]').count(),'closed manager stays closed');
  await click(p,'[aria-controls=settings-logs]');
  assert(await get(p,'[data-action=browse-logs]').getAttribute('aria-label')==='View logs','log viewer has an accessible name');
  await click(p,'[data-action=browse-logs]');
  await p.waitForSelector('[data-folder=request]');
  assert(!await get(p,'[data-admin]').isVisible(),'no administrative controls');
  await click(p,'[data-root]');
  assert(!(await get(p,'#log-branches').isVisible()),'log root collapses');
  await click(p,'[data-expand]');
  assert(await get(p,'[data-read]').isVisible(),'expand all reveals log files');
  await click(p,'[data-group=request]');
  assert(await get(p,'#logs-request [data-file]').isChecked(),'request folder selects its files');
  const treeHeight=()=>get(p,'#log-branches').evaluate(el=>el.clientHeight);
  const expandedHeight=await treeHeight();
  await click(p,'[data-folder=request]');
  assert(await treeHeight()===expandedHeight,'folding the tree keeps the dialog stable');
  await click(p,'[data-folder=request]');
  assert(await get(p,'#logs-request [data-file]').isChecked(),'selection survives reopening a folder');
  assert(await get(p,'[data-group=all]').evaluate(el=>el.indeterminate),'partial log selection');
  await click(p,'[data-group=all]');
  assert(await get(p,'[data-group=all]').isChecked(),'all log files');
  await click(p,'[data-group=all]');
  assert(await get(p,'[data-export]').isDisabled(),'empty selection');
  await get(p,'#log-query').fill('request_');
  assert(await treeHeight()===expandedHeight,'filtering keeps the dialog stable');
  await click(p,'[data-file]');
  await click(p,'[data-read]');
  await p.waitForSelector('.log-lines');
  await click(p,'.log-lines summary');
  const preview=await get(p,'.log-lines').innerText();
  assert(preview.includes('requestId')&&!preview.includes('scope')&&profiles.every(a=>!preview.includes(a.email)&&!preview.includes(a.desc)),'scoped preview');
  await click(p,'[data-back]');
  const [download]=await Promise.all([p.waitForEvent('download'),click(p,'[data-export]')]);
  const data=require('node:zlib').gunzipSync(await require('node:fs/promises').readFile(await download.path())).toString();
  assert(data.includes('manifest.json')&&data.includes('request/request_')&&!data.includes('authentication/'),'selected archive members');
  await download.delete();
  await click(p,'[data-reset]');
  await click(p,'[data-dates]');
  await click(p,'#log-from-trigger');
  await click(p,'.date-sheet [data-day][aria-current=date]');
  await p.waitForSelector('.date-sheet',{state:'detached'});
  assert(!!await get(p,'#log-from').inputValue(),'log date picker');
  assert(await get(p,'.log-manager').evaluate(el=>el.scrollWidth<=el.clientWidth+1),'log browser fits');
  await p.keyboard.press('Escape');await p.waitForSelector('dialog[open]',{state:'detached'});
  await click(p,'[aria-controls=settings-reminders]');
  const mail=get(p,'#settings-reminders [data-cloud=email]');
  assert(await mail.isDisabled()&&await mail.getAttribute('aria-checked')==='false','SMTP unavailable switch');
  await emptyBrowser(p);
}
async function checkCategoryIcons(p){
  const section='[aria-controls=settings-category-settings]';
  const tint=selector=>get(p,selector).evaluate(el=>getComputedStyle(el).getPropertyValue('--tint').trim());
  const save=async()=>{
    await click(p,'.category-form [type=submit]');
    await p.waitForSelector('dialog[open]',{state:'detached'});
  };
  await click(p,section);
  const list=get(p,'.category-window');
  await list.evaluate(el=>el.scrollTop=30);
  const offset=await list.evaluate(el=>el.scrollTop);
  await click(p,'.category-edit[data-id=transport]');
  await save();
  assert(await list.evaluate(el=>el.scrollTop)===offset,'editing a category preserves the list position');
  await click(p,'[data-action=add-category]');
  await fill(p,'name','Plane');
  await click(p,'.category-icons [value=plane]');
  const blue=await tint('.category-icons [value=plane]');
  assert(blue&&await tint('[data-icon-preview]')===blue,'category preview uses the icon color');
  assert(await get(p,'.category-icons').evaluate(el=>el.scrollWidth<=el.clientWidth+1&&
    [...el.querySelectorAll('label')].every(label=>label.querySelector('.entry-icon > svg'))),'category icons fit and render');
  await save();
  const plane='[aria-label="Edit Plane"]';
  assert(await tint(plane+' .entry-icon')===blue,'saved category tint');
  await click(p,plane);
  assert(await get(p,'.category-icons [value=plane]').isChecked(),'saved category selection');
  await click(p,'.category-icons [value=fuel]');
  const red=await tint('[data-icon-preview]');
  assert(red&&red!==blue,'changing icon updates the tint');
  await save();
  await p.reload();await ready(p);
  if(await get(p,section).getAttribute('aria-expanded')==='false')await click(p,section);
  assert(await tint(plane+' .entry-icon')===red,'edited category tint survives reload');
  await click(p,plane);
  assert(await get(p,'.category-icons [value=fuel]').isChecked(),'edited icon survives reload');
  await click(p,'.category-form [data-close]');
  await p.waitForSelector('dialog[open]',{state:'detached'});
}
async function checkBudgets(p){
  // Each isolated profile starts in Settings after the navigation checks.
  await click(p,'[aria-controls=settings-preferences]');
  assert(!await get(p,'#setting-budget').isChecked(),'tracking is optional');
  await click(p,'#setting-budget+span');
  async function setBudget(selector,amount){
    await click(p,selector);
    await fill(p,'amount',amount);
    await click(p,'.budget-form [value=monthly]');
    await click(p,'.budget-form [type=submit]');
    await p.waitForSelector('.budget-sheet',{state:'detached'});
  }
  await setBudget('#settings-preferences .budget-edit','100');
  await p.waitForSelector('#settings-preferences .budget-edit');
  assert(await p.evaluate(()=>{
    const controls=['.category-edit .action-glyph','#settings-preferences .budget-edit','[data-action=browse-logs]','[data-copy=manage]'];
    const styles=controls.map(selector=>{
      const node=document.querySelector(selector);
      if(!node)return '';
      const {width,height,color,backgroundColor,borderRadius}=getComputedStyle(node);
      return [width,height,color,backgroundColor,borderRadius,getComputedStyle(node.querySelector('svg')).width].join('|');
    });
    return styles[0]&&styles.every(style=>style===styles[0]);
  }),'settings actions use the monthly budget style');
  await click(p,'.nav-link[data-page=overview]');
  await click(p,'.budget-toggle');
  await setBudget('.budget-legend [data-budget-id=groceries]','10');
  assert(await get(p,'.budget-legend .usage-ring.over').isVisible(),'category overspend');
  const last='.budget-scroll .legend-row:last-child';
  const position=()=>get(p,last).evaluate(row=>({
    id:row.dataset.budgetId,offset:row.closest('.budget-scroll').scrollTop,y:row.getBoundingClientRect().top
  }));
  await get(p,last).evaluate(row=>{
    const list=row.closest('.budget-scroll');
    list.scrollTop=list.scrollHeight;
    if(innerWidth<=900)row.closest('main').scrollBy(0,row.getBoundingClientRect().bottom-innerHeight*.65);
  });
  const before=await position();
  assert(before.offset>0,'budget categories overflow');
  for(const value of ['12','18']){
    await setBudget(last,value);
    const after=await position();
    assert(after.id===before.id&&after.offset===before.offset&&Math.abs(after.y-before.y)<1,'budget save keeps the edited row in place');
    assert(await get(p,last).evaluate(row=>row===document.activeElement&&!!row.querySelector('.budget-percent')),'saved budget keeps focus and shows usage');
  }
  await click(p,'.expand-report');
  assert(await get(p,'[data-report-tab=budget]').getAttribute('aria-pressed')==='true','Home opens budget report');
  assert((await get(p,'.budget-row[data-budget-id=groceries] .budget-balance').innerText()).includes('over'),'category report balance');
  const checkLayout=async()=>{
    const layout=await get(p,'.ins-body').evaluate(el=>{
      const rect=s=>el.querySelector(s).getBoundingClientRect();
      const stats=rect('.ins-stats'),chart=rect('.ins-plot'),table=rect('.ins-list');
      const tops=Array.from(el.querySelectorAll('.ins-stats strong'),n=>n.getBoundingClientRect().top);
      return {fits:el.scrollWidth<=el.clientWidth+1,above:stats.bottom<=chart.top,aligned:Math.max(...tops)-Math.min(...tops)<2,
        beside:table.left>=chart.right,below:table.top>=chart.bottom};
    });
    assert(layout.fits&&layout.above&&layout.aligned,'aligned budget summary above the chart without horizontal scroll');
    assert(p.viewportSize().width>=1020?layout.beside:layout.below,'budget categories follow the report layout');
  };
  await checkLayout();
  await setBudget('.budget-table [data-budget-id=groceries]','65');
  assert((await get(p,'.budget-scroll .legend-row:last-child').getAttribute('data-budget-id'))===before.id&&
    (await position()).offset===before.offset,'report edits preserve the Home budget list');
  assert((await get(p,'.budget-row[data-budget-id=groceries] .budget-balance').innerText()).includes('left'),'category balance refreshes after editing');
  await click(p,'#ins-period-trigger');
  await click(p,'.period-options [data-value="12"]');
  await checkLayout();
  assert(await p.locator('.budget-table .budget-row:enabled').count()===0,'multi-month budget rows are read-only');
  await selectReport(p,'spend');
  assert((await get(p,'#ins-period-trigger').innerText()).trim()==='12M','keep selected period between reports');
  assert(await get(p,'.ins-list .ins-row').isVisible()&&!await p.locator('.budget-row').count(),'spending rows restored after leaving budget');
  await p.keyboard.press('Escape');
  await p.waitForSelector('dialog[open]',{state:'detached'});
  await p.reload();await ready(p);
  assert(!await get(p,'#budget-view').isChecked(),'budget view resets');
  await click(p,'.budget-toggle');
  assert((await get(p,'.budget-metrics').innerText()).includes('100.00'),'budget survives refresh');
}
async function provision(browser,a,i){
  const context=await browser.newContext({viewport:[{width:1366,height:868},{width:820,height:1040},{width:390,height:844}][i],hasTouch:i>0,isMobile:i===2,colorScheme:i===1?'dark':'light'});
  const p=await open(context);await signup(p,a);await startEntry(p,a);await own(p,a);
  await p.reload();await ready(p);await own(p,a);
  assert(await p.evaluate(()=>!performance.getEntriesByType('resource').some(r=>r.name.includes('/assets/centlet-')&&r.name.endsWith('.webp'))),'signed-in reload skips tour images');
  if(i===1)assert(await p.evaluate(()=>!window.sawDarkTheme),'no dark flash on light account');
  await checkCategoryScroll(p);
  await checkNavigation(p);
  await checkCategoryIcons(p);
  await checkBudgets(p);
  await accountMenu(p,a);await own(p,a);
  return p;
}
async function closed(p){
  await p.waitForURL(site+'closed.html');await text(p,'This tab is closed');
  assert(profiles.every(x=>!p.url().includes(x.email)),'closed');
}
async function checkListSearch(p,query){
  await checkGlass(p,'main .ledger-controls .tool-button');
  const field=p.locator('main .ledger-controls .compact-search'),toggle=field.locator('[data-search-toggle]');
  const input=field.getByRole('searchbox'),list=p.locator('main .entry-list');
  const before=await list.boundingBox(),icon=await toggle.boundingBox(),count=await list.locator('.entry-row').count();
  await toggle.click();
  await field.evaluate(el=>Promise.all(el.getAnimations().map(a=>a.finished)));
  assert(await input.evaluate(el=>{
    const panel=el.closest('.ledger-controls'),button=panel.querySelector('[data-search-toggle]');
    const box=el.getBoundingClientRect(),close=panel.querySelector('[data-close-search]').getBoundingClientRect();
    const head=getComputedStyle(panel.querySelector('.panel-header'));
    return document.activeElement===el && getComputedStyle(el).outlineStyle==='none' &&
      getComputedStyle(button).backgroundImage==='none' && button.getAttribute('aria-expanded')==='true' &&
      close.left>=box.left && close.right<box.right && Math.abs(box.right-button.getBoundingClientRect().right)<2 &&
      (innerWidth>900 ? box.width<=268&&head.opacity==='1' : head.opacity==='0');
  }),'inline search has focus, integrated controls and the right heading state');
  assert(Math.abs((await toggle.boundingBox()).x-icon.x)<1 && Math.abs((await list.boundingBox()).y-before.y)<1,
    'expansion keeps the magnifier and rows in place');
  await input.fill('missing item 327');
  assert(await list.locator('.empty').isVisible(),'empty search results');
  await input.fill(query);
  assert(await list.locator('.entry-row').count()>0,'matching search results');
  await field.locator('[data-close-search]').click();
  assert(await toggle.getAttribute('aria-expanded')==='false' && await list.locator('.entry-row').count()===count &&
    await toggle.evaluate(el=>el===document.activeElement),'close clears the search and restores focus and records');
}
async function checkExpenseViews(p){
  const view=p.getByRole('group',{name:'Transaction view'});
  const byDate=view.getByRole('button',{name:'List by date'});
  const grouped=view.getByRole('button',{name:'Group by category'});
  const total=()=>get(p,'.ledger-panel .unit').innerText();
  const before=await total();
  assert(await byDate.getAttribute('aria-pressed')==='true','date order by default');
  await checkRowScale(p,'.ledger-panel .entry-row');
  assert(await p.locator('.ledger-columns > span').count()===4&&!await p.locator('.coverage:visible').count(),
    'no coverage column for a month containing only a loan payment');
  assert(await p.locator('[data-group=expense-view]').evaluate(el=>{
    const glass=getComputedStyle(el).backgroundImage;
    return glass.includes('gradient')&&glass===getComputedStyle(document.querySelector('.tool-button')).backgroundImage;
  }),'the view selector and actions share the same glass');
  const day=p.locator('.day-heading'),payment=p.locator('.day-entries .entry-row');
  assert(await day.count()===1 && (await day.innerText()).includes('120.00'),'daily total includes the outgoing repayment once');
  assert(await day.evaluate(el=>!el.matches('button,[aria-expanded]')&&el.tabIndex<0&&!el.querySelector('.icon')),
    'a single payment has a static date and no collapse arrow');
  const desktop=p.viewportSize();
  await p.setViewportSize({width:390,height:844});
  assert(!await day.isVisible() && await payment.isVisible() && await payment.locator('.entry-amount .entry-meta').isVisible(),
    'phone keeps individual dates for single entries');
  await p.setViewportSize(desktop);
  await checkListSearch(p,'Car financing');
  await grouped.press('Enter');
  const header=p.locator('main .group-heading').filter({hasText:'Debt payments'});
  await checkRowScale(p,'main .group-heading');
  assert(await header.getAttribute('data-action')==='category-detail','category opens details directly');
  assert(await total()===before,'grouping preserves the monthly total');
  await header.press('Space');
  await p.waitForSelector('.category-focus');
  assert(await p.locator('.focus-list [data-action=edit-payment]').count()===1,'debt payment in grouped details');
  await click(p,'[data-action=category-back]');
  await p.waitForSelector('.outgoing',{state:'detached'});
  assert(await grouped.getAttribute('aria-pressed')==='true','return to grouped expenses');
  await click(p,'main [data-search-toggle]');
  await get(p,'#activity-search').fill('Car financing');
  await header.waitFor();
  await byDate.click();
  await text(p,'Car financing');
  assert(await get(p,'#activity-search').inputValue()==='Car financing','search survives a view change');
  await get(p,'#activity-search').press('Escape');
  assert(await total()===before && await grouped.getAttribute('aria-pressed')==='false','return to date order');
  await p.setViewportSize({width:320,height:700});
  await checkListSearch(p,'Car financing');
  await click(p,'main [data-search-toggle]');
  await grouped.click();
  assert(await header.isVisible() && await get(p,'main [data-search-toggle]').getAttribute('aria-expanded')==='false',
    'an empty search does not move the mobile view switch before the tap completes');
  await byDate.click();
  await p.setViewportSize(desktop);
}
async function checkPageScroll(p){
  const panel=p.locator('main > .list-panel');
  const list=panel.locator('.entry-list');
  assert(await list.evaluate(el=>el.scrollHeight>el.clientHeight+1&&el.scrollHeight>innerHeight),
    'long records scroll inside the list');
  const {width,height}=p.viewportSize();
  const pinned=await panel.locator('.ledger-controls').boundingBox();
  for(const x of [width/2,4]){
    const before=await list.evaluate(el=>el.scrollTop);
    await p.mouse.move(x,height*.55);
    await p.mouse.wheel(0,340);
    await p.waitForFunction(y=>document.querySelector('main > .list-panel > .entry-list').scrollTop>y+200,before);
    assert(await p.evaluate(()=>scrollY===0&&document.querySelector('main').scrollTop===0)&&
      (await panel.locator('.ledger-controls').boundingBox()).y===pinned.y,'rows and gutter scroll without shifting controls');
  }
  await list.evaluate(el=>el.scrollTo(0,el.scrollHeight));
  await pause(150);
  assert(await panel.evaluate(el=>{
    const dock=document.querySelector('.dock').getBoundingClientRect();
    const controls=el.querySelector('.ledger-controls').getBoundingClientRect();
    const end=Array.from(el.querySelectorAll('.entry-row')).at(-1).getBoundingClientRect();
    return controls.top>=0 && end.bottom<dock.top && end.bottom>dock.top-75 && end.top>controls.bottom;
  }),'pinned controls and final row above the dock with no blank tail');
}
async function checkLongLists(p,go,save){
  // Only run on the disposable inbox stack. Post the fixture in a single revision.
  assert(p.url()===site,'isolated long-list account');
  await p.evaluate(async()=>{
    const store=window.CentletStore,date=store.localDate();
    await window.CentletCloud.commit([],()=>store.update(next=>{
      const id=store.id();
      next.subscriptions.push({id,name:'Storage',nextDue:store.addMonths(date,1),frequency:'monthly',
        categoryId:'subscriptions',amount:2000,paused:false,automatic:false,attachments:[]});
      for(let i=0;i<26;i++)next.transactions.push({id:store.id(),type:'expense',categoryId:'subscriptions',
        description:'Storage',subscriptionId:id,amount:2000,date:store.addMonths(date,-i),attachments:[]});
      for(let i=0;i<129;i++)next.transactions.push({id:store.id(),type:'expense',categoryId:'groceries',
        description:'Market '+i,amount:100+i,date,attachments:[]});
    }));
  });
  await p.reload();await ready(p);
  await p.emulateMedia({reducedMotion:'reduce'});
  await go('overview');await click(p,'[data-action=all-activity]');
  assert(await p.locator('.activity-panel .entry-row').count()>=129,'expanded Home uses one continuous list');
  await go('expenses');
  await checkPageScroll(p);
  assert(await p.locator('main .scroll-surface').evaluate(el=>
    !el.classList.contains('has-after')&&el.classList.contains('has-before')&&getComputedStyle(el).maskImage.includes('gradient')),
    'top edge fades and bottom edge clears for the final row');
  await click(p,'main [data-search-toggle]');await get(p,'#activity-search').fill('Market');
  const mobile=p.viewportSize();
  await p.setViewportSize({width:1366,height:850});
  assert(await p.locator('.day-total').count()===1 && (await get(p,'.day-total').innerText()).includes('211.56'),
    'daily subtotal covers all 129 matching entries and excludes other purchases');
  const day=p.locator('.day-toggle'),payment=p.locator('.day-entries .entry-row').first();
  const total=()=>get(p,'.ledger-panel .unit').innerText();
  const beforeCollapse=await total();
  await day.press('Enter');
  assert(!await payment.isVisible() && await total()===beforeCollapse,'collapsing a day preserves the monthly total');
  await p.setViewportSize(mobile);
  assert(!await day.isVisible() && await payment.isVisible(),'phone shows entries even when the desktop group is collapsed');
  await p.setViewportSize({width:1366,height:850});
  assert(!await payment.isVisible(),'desktop restores the collapsed date');
  await day.press('Space');
  assert(await payment.isVisible(),'expand the date with the keyboard');
  await p.locator('main .scroll-surface').evaluate(el=>el.scrollTo(0,650));
  await pause(150);
  assert(await get(p,'.day-toggle').evaluate(el=>{
    const y=el.getBoundingClientRect().top-document.querySelector('.ledger-controls').getBoundingClientRect().bottom;
    return y>=0 && y<16;
  }),'date stays pinned below the open search controls');
  await p.setViewportSize(mobile);
  await click(p,'[aria-label="Group by category"]');await click(p,'.group-heading[data-id=groceries]');
  const entries=p.locator('.focus-list .payment-row'),row=entries.nth(118);
  assert(await entries.count()===129&&!await p.locator('main .list-pages').count(),'continuous category list');
  const position=()=>row.evaluate(el=>el.getBoundingClientRect().top);
  await row.evaluate(el=>el.scrollIntoView({block:'center'}));await pause(300);
  const before=await position();
  await row.click();await fill(p,'amount','6.67');await save();
  assert(Math.abs(await position()-before)<5&&(await row.innerText()).includes('6.67'),'edit returns to row 119');
  // On touch release the browser may target the new sheet's backdrop.
  const client=await p.context().newCDPSession(p);
  try{
    const {x,y}=await row.boundingBox();
    await client.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:x+28,y:y+22}]});
    await p.waitForSelector('.quick-actions');
    await client.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    await pause(120);
    assert(await p.locator('.quick-actions').isVisible(),'holding a row keeps the sheet open on release');
  }finally{await client.detach();}
  await click(p,'.quick-actions .cash-out');await click(p,'[data-accept]');
  await click(p,'#toast button');await text(p,'Change undone');
  assert(await entries.count()===129,'ordinary expense deletion can be undone');
  await click(p,'[data-action=category-back]');
  assert(await get(p,'#activity-search').inputValue()==='Market','return to filtered groups');
  await go('overview');await click(p,'.expand-report');await selectReport(p,'prices');
  assert(!await p.locator('.ins-key .forecast').count()&&!(await get(p,'.ins-total').innerText()).includes('12 months'),
    'next month’s renewal stays out of this month’s price history');
  await click(p,'#ins-period-trigger');await click(p,'.period-options [data-value=all]');
  await click(p,'[data-turn="1"]');
  const pageNumber=()=>p.locator('.ins-pages span').textContent();
  const second=await pageNumber();
  await p.locator('.ins-list [data-record]').first().click();await fill(p,'amount','23');
  await click(p,'#entry-form [type=submit]');
  await p.waitForSelector('#entry-form',{state:'detached'});
  await text(p,'23.00');
  assert(second.startsWith('2 /')&&second===await pageNumber(),'editing a renewal preserves the report page');
  await checkPdfIcon(p,'.report-pdf');
  await click(p,'.report-pdf');await p.waitForSelector('.viewer-paper canvas');
  await click(p,'.report-option .switch');
  await p.waitForSelector('.viewer-paper canvas');
  assert(await get(p,'#reader-title').innerText()==='Filtered report'&&
    await p.locator('.reader-pages .viewer-paper').count()>1,'selected subscription has its own appendix');
  assert((await downloadPreview(p)).subarray(0,5).toString()==='%PDF-','download contains a PDF');
  await p.keyboard.press('Escape');await p.waitForSelector('.file-viewer',{state:'detached'});
  await p.keyboard.press('Escape');await p.waitForSelector('dialog[open]',{state:'detached'});
}
async function checkWarranties(p,go,save){
  const choose=async(selector,value)=>{
    await click(p,selector);
    await click(p,'.option-sheet [data-value="'+value+'"]');
    await p.waitForSelector('.option-sheet',{state:'detached'});
  };
  const close=async selector=>{
    await p.keyboard.press('Escape');await p.waitForSelector(selector,{state:'detached'});
  };
  await go('expenses');
  await click(p,'.dock-add');
  assert(!await get(p,'#track-warranty').isChecked(),'ordinary expense starts with coverage off');
  await fill(p,'amount','899');await fill(p,'title','Coffee machine');
  await fill(p,'description','Kitchen purchase');
  await click(p,'[data-choose-category]');await click(p,'.category-sheet [data-id=shopping]');
  await p.waitForSelector('.category-sheet',{state:'detached'});
  await click(p,'.warranty-switch');
  assert(await get(p,'#w-item').inputValue()==='Coffee machine'&&await get(p,'#wLead').inputValue()==='0','warranty uses item title with alerts off');
  await fill(p,'wSeller','City Appliances');
  await choose('#wMonths-trigger',24);await choose('#wLead-trigger',30);
  assert(await p.evaluate(()=>document.querySelector('#wExpiry').value===window.CentletStore.addMonths(document.querySelector('#entry-date').value,24)),'expiry follows the expense date');
  await get(p,'#receipt-files').setInputFiles({name:'machine-invoice.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64')});
  let resume,requests=0;
  const hold=new Promise(resolve=>resume=resolve);
  const delay=async route=>{requests++;await hold;await route.continue();};
  await p.route('**/cloud-api/save',delay);
  const action=get(p,'#entry-form [type=submit]');
  const size=await action.evaluate(b=>[b.offsetWidth,b.offsetHeight]);
  const saving=save();
  try{
    await p.waitForSelector('dialog[data-saving] [type=submit][data-save-phase] .save-indicator svg');
    await p.waitForFunction(()=>/^(Uploading|Saving)/.test(document.querySelector('dialog[data-saving] > .save-status[role=status]')?.textContent));
    assert(await action.evaluate((b,[width,height])=>b.offsetWidth===width&&b.offsetHeight===height&&
      b.dataset.savePhase!=='saved'&&getComputedStyle(b).opacity==='1',size),'save ring keeps the button size and waits for confirmation');
    assert(!await p.locator('dialog progress,dialog .record-progress').count()&&!await get(p,'#sync').isVisible(),'one in-button indicator without a popup');
    await p.keyboard.press('Escape');
    await get(p,'#entry-form').evaluate(form=>{form.requestSubmit();form.requestSubmit();});
    assert(await p.locator('dialog[open][data-saving] .dialog-content[inert][aria-busy=true]').count()===1&&
      !await p.locator('dialog[open] :is(input,button,textarea,select):enabled').count(),'all attachment controls locked until confirmation');
    // Reduced motion closes the form immediately. Observe the confirmed
    // transition itself instead of depending on a particular frame duration.
    await action.evaluate(button=>{
      window.confirmedSave=false;
      const observer=new MutationObserver(()=>{
        if(button.dataset.savePhase==='saved'&&button.querySelector('.save-indicator path')){
          window.confirmedSave=true;
          observer.disconnect();
        }
      });
      observer.observe(button,{attributes:true,attributeFilter:['data-save-phase']});
    });
    resume();
    await p.waitForFunction(()=>window.confirmedSave);
  }finally{resume();await saving;await p.unroute('**/cloud-api/save',delay);}
  assert(requests===1,'repeat submits during upload send only one save');
  await click(p,'[data-action=expense-tab][data-tab=warranties]');
  await click(p,'main [data-search-toggle]');await get(p,'#warranty-search').fill('machine-invoice');
  await click(p,'.warranty-row');await click(p,'[data-receipt]');
  await p.waitForSelector('.file-viewer img');await close('.file-viewer');
  await click(p,'[data-log-claim]');await fill(p,'reference','CM-473');
  await choose('#claimStatus-trigger','In progress');await save();
  assert(await get(p,'#warranty-search').inputValue()==='machine-invoice','claim keeps original search');
  await p.reload();await ready(p);
  await click(p,'[data-status=claims]');await click(p,'main [data-search-toggle]');await get(p,'#warranty-search').fill('CM-473');
  assert(await p.locator('.warranty-results .entry-row').count()===1,'claim reference finds the purchase after refresh');
  await go('overview');await click(p,'[data-action=previous-month]');
  await click(p,'.pip[data-index="3"]');
  assert(await get(p,'.dial-copy strong').innerText()==='1','coverage is current even on an older Home month');
  await click(p,'[data-action=all-warranties]');
  assert(!await get(p,'#ins-period-trigger').isVisible(),'coverage report uses today across all purchases');
  await click(p,'[data-warranty-mail]');await text(p,'Coffee machine');await close('.warranty-mail');
  await click(p,'.warranty-report .warranty-row');await click(p,'[data-edit-expense]');
  assert(await get(p,'#entry-title').inputValue()==='Coffee machine'&&await get(p,'#entry-description').inputValue()==='Kitchen purchase','saved name and notes are independent');
  await click(p,'#wExpiry-trigger');await click(p,'.date-sheet [data-today]');
  await p.waitForSelector('.date-sheet',{state:'detached'});
  assert(await get(p,'#wMonths').inputValue()==='0','manual change uses custom expiry');
  await choose('#wLead-trigger',0);
  await click(p,'#entry-form [type=submit]');await p.waitForSelector('#entry-form',{state:'detached'});
  await p.waitForSelector('.warranty-report .w-soon');
  await selectReport(p,'spend');
  assert(await get(p,'#ins-period-trigger').isVisible(),'period restored on returning to spending');
  await close('.insights');
  assert(await p.evaluate(()=>{
    const items=window.CentletStore.get().transactions.filter(t=>t.warranty);
    return items.length===1&&items[0].warranty.claim.status==='In progress'&&items[0].attachments.length===1&&items[0].amount===89900;
  }),'single expense with claim and original attachment after editing from reports');
}
async function checkLinkedDebts(p,go,save,metrics){
  const openLoan=async()=>{
    await go('debts');
    await click(p,'[data-action=debt-direction][data-tab=owed]');
    await click(p,'.debt-row');
    await click(p,'[data-action=edit-plan]');
  };
  const lent='.expense-row[data-action=debt-detail]';
  await openLoan();
  assert(!await get(p,'#record-lending').isChecked()&&!await get(p,'label[for=track-warranty]').isVisible(),
    'an existing receivable never posts principal automatically');
  await click(p,'label[for=record-lending]');await save();
  await go('overview');await metrics('960.00','760.00');
  await go('expenses');await p.reload();await ready(p);
  assert(await p.locator(lent).count()===1&&await p.locator(lent+' .cash-out').count()===1,'linked principal once after reload');
  await click(p,lent);await click(p,'[data-action=edit-plan]');await fill(p,'original','210');await save();
  await click(p,'[data-action=record-back]');
  assert(await p.locator(lent).count()===1&&(await get(p,lent).innerText()).includes('210.00'),'editing a loan updates the original outflow');
  await click(p,'[data-action=filter-category]');await click(p,'.category-sheet [data-tab=personal]');
  assert(await p.locator(lent).count()===0&&await p.locator('.expense-row').count()===1,'personal source excludes linked debts');
  await openLoan();await click(p,'label[for=record-lending]');await save();
  await go('overview');await metrics('960.00','960.00');

  await go('debts');await click(p,'[data-action=debt-direction][data-tab=owe]');
  await click(p,'.dock-add');await fill(p,'name','Time store');await fill(p,'original','300');
  await click(p,'[data-plan=fixed]');await fill(p,'installment','150');
  await click(p,'#debt-date-trigger');await click(p,'[data-today]');
  await p.waitForSelector('.date-sheet',{state:'detached'});
  await click(p,'label[for=track-warranty]');await fill(p,'wItem','Watch');
  assert((await get(p,'#debt-start-date-trigger').getAttribute('aria-label')).startsWith('Purchase date')&&
    !await get(p,'label[for=record-lending]').isVisible(),'financed items start coverage on the purchase date');
  await get(p,'#receipt-files').setInputFiles({name:'watch.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64')});
  await save();await go('overview');await metrics('960.00','960.00');
  await go('debts');await p.locator('.debt-row').filter({hasText:'Time store'}).click();
  for(let i=0;i<2;i++){
    await click(p,'[data-record-payment]');await fill(p,'amount','150');await save();
  }
  await click(p,'.plan-warranty');await click(p,'[data-log-claim]');await fill(p,'reference','WATCH-001');await save();
  await go('overview');await metrics('960.00','660.00');
  await go('expenses');await p.reload();await ready(p);
  assert(await p.locator('.expense-row .coverage.active').count()===2,'two installments link to the warranty');
  await click(p,'[data-tab=category]');
  assert(await p.locator('.group-heading[data-flow=expense] [aria-label="1 warranty"]').count()===1,'a group counts each covered purchase once');
  await click(p,'[data-tab=warranties]');
  assert(await p.locator('.warranty-row').count()===1,'settled item stays in coverage once');
  await click(p,'.warranty-row');await text(p,'watch.png');
  assert((await get(p,'.warranty-claim').innerText()).includes('WATCH-001'),'claim and proof of purchase survive a refresh');
  await click(p,'[data-edit-expense]');assert(await get(p,'#w-item').inputValue()==='Watch','linked warranty reopens the debt editor');
  await p.keyboard.press('Escape');await p.waitForSelector('dialog[open]',{state:'detached'});
  await go('debts');await click(p,'[data-action=debt-tab][data-tab=settled]');
  await p.locator('.debt-row').filter({hasText:'Time store'}).click();
  await click(p,'[data-action=delete-plan]');await click(p,'[data-accept]');
  await p.waitForSelector('dialog[open]',{state:'detached'});
  await go('overview');await metrics('960.00','960.00');
}
async function checkPaymentFlows(browser){
  const ctx=await browser.newContext({viewport:{width:1366,height:850},hasTouch:true});
  const p=await open(ctx);
  const a={...profiles[0],email:'cash.'+run+'@example.test'};
  sensitive.push(a.email);
  let errors=0;
  p.on('console',m=>{if(['warning','error'].includes(m.type()))errors++});
  await signup(p,a);
  const go=async key=>{
    const dock=await p.locator('.dock').elementHandle();
    await click(p,'.nav-link[data-page='+key+']');
    assert(await dock.evaluate(el=>el===document.querySelector('.dock') &&
      document.querySelectorAll('main').length===1 && getComputedStyle(document.querySelector('main')).opacity==='1'),
      'one dock and one opaque page on tab changes');
    await dock.dispose();
  };
  const done=()=>p.waitForSelector('dialog[open]',{state:'detached'});
  const save=async()=>{await click(p,'dialog form [type=submit]');await done();await p.waitForSelector('#sync',{state:'hidden'});};
  const row=name=>p.locator('main').getByText(name,{exact:true}).first().click();
  const category=async name=>{
    await click(p,'[data-choose-category]');
    await p.locator('.category-sheet .choice-list').getByText(name,{exact:true}).click();
    await p.waitForSelector('.category-sheet',{state:'detached'});
  };
  const metrics=async (income,left)=>{
    const numbers=await p.locator('main .metric strong:visible').allTextContents();
    assert(numbers.join('|')===income+'|'+left,'Home income and remaining '+income+' / '+left);
  };
  await click(p,'.topbar [data-page=settings]');await click(p,'[aria-controls=settings-category-settings]');
  await click(p,'[data-action=add-category]');await fill(p,'name','Salary');await click(p,'.category-icons [value=briefcase]');await save();
  await go('expenses');await click(p,'.dock-add');await fill(p,'amount','900');
  await click(p,'#entry-form [type=submit]');
  assert(await get(p,'.form-error').innerText()==='Choose a category for this expense.','missing category keeps form open');
  await category('Transport');await click(p,'[data-type=income]');
  assert(await get(p,'[name=categoryId]').inputValue()==='','expense choice stays separate');
  await category('Salary');await click(p,'[data-type=expense]');
  assert(await get(p,'[name=categoryId]').inputValue()==='transport','expense draft kept');
  await click(p,'[data-type=income]');await save();
  await p.reload();await ready(p);await text(p,'Salary');
  assert(await p.locator('.ledger-panel .expense-row .cash-in').count()===1,'income stays in Transactions after save and reload');
  await go('overview');await metrics('900.00','900.00');
  await row('Salary');assert((await get(p,'[data-choose-category]').innerText()).includes('Salary'),'income category saved');
  await p.keyboard.press('Escape');await done();
  await go('debts');await click(p,'.dock-add');
  await fill(p,'name','Car financing');await fill(p,'original','1000');await click(p,'[data-plan=fixed]');
  await category('Transport');
  const today=await p.evaluate(()=>window.CentletStore.localDate());
  assert(await get(p,'[name=startDate]').inputValue()===today,'default start date');
  await fill(p,'installment','100');
  await click(p,'#debt-date-trigger');await click(p,'[data-today]');await save();
  await row('Car financing');await text(p,'Debt date');await click(p,'[data-record-payment]');
  await fill(p,'amount','120');await save();await p.reload();await ready(p);
  assert((await get(p,'.debt-row .entry-amount').innerText()).includes('880.00'),'loan reduced');
  assert((await get(p,'.day-total').innerText())==='Due · SAR 80.00',
    'daily debt amount uses the partially paid installment');
  assert(await get(p,'.debt-row .row-category').innerText()==='Transport'&&await p.locator('.debt-row .progress-early').count()===1,'assigned category and early progress after saving a payment');
  await go('expenses');await text(p,'Debt payment');
  assert(await p.locator('main .day-total').count()===2&&(await get(p,'.ledger-panel .unit').innerText()).includes('780.00'),
    'one mixed day shows separate incoming and outgoing subtotals and the correct remaining amount');
  await click(p,'[data-action=expense-tab][data-tab=expense]');
  assert(await p.locator('main [data-action=edit-payment]').count()===1,'one outgoing payment');
  await checkExpenseViews(p);
  await click(p,'[data-action=filter-category]');await click(p,'.category-sheet [data-id=debt-payments]');
  await row('Car financing');await fill(p,'amount','100');await save();
  assert((await get(p,'.day-total').innerText()).includes('100.00'),'edited repayment updates the day immediately');
  await go('overview');await metrics('900.00','800.00');
  await click(p,'.category-link[data-id=debt-payments]');
  assert(await get(p,'.category-focus .dial-copy strong').innerText()==='100.0%'&&
    (await get(p,'.category-focus .focus-amount').innerText()).includes('100.00'),'category uses the edited payment');
  assert(await p.locator('.focus-list [data-action=edit-payment]').count()===1,'one payment in category details');
  await checkPdfIcon(p,'[data-action=budget-summary]');
  await click(p,'[data-action=budget-summary]');await p.waitForSelector('.viewer-paper canvas');
  assert(await p.locator('.viewer-paper').count()===1&&
    (await get(p,'.reader-meta').innerText()).includes('Debt payments'),'category export only contains selected activity');
  await p.keyboard.press('Escape');await done();
  await click(p,'[data-action=category-back]');await metrics('900.00','800.00');
  await checkPdfIcon(p,'.chart-pdf');
  await click(p,'.chart-pdf');
  await p.waitForSelector('.viewer-paper canvas');
  assert(await p.locator('.reader-scroll').evaluate(el=>{
    const head=el.previousElementSibling,y=head.getBoundingClientRect().top;
    el.scrollTop=215;
    const fixed=el.scrollTop===215&&head.getBoundingClientRect().top===y;
    el.scrollTop=0;
    return fixed;
  }),'the report scrolls independently of Close and Share');
  assert(await p.locator('.reader-pages .viewer-paper').count()===4&&!await p.locator('.viewer-footer').count(),'four continuous monthly report pages');
  const paper=p.locator('.viewer-paper').first(),normal=(await paper.boundingBox()).width;
  await paper.dblclick({position:{x:30,y:50}});
  assert((await paper.boundingBox()).width>normal*2,'double click to read small print');
  await p.keyboard.press('0');
  await click(p,'.viewer-paper [data-sheet="2"]');
  await p.waitForSelector('.viewer-paper canvas[aria-label*="Income"]');
  await p.keyboard.press('ArrowRight');
  assert(await get(p,'.viewer-paper[data-page="3"]').evaluate(el=>Math.abs(el.getBoundingClientRect().top-
    document.querySelector('.reader-scroll').getBoundingClientRect().top-7)<2),'preview keyboard navigation');
  await p.keyboard.press('Escape');await done();
  // The debt, report and category sheets share the phone transition.
  await p.setViewportSize({width:393,height:852});
  await go('debts');await click(p,'.dock-add');await nextPicker('#debt-direction-trigger','.direction-picker');
  await click(p,'[data-value=owed]');await p.waitForSelector('.direction-picker',{state:'detached'});
  await fill(p,'name','Travel advance');await fill(p,'original','200');
  await nextPicker('#debt-start-date-trigger','.date-sheet');await click(p,'[data-today]');await save();
  await row('Travel advance');await click(p,'[data-record-payment]');await fill(p,'amount','60');await save();
  await go('overview');await p.reload();await ready(p);await metrics('960.00','860.00');
  assert(await get(p,'.dashboard').evaluate(el=>{
    const bounds=s=>el.querySelector(s).getBoundingClientRect();
    const metrics=bounds('.metrics');
    return metrics.top>=bounds('.pager').bottom&&metrics.bottom<=bounds('.legend').top&&metrics.bottom<=bounds('.month-insight').top;
  }),'phone places income and remaining between the donut and its breakdown');
  assert(await p.locator('main [data-action=edit-payment]').count()===2,'both directions, once each');
  await click(p,'.expand-report');
  await nextPicker('#ins-period-trigger','.period-sheet');
  await click(p,'.period-options [data-value=current]');await p.waitForSelector('.period-sheet',{state:'detached'});
  await p.keyboard.press('Escape');await done();
  await go('expenses');
  assert(await p.locator('main [data-action=edit-payment]').count()===2,'Transactions includes both payment directions');
  await click(p,'[data-action=expense-tab][data-tab=income]');
  assert(await p.locator('main [data-action=edit-payment] .cash-in').count()===1&&await p.locator('main .cash-out').count()===0,'Money in includes the repayment once');
  await click(p,'[data-tab=category]');
  await click(p,'.group-heading[data-flow=income][data-id=debt-payments]');
  assert((await get(p,'.focus-amount').innerText()).includes('60.00 received')&&await p.locator('.category-focus [data-budget-id]').count()===0,'incoming debt group shows receipts only');
  await click(p,'[data-action=category-back]');
  await click(p,'[data-tab=date]');
  await click(p,'[data-action=expense-tab][data-tab=expense]');
  assert(await p.locator('main [data-action=edit-payment]').count()===1,'Money out includes only the outgoing payment');
  await click(p,'.dock-add');await nextPicker('[data-choose-category]','.category-sheet');
  await p.keyboard.press('Escape');await p.waitForSelector('.category-sheet',{state:'detached'});
  await p.keyboard.press('Escape');await done();
  await row('Car financing');await click(p,'[data-delete-payment]');await click(p,'[data-accept]');await done();
  await go('overview');await metrics('960.00','960.00');
  assert(await p.locator('main [data-action=edit-payment]').count()===1,'deleted repayment removed');
  await go('debts');await click(p,'[data-action=debt-direction][data-tab=owe]');
  assert((await get(p,'.debt-row .entry-amount').innerText()).includes('1,000.00'),'removing from Expenses restores debt');
  await row('Car financing');await click(p,'[data-record-payment]');await fill(p,'amount','1000');await save();
  await click(p,'#toast button');await text(p,'Change undone');
  await p.reload();await ready(p);
  assert((await get(p,'.debt-row .entry-amount').innerText()).includes('1,000.00'),'undoing settlement restores open debt after reload');
  await go('overview');await metrics('960.00','960.00');
  await checkLinkedDebts(p,go,save,metrics);
  await checkLongLists(p,go,save);
  await checkWarranties(p,go,save);
  await p.evaluate(async()=>{
    const store=window.CentletStore,date=store.localDate();
    await window.CentletCloud.commit([],()=>store.update(s=>{
      s.debts.push({id:store.id(),name:'Vehicle plan',direction:'owe',original:10000,installment:1000,
        frequency:'monthly',payments:[],startDate:date,nextDue:date});
      for(let i=0;i<24;i++){
        s.subscriptions.push({id:store.id(),name:'Service '+i,frequency:'monthly',nextDue:store.addMonths(date,1),
          amount:1250,categoryId:'subscriptions',automatic:false,paused:false});
        s.debts.push({id:store.id(),name:'Loan '+i,direction:'owe',original:10000,installment:0,
          frequency:'monthly',payments:[],startDate:date});
      }
    }));
  });
  await p.reload();await ready(p);
  for(const page of ['subscriptions','debts']){
    await go(page);
    await checkRowScale(p,'main .entry-row');
    const query=page==='subscriptions'?'Service ':'Loan ';
    await checkListSearch(p,query);
    const phone=p.viewportSize();
    await p.setViewportSize({width:1024,height:768});
    if(page==='debts'){
      const mixed=p.locator('.day-toggle').filter({hasText:'Flexible · SAR 2,400.00'});
      assert(await mixed.count()===1 && (await mixed.innerText()).includes('Due · SAR '),
        'one date separates scheduled installments from flexible balances');
    }
    await checkListSearch(p,query);
    await click(p,'main [data-search-toggle]');
    await p.locator('.compact-search input').fill(query);
    const day=p.locator('.day-toggle');
    assert(await day.count()===1 && (await day.innerText()).includes(page==='subscriptions'?'300.00':'2,400.00'),
      'one subtotal for matching records on the same day in '+page);
    await day.press('Enter');
    assert(!await p.locator('.day-entries .entry-row').first().isVisible(),'collapse the day in '+page);
    await p.setViewportSize(phone);
    assert(!await day.isVisible() && await p.locator('.plan-date').first().isVisible(),'phone retains individual dates in '+page);
    await p.locator('.compact-search input').press('Escape');
    if(page==='subscriptions'){
      const viewport=p.viewportSize();
      await p.setViewportSize({width:320,height:700});
      assert(await p.locator('main .plan-row .entry-amount').first().evaluate(el=>{
        const amount=document.createRange(),frequency=el.parentElement.querySelector('.row-frequency');
        amount.selectNodeContents(el.firstChild);
        return amount.getClientRects().length===1&&frequency.scrollWidth<=frequency.clientWidth;
      }),'narrow phone shows the whole subscription price on one line and frequency below');
      await p.setViewportSize(viewport);
    }
    await checkPageScroll(p);
    const last=get(p,'main .entry-row');
    const before=(await last.boundingBox()).y;
    await last.click();await click(p,'[data-action=record-back]');
    assert(Math.abs((await last.boundingBox()).y-before)<3,'restore last row in '+page);
  }
  assert(errors===0,'no console errors/warnings');
  await ctx.close();
  async function nextPicker(selector,panel){
    await click(p,selector);
    const anim=await get(p,panel).evaluate(el=>el.getAnimations().find(a=>a.id==='present')?.effect.getKeyframes()[0].transform);
    assert(anim?.includes('translateY(101%)'),'slides up '+panel);
    await get(p,panel).evaluate(el=>Promise.all(el.getAnimations().map(a=>a.finished)));
    assert(await get(p,panel).evaluate(el=>el.scrollWidth<=el.clientWidth+1 && Math.abs(innerHeight-el.getBoundingClientRect().bottom)<2),'mobile picker fit '+panel);
  }
}
async function checkAttachmentReader(p,description){
  await click(p,'.chart-pdf');
  await p.waitForSelector('.viewer-paper canvas');
  await checkGlass(p,'.reader-head > button');
  const buffer=await downloadPreview(p);
  await click(p,'.file-viewer [data-close]');
  await p.waitForSelector('.file-viewer',{state:'detached'});
  let previews=0,originals=0;
  const count=r=>{
    if(r.url().endsWith('/file-previews'))previews++;
    if(r.url().endsWith('/file'))originals++;
  };
  p.on('request',count);
  await click(p,'[data-action=edit-entry]');
  await p.waitForSelector('.receipt-open .thumb img');
  assert(previews===1&&!originals,'one small preview batch without fetching any originals');
  assert(await get(p,'[name=description]').inputValue()===description&&!await p.locator('gift').count(),'literal punctuation and angle brackets survive save, reload and edit');
  await checkGlass(p,'.dialog-head [data-close]');
  await get(p,'#receipt-files').setInputFiles({name:'Receipt & notes.pdf',mimeType:'application/pdf',buffer});
  await click(p,'.receipt-open[data-view="1"]');
  await p.waitForSelector('.reader-pages canvas');
  assert(await p.locator('.reader-pages .viewer-paper').count()===4&&
    !await p.locator('.viewer-footer,#include-entries,.viewer-paper button').count(),'uploaded PDF scrolls without report options or a footer');
  assert(buffer.equals(await downloadPreview(p)),'attachment download matches the original PDF');
  await click(p,'#reader-title button');
  await click(p,'#reader-files button:first-child');
  await p.waitForSelector('.reader-pages img');
  assert(await p.locator('.file-viewer img').evaluate(el=>el.complete&&el.naturalWidth>0),'preview media');
  assert(!await p.locator('.file-viewer [data-download].pdf-button').count(),'image download keeps the download arrow');
  const paper=get(p,'.viewer-paper'),width=(await paper.boundingBox()).width;
  await click(p,'[data-tool=share]');
  assert(!await p.locator('#reader-share [data-tool],.reader-tools').count(),'no zoom buttons in the attachment menu');
  await p.keyboard.press('Escape');
  await p.keyboard.press('+');
  assert((await paper.boundingBox()).width>width,'attachment zoom');
  await p.keyboard.press('0');
  assert(Math.abs((await paper.boundingBox()).width-width)<1,'attachment fit');
  await click(p,'[data-tool=share]');
  await p.keyboard.press('Escape');
  assert(await get(p,'#reader-share').isHidden()&&await get(p,'.file-viewer').isVisible(),'Escape closes the menu first');
  await p.keyboard.press('Escape');await p.waitForSelector('.file-viewer',{state:'detached'});
  await click(p,'.receipt-open[data-view="0"]');
  await p.waitForSelector('.reader-pages img');
  assert(previews===1&&originals===1,'opening the same original twice reuses the dialog download');
  p.off('request',count);
  await click(p,'.file-viewer [data-close]');
  await p.waitForSelector('.file-viewer',{state:'detached'});
  assert(await get(p,'[name=description]').inputValue()===description&&await p.locator('.receipt-open').count()===2,
    'preview preserves the editor and unsaved attachment');
  await p.keyboard.press('Escape');await p.waitForSelector('dialog[open]',{state:'detached'});
}
async function main(browser){
  await checkCompactWelcome(browser);
  await checkPaymentFlows(browser);
  console.log('Debt balances, cash flow, categories and mobile pickers passed.');
  const tabs=await Promise.all(profiles.map((a,i)=>provision(browser,a,i)));
  console.log('Three browser profiles registered, posted receipts, refreshed and signed in privately.');
  const [first,second,third]=tabs;
  const [a,b,c]=profiles;
  const shadow=await open(first.context());
  await shadow.goto(site);await ready(shadow);
  await checkAttachmentReader(shadow,a.desc);
  await logout(shadow);await login(shadow,a);await own(shadow,a);
  console.log('Private in-app preview and zoom passed.');
  await closed(first);await click(first,'a');await ready(first);await own(first,a);
  // Delay a normal acknowledgement after the database commit.
  let waitForAck,release;
  const ack=new Promise(resolve=>{waitForAck=resolve;setTimeout(()=>resolve(0),15000).unref();}),hold=new Promise(resolve=>release=resolve);
  await first.route('**/cloud-api/save',async route=>{
    const r=await route.fetch();waitForAck(r.status());await hold;
    await route.fulfill({response:r}).catch(()=>{});
  },{times:1});
  await startEntry(first,a,'Delayed reply',false);
  assert(await ack===200,'acknowledgement');
  await logout(shadow);await closed(first);await login(shadow,b);await own(shadow,b);
  release();await pause(600);await closed(first);
  assert(!(await shadow.locator('body').innerText()).includes('Delayed reply'),'late response displayed');
  await logout(shadow);await login(shadow,a);await text(shadow,'Delayed reply');await own(shadow,a);
  console.log('Delayed successful response during account switch stayed with its owner.');
  // A failed request before delivery does not mutate the saved account.
  await third.route('**/cloud-api/save',route=>route.abort('internetdisconnected'),{times:1});
  await startEntry(third,c,'Offline entry',false);await third.waitForSelector('#entry-form .form-error:not(:empty)');
  assert(await get(third,'[name=description]').inputValue()==='Offline entry'&&await get(third,'#entry-form [type=submit]').isEnabled(),'disconnected draft can be retried');
  await third.reload();await ready(third);await own(third,c);
  assert(!(await third.locator('body').innerText()).includes('Offline entry'),'offline pending entry');
  console.log('Disconnected save was visibly rejected. Refresh returned the committed version.');
  // Two windows with the same prior revision edit at the same time.
  const sibling=await open(second.context());
  await sibling.goto(site);await ready(sibling);
  const results=await Promise.all([second,sibling].map(async(p,i)=>{
    const result=p.waitForResponse(r=>r.url()===site+'cloud-api/save');
    await startEntry(p,b,'Edit '+i,false);return (await result).status();
  }));
  assert(results.includes(409)&&results.includes(200),'conflicting saves');
  const winner=results.indexOf(200);
  for(const p of [second,sibling]){
    await p.reload();await ready(p);await text(p,'Edit '+winner);await own(p,b);
    assert(!(await p.locator('body').innerText()).includes('Edit '+(1-winner)),'revision mismatch');
  }
  await sibling.close();
  console.log('Two-window edit conflict preserved the confirmed result.');
  let waitForState,continueState;
  const gotState=new Promise((resolve,reject)=>{waitForState=resolve;setTimeout(()=>reject(Error()),15000).unref();}),pending=new Promise(resolve=>continueState=resolve);
  const delayed=await open(third.context());
  await delayed.route('**/cloud-api/state',async route=>{
    const r=await route.fetch();waitForState();await pending;
    await route.fulfill({response:r}).catch(()=>{});
  },{times:1});
  await delayed.goto(site,{waitUntil:'domcontentloaded'});await gotState;
  await logout(third);await closed(delayed);await login(third,a);
  continueState();await pause(400);await closed(delayed);await own(third,a);await text(third,'Delayed reply');
  console.log('Late initial account response retired without showing an old or new account.');

  await Promise.all((await browser.contexts()).flatMap(ctx=>ctx.pages()).filter(page=>page.url()===site).map(p=>logout(p)));
  assert(!logged&&!external&&issues.length===0,'privacy or browser exception');
  console.log('Checks',checked,'responses',responses,'external',external,'sensitive console matches',logged,'page errors',issues.length);
}
(async()=>{
  // Include the real scrollbar gutters found on desktop and narrow windows.
  const browser=await chromium.launch({channel:'msedge',headless:true,ignoreDefaultArgs:['--hide-scrollbars']});
  try{await main(browser);}
  catch(e){
    console.log('Failed',e.safe||e.name,'at',e.stack.split('\n').filter(l=>l.includes('.cjs:')).map(l=>l.match(/\.cjs:(\d+):/)?.[1]).slice(-5),'issues',issues.slice(0,5));
    process.exitCode=1;
  }finally{await browser.close();}
})();
