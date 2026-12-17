(() => {
  'use strict';
  const store = window.CentletStore;
  const root = document.getElementById('app');
  const dialogRoot = document.getElementById('dialog-root');
  const toastNode = document.getElementById('toast');
  const today = store.localDate;
  let page = 'overview';
  let month = today().slice(0, 7);
  const reports = window.CentletReports;
  let chart = 0;
  let budgetView = false; // Deliberately excluded from the saved view on refresh.
  const showingBudget=()=>chart===0 && state().budgetEnabled && budgetView;
  let sliceId = null;
  let categoryView = null;
  let fullActivity = false;
  let fullUpcoming = false;
  let subscriptionTab = 'active', paymentFilter = 'all';
  let activityQuery = '';
  let activityType = 'all';
  let activityCategory = '', planCategory = '', debtCategory = '', categoryQuery = '';
  let debtTab = 'open', debtDirection = 'owe', expenseTab = 'all';
  let transactionSource='all';
  const sources=[['all','All sources'],['personal','Personal'],['subscriptions','Subscriptions']];
  let expensesGrouped = false;
  const closedDays=new Set();
  let recordView = null;
  let planQuery = '', debtQuery = '';
  const openSettings = new Set();
  let backupTab = null;
  const catalog = window.CentletCurrencies;
  const currencies = catalog.codes;
  let toastTimer;
  const motion = window.CentletMotion;
  const appLock = window.CentletLock;

  const {icon,esc,glassButton,settingsAction} = window.CentletCloud;
  const state = () => store.get();
  const transaction = id => state().transactions.find(t=>t.id===id);
  const repayments = debt => debt.payments;
  function changeMonth(key,focus) {
    const direction=key>month?1:-1;
    closedDays.clear();
    if(categoryView)categoryView.restore=null;
    month=key;
    sliceId=null;
    render(focus,direction);
  }
  function category(id) {
    if(id===store.paymentCategory.id)return store.paymentCategory;
    if(id===store.lendingCategory.id)return store.lendingCategory;
    const cat=state().categories.find(item=>item.id===id)||{name:'Other',icon:'more'};
    return {...cat,...store.categoryStyle(cat)};
  }
  const unit = () => catalog.money(state().currency);
  const number = units => unit().format(units);
  const money = cents => `${esc(state().currency)} ${number(cents)}`;
  const dayFormat=new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',year:'numeric'});
  const formatDate = date => date ? dayFormat.format(store.parseDate(date)) : 'Not scheduled';
  const amountInput = units => unit().input(units);
  const unitsFrom = value => unit().parse(value);
  const amountError = () => 'Enter a positive '+state().currency+' amount '+(unit().places?'with up to '+unit().places+' decimal places.':'in whole units.');
  const remaining = reports.remaining;
  const cycles = [['weekly','Weekly'], ['monthly','Monthly'], ['quarterly','Quarterly'], ['yearly','Yearly'], ['once','One-time'], ['lifetime','Lifetime']];
  const frequencyLabel = freq => cycles.find(([k])=>k===freq)?.[1] || '';
  const receipts = window.CentletReceipts;
  const ledgerViews=window.createLedgerViews({icon,esc,store,number,money,category,formatDate,shortDate,frequencyLabel,receipts,remaining});
  const pickers = window.createPickers({store,icon,esc,formatDate});
  const budgets=window.CentletBudgets.create({state,icon,esc,number,money,unit,pickers,render:renderKeepingLegend,notify,amountError,ask,categoryLink,categoryName,commitRecord});
  const monthly=window.createMonthly({state,icon,esc,number,money,band,openDialog,openCategory});
  const warranties=window.createWarranties({state,icon,esc,category,formatDate,number,money,band,ledgerViews,receipts,openDialog,entryForm,debtForm,commitRecord,finish,errorAt,ask});
  const reminders = window.createReminders({store,esc,icon,notify,render,openDialog,upcomingItems,upcomingRow,topbarPopover,warranties,
    openItem:(action,id)=> action==='warranty-detail'?warranties.detail(id):action==='subscription-detail'?subscriptionDetail(id):debtDetail(id)});
  const categoryFilter = id => {
    const source=page==='expenses'&&transactionSource!=='all'?sources.find(([key])=>key===transactionSource)[1]:'';
    const label=(id ? 'Filter by category, '+category(id).name : 'Filter by category')+(source?', '+source:'');
    return glassButton('filter',label,{className:'tool-button filter-field'+(id||source?' is-filtered':''),
      'data-action':'filter-category','aria-haspopup':'dialog'});
  };
  const nav = [ ['overview', 'Home', 'home'], ['expenses', 'Transactions', 'wallet'], ['subscriptions', 'Subscriptions', 'calendar'], ['debts', 'Debts', 'layers'] ];

  // Use this history entry only. Neither the URL nor shared storage needs
  // account identifiers, search text, form values or actions to resume a view.
  function rememberView() {
    const view = {page, month, theme:state().theme};
    if (page === 'overview') view.chart = chart;
    if (page === 'expenses') Object.assign(view, {expenseTab, expensesGrouped,transactionSource});
    if (page === 'subscriptions') Object.assign(view, {subscriptionTab, paymentFilter});
    if (page === 'debts') Object.assign(view, {debtDirection, debtTab});
    if (page === 'settings') Object.assign(view, {sections: [...openSettings], backupTab});
    try { history.replaceState({centlet:view}, ''); }
    catch { /* Navigation still works if history updates are restricted. */ }
  }
  function resumeView() {
    if (performance.getEntriesByType('navigation')[0]?.type !== 'reload') return;
    const view = history.state?.centlet;
    if (!view || !(view.page === 'settings' || nav.some(([id]) => id === view.page))) return;
    page = view.page;
    if (typeof view.month === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(view.month)) month = view.month;
    if (Number.isInteger(view.chart) && chartTypes[view.chart]) chart = view.chart;
    if (['expense','income','warranties'].includes(view.expenseTab)) expenseTab = view.expenseTab;
    if (['personal','subscriptions'].includes(view.transactionSource))transactionSource=view.transactionSource;
    expensesGrouped = page === 'expenses' && view.expensesGrouped === true;
    if (['paused','completed'].includes(view.subscriptionTab)) subscriptionTab = view.subscriptionTab;
    if (['due','paid'].includes(view.paymentFilter)) paymentFilter = view.paymentFilter;
    if (view.debtDirection === 'owed') debtDirection = 'owed';
    if (view.debtTab === 'settled') debtTab = 'settled';
    if (page === 'settings' && Array.isArray(view.sections)) {
      for (const id of ['cloud-account','preferences','reminders','category-settings','backups','transfers','logs']) {
        if (view.sections.includes(id)) openSettings.add(id);
      }
      if (openSettings.has('backups') && ['saved','automatic'].includes(view.backupTab)) backupTab = view.backupTab;
    }
  }

  // Each inverse touches only the affected records. Both the local snapshot
  // check and the server revision check must still pass before it is applied.
  function restoreRecord(records,id,previous) {
    const index=records.findIndex(item=>item.id===id);
    if(index<0)throw new Error('This record is no longer available.');
    if(previous)records[index]=previous;
    else records.splice(index,1);
  }
  function notify(message,undo,afterUndo) {
    toastNode.textContent = message;
    if(undo){
      const button=document.createElement('button');
      button.textContent='Undo';
      const ledger=state();
      button.onclick=async()=>{
        if(ledger!==state()){notify('Records changed. Undo is no longer available.');return;}
        button.disabled=true;
        try{
          await receipts.commit([],()=>store.update(undo));
          afterUndo?.();
          renderInPlace();
          reminders.schedule();
          notify('Change undone');
        }catch{notify('Could not confirm undo. Check your sync status.');}
      };
      toastNode.append(button);
    }
    toastNode.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {toastNode.classList.remove('show');toastNode.querySelector('button')?.remove();}, undo?10000:3000);
  }
  async function saveChange(change) {
    try{await receipts.commit([],()=>store.update(change));return true;}
    catch{notify('Change not confirmed. Please check your connection.');return false;}
  }
  function applyTheme() {
    window.CentletCloud.setAppearance(state().theme);
  }
  function changeAppearance(focus) {
    rememberView();
    const update=()=>{
      applyTheme();
      const dark=document.documentElement.dataset.theme==='dark';
      const button=root.querySelector('[data-action=theme]');
      if(!button) return;
      button.innerHTML=icon(dark?'sun':'moon');
      button.setAttribute('aria-label','Switch to '+(dark?'light':'dark')+' mode');
      const sel=root.querySelector('#setting-theme');
      if(sel){sel.value=state().theme;sel.refreshChoice?.();}
      if(focus) button.focus({preventScroll:true});
    };
    if(matchMedia('(prefers-reduced-motion: reduce)').matches) return update();
    if(document.startViewTransition && !document.querySelector('dialog[open]')) {
      document.startViewTransition(update);
    } else {
      document.documentElement.classList.add('changing-theme');
      update();
      setTimeout(()=>document.documentElement.classList.remove('changing-theme'),400);
    }
  }
  function shell(content) {
    const links = nav.map(([id, label, glyph]) =>
      `<button class="nav-link ${page === id ? 'active' : ''}" data-page="${id}" ${page === id ? 'aria-current="page"' : ''}>${icon(glyph)}<span>${label}</span></button>`
    ).join('');
    const dark = document.documentElement.dataset.theme === 'dark';
    const add = page === 'subscriptions' ? 'subscription' : page === 'debts' ? 'debt' : page === 'expenses' ? 'entry' : 'new';
    return `<div class="app-shell">
      <header class="topbar">
        <button class="brand" data-page="overview" aria-label="Centlet Home">${window.CentletCloud.logo}</button>
        ${recordView?'':page==='expenses'&&expenseTab==='warranties'?'<div class="current-label">Current coverage</div>':
          page === 'overview' && chart === 2 ? '<div class="current-label">Current balances</div>' : ['overview','expenses'].includes(page) ? monthPicker() : ''}
        <div class="utilities">
          <button class="icon-button lock-now" data-action="account-menu" title="App lock and sign out" aria-label="App lock and sign out" aria-haspopup="menu" aria-expanded="false">${icon('lock')}</button>
          ${reminders.bell()}
          <button class="icon-button" data-action="theme" aria-label="Switch to ${dark ? 'light' : 'dark'} mode">${icon(dark ? 'sun' : 'moon')}</button>
          <button class="icon-button ${page === 'settings' ? 'chosen' : ''}" data-page="settings" aria-label="Settings">${icon('settings')}</button>
        </div>
      </header>
      <main>${page==='overview'&&!categoryView&&!recordView?reminders.prompt():''}${content}</main>
      <div class="dock">
        <nav class="bottom-nav" aria-label="Main navigation"><span class="nav-lens" aria-hidden="true"></span>${links}</nav>
        <div class="quick-menu" id="add-menu" role="group" aria-label="Add new" hidden>
          <button data-action="add-entry"><span class="entry-icon" style="--tint:#347aff">${icon('wallet')}</span>Add expense</button>
          <button data-action="add-subscription"><span class="entry-icon" style="--tint:#0cb99c">${icon('calendar')}</span>Add subscription</button>
          <button data-action="add-debt"><span class="entry-icon" style="--tint:#9973fa">${icon('layers')}</span>Add debt</button>
        </div>
        <button class="dock-add" ${recordView||categoryView?'hidden':''} data-action="add-${add}" aria-label="Add ${add}">${icon('plus')}<span>Add ${add}</span></button>
      </div>
    </div>`;
  }
  function pageHead(title, subtitle = '') {
    return `<header class="page-head"><h1 class="page-title">${title}</h1>${subtitle ? `<p class="page-subtitle">${subtitle}</p>` : ''}</header>`;
  }
  function monthPicker() {
    const date = store.parseDate(month + '-01');
    return `<div class="month-picker">
      <button class="icon-button" data-action="previous-month" aria-label="Previous month">${icon('left')}</button>
      <button class="month-title" data-action="browse-months" aria-haspopup="dialog" title="Browse months">
        <span>${date.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}</span>
      </button>
      <button class="icon-button" data-action="next-month" aria-label="Next month">${icon('right')}</button>
    </div>`;
  }
  let activityCache;
  function allActivity() {
    const data=state();
    if(activityCache?.data===data && activityCache.key===month) return activityCache.rows;
    const rows=Array.from(reports.cashEntries(data,month+'-01',month+'-31'),
      item=>({...item,activityType:item.activityType||item.type}));
    reports.recentFirst(rows);
    activityCache={data,key:month,rows};
    return rows;
  }
  const briefDate=new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric'});
  function shortDate(date) {
    const now=today();
    if(date===now)return 'Today';
    if(date===store.addDays(now,-1))return 'Yesterday';
    if(date===store.addDays(now,1))return 'Tomorrow';
    return briefDate.format(store.parseDate(date));
  }
  function activityRow(item, compact = false,ledger=false) {
    const isDebt = item.activityType === 'debt';
    const incoming = item.type === 'income';
    const cat = isDebt ? { name: incoming ? 'Repaid me' : 'Debt payment', icon: 'layers',color:store.paymentCategory.color } :
      incoming && !item.categoryId ? { name:'Income', icon:'income' } : category(item.categoryId);
    const sample = item.sampleBatch && !item.description?.endsWith('· Sample');
    const title=store.entryTitle(item,cat.name);
    const suffix = sample ? ' · Sample' : item.automatic ? (item.confirmed?' · Confirmed':' · Automatic') : item.subscriptionId && cat.id!=='subscriptions' ? ' · Subscription' : '';
    const color = cat.color || (incoming ? '#119b58' : store.paymentCategory.color);
    const action = item.activityType==='lending'?`data-action="debt-detail" data-id="${esc(item.debtId)}"`:
      isDebt ? `data-action="edit-payment" data-id="${esc(item.debtId)}" data-payment-id="${esc(item.id)}"` : `data-action="edit-entry" data-id="${esc(item.id)}"`;
    const flow=`<span class="flow-label">${incoming?'Incoming':'Outgoing'} </span>${icon(incoming?'incoming':'outgoing','flow-arrow')}${number(item.amount)}`;
    if(ledger)return `<button type="button" class="entry-row expense-row" ${action}>
      <span class="row-label"><span class="entry-icon" style="--tint:${color}">${icon(cat.icon)}</span>
        <span class="entry-title">${esc(title)}${item.attachments?.length?icon('paperclip'):''}</span></span>
      <span class="entry-meta row-category">${esc(cat.name)}${suffix}</span>
      ${ledgerViews.coverage(item.warranty?item:item.purchase)}
      <span class="entry-amount ${incoming?'cash-in':'cash-out'}">${flow}
        <span class="entry-meta">${shortDate(item.date)}</span></span></button>`;
    return `<button class="entry-row ${compact ? 'compact-row' : ''}" ${action}>
      <span class="entry-icon" style="--tint:${color}">${icon(cat.icon)}</span>
      <span class="entry-copy"><span class="entry-title">${esc(title)}${sample && compact?'<small class="sample-label">Sample</small>':''}${item.warranty||item.purchase?icon('shield'):''}${item.attachments?.length ? icon('paperclip') : ''}</span>
      ${compact ? `<time class="entry-meta" datetime="${esc(item.date)}">${shortDate(item.date)}</time>` : `<span class="entry-meta${title===cat.name&&!suffix?' repeated-category':''}">${esc(cat.name)}${suffix}</span>`}</span>
      <span class="entry-amount ${incoming?'cash-in':'cash-out'}">${flow}
        ${compact ? '' : `<span class="entry-meta">${shortDate(item.date)}</span>`}</span></button>`;
  }
  function upcomingItems() {
    const subs = state().subscriptions.filter(sub => !sub.paused && sub.nextDue).map(sub => ({
      id: sub.id, name: sub.name, date: sub.nextDue, amount: sub.amount, type: 'Subscription', frequency: sub.frequency
    }));
    const debts = state().debts.filter(debt => debt.nextDue && debt.installment && remaining(debt) > 0).map(debt => ({
      id: debt.id, name: debt.name, date: debt.nextDue, amount: store.dueAmount(debt),
      type: debt.direction === 'owe' ? 'Installment' : 'Debt expected', frequency: debt.frequency
    }));
    return [...subs, ...debts].sort((a, b) => a.date.localeCompare(b.date));
  }
  function upcomingRow(item) {
    const date = store.parseDate(item.date);
    const year = item.date.slice(0,4) !== today().slice(0,4) ? ' · ' + date.getFullYear() : '';
    const type = item.type || 'Scheduled';
    const meta = fullUpcoming && !item.scheduled ? formatDate(item.date) + ' · ' + frequencyLabel(item.frequency) : type + year;
    return `<button class="entry-row" data-action="${item.scheduled || type === 'Subscription' ? 'subscription-detail' : 'debt-detail'}" data-id="${esc(item.id)}">
      <time class="date-tile" datetime="${esc(item.date)}"><b>${date.getDate()}</b>${date.toLocaleDateString('en-US', { month: 'short' })}</time>
      <span class="entry-copy"><span class="entry-title">${esc(item.name)}</span>
      <span class="entry-meta">${esc(meta)}${item.date < today() ? ' · Overdue' : ''}</span></span>
      <span class="entry-amount">${number(item.amount)}</span></button>`;
  }

  const chartTypes = [
    ['expenses', 'Expenses', 'Total spent', 'Spending by category', 'No expenses this month.'],
    ['subscriptions', 'Subscriptions', 'Subscriptions', 'Renewals by service', 'No renewals this month.'],
    ['debts', 'Debts', 'Open debts', 'Outstanding balances', 'No open debts.'],
    ['warranties', 'Warranties', 'Warranties']
  ];
  const homeReport=()=>chart===3?warranties.report():reports[chartTypes[chart][0]](state(),month);
  // Sweep counterclockwise from the open side of the Centlet C.
  function point(angle, radius) {
    const radians = angle * Math.PI / 180;
    return [150 + Math.cos(radians) * radius, 150 - Math.sin(radians) * radius].join(' ');
  }
  function band(from, to) {
    const outer = 127, inner = 97;
    const radius = Math.min(8, (to - from) * .78);
    const corner = radius * 180 / Math.PI;
    const start = from + corner / outer, end = to - corner / outer;
    const a = from + corner / inner, b = to - corner / inner;
    return `M${point(start,outer)} A127 127 0 ${+(end-start > 180)} 0 ${point(end,outer)}
      Q${point(to,outer)} ${point(to,outer-radius)} L${point(to,inner+radius)}
      Q${point(to,inner)} ${point(b,inner)} A97 97 0 ${+(b-a > 180)} 1 ${point(a,inner)}
      Q${point(from,inner)} ${point(from,inner+radius)} L${point(from,outer-radius)}
      Q${point(from,outer)} ${point(start,outer)} Z`;
  }
  const ticks = Array.from({ length: 61 }, (_, i) => {
    const angle = 30 + i * 5;
    return `<path d="M${point(angle,137)} L${point(angle,i%3 ? 143 : 146)}"/>`;
  }).join('');
  function dial(report, selection, allowances) {
    const [, name, label] = chartTypes[chart];
    const title=allowances?'Budget':name;
    let angle = 30;
    const pieces = allowances?'':report.slices.map((slice, i) => {
      const span = 300 * slice.amount / report.total;
      const gap = Math.min(1.6, span * .15);
      const path = band(angle + gap/2, angle + span - gap/2);
      angle += span;
      const selected = slice === selection;
      const value = chart === 3 ? slice.amount+' tracked' : chart === 2 ? slice.amount + ' open' : money(slice.amount);
      return `<g role="button" tabindex="0" data-action="slice" data-index="${i}" aria-pressed="${selected}"
        aria-label="${esc(slice.name)}, ${value}" class="slice ${selection && !selected ? 'faded' : ''}">
        <path data-segment="${esc(slice.id)}" d="${path}" color="${slice.color}" fill="currentColor"/><path class="polish" d="${path}" fill="url(#polish)" pointer-events="none"/>
      </g>`;
    }).join('');
    const value = selection?.amount ?? report.total;
    const caption=chart===3&&selection?({soon:'Expiring soon',active:'Active',expired:'Expired',future:'Starts later'})[selection.id]:selection?.name||label;
    const display = chart >= 2 ? String(value) : number(value);
    return `<div class="chart-area" role="group" aria-label="${title} chart, ${chart + 1} of ${chartTypes.length}" aria-roledescription="carousel">
      ${!chart&&state().budgetEnabled?`<label class="budget-toggle"><span class="switch"><input type="checkbox" id="budget-view" role="switch" autocomplete="off" ${allowances?'checked':''}><span></span></span>Budget</label>`:''}
      <div class="chart-tools">
        ${!chart?glassButton('pdf','View monthly PDF',{className:'pdf-button chart-pdf','data-action':'monthly-pdf'}):''}
        ${glassButton('expand','Open '+title+' report',{className:'expand-report','data-action':'expand-report',title:'Open reports'})}
      </div>
      <div class="dial">
        ${allowances?budgets.ring(report.total,allowances.get('')):`<svg class="ring" viewBox="0 0 300 300" role="group" aria-label="${title} breakdown">
          <defs><radialGradient id="polish" gradientUnits="userSpaceOnUse" cx="150" cy="150" r="127">
            <stop offset="76%" stop-color="#08125d" stop-opacity=".07"/>
            <stop offset="85%" stop-color="#fff" stop-opacity="0"/>
            <stop offset="96%" stop-color="#fff" stop-opacity=".16"/>
            <stop offset="100%" stop-color="#fff" stop-opacity=".04"/>
          </radialGradient></defs>
          <g class="ticks">${ticks}</g>
          ${pieces || `<path d="${band(30,330)}" fill="var(--track)"/>`}
        </svg>
        <div class="dial-copy" aria-live="polite">
          <span title="${esc(selection?.name || label)}">${esc(caption)}</span>
          <strong data-figure="summary" style="--digits:${Math.max(8,display.length)}">${display}</strong>
          <small>${chart === 3 ? 'Tracked' : chart === 2 ? (value === 1 ? 'account' : 'accounts') : esc(state().currency)}</small>
        </div>`}
      </div>
      <div class="pager">
        <button data-action="chart-prev" aria-label="Previous chart">${icon('left')}</button>
        ${chartTypes.map(([, name], i) => `<button class="pip" data-action="chart" data-index="${i}" aria-label="${name} chart" aria-pressed="${chart === i}" title="${name}"></button>`).join('')}
        <button data-action="chart-next" aria-label="Next chart">${icon('right')}</button>
      </div>
    </div>`;
  }

  function summary(report) {
    if(chart===3)return warranties.summary(report);
    if (chart === 2 || (!chart && !state().incomeEnabled)) return '';
    const pairs = chart === 0 ? [['income','Income',report.income], ['wallet','Remaining',report.income-report.total]] :
      [['income','Recorded',report.recorded], ['calendar','Scheduled',report.scheduled]];
    return `<div class="metrics">${pairs.map(([glyph,label,value]) => `<div class="metric">
      <span>${icon(glyph)}${label}</span><strong style="--digits:${number(value).length}">${number(value)}</strong></div>`).join('')}</div>`;
  }
  function categoryName(row) {
    return `<span class="entry-icon">${icon(row.icon)}</span><span class="label" title="${esc(row.name)}">${esc(row.name)}</span>`;
  }
  function legend(report, selection) {
    if(chart===3)return warranties.legend(report,selection);
    const rows = report.slices.map((slice, i) =>
      `${!chart?'<div class="spending-line">':''}<button class="legend-row" style="--tint:${slice.color}" data-action="slice" data-index="${i}" aria-pressed="${slice === selection}">
        ${categoryName(slice)}
        <span class="share">${chart === 2 ? slice.amount + ' open' : (slice.amount / report.total * 100).toFixed(1) + '%'}</span>
        <b>${number(slice.balance ?? slice.amount)}</b>
      </button>${!chart?categoryLink(slice)+'</div>':''}`).join('');
    const showShare=!chart&&state().budgetEnabled;
    return `<div class="legend ${showShare?'budget-legend':''} ${!chart?'spending-legend':''}">
      <div class="panel-header"><h2>${report.byFrequency ? 'By renewal frequency' : chartTypes[chart][3]}</h2><span class="unit">${esc(state().currency)}</span></div>
      ${chart === 2 ? `<span class="mobile-unit">Balances in ${esc(state().currency)}</span>` : ''}
      ${showShare?'<div class="budget-head"><span>Category</span><span>Share</span><span>Spent</span></div><div class="budget-scroll">':''}
      ${rows || `<p class="empty">${chartTypes[chart][4]}</p>`}
      ${showShare?'</div>':''}
    </div>`;
  }
  function categoryLink(group){
    return `<button type="button" class="category-link" data-action="category-detail" data-id="${esc(group.id)}" aria-label="View ${esc(group.name)} details" title="View ${esc(group.name)} details">${icon('right')}</button>`;
  }
  const link = (text, action) => `<button class="text-link" data-action="${action}">${text}${icon('right')}</button>`;
  function detailRow(item) {
    if(chart===3)return warranties.row(item);
    if (item.scheduled) return upcomingRow(item);
    if (item.activityType) return activityRow(item, chart === 0);
    const cat=ledgerViews.debtCategory(item);
    return `<button class="entry-row" data-action="debt-detail" data-id="${esc(item.id)}">
      <span class="entry-icon" style="--tint:${cat.color}">${icon(cat.icon)}</span>
      <span class="entry-copy"><span class="entry-title">${esc(item.name)}</span>
        <span class="entry-meta">${item.direction === 'owe' ? 'I owe' : 'Owed to me'}${item.nextDue ? ' · ' + formatDate(item.nextDue) : ''}</span></span>
      <span class="entry-amount">${number(item.amount)}</span></button>`;
  }
  function activityRows(onHome,expanded) {
    let rows = allActivity();
    if (!onHome) {
      if(expenseTab!=='all')rows=rows.filter(item=>item.type===expenseTab);
      if(transactionSource!=='all')rows=rows.filter(item=>
        transactionSource==='subscriptions'?!!item.subscriptionId:!item.subscriptionId&&item.activityType!=='debt'&&item.activityType!=='lending');
    }
    if (expanded) {
      if (activityCategory) rows = rows.filter(item=>item.categoryId === activityCategory);
      if (onHome && activityType !== 'all') rows = rows.filter(item =>
        activityType==='debt' ? item.activityType==='debt' : item.type===activityType);
      const query = activityQuery.trim().toLowerCase();
      if (query) rows = rows.filter(item => [item.title,item.description,item.note,item.warranty?.name,item.warranty?.seller,
        item.purchase?.warranty?.name,item.activityType==='debt'&&item.type==='income'?'Repaid me':'',
        item.categoryId?category(item.categoryId).name:'Income'].join(' ').toLowerCase().includes(query));
    }
    return rows;
  }
  function activityPanel() {
    const onHome=page==='overview',expanded=!onHome||fullActivity;
    const tabs=onHome?'':statusTabs('expense-tab',[['all','All'],['expense','Money out'],['income','Money in'],['warranties','Warranties']],expenseTab);
    if(!onHome&&expenseTab==='warranties')return warranties.browser(tabs,searchField('warranty-search','warranties',warranties.expensesFilter.query));
    const rows=activityRows(onHome,expanded);
    const groups=!onHome&&expensesGrouped?
      [...reports.groupExpenses(state(),rows).slices,...reports.incomeGroups(state(),rows)]:null;
    const covered=!onHome&&rows.some(item=>item.warranty||item.purchase);
    const columns=groups?['Category','Entries']:['Date','Transaction','Category'];
    if(covered)columns.push('Coverage');
    columns.push(groups?'Total':'Amount');
    const layout=onHome?'':(groups?'grouped':'dated')+(covered?' has-coverage':'');
    const records=onHome?ledgerViews.rows(expanded?rows:rows.slice(0,6),item=>activityRow(item,!expanded)):
      groups?ledgerViews.groups(groups):ledgerViews.daily(rows,item=>activityRow(item,false,true),closedDays);
    const noActivity=activityQuery||activityCategory||transactionSource!=='all'||activityType!=='all'||(!onHome&&expenseTab!=='all')
      ?'No matches. Try another search or clear your filters.':'Add your first entry to see this month’s activity.';
    const filters = [['all','All activity'],['expense','Expenses'],['income','Income'],['debt','Debt payments']];
    const net=!onHome&&expenseTab==='all'&&(state().incomeEnabled||rows.some(r=>r.type==='income'));
    const total=onHome?0:rows.reduce((n,r)=>n+(net&&r.type==='expense'?-r.amount:r.amount),0);
    const caption=!net?'':activityQuery||activityCategory||transactionSource!=='all'?'Net ':
      '<span class="remaining-label">Remaining </span><span class="net-label">Net </span>';
    return `<section class="panel list-panel activity-panel ${layout} ${onHome ? '' : 'ledger-panel'} ${expanded ? 'expanded' : 'preview-list'}">
      ${onHome?'':'<div class="ledger-controls">'}
      <div class="panel-header">
        <h2>${onHome ? (expanded ? 'All activity' : 'Recent activity') : 'Transactions'}</h2>
        ${onHome ? link(expanded ? 'Show less' : 'View all','all-activity') : `<span class="unit" data-figure="total"><span class="transaction-count">${rows.length.toLocaleString('en-US')} · </span>${caption}<span class="transaction-value">${money(total)}</span></span>`}
      </div>
      ${expanded ? `<div class="toolbar">
        ${tabs}
        <div class="list-tools">
        ${onHome ? '' : statusTabs('expense-view',[['date','List by date','list'],['category','Group by category','groups']],expensesGrouped?'category':'date','Transaction view')}
        ${searchField('activity-search',onHome?'activity':'transactions',activityQuery)}
        ${onHome ? `<select id="activity-type" aria-label="Filter activity">${selectOptions(filters,activityType)}</select>` : ''}
        ${!onHome || activityType!=='debt' ? categoryFilter(activityCategory) : ''}</div>
      </div>` : ''}
      ${onHome?'':ledgerViews.headings(columns)+'</div>'}
      <div class="entry-list">${records || `<p class="empty">${noActivity}</p>`}</div>
    </section>`;
  }
  function overview() {
    const report = homeReport();
    const selection = report.slices.find(item => item.id === sliceId);
    if (!selection) sliceId = null;
    const upcoming = upcomingItems();
    const allowances=showingBudget()?window.CentletBudgets.limits(state(),month):null;
    const metrics = allowances?budgets.summary(report,allowances.get('')):summary(report);
    return `<div class="home ${selection ? 'filtered' : ''} ${chart === 0 ? 'spending' : ''}">
      <section class="dashboard panel ${metrics ? '' : 'no-metrics'} ${!chart&&state().budgetEnabled?'budget-ready':''}" aria-label="Summary">
        ${dial(report,selection,allowances)}${metrics}${allowances?budgets.legend(report,allowances):legend(report,selection)}
        ${chart===0?monthly.insight(month,!!allowances):''}
      </section>
      <div class="overview-bottom">
        ${selection ? `<section class="panel list-panel matches" aria-live="polite">
          <div class="panel-header"><h2>${esc(selection.name)}</h2><button class="text-link" data-action="clear-slice">Show all ${icon('close')}</button></div>
          <div class="entry-list">${ledgerViews.rows(selection.rows,detailRow)}</div>
        </section>` : ''}
        ${selection ? '' : chart === 2 ? `<section class="panel list-panel"><div class="panel-header"><h2>Open debts</h2><button class="text-link" data-page="debts">View all ${icon('right')}</button></div>
          <div class="entry-list">${ledgerViews.rows(report.slices.flatMap(group => group.rows),detailRow) || '<p class="empty">No open debts.</p>'}</div></section>` : activityPanel()}
        <section class="panel list-panel upcoming ${fullUpcoming ? '' : 'preview-list'}">
          <div class="panel-header"><h2>${fullUpcoming ? 'Payment schedule' : 'Upcoming'}</h2>${upcoming.length ? link(fullUpcoming ? 'Show less' : 'View all','all-upcoming') : ''}</div>
          ${fullUpcoming && upcoming.length ? '<p class="schedule-note">Next payment for each active plan or debt with a due date.</p>' : ''}
          <div class="entry-list">${upcoming.length ? ledgerViews.rows(fullUpcoming ? upcoming : upcoming.slice(0,6),upcomingRow) : '<p class="empty">No upcoming payments.</p>'}</div>
        </section>
      </div>
      ${chart===3&&selection?'':warranties.preview()}
    </div>`;
  }
  // A pinned filter can change the result set from far down the page.
  // Bring the first match up to the controls without moving a visible top bar.
  function startResults(){
    watchScroll();
    scroller()?.scrollTo({top:0,behavior:'instant'});
  }
  // Only replace the results. Both sliding controls and the search field stay live.
  let searchTimer;
  function refreshActivity() {
    clearTimeout(searchTimer);
    const panel = root.querySelector('main .activity-panel');
    const template = document.createElement('template');
    template.innerHTML = activityPanel();
    const list = template.content.querySelector('.entry-list');
    panel.querySelector('.entry-list').replaceWith(list);
    if (page === 'expenses') {
      panel.querySelector('.unit').replaceWith(template.content.querySelector('.unit'));
      const next=template.content.querySelector('.ledger-panel');
      panel.className=next.className;
      panel.querySelector('.ledger-columns').replaceWith(next.querySelector('.ledger-columns'));
      startResults();
    }
    return list;
  }
  const narrowSearch=matchMedia('(max-width:365px)');
  function searchHint(id,label){
    return id==='category-search'||(id==='activity-search'&&narrowSearch.matches)?'Search':label;
  }
  narrowSearch.addEventListener('change',()=>{
    const input=root.querySelector('#activity-search');
    if(input)input.placeholder=searchHint(input.id,input.getAttribute('aria-label'));
  });
  function searchField(id,subject,value) {
    const label='Search '+subject;
    return `<div class="search-wrap compact-search${value?' is-open':''}">
      ${glassButton('search',label,{className:'tool-button','data-search-toggle':'','aria-expanded':!!value,'aria-controls':id})}
      <input id="${id}" type="search" value="${esc(value)}" placeholder="${searchHint(id,label)}" aria-label="${label}" autocomplete="off" ${value?'':'inert'}>
      <button type="button" class="icon-button" data-close-search aria-label="Close search" title="Close search">${icon('close')}</button>
    </div>`;
  }
  function expandSearch(box,open) {
    const input=box.querySelector('input');
    const toggle=box.querySelector('[data-search-toggle]');
    box.classList.toggle('is-open',open);
    input.inert=!open;
    toggle.setAttribute('aria-expanded',String(open));
    if (open) input.focus({preventScroll:true});
    return toggle;
  }
  function closeSearch(box) {
    const input=box.querySelector('input');
    if(input.value){
      input.value='';
      input.dispatchEvent(new Event('input',{bubbles:true}));
    }
    expandSearch(box,false).focus({preventScroll:true});
  }
  root.addEventListener('keydown',event=>{
    const box=event.target.closest('.compact-search');
    if(!box || event.key!=='Escape') return;
    event.preventDefault();
    closeSearch(box);
  });
  function statusTabs(action,options,selected,groupLabel='') {
    const group=groupLabel ? ` role="group" aria-label="${esc(groupLabel)}"` : '';
    return `<div class="segmented tab-count-${options.length}" data-group="${action}"${group}>${options.map(([value,label,glyph])=>{
      const name=glyph ? ` aria-label="${esc(label)}" title="${esc(label)}"` : '';
      return `<button type="button" class="${selected===value?'active':''}" aria-pressed="${selected===value}" data-action="${action}" data-tab="${value}"${name}>${glyph ? icon(glyph) : esc(label)}</button>`;
    }).join('')}</div>`;
  }
  // Upcoming dates first, most recent history first, unknown dates at the end.
  const byDate=history=>(a,b)=>a.date&&b.date
    ? (history?-1:1)*a.date.localeCompare(b.date) : Number(!!b.date)-Number(!!a.date);
  function subscriptions() {
    const query=planQuery.trim().toLowerCase();
    const plans = state().subscriptions.filter(s=>(!planCategory || s.categoryId===planCategory)
      && (s.name+' '+category(s.categoryId).name).toLowerCase().includes(query));
    const status=reports.paymentStatus(state(),today());
    const plansInTab=plans.filter(s=>(!s.nextDue?'completed':s.paused?'paused':'active')===subscriptionTab);
    const items=plansInTab.filter(s=>paymentFilter==='all' || status.get(s.id)[paymentFilter]>0);
    const metric=paymentFilter==='all'?'next30':paymentFilter;
    const total=items.reduce((n,s)=>n+status.get(s.id)[metric],0);
    const label=metric==='paid'?'Paid this month':metric==='due'?'Due through month end':'Due in the next 30 days';
    // Filter totals can cover multiple renewals. The date column only sums
    // charges for the displayed date, even for a weekly plan.
    const paid=paymentFilter==='paid',history=paid||subscriptionTab==='completed';
    const latest=new Map();
    if(history)for(const t of state().transactions){
      if(!t.subscriptionId||t.type!=='expense'||(paid&&t.automatic&&!t.confirmed))continue;
      if(paid&&t.date!==status.get(t.subscriptionId)?.lastPaid)continue;
      const prior=latest.get(t.subscriptionId);
      if(!prior||t.date>prior.date)latest.set(t.subscriptionId,{date:t.date,amount:t.amount});
      else if(t.date===prior.date)prior.amount+=t.amount;
    }
    const dated=items.map(sub=>{
      const info=status.get(sub.id),last=latest.get(sub.id);
      return {sub,info,paid,date:last?.date||sub.nextDue,fallback:'Completed',amount:last?.amount??sub.amount,
        subtotal:last?'Paid':sub.paused?'Paused':'',value:paymentFilter==='all'?sub.amount:info[paymentFilter]};
    }).sort(byDate(history));
    const rows=ledgerViews.daily(dated,ledgerViews.subscription,closedDays);
    const showAmount=metric!=='next30'||subscriptionTab==='active';
    const summary=showAmount?
      `<span class="metric-summary">${label} · </span><span class="metric-currency">${metric==='next30'?'30 days':paid?'Paid':'Due'} · </span>${money(total)}`:
      subscriptionTab==='paused'?'Paused':'Completed';
    const empty=!state().subscriptions.length?'Add a subscription to track renewals and see what’s due.':
      (paymentFilter==='paid'?'No payments this month':paymentFilter==='due'?'Nothing due through month end':'No '+subscriptionTab+' subscriptions')+(query||planCategory?' for these filters':'')+'.';
    return `<section class="panel list-panel records plans">
      <div class="ledger-controls">
        <div class="panel-header"><h2>Subscriptions</h2><span class="unit" title="${showAmount?label:summary}"><span class="${showAmount?'transaction-count':''}">${items.length} · </span>${summary}</span></div>
        <div class="toolbar"><div class="plan-controls">${statusTabs('subscription-tab',[['active','Active'],['paused','Paused'],['completed','Completed']],subscriptionTab)}
          ${statusTabs('payment-filter',[['all','All'],['due','Due'],['paid','Paid']],paymentFilter)}</div>
          <div class="list-tools">${searchField('plan-search','subscriptions',planQuery)}${categoryFilter(planCategory)}</div></div>
        ${ledgerViews.headings([paymentFilter==='paid'?'Paid':'Date','Subscription','Category','Frequency',paymentFilter==='all'?'Amount':'Total'])}
      </div>
      <div class="entry-list">${rows||`<p class="empty">${empty}</p>`}</div>
    </section>`;
  }
  function debts() {
    const query=debtQuery.trim().toLowerCase(),open=debtTab==='open',owed=debtDirection==='owed';
    const entries=state().debts.filter(d=>d.direction===debtDirection&&(remaining(d)>0)===open
      && (!debtCategory||ledgerViews.debtCategory(d).id===debtCategory)
      && (!query||[d.name,ledgerViews.debtCategory(d).name].join(' ').toLowerCase().includes(query)));
    const dated=entries.map(ledgerViews.debtEntry).sort(byDate(!open));
    const total=dated.reduce((n,item)=>n+(open?item.left:item.debt.original),0);
    const empty=query||debtCategory?'No matching debts. Try another search or clear the filter.':
      open?'Add a debt to track payments and the remaining balance.':'Fully paid debts will appear here.';
    return `<section class="panel list-panel records loans">
      <div class="ledger-controls">
        <div class="panel-header"><h2>Debts</h2><span class="unit">${entries.length} · ${money(total)}</span></div>
        <div class="toolbar">
          <div class="debt-controls">
            ${statusTabs('debt-direction',[['owe','I owe'],['owed','Owed to me']],debtDirection)}
            ${statusTabs('debt-tab',[['open','Open'],['settled','Settled']],debtTab)}
          </div>
          <div class="list-tools">${searchField('debt-search','debts',debtQuery)}${categoryFilter(debtCategory)}</div>
        </div>
        ${ledgerViews.headings([open?'Date':'Settled','Name','Category',owed?'Received':'Repaid','Remaining<span class="original-value"> / Original</span>'])}
      </div>
      <div class="entry-list debt-list">${ledgerViews.daily(dated,ledgerViews.debtRow,closedDays)||`<p class="empty">${empty}</p>`}</div>
    </section>`;
  }
  function categoryRows() {
    const cats=state().categories;
    return cats.filter(c=>c.name.toLowerCase().includes(categoryQuery.toLowerCase().trim())).map(c=>{
      const style=store.categoryStyle(c);
      return settingsAction('edit','Edit '+c.name,
        {className:'category-edit','data-action':'rename-category','data-id':c.id,'aria-haspopup':'dialog'},
        `<span class="entry-icon" style="--tint:${style.color}">${icon(style.icon)}</span><span>${esc(c.name)}</span>`);
    }).join('') || '<p class="empty">No matching categories.</p>';
  }
  function settingsCard(id, title, glyph, detail, body) {
    const expanded=openSettings.has(id);
    return `<section class="panel section-panel ${id}" data-card="${id}">
      <h2 class="section-heading"><button class="section-toggle" data-action="toggle-settings" aria-expanded="${expanded}" aria-controls="settings-${id}">
        <span class="setting-glyph">${icon(glyph)}</span>
        <span class="setting-copy">${title}<small>${esc(detail)}</small></span>${icon('down')}
      </button></h2>
      <div id="settings-${id}" class="settings-drawer" ${expanded?'':'inert'}><div class="settings-clip"><div class="settings-body">${body}</div></div></div>
    </section>`;
  }
  function settings() {
    const prefs=`
      <div class="settings-row"><div><div class="settings-row-title">Currency</div><div class="settings-row-note">Use one currency for all entries and payments.</div></div><select id="setting-currency" aria-label="Currency">${selectOptions(catalog.options,state().currency)}</select></div>
      <div class="settings-row"><div><div class="settings-row-title">Appearance</div><div class="settings-row-note">Choose a light or dark look, or follow your system.</div></div><select id="setting-theme" aria-label="Appearance"><option value="system" ${state().theme === 'system' ? 'selected' : ''}>System</option><option value="light" ${state().theme === 'light' ? 'selected' : ''}>Light</option><option value="dark" ${state().theme === 'dark' ? 'selected' : ''}>Dark</option></select></div>
      <div class="settings-row"><div><div class="settings-row-title">Show income summaries</div><div class="settings-row-note">Show income and remaining money on Home and in full PDFs. Money in stays available in Transactions.</div></div><label class="switch"><input id="setting-income" type="checkbox" aria-label="Show income summaries" ${state().incomeEnabled ? 'checked' : ''}><span></span></label></div>
      ${budgets.settings()}
      ${appLock.settings()}`;
    const categories=`<div class="category-head">${searchField('category-search','categories',categoryQuery)}
      <button class="text-link" data-action="add-category">${icon('plus')} Add category</button></div>
      <div class="category-window">${categoryRows()}</div>`;
    const backups=window.CentletCloud.backupSettings({
      dialog:openDialog,notify,icon,ask,importBackup,
      rememberTab(tab){backupTab=tab;rememberView();}
    });
    return `${pageHead('Settings')}<div class="settings-grid">
      <div class="settings-column">
        ${window.CentletCloud.accountCard(settingsCard,openDialog,render,notify)}
        ${settingsCard('preferences','Preferences','settings','Currency, theme, tracking and PIN',prefs)}
        ${settingsCard('backups','Backup &amp; restore','cloud','Verified ZIP files and automatic backups',backups)}
        ${settingsCard('logs','Logs','file','Review and download account diagnostics',
          `<div class="settings-row"><div class="settings-row-title">Account logs</div>
            ${settingsAction('eye','View logs',{'data-action':'browse-logs','aria-haspopup':'dialog'})}</div>`)}
      </div>
      <div class="settings-column">
        ${settingsCard('category-settings','Categories','list',state().categories.length+' categories · Add, edit or remove',categories)}
        ${settingsCard('reminders','Reminders','bell','Timing, browser, email and Telegram',reminders.settings())}
        ${settingsCard('transfers','Import &amp; export','exchange','Excel, CSV and attachments',window.CentletCloud.transferSettings(openDialog,icon))}
      </div>
    </div>${window.CentletCloud.licenseNotice}`;
  }
  function toggleSettings(button) {
    const card=button.closest('[data-card]');
    const id=card.dataset.card;
    const expand=!openSettings.has(id);
    if(expand) openSettings.add(id); else openSettings.delete(id);
    button.setAttribute('aria-expanded',String(expand));
    const drawer=card.querySelector('.settings-drawer');
    drawer.inert=!expand;
    if(id==='backups')window.CentletCloud.watchBackups();
    rememberView();
    if(expand){
      const main=card.closest('main'),top=main.scrollTop;
      Promise.allSettled(drawer.getAnimations().map(a=>a.finished)).then(()=>{
        if(!card.isConnected||drawer.inert||main.scrollTop!==top)return;
        const rect=card.getBoundingClientRect();
        const bottom=Math.min(main.getBoundingClientRect().bottom,root.querySelector('.dock')?.getBoundingClientRect().top??innerHeight)-16;
        const extra=Math.min(rect.bottom-bottom,rect.top-main.getBoundingClientRect().top);
        if(extra>0)main.scrollBy({top:extra,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
      });
    }
  }
  // Expense labels have different widths, including when they wrap on a phone.
  function alignExpenseTabs(){
    const group=root.querySelector('main [data-group="expense-tab"]');
    const active=group?.querySelector('.active');
    if(!active) return;
    group.style.setProperty('--selected-x',(active.offsetLeft-3)+'px');
    group.style.setProperty('--selected-width',active.offsetWidth+'px');
  }
  // The sticky date rail starts below the toolbar, including an open search field.
  // The header and dock never move. On short screens, let the filters scroll too.
  const compactHeight=matchMedia('(max-height:520px)');
  function scroller(){
    return (!compactHeight.matches&&root.querySelector('main > :is(.ledger-panel,.records) > .entry-list'))||root.querySelector('main');
  }
  function shadeEdges(node){
    node.classList.toggle('has-before',node.scrollTop>1);
    node.classList.toggle('has-after',node.scrollHeight-node.clientHeight-node.scrollTop>1);
  }
  const edgeSize=new ResizeObserver(()=>{
    const node=scroller();
    if(node)shadeEdges(node);
  });
  function watchScroll(){
    edgeSize.disconnect();
    const node=scroller();
    for(const previous of root.querySelectorAll('.scroll-surface'))if(previous!==node){
      previous.classList.remove('scroll-surface','has-before','has-after');
      previous.onscroll=null;
    }
    if(!node)return;
    node.classList.add('scroll-surface');
    node.onscroll=()=>shadeEdges(node);
    edgeSize.observe(node);
    if(node.matches('main'))for(const child of node.children)edgeSize.observe(child);
    shadeEdges(node);
  }
  compactHeight.addEventListener('change',watchScroll);
  window.addEventListener('resize', () => {
    alignExpenseTabs();
    root.querySelector('.spending.filtered .dashboard')?.style.removeProperty('flex');
  });
  // Save real offsets, plus a visible record so a changed sort order or a
  // deferred batch measured on the way back cannot move the reader.
  function listPosition(){
    const selector='.dashboard .legend, .dashboard .budget-scroll, .category-window';
    const scroll=scroller()?.scrollTop||0, offsets=Array.from(root.querySelectorAll(selector),el=>el.scrollTop);
    const rect=scroller()?.getBoundingClientRect();
    const anchor=scroll&&rect&&document.elementFromPoint(rect.left+rect.width*.51,rect.top+rect.height*.4)?.closest('main .entry-row,main .group-heading');
    const key=anchor?.dataset?.id&&`[data-action="${anchor.dataset.action}"][data-id="${CSS.escape(anchor.dataset.id)}"]`+
      (anchor.dataset.paymentId?`[data-payment-id="${CSS.escape(anchor.dataset.paymentId)}"]`:'');
    const top=key&&anchor.getBoundingClientRect().top;
    return ()=>{
      root.querySelectorAll(selector).forEach((el,i)=>{if(offsets[i])el.scrollTop=offsets[i];});
      scroller()?.scrollTo({top:scroll,behavior:'instant'});
      const match=key&&root.querySelector('main '+key);
      if(match){
        const shift=match.getBoundingClientRect().top-top;
        if(Math.abs(shift)<innerHeight*.6)scroller()?.scrollBy({top:shift,behavior:'instant'});
      }
    };
  }
  function renderInPlace(focus){
    const restore=listPosition();
    render(focus,0,true);
    restore();
  }
  function reveal(selector){
    render(selector);
    scroller()?.scrollTo({top:0,behavior:'instant'});
    motion.detail(root.querySelector('main'));
  }
  const debtGroup=id=>id===store.paymentCategory.id||id===store.lendingCategory.id;
  function openCategory(id,incoming=false){
    categoryView={id,incoming,restore:listPosition()};
    reveal('[data-action="category-back"]');
  }
  function closeCategory(){
    const {restore,id,incoming}=categoryView;
    categoryView=null;
    render(`[data-action="category-detail"][data-id="${CSS.escape(id)}"]${incoming?'[data-flow="income"]':''}`);
    restore?.();
    motion.detail(root.querySelector('main'),true);
  }
  function categorySelection(){
    const {id,incoming}=categoryView;
    const filtered=page==='expenses'&&!!(activityQuery.trim()||transactionSource!=='all');
    const source=filtered?activityRows(false,true):allActivity();
    const entries=source.filter(r=>r.type===(incoming?'income':'expense')&&(r.categoryId||'')===id);
    const name=incoming&&!id?'Income':incoming&&id===store.paymentCategory.id?'Repaid me':category(id).name;
    return {id,incoming,filtered,entries,name};
  }
  function categoryPage(){
    const {id,incoming,filtered,entries,name}=categorySelection();
    const list=ledgerViews.rows(entries,item=>ledgerViews.payment(item))||
      `<p class="empty">${filtered?'No entries match your filters.':debtGroup(id)?'Manage these entries in Debts.':'Add an entry to start tracking this category.'}</p>`;
    const back=page==='overview'?'Home':'Transactions';
    return `<section class="panel ledger-detail category-view">
      <header class="panel-header ledger-back"><button class="text-link" data-action="category-back">${icon('left')}${back}</button>
        <strong class="current-item" aria-hidden="true">${esc(name)}</strong>
        ${glassButton('pdf','View filtered PDF',{className:'pdf-button','data-action':'budget-summary'})}</header>
      ${monthly.categoryDetail(month,id,entries,list,filtered,incoming)}
    </section>`;
  }
  let detailTitle;
  function render(focus, monthDirection = 0, preserving = false) {
    clearTimeout(searchTimer);
    dismissPopover?.();
    applyTheme();
    const categoryScroll = page === 'settings' && root.querySelector('.category-window')?.scrollTop;
    root.querySelector('main [data-plan-files]')?.releaseFiles?.();
    detailTitle?.disconnect();
    const content = recordView?ledgerViews.history(recordView,record()):categoryView?categoryPage():{ overview, expenses: activityPanel, subscriptions, debts, settings }[page]();
    motion.update(root, shell(content), page, monthDirection, preserving);
    warranties.bindBrowser(root.querySelector('main .warranty-list'),warranties.expensesFilter,startResults);
    watchScroll();
    const title=root.querySelector('main .ledger-detail h1');
    if(title){
      const header=root.querySelector('.ledger-back');
      detailTitle=new IntersectionObserver(([entry])=>{
        header.classList.toggle('condensed',entry.boundingClientRect.bottom<header.getBoundingClientRect().bottom+1);
      },{root:scroller(),rootMargin:`-${header.offsetHeight}px 0px 0px 0px`});
      detailTitle.observe(title);
    }
    const host=root.querySelector('main [data-plan-files]');
    if(host)receipts.bind(host,record().attachments,icon,esc);
    if (categoryScroll) root.querySelector('.category-window').scrollTop = categoryScroll;
    pickers.bindSelects(root.querySelector('main'));
    alignExpenseTabs();
    document.title = (nav.find(item => item[0] === page)?.[1] || 'Settings') + ' · Centlet';
    rememberView();
    const add = root.querySelector('.dock-add');
    add.hidden=!!(recordView||categoryView);
    if (add.dataset.action === 'add-new') {
      add.setAttribute('aria-controls','add-menu');
      add.setAttribute('aria-expanded',String(!root.querySelector('#add-menu').hidden));
    } else {
      add.removeAttribute('aria-controls');
      add.removeAttribute('aria-expanded');
    }
    if (focus) {
      const target=root.querySelector(focus);
      (target?.refreshChoice ? target.nextElementSibling : target)?.focus({preventScroll:true});
    }
  }
  function resetFilters() {
    closedDays.clear();
    categoryView=null;
    recordView=null;
    sliceId = null;
    fullActivity = false;
    activityQuery = '';
    activityType = 'all';
    activityCategory = '';
    planCategory = debtCategory = '';
    categoryQuery = '';
    planQuery = debtQuery = '';
    paymentFilter='all';
    expenseTab = 'all';
    transactionSource='all';
    Object.assign(warranties.expensesFilter,warranties.newFilter());
  }
  function selectSlice(id, focus) {
    sliceId = id;
    renderKeepingLegend(focus);
  }
  function renderKeepingLegend(focus) {
    if(categoryView){renderInPlace('.category-focus [data-budget-id]');return;}
    // Filtering and saving a budget rebuild Home, including the nested category list.
    const lists = '.dashboard .legend, .dashboard .budget-scroll';
    const offsets = Array.from(root.querySelectorAll(lists), list => list.scrollTop);
    // On desktop a shorter activity list would give the chart more room and move the clicked row.
    const height = page === 'overview' && sliceId !== null && chart === 0 && matchMedia('(min-width:901px)').matches
      ? root.querySelector('.dashboard').getBoundingClientRect().height : 0;
    render(focus);
    if (height) root.querySelector('.dashboard').style.flex = `0 0 ${height}px`;
    root.querySelectorAll(lists).forEach((list, i) => {
      if (offsets[i]) list.scrollTop = offsets[i];
    });
  }
  function switchChart(next, direction, focus) {
    const count = chartTypes.length;
    const index = (next + count) % count;
    if (index === chart) return;
    chart = index;
    resetFilters();
    render(focus);
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    root.querySelector('.dial').animate([
      { opacity: .2, transform: `translateX(${direction * 32}px) scale(.96)` },
      { opacity: 1, transform: 'none' }
    ], { duration: 285, easing:'cubic-bezier(.18,.84,.24,1)' });
  }

  let swipe, ignoreClick = false;
  let lastWheel = 0, distance = 0, wheelLocked = false;
  root.addEventListener('wheel', event => {
    if (!event.target.closest('.chart-area') || event.ctrlKey || Math.abs(event.deltaX) <= Math.abs(event.deltaY)) return;
    event.preventDefault();
    if (event.timeStamp - lastWheel > 180) {
      distance = 0;
      wheelLocked = false;
    }
    lastWheel = event.timeStamp;
    distance += event.deltaX * (event.deltaMode === 1 ? 16 : 1);
    if (!wheelLocked && Math.abs(distance) > 42) {
      wheelLocked = true;
      const direction = Math.sign(distance);
      switchChart(chart + direction, direction);
    }
  }, { passive: false });
  root.addEventListener('pointerdown', event => {
    ignoreClick = false;
    if (!event.isPrimary || event.button !== 0 || !event.target.closest('.chart-area')) return;
    swipe = { id:event.pointerId, x:event.clientX, y:event.clientY };
  });
  root.addEventListener('pointermove', event => {
    if (swipe?.id !== event.pointerId) return;
    const dx = event.clientX - swipe.x, dy = event.clientY - swipe.y;
    if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy)) {
      root.setPointerCapture(swipe.id);
      ignoreClick = true;
    }
  });
  root.addEventListener('pointercancel', () => { swipe = null; });
  window.addEventListener('pointerup', event => {
    if (swipe?.id !== event.pointerId) return;
    const dx = event.clientX - swipe.x, dy = event.clientY - swipe.y;
    swipe = null;
    if (page === 'overview' && Math.abs(dx) > 38 && Math.abs(dx) > Math.abs(dy)*1.3) {
      ignoreClick = true;
      const direction = dx < 0 ? 1 : -1;
      switchChart(chart + direction, direction);
    }
  });
  root.addEventListener('keydown', event => {
    if(recordView&&event.key==='Escape'){event.preventDefault();closeRecord();return;}
    if(categoryView&&event.key==='Escape'){event.preventDefault();closeCategory();return;}
    if (event.target.closest('.chart-area') && ['ArrowRight','ArrowLeft'].includes(event.key)) {
      event.preventDefault();
      const direction = event.key === 'ArrowRight' ? 1 : -1;
      switchChart(chart + direction, direction, '.pip[aria-pressed="true"]');
    }
    if (event.key === 'Escape' && sliceId !== null && page === 'overview') {
      const row = event.target.closest('.legend-row');
      selectSlice(null, row ? `.legend-row[data-index="${row.dataset.index}"]` : '.pip[aria-pressed="true"]');
    }
    if ((event.key === 'Enter' || event.key === ' ') && event.target.matches('[role="button"]')) {
      event.preventDefault();
      event.target.dispatchEvent(new MouseEvent('click', { bubbles:true }));
    }
  });
  function openDialog(title, body, setup, fromDock = false) {
    const content = `<div class="dialog-content">
      <div class="sheet-handle" aria-hidden="true"></div>
      <div class="dialog-head"><h2 id="dialog-title">${esc(title)}</h2>${glassButton('close','Close',{'data-close':''})}</div>
      ${body}</div>`;
    const report=dialogRoot.querySelector('dialog[open] .insights');
    if(report){
      // Keep the report, including its controls, page and scroll, mounted.
      const child=document.createElement('dialog');
      child.setAttribute('aria-labelledby','payment-title');
      child.innerHTML=content.replace('id="dialog-title"','id="payment-title"');
      dialogRoot.append(child);
      child.addEventListener('close',()=>{
        child.remove();
        if(report.isConnected)report.dispatchEvent(new Event('payment-return'));
      },{once:true});
      motion.show(child);
      pickers.bind(child);setup?.(child);return;
    }
    motion.present(dialogRoot, content, dialog => { pickers.bind(dialog);setup?.(dialog); },fromDock ? root.querySelector('.dock-add') : null);
  }
  function ask({title,message,detail='',action='Delete'}) {
    const deleting=action==='Delete', notice=action==='OK';
    return motion.decision(`<div class="dialog-content">
      <div class="sheet-handle" aria-hidden="true"></div>
      <div class="decision-icon ${deleting?'destructive':''}">${icon(deleting?'delete':notice?'file':'restore')}</div>
      <h2 id="decision-title">${esc(title)}</h2>
      <div id="decision-message"><p>${esc(message)}</p>${detail?`<p>${esc(detail)}</p>`:''}</div>
      <div class="decision-actions">
        ${notice?'':'<button type="button" class="btn" data-close autofocus>Cancel</button>'}
        <button type="button" class="btn btn-primary ${deleting?'destructive':''}" data-accept>${esc(action)}</button>
      </div>
    </div>`);
  }
  function errorAt(dialog, message) { dialog.querySelector('.form-error').textContent = message; }
  function finish(dialog, message,undo,afterUndo) {
    motion.dismiss(dialog);
    renderInPlace();
    notify(message,undo,afterUndo);
    reminders.schedule();
  }
  function selectOptions(options, selected) { return options.map(([value, label]) => `<option value="${esc(value)}" ${value === selected ? 'selected' : ''}>${esc(label)}</option>`).join(''); }

  async function commitRecord(dialog, files, update, transactionId, action) {
    const content=dialog.querySelector('.dialog-content');
    if(!dialog.open||content.inert||dialog.hasAttribute('data-saving')||dialog.classList.contains('closing'))return false;
    const attachments=files.filter(f=>!f.key||f.blob||f.data).length;
    const button=action||content.querySelector('button[type=submit]');
    errorAt(dialog,'');
    try {
      await window.CentletCloud.withSaveButton(button,async progress=>{
        // Paint the locked sheet before starting a large upload.
        if(attachments)await new Promise(resolve=>setTimeout(resolve,20));
        await receipts.commit(files,refs=>store.update(next=>update(next,refs),transactionId),progress);
      },action?{leaving:true,pending:'Removing…',success:'Removed'}:{leaving:true,attachments});
      return true;
    } catch(error) {
      const failure=error.status===413?'This upload is too large. Remove a file or choose smaller attachments, then save again.':
        error.status===400?error.message||'Check the entry and attachments, then try again.':
        error.code==='UPLOAD_BUSY'?'Uploads are busy. Try again in a few seconds.'+(error.reference||''):
        error.code==='STORAGE_MISMATCH'?error.message+' Your draft is here.':
        error.status===429?'Too many attempts. Your draft is here. Wait a few minutes before saving again.':
        error.status>=500?'The server couldn’t confirm this save. Check the saved entries before retrying.'+(error.reference||''):
        error.retryable?'Save not confirmed. Your draft is here. Reconnect and try saving again.':
        error.name==='NotReadableError'?'Couldn’t read an attachment. Choose the file again.':
        'Save not confirmed. Close this form and check the sync status before trying again.';
      errorAt(dialog,failure);
      content.querySelector('.form-error').scrollIntoView({block:'nearest'});
      return false;
    }
  }

  // One sheet for new entries, repayments and renewals. Links and posting
  // rules belong to the caller, so editing a payment never creates a copy.
  function editor({title,existing,context='',prefix='entry',typeBlock='',amount,date,categoryBlock,note='',hint='',extra='',submit,fromDock=false},bind){
    const debt=prefix==='payment',name=prefix==='entry'?'description':'note';
    const review=existing?.automatic&&!existing.confirmed;
    openDialog(title,`<form id="entry-form" class="form-stack" novalidate>
      ${typeBlock}${context?`<p class="editor-context">${esc(context)}</p>`:''}
      <div><label class="field-label" for="${prefix}-amount">Amount</label>
        <div class="amount-field"><span>${esc(state().currency)}</span>
        <input id="${prefix}-amount" name="amount" type="number" inputmode="decimal" min="${unit().step}" step="${unit().step}" placeholder="${unit().placeholder}" value="${amountInput(amount)}" required></div>${hint}</div>
      ${prefix==='entry'&&!existing?.subscriptionId?`<div><label class="field-label" for="entry-title">Name <span class="optional">(optional)</span></label>
        <input type="text" id="entry-title" name="title" maxlength="120" placeholder="Leave blank to use the category" value="${esc(existing?.title??'')}"></div>`:''}
      <div id="entry-category-block"><span class="field-label">Category <span class="optional" hidden>(optional)</span></span>
        ${debt?`<span class="choice-field linked-category">${icon('layers')}${esc(categoryBlock)}${icon('lock')}</span>`:categoryBlock}</div>
      <div><label class="field-label" for="${prefix}-date">Date</label><input id="${prefix}-date" name="date" type="date" value="${esc(date)}" required></div>
      <div><label class="field-label" for="${prefix}-${name}">Notes <span class="optional">(optional)</span></label>
        <textarea id="${prefix}-${name}" name="${name}" rows="3" maxlength="10000" placeholder="What was it for? Add details here.">${esc(note)}</textarea></div>
      ${extra}
      ${review?`<label class="settings-row"><span>Confirm this automatic charge</span><span class="switch"><input type="checkbox" name="confirmed" role="switch"><span></span></span></label>`:''}
      ${receipts.field(icon)}
      <div class="form-error" role="alert"></div><div class="form-actions">${existing?`<button type="button" class="btn btn-danger" data-delete-${debt?'payment':'entry'}>Delete</button><span class="spacer"></span>`:''}
        <button type="button" class="btn" data-close>Cancel</button><button class="btn btn-primary" type="submit">${existing?'Save changes':submit}</button></div>
      </form>`,dialog=>{
        const form=dialog.querySelector('form');
        const files=receipts.bind(dialog,existing?.attachments||[],icon,esc);
        form.addEventListener('submit',event=>{
          event.preventDefault();
          const amount=unitsFrom(form.elements.amount.value),date=form.elements.date.value;
          if(!Number.isSafeInteger(amount)||amount<=0||amount>100000000000||!/^\d{4}-\d{2}-\d{2}$/.test(date)){
            event.stopImmediatePropagation();
            errorAt(dialog,!date?'Choose a valid date.':amountError());
          }
        });
        bind(dialog,form,files);
        if(matchMedia('(pointer:fine)').matches)form.elements.amount.focus({preventScroll:true});
      },fromDock);
  }
  function entryForm(entryId, fromHistory = false, preset='') {
    const existing = entryId ? transaction(entryId) : null;
    let chosenType = existing?.type || (page==='expenses'&&(categoryView?.incoming||expenseTab==='income')?'income':'expense');
    const choices={expense:'',income:'',[chosenType]:existing?.categoryId||preset};
    const typeBlock = !existing?.subscriptionId ? `<div class="segmented type-switch"><button type="button" data-type="expense" aria-pressed="${chosenType === 'expense'}" class="${chosenType === 'expense' ? 'active' : ''}">Expense</button><button type="button" data-type="income" aria-pressed="${chosenType === 'income'}" class="${chosenType === 'income' ? 'active' : ''}">Income</button></div>` : '';
    editor({existing,typeBlock,categoryBlock:pickers.categoryField(choices[chosenType]),fromDock:!existing,
      title:existing?.subscriptionId?'Edit payment':existing?'Edit entry':'Add entry',submit:'Save entry',
      amount:existing?.amount,context:existing?.subscriptionId?existing.description+' · Subscription':'',
      note:(existing?.subscriptionId?existing.note:existing?.description)||'',
      extra:existing?.subscriptionId?'':warranties.field(existing),
      date:existing?.date||(['overview','expenses'].includes(page)&&chart!==2&&expenseTab!=='warranties'&&!today().startsWith(month)?month+'-01':today())},
    (dialog,form,attachments)=>{
      const field=form.elements.categoryId,trigger=form.querySelector('[data-choose-category]');
      const warranty=warranties.bindField(form,existing);
      if(!existing&&expenseTab==='warranties')form.elements.trackWarranty.checked=true;
      function syncCategory(){
        warranty?.show(chosenType);
        field.value=choices[chosenType];
        trigger.toggleAttribute('data-optional',chosenType==='income');
        form.querySelector('#entry-category-block .optional').hidden=chosenType!=='income';
        field.dispatchEvent(new Event('change'));
      }
      field.addEventListener('change',()=>errorAt(dialog,''));
      syncCategory();
      dialog.querySelectorAll('[data-type]').forEach(button => button.addEventListener('click', () => {
        if (chosenType === button.dataset.type) return;
        choices[chosenType]=field.value;
        chosenType = button.dataset.type;
        dialog.querySelectorAll('[data-type]').forEach(choice => {
          choice.classList.toggle('active', choice === button);
          choice.setAttribute('aria-pressed', String(choice === button));
        });
        syncCategory();
      }));

      dialog.querySelector('[data-delete-entry]')?.addEventListener('click', async () => {
        const undoable=!existing.subscriptionId&&!existing.attachments?.length;
        if (!await ask({title:'Delete entry?',message:`This removes the ${money(existing.amount)} entry from ${formatDate(existing.date)}${existing.attachments?.length?' and its attachments':''}.`,
          detail:existing.warranty?'Its warranty and any claim details will also be removed.':''})) return;
        const position=state().transactions.findIndex(t=>t.id===existing.id);
        if(!await commitRecord(dialog,[],next=>{
          next.transactions=next.transactions.filter(item=>item.id!==existing.id);
        },existing.id,dialog.querySelector('[data-delete-entry]')))return;
        finish(dialog, 'Entry deleted',undoable?next=>next.transactions.splice(position,0,existing):null);
      });
      form.addEventListener('submit', async event => {
        event.preventDefault();
        const data = new FormData(form);
        const amount = unitsFrom(data.get('amount'));
        const date = String(data.get('date'));
        const chosenCategory=data.get('categoryId');
        if(chosenType==='expense'&&!state().categories.some(c=>c.id===chosenCategory)){
          errorAt(dialog,'Choose a category for this expense.');
          trigger.setAttribute('aria-invalid','true');
          trigger.focus();
          return;
        }
        const id=existing?.id||store.id();
        const values = {amount,date,type:chosenType,categoryId:chosenCategory,description:String(data.get('description')).trim()};
        if(!existing?.subscriptionId){
          const title=String(data.get('title')||'').trim();
          if(!existing||existing.title!==undefined||title||existing.description!==values.description)values.title=title;
        }
        if(warranty&&!await warranty.collect(values))return;
        if(existing?.subscriptionId){
          values.note=values.description;
          values.description=existing.description;
        }
        if(existing?.automatic&&!existing.confirmed&&data.has('confirmed'))values.confirmed=true;
        if(!await commitRecord(dialog,attachments,(next,refs)=>{
          values.attachments=refs;
          if(existing){
            const target=next.transactions.find(t=>t.id===id);
            Object.assign(target,values);
            if(!values.warranty)delete target.warranty;
            delete target.sampleBatch;
          }else next.transactions.push({id,postedAt:Date.now(),...values});
        },id))return;
        closedDays.delete(date);
        if(!existing&&!recordView&&!categoryView&&activityCategory!==chosenCategory)activityCategory='';
        if(!existing && page==='expenses'&&!categoryView) {
          if(transactionSource==='subscriptions')transactionSource='all';
          if(expenseTab==='warranties'?!values.warranty:expenseTab!==chosenType)expenseTab='all';
          if(expenseTab==='warranties')Object.assign(warranties.expensesFilter,warranties.newFilter());
          activityQuery='';
        }

        // A history can span years. Editing one payment there must not change
        // the month used for the next expense.
        if (!fromHistory&&!existing&&!categoryView) {
          if (date.slice(0,7) !== month || chosenType !== 'expense' || (sliceId && chosenCategory !== sliceId)) sliceId = null;
          month = date.slice(0,7);
        }
        const undo=!existing?.subscriptionId&&!existing?.attachments?.length&&!values.attachments.length
          ? next=>restoreRecord(next.transactions,id,existing) : null;
        finish(dialog, existing ? 'Entry updated' : 'Entry saved',undo);
      });
    });
  }
  function subscriptionForm(subId) {
    const existing = state().subscriptions.find(item => item.id === subId);

    openDialog(existing ? 'Edit subscription' : 'Add subscription', `<form class="form-stack" novalidate><div><label class="field-label" for="sub-name">Name</label><input id="sub-name" name="name" maxlength="100" value="${esc(existing?.name || '')}" placeholder="e.g. Cloud storage" required></div><div class="form-row"><div><label class="field-label" for="sub-amount">Amount (${esc(state().currency)})</label><input id="sub-amount" name="amount" type="number" inputmode="decimal" min="${unit().step}" step="${unit().step}" value="${amountInput(existing?.amount)}" placeholder="${unit().placeholder}" required></div><div><label class="field-label" for="sub-frequency">Frequency</label><select id="sub-frequency" name="frequency">${selectOptions(cycles, existing?.frequency || 'monthly')}</select></div></div><div class="form-row"><div><label class="field-label" for="sub-date">Next renewal</label><input id="sub-date" name="nextDue" type="date" value="${esc(existing?.nextDue || today())}" required></div><div><span class="field-label">Category</span>${pickers.categoryField(existing?.categoryId || planCategory || state().categories.find(c=>c.id==='subscriptions')?.id || state().categories[0].id)}</div></div>${existing?'<p class="field-note">Amount changes apply from the next renewal. Previous payments keep their original prices.</p>':''}<div class="settings-row"><div><div class="settings-row-title">Record automatically</div><div class="settings-row-note">When Centlet is opened, record due renewals as expected expenses. This does not verify a bank charge.</div></div><label class="switch"><input name="automatic" type="checkbox" aria-label="Record automatically" ${existing?.automatic ? 'checked' : ''}><span></span></label></div>${receipts.field(icon)}<div class="form-error" role="alert"></div><div class="form-actions"><button type="button" class="btn" data-close>Cancel</button><button class="btn btn-primary" type="submit">${existing ? 'Save changes' : 'Add subscription'}</button></div></form>`, dialog => {
      const form = dialog.querySelector('form');
      const files=receipts.bind(dialog,existing?.attachments,icon,esc);
      const frequency = form.querySelector('#sub-frequency');
      const showFrequency = () => {
        form.querySelector('[for=sub-date-trigger]').textContent=store.nonRecurring(frequency.value)?'Payment date':'Next renewal';
        form.querySelector('#sub-date').dispatchEvent(new Event('change'));
      };
      frequency.onchange=showFrequency;
      showFrequency();
      form.addEventListener('submit', async event => {
        event.preventDefault();
        const data = new FormData(form), amount = unitsFrom(data.get('amount'));
        if (!Number.isSafeInteger(amount) || amount <= 0 || amount > 100000000000) { errorAt(dialog, amountError()); return; }
        const name = String(data.get('name')).trim(), nextDue = String(data.get('nextDue'));
        if (!name) { errorAt(dialog, 'Enter a subscription name.'); return; }
        if (!/^\d{4}-\d{2}-\d{2}$/.test(nextDue)) { errorAt(dialog, 'Choose the next renewal date.'); return; }
        const anchorDay = existing && existing.nextDue === nextDue ? (existing.anchorDay || store.parseDate(nextDue).getDate()) : store.parseDate(nextDue).getDate();
        const values = { name, amount, frequency: data.get('frequency'), nextDue, anchorDay, categoryId: data.get('categoryId'), automatic: data.has('automatic') };
        let autoCount=0;
        if(!await commitRecord(dialog,files,(next,attachments)=>{
          values.attachments=attachments;
          if(existing) {
            const plan=next.subscriptions.find(item=>item.id===existing.id);
            Object.assign(plan,values);
            delete plan.sampleBatch;
          }
          else next.subscriptions.push({id:store.id(),...values,paused:false});
          autoCount=store.recordAutomatic(next);
        })) return;
        if(!existing){planQuery='';planCategory='';paymentFilter='all';subscriptionTab='active';}
        if(store.nonRecurring(values.frequency) && values.automatic && nextDue<=today() && !existing?.paused) subscriptionTab='completed';
        finish(dialog, autoCount ? `Saved · ${autoCount} due renewal${autoCount === 1 ? '' : 's'} recorded` : existing ? 'Subscription updated' : 'Subscription added');
      });
    }, !existing);
  }
  function record(){
    if(!recordView)return null;
    return (recordView.kind==='debt'?state().debts:state().subscriptions).find(r=>r.id===recordView.id);
  }
  function openRecord(kind,id){
    if(!id)return;
    const from=nav.find(([key])=>key===page)?.[1]||'Settings';
    recordView={kind,id,from,restore:listPosition(),parent:categoryView};
    if(!record()){recordView=null;return;}
    categoryView=null;
    reveal('[data-action="record-back"]');
  }
  function subscriptionDetail(id){openRecord('subscription',id);}
  function debtDetail(id){openRecord('debt',id);}
  function closeRecord(){
    const {kind,id,restore,parent}=recordView;
    recordView=null;
    categoryView=parent;
    render(`[data-action="${kind}-detail"][data-id="${CSS.escape(id)}"]`);
    restore();
    motion.detail(root.querySelector('main'),true);
  }
  async function planAction(action){
    const item=record(),debt=recordView.kind==='debt';
    if(action==='edit-plan')return debt?debtForm(item.id):subscriptionForm(item.id);
    if(action==='pay-plan')return debt?paymentForm(item.id):markPaid(item.id);
    if(action==='pause-plan'){
      let count=0;
      if(!await saveChange(next=>{
        const plan=next.subscriptions.find(s=>s.id===item.id);
        plan.paused=!item.paused;
        delete plan.sampleBatch;
        if(item.paused)count=store.recordAutomatic(next);
      }))return;
      let message=item.paused?'Subscription resumed':'Subscription paused';
      if(count)message+=` · ${count} due recorded`;
      renderInPlace();notify(message);reminders.schedule();
      return;
    }
    if(!await ask(debt?{title:'Delete debt?',message:`This removes the debt for ${item.name}, its payment history and all related attachments.`,
      detail:(item.warranty?'This also removes the warranty and any claim. ':item.recordLending?'This also removes the money lent from Transactions. ':'')+'You can’t undo this action.'}:
      {title:'Delete subscription?',message:`This removes ${item.name} and its attachments.`,detail:'Recorded expenses and payment receipts will stay in your account.'}))return;
    const key=debt?'debts':'subscriptions';
    if(!await saveChange(next=>{next[key]=next[key].filter(r=>r.id!==item.id);}))return;
    if(recordView?.id===item.id)closeRecord();
    else renderInPlace();
    notify(debt?'Debt deleted':'Subscription deleted');reminders.schedule();
  }
  function markPaid(subId) {
    const sub = state().subscriptions.find(item => item.id === subId);
    if (!sub || sub.paused || !sub.nextDue) return;
    const extra=store.nonRecurring(sub.frequency)?'':`<div class="settings-row" hidden><div><div class="settings-row-title">Use this amount for future renewals</div><div class="settings-row-note">Otherwise the next renewal stays at ${money(sub.amount)}.</div></div><label class="switch"><input name="updatePrice" type="checkbox" aria-label="Use this amount for future renewals"><span></span></label></div>`;
    editor({title:'Mark as paid',prefix:'paid',submit:'Record payment',context:sub.name+' · Due '+formatDate(sub.nextDue),
      amount:sub.amount,date:today(),categoryBlock:pickers.categoryField(sub.categoryId),extra},(dialog,form,files)=>{
      const price=dialog.querySelector('#paid-amount'),renew=dialog.querySelector('[name=updatePrice]');
      if(renew) price.addEventListener('input',()=>{
        const amount=unitsFrom(price.value), show=amount>0&&amount!==sub.amount;
        renew.closest('.settings-row').hidden=!show;
        if(!show) renew.checked=false;
      });
      dialog.querySelector('form').addEventListener('submit', async event => {
        event.preventDefault();
        const data = new FormData(event.target), amount = unitsFrom(data.get('amount')), date = String(data.get('date'));
        const occurrence = `${sub.id}:${sub.nextDue}`,paymentId=store.id();
        if (state().transactions.some(item => item.occurrence === occurrence)) { errorAt(dialog, 'This renewal has already been recorded.'); return; }
        if (!await commitRecord(dialog,files,(next,attachments) => {
          if(next.transactions.some(tx=>tx.occurrence===occurrence)) throw Error('Already recorded');
          next.transactions.push({ id: paymentId, postedAt:Date.now(), description: sub.name, categoryId: data.get('categoryId'), amount, date, type: 'expense', subscriptionId: sub.id, occurrence, automatic: false, note:String(data.get('note')).trim(), attachments });
          const current = next.subscriptions.find(item => item.id === sub.id);
          if(renew?.checked) current.amount=amount;
          current.anchorDay = current.anchorDay || store.parseDate(sub.nextDue).getDate();
          current.nextDue = store.nextDate(sub.nextDue, sub.frequency, current.anchorDay);
        })) return;
        const priorTab=subscriptionTab;
        if(store.nonRecurring(sub.frequency)&&!recordView) subscriptionTab='completed';
        const undo=!sub.automatic&&!files.length?next=>{
          restoreRecord(next.transactions,paymentId);
          restoreRecord(next.subscriptions,sub.id,sub);
        }:null;
        finish(dialog, 'Payment recorded',undo,()=>{
          if(store.nonRecurring(sub.frequency)&&subscriptionTab==='completed')subscriptionTab=priorTab;
        });
      });
    });
  }
  function debtForm(debtId) {
    const existing = state().debts.find(item => item.id === debtId);
    // Leave unknown start dates blank when editing a debt from an earlier release.
    const start=existing ? existing.startDate||'' : today();
    let fixed = !!existing?.installment;
    openDialog(existing?'Edit debt':'Add debt',`<form class="form-stack" id="debt-form" novalidate>
      <div class="form-row"><div><label class="field-label" for="debt-direction">Type</label>
        <select id="debt-direction" aria-label="Debt type" name="direction" ${existing?'disabled':''}>${selectOptions([['owe','I owe'],['owed','Owed to me']],existing?.direction || (page==='debts'?debtDirection:'owe'))}</select></div>
        <div><label class="field-label" for="debt-original">Original amount (${esc(state().currency)})</label>
        <input id="debt-original" name="original" type="number" inputmode="decimal" min="${unit().step}" step="${unit().step}" value="${amountInput(existing?.original)}" placeholder="${unit().placeholder}" required></div></div>
      <div class="form-row"><div><label class="field-label" for="debt-name">Person or company</label>
        <input id="debt-name" name="name" maxlength="100" value="${esc(existing?.name || '')}" placeholder="Name" required></div>
        <div><label class="field-label" for="debt-start-date">Debt date</label>
          <input id="debt-start-date" name="startDate" type="date" value="${esc(start)}"></div></div>
      <div><span class="field-label">Category <span class="optional">(optional)</span></span>
        ${pickers.categoryField(existing?.categoryId||(!existing&&debtCategory!==store.paymentCategory.id?debtCategory:''),'categoryId',true)}
        <p class="field-note" id="debt-category-note"></p></div>
      <div><span class="field-label">Repayment plan</span><div class="segmented type-switch">
        <button type="button" data-plan="flexible">Flexible</button>
        <button type="button" data-plan="fixed">Fixed installments</button>
      </div><p class="field-note" id="plan-hint"></p></div>
      <div class="form-stack" id="fixed-plan">
        <div class="form-row"><div><label class="field-label" for="debt-installment">Installment (${esc(state().currency)})</label>
          <input id="debt-installment" name="installment" type="number" inputmode="decimal" min="${unit().step}" step="${unit().step}" value="${amountInput(existing?.installment)}" placeholder="${unit().placeholder}"></div>
          <div><label class="field-label" for="debt-frequency">Frequency</label>
            <select id="debt-frequency" name="frequency">${selectOptions(cycles.filter(([value])=>!store.nonRecurring(value)),existing?.frequency||'monthly')}</select></div></div>
        <div><label class="field-label" for="debt-date">Next due date</label>
          <input id="debt-date" name="nextDue" type="date" value="${esc(existing?.nextDue || '')}"></div>
      </div>
      ${warranties.field(existing)}
      <div class="warranty-field lending-field" hidden>
        <label class="warranty-switch" for="record-lending">${icon('wallet')}Record money lent
          <span class="switch"><input type="checkbox" role="switch" name="recordLending" id="record-lending"
            aria-describedby="lending-hint" ${existing?.recordLending?'checked':''}><span></span></span></label>
        <p class="field-note" id="lending-hint">Counts the original amount as money out on the debt date. Leave off if you already recorded it.</p>
      </div>
      ${receipts.field(icon)}
      <div class="form-error" role="alert"></div>
      <div class="form-actions"><button type="button" class="btn" data-close>Cancel</button>
        <button class="btn btn-primary" type="submit">${existing?'Save changes':'Add debt'}</button></div></form>`,dialog=>{
      const files=receipts.bind(dialog,existing?.attachments,icon,esc);
      const modeButtons = dialog.querySelectorAll('[data-plan]');
      const form=dialog.querySelector('form'),warranty=warranties.bindField(form,existing);
      function showOptions(){
        const type=form.elements.direction.value;
        warranty.show(type);
        form.querySelector('.lending-field').hidden=type!=='owed';
        form.querySelector('#debt-category-note').textContent=type==='owed'?
          'Repayments appear in Money in under Repaid me.':'Payments appear in Money out under Debt payments.';
      }
      form.elements.direction.addEventListener('change',showOptions);
      showOptions();
      function showMode() {
        dialog.querySelector('#fixed-plan').hidden=!fixed;
        dialog.querySelector('#plan-hint').textContent=fixed?'The next due date advances with each full installment.':'Record any amount at any time, until the balance reaches zero.';
        modeButtons.forEach(b=>{
          const selected=(b.dataset.plan==='fixed')===fixed;
          b.classList.toggle('active',selected);
          b.setAttribute('aria-pressed',String(selected));
        });
      }
      modeButtons.forEach(b=>b.onclick=()=>{fixed=b.dataset.plan==='fixed';showMode();});
      showMode();
      dialog.querySelector('form').addEventListener('submit', async event => {
        event.preventDefault();
        const data = new FormData(event.target), name = String(data.get('name')).trim(), original = unitsFrom(data.get('original'));
        const installment = fixed && data.get('installment') ? unitsFrom(data.get('installment')) : 0;
        const nextDue = fixed ? String(data.get('nextDue') || '') : '';
        const startDate=String(data.get('startDate')||'');
        const paid = existing ? store.paidTotal(existing) : 0;
        if (!name) { errorAt(dialog, 'Enter a person or company.'); return; }
        const lent=form.elements.direction.value==='owed'&&form.elements.recordLending.checked;
        const tracking=form.elements.direction.value==='owe'&&form.elements.trackWarranty.checked;
        if(!startDate && (!existing || existing.startDate||lent||tracking)){errorAt(dialog,tracking?'Choose the purchase date.':'Choose the debt date.');return;}
        if(startDate && existing?.payments.some(p=>p.date<startDate)){errorAt(dialog,'The debt date must be on or before the first payment.');return;}
        if(nextDue && nextDue<startDate){errorAt(dialog,'The next due date cannot be before the debt date.');return;}
        if (!Number.isSafeInteger(original) || original <= 0 || original > 100000000000) { errorAt(dialog, amountError()); return; }
        if (original < paid) { errorAt(dialog, 'The original amount cannot be less than the payments already recorded.'); return; }
        if (!Number.isSafeInteger(installment) || installment < 0 || installment > 100000000000) { errorAt(dialog, 'Enter a valid installment amount.'); return; }
        if (fixed && (!installment || installment>original || !nextDue)) {errorAt(dialog,'Choose a due date and an installment up to the original amount.');return;}
        const values = { name, categoryId:String(data.get('categoryId')||''), direction: existing?.direction || data.get('direction'), original, installment, frequency: data.get('frequency'), nextDue };
        if(startDate)values.startDate=startDate;
        if(lent){
          values.recordLending=true;
          if(!existing?.recordLending)values.postedAt=Date.now();
        }
        if(values.direction==='owe'){
          const purchase=window.CentletWarranty.debtPurchase(values);
          if(!await warranty.collect(purchase))return;
          if(purchase.warranty)values.warranty=purchase.warranty;
        }
        if (!await commitRecord(dialog,files,(next,attachments)=>{
          const debt=existing?next.debts.find(d=>d.id===existing.id):{id:store.id(),payments:[]};
          const changed=debt.nextDue!==nextDue || debt.frequency!==values.frequency || debt.installment!==installment;
          delete debt.warranty;
          delete debt.recordLending;
          Object.assign(debt,values,{attachments});
          delete debt.sampleBatch;
          store.updateSchedule(debt,changed);
          if(!existing) next.debts.push(debt);
        })) return;
        if(!existing){debtDirection=values.direction;debtQuery=debtCategory='';debtTab='open';}
        finish(dialog, existing ? 'Debt updated' : 'Debt added');
      });
    }, !existing);
  }
  function paymentForm(debtId, paymentId) {
    const debt = state().debts.find(item => item.id === debtId);
    const existing = debt && paymentId ? repayments(debt).find(item => item.id === paymentId) : null;
    if (!debt || (paymentId && !existing)) return;
    const max = remaining(debt) + (existing?.amount || 0);
    const restoreDebt=next=>restoreRecord(next.debts,debt.id,debt);
    const restoreTab=()=>{if(!recordView&&debtDirection===debt.direction)debtTab=remaining(debt)>0?'open':'settled';};
    editor({title:existing?'Edit payment':'Record payment',existing,prefix:'payment',submit:'Record payment',
      context:debt.name+' · '+(debt.direction==='owe'?'I owe':'Owed to me'),amount:existing?.amount||store.dueAmount(debt),
      categoryBlock:debt.direction==='owe'?'Debt payments':'Repaid me',date:existing?.date||(debt.startDate>today()?debt.startDate:today()),
      note:existing?.note,hint:'<p class="field-note" id="remaining-preview" aria-live="polite"></p>'},(dialog,form,files)=>{
      const amountField = dialog.querySelector('#payment-amount');
      const preview = () => { const entered = unitsFrom(amountField.value) || 0; dialog.querySelector('#remaining-preview').textContent = `Remaining after payment: ${state().currency} ${number(Math.max(0, max - entered))}`; };
      amountField.addEventListener('input', preview);
      preview();
      dialog.querySelector('[data-delete-payment]')?.addEventListener('click', async () => {
        if (!await ask({title:'Delete payment?',message:`Removing this payment will increase the remaining balance for ${debt.name} by ${money(existing.amount)}.`})) return;
        if (!await commitRecord(dialog,[],next => { const item = next.debts.find(value => value.id === debt.id); delete item.sampleBatch; store.updateSchedule(item); item.payments = item.payments.filter(payment => payment.id !== existing.id); store.updateSchedule(item); },undefined,dialog.querySelector('[data-delete-payment]'))) return;
        if(!recordView&&page==='debts')debtTab='open';
        finish(dialog, 'Payment deleted',existing.attachments?.length?null:restoreDebt,restoreTab);
      });
      dialog.querySelector('form').addEventListener('submit', async event => {
        event.preventDefault();
        const data = new FormData(event.target), amount = unitsFrom(data.get('amount')), date = String(data.get('date'));
        if (amount > max) { errorAt(dialog, 'The payment cannot be more than the remaining debt.'); return; }
        if (debt.startDate && date<debt.startDate) { errorAt(dialog,'The payment date cannot be before the debt date.'); return; }
        const values = { amount, date, note: String(data.get('note')).trim() };
        if (!await commitRecord(dialog,files,(next,attachments) => { values.attachments=attachments; const item = next.debts.find(value => value.id === debt.id); store.updateSchedule(item); const target=existing && item.payments.find(payment=>payment.id===existing.id);
          delete item.sampleBatch;
          if(target) Object.assign(target,values);
          else {
            item.payments.push({id:existing?.id||store.id(),postedAt:Date.now(),...values});
          }
          store.updateSchedule(item); })) return;
        if(!recordView&&page==='debts')debtTab=amount===max?'settled':'open';
        const undo=!existing?.attachments?.length&&!values.attachments.length?restoreDebt:null;
        finish(dialog,amount===max&&remaining(debt)>0?'Debt cleared · Balance paid in full':existing?'Payment updated':'Payment recorded',undo,restoreTab);
      });
    });
  }
  function categoryForm(categoryId) {
    const existing = state().categories.find(item => item.id === categoryId);
    const canRemove = existing && !store.initialState().categories.some(c=>c.id===categoryId)
      && state().categories.length>1 && ![...state().transactions,...state().subscriptions,...state().debts].some(t=>t.categoryId===categoryId);
    const initial=store.categoryStyle(existing);
    const choices=store.categoryIcons.map(({icon:key,label,color})=>`
      <label title="${label}" style="--tint:${color}">
        <input type="radio" name="icon" value="${key}" aria-label="${label}" ${initial.icon===key?'checked':''}>
        <span class="entry-icon">${icon(key)}<span class="icon-check">${icon('check')}</span></span>
      </label>`).join('');
    openDialog(existing ? 'Edit category' : 'Add category', `<form class="form-stack category-form">
      <div><label class="field-label" for="category-name">Category name</label>
        <div class="category-input">
          <span class="entry-icon" data-icon-preview></span>
          <input id="category-name" name="name" maxlength="35" value="${esc(existing?.name || '')}" placeholder="e.g. Travel" required>
        </div>
      </div>
      <div>
        <div class="field-label">Icon <span class="optional" data-icon-label></span></div>
        <div class="category-icons" role="radiogroup" aria-label="Category icon">${choices}</div>
      </div>
      <div class="form-error" role="alert"></div>
      <div class="form-actions">
        ${canRemove?'<button type="button" class="btn btn-danger" data-remove-cat>Delete</button>':''}
        <button type="button" class="btn" data-close>Cancel</button>
        <button class="btn btn-primary" type="submit">${existing ? 'Save changes' : 'Add category'}</button>
      </div></form>`, dialog => {
      const form=dialog.querySelector('form'),preview=form.querySelector('[data-icon-preview]');
      const picker=form.querySelector('.category-icons');
      function updatePreview(){
        const choice=store.categoryIcons.find(c=>c.icon===form.elements.icon.value);
        preview.style.setProperty('--tint',choice.color);
        preview.innerHTML=icon(choice.icon);
        form.querySelector('[data-icon-label]').textContent=choice.label;
      }
      picker.addEventListener('change',updatePreview);
      updatePreview();
      dialog.querySelector('[data-remove-cat]')?.addEventListener('click',async()=>{
        const hasBudgets=state().budgets?.some(r=>r.categoryId===categoryId);
        if(!await ask({title:'Delete category?',detail:hasBudgets?'This also removes its budget history.':'',message:`This permanently removes the unused category “${existing.name}”.`})) return;
        if(!await commitRecord(dialog,[],next=>{
          next.categories=next.categories.filter(c=>c.id!==categoryId);
          next.budgets=next.budgets.filter(r=>r.categoryId!==categoryId);
        },undefined,dialog.querySelector('[data-remove-cat]')))return;
        finish(dialog,'Category deleted');
      });
      form.addEventListener('submit', async event => {
        event.preventDefault();
        const name=form.elements.namedItem('name').value.trim();
        if (!name) { errorAt(dialog, 'Enter a category name.'); return; }
        if (state().categories.some(item => item.id !== categoryId && item.name.toLowerCase() === name.toLowerCase())) { errorAt(dialog, 'A category with that name already exists.'); return; }
        const id=categoryId||store.id(),values={name,...store.categoryStyle({icon:form.elements.icon.value})};
        if(!await commitRecord(dialog,[],next=>{
          if(existing)Object.assign(next.categories.find(c=>c.id===id),values);
          else next.categories.push({id,...values});
        }))return;
        const matches=name.toLowerCase().includes(categoryQuery.toLowerCase().trim());
        if(!matches)categoryQuery='';
        finish(dialog,existing?'Category updated':'Category added');
        // An edit in place keeps the current row under the pointer.
        if(existing&&matches)return;
        // Reveal new categories and those that no longer match the search.
        const list=root.querySelector('.category-window');
        const saved=list?.querySelector(`[data-id="${CSS.escape(id)}"]`);
        if(saved)list.scrollTop=saved.getBoundingClientRect().top-list.getBoundingClientRect().top-(list.clientHeight-saved.offsetHeight)/2;
      });
    });
  }
  async function changeCurrency(field) {
    const to=field.value,current=state(),from=current.currency;
    if(to===from||!currencies.includes(to))return;
    field.value=from;
    field.refreshChoice();
    if(!current.transactions.length&&!current.subscriptions.length&&!current.debts.length&&!current.budgets?.some(r=>r.amount)){
      if(await saveChange(next=>{next.currency=to;})){render();notify('Currency updated');}
      return;
    }
    const source=catalog.money(from),target=catalog.money(to);
    const example=current.transactions[0]?.amount||current.subscriptions[0]?.amount||current.debts[0]?.original||current.budgets.find(r=>r.amount).amount;
    const body=`<p class="cloud-help">This applies to all entries, budgets, subscriptions, debts and payments. Export a backup first if you need the original amounts.</p>
      <div class="currency-modes">
        <label><input type="radio" name="mode" value="keep" checked><span>Keep the numbers<small>100 ${from} becomes 100 ${to}</small></span></label>
        <label><input type="radio" name="mode" value="convert"><span>Convert all amounts<small>Enter your own exchange rate</small></span></label>
      </div>
      <label class="cloud-field" data-rate hidden><span class="field-label">Rate · 1 ${from} in ${to}</span>
        <input type="text" name="rate" inputmode="decimal" maxlength="25" autocomplete="off" placeholder="${from==='USD'&&to==='SAR'?'3.75':'Enter rate'}"></label>
      <div class="currency-example"><span>Example</span><strong aria-live="polite"></strong></div>
      <p class="cloud-help" data-rounding>Amounts are rounded to ${target.places?target.places+' decimal places':'whole units'} in ${to}. Rounding cannot be reversed.</p>`;
    const cloud=window.CentletCloud;
    openDialog(`Change ${from} to ${to}?`,cloud.formBody(body,'Switch to '+to,'<button type="button" data-close class="text-link">Cancel</button>'),dialog=>{
      const form=dialog.querySelector('form'),rate=form.elements.rate;
      const request=()=>({from,to,mode:form.elements.mode.value,rate:rate.value.trim().replace(',','.')});
      function preview(){
        const converting=form.elements.mode.value==='convert';
        form.querySelector('[data-rate]').hidden=!converting;
        form.querySelector('[data-rounding]').hidden=!converting&&target.places>=source.places;
        rate.disabled=!converting;
        const result=form.querySelector('.currency-example strong');
        const value=converting?request().rate:'1';
        errorAt(dialog,'');
        const submit=form.querySelector('[type=submit]');
        submit.disabled=true;
        result.textContent=source.format(example)+' '+from+' → … '+to;
        if(!value)return;
        try{
          const amount=catalog.conversion(from,to,value).convert(example);
          result.textContent=source.format(example)+' '+from+' → '+target.format(amount)+' '+to;
          submit.disabled=false;
        }catch(e){errorAt(dialog,e.message);}
      }
      form.addEventListener('input',preview);
      preview();
      cloud.bind(form,async()=>{
        if(current!==state())throw Error('Your records changed. Close this form and try again.');
        await store.changeCurrency(request());
        return ()=>finish(dialog,'Currency updated to '+to);
      });
    });
  }
  function validBackup(value) {
    const date = input => typeof input === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(input);
    const positive = input => Number.isSafeInteger(input) && input > 0 && input <= 100000000000;
    const str = input => typeof input === 'string' && input.length <= 300;
    const note = input=>input==null || (typeof input==='string' && input.length<=10000);
    if (!value || value.version !== 1 || !currencies.includes(value.currency) || !['light', 'dark', 'system'].includes(value.theme) || typeof value.incomeEnabled !== 'boolean') return false;
    if (![value.categories, value.transactions, value.subscriptions, value.debts].every(Array.isArray)) return false;
    if (value.budgetEnabled!==undefined&&typeof value.budgetEnabled!=='boolean') return false;
    if (value.budgets!==undefined&&(!Array.isArray(value.budgets)||!value.budgets.every(r=>r&&str(r.id)&&str(r.categoryId)
      &&['once','monthly'].includes(r.scope)&&/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(r.month)&&(r.amount===0||positive(r.amount))))) return false;
    if (!value.categories.length || !value.categories.every(cat => str(cat.id) && str(cat.name) && /^#[a-fA-F0-9]{6}$/.test(cat.color) && str(cat.icon))) return false;
    if (!value.transactions.every(item => str(item.id) && note(item.description) && (item.title===undefined || (str(item.title)&&item.title.length<=120)) && (item.categoryId==null || str(item.categoryId)) && positive(item.amount) && date(item.date) && ['expense', 'income'].includes(item.type) && note(item.note) && Array.isArray(item.attachments)&&window.CentletWarranty.valid(item))) return false;
    if (!value.subscriptions.every(sub => str(sub.id) && str(sub.name) && positive(sub.amount) && cycles.some(([k])=>k===sub.frequency) && (date(sub.nextDue) || (store.nonRecurring(sub.frequency) && sub.nextDue==='')) && str(sub.categoryId) && typeof sub.paused === 'boolean' && typeof sub.automatic === 'boolean')) return false;
    if (!value.debts.every(debt => str(debt.id) && (debt.categoryId==null || str(debt.categoryId)) && (debt.startDate===undefined||date(debt.startDate)) && str(debt.name) && ['owe', 'owed'].includes(debt.direction) && positive(debt.original) && Number.isSafeInteger(debt.installment) && debt.installment >= 0 && ['weekly', 'monthly', 'quarterly', 'yearly'].includes(debt.frequency) && (!debt.nextDue || date(debt.nextDue)) && (!debt.schedule || (date(debt.schedule.date) && Number.isSafeInteger(debt.schedule.paid))) && Array.isArray(debt.payments) && debt.payments.every(payment => str(payment.id) && positive(payment.amount) && date(payment.date) && note(payment.note)))) return false;
    if(!value.debts.every(d=>
      (d.warranty===undefined||(d.direction==='owe'&&window.CentletWarranty.valid(window.CentletWarranty.debtPurchase(d))))&&
      (d.recordLending===undefined||(d.direction==='owed'&&typeof d.recordLending==='boolean'&&(!d.recordLending||date(d.startDate))))&&
      d.payments.every(p=>p.warranty===undefined&&p.recordLending===undefined)))return false;
    return receipts.validAttachments(value);
  }
  async function importBackup(file,manager) {
    if (!file) return;
    try {

      if(file.size>80*1024*1024)throw Error('This file exceeds the 80 MiB account import limit. Ask your server operator about restoring a full backup.');
      const parsed = JSON.parse(await file.text());
      if (!validBackup(parsed)) throw new Error('This is not a valid Centlet backup.');
      const summary=`Entries · ${parsed.transactions.length}    Subscriptions · ${parsed.subscriptions.length}    Debts · ${parsed.debts.length}    ${parsed.currency}`;
      if (!manager.open || !await ask({title:'Restore backup?',action:'Restore',message:summary,
        detail:'This replaces your records, attachments and display preferences. Back up your account first to keep a copy.'})) return;
      parsed.budgets??=[];
      parsed.budgetEnabled??=false;
      await receipts.restore(parsed);
      budgetView=false;
      motion.dismiss(manager);
      resetFilters();
      applyTheme(); render(); reminders.schedule(); notify('Backup imported');
    } catch (error) {
      if(manager.open) await ask({title:'Couldn’t restore backup',action:'OK',
        message:error instanceof SyntaxError ? 'Could not read this backup file.' : error.message || 'Check your connection and try again.'});
    }
  }
  let dismissPopover;
  function topbarPopover(button,panel){
    const open=button.getAttribute('aria-expanded')==='true';
    dismissPopover?.(open);
    if(open)return;
    panel.classList.add('topbar-popover');
    document.body.append(panel);
    button.setAttribute('aria-expanded','true');
    button.setAttribute('aria-controls',panel.id);
    const events=new AbortController();
    const options={signal:events.signal};
    const close=(focus=false)=>{
      events.abort();
      panel.remove();
      button.setAttribute('aria-expanded','false');
      button.removeAttribute('aria-controls');
      dismissPopover=null;
      if(focus)button.focus({preventScroll:true});
    };
    dismissPopover=close;
    const position=()=>{
      const rect=button.getBoundingClientRect();
      const top=rect.bottom+9,center=rect.left+rect.width/2;
      const edge=Math.min(document.documentElement.clientWidth,document.body.getBoundingClientRect().right);
      const left=Math.max(10,Math.min(center-panel.offsetWidth/2,edge-panel.offsetWidth-10));
      Object.assign(panel.style,{top:top+'px',left:left+'px',maxHeight:'calc(100dvh - '+(top+16)+'px)'});
      panel.style.setProperty('--anchor',(center-left)+'px');
    };
    position();
    const away=e=>{if(!panel.contains(e.target)&&!button.contains(e.target))close();};
    document.addEventListener('pointerdown',away,options);
    document.addEventListener('focusin',away,options);
    document.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();close(true);}},options);
    window.addEventListener('resize',position,options);
    window.addEventListener('scroll',()=>close(),options);
    panel.querySelector('button').focus({preventScroll:true});
    return close;
  }
  function accountMenu(button,last=false){
    const panel=document.createElement('div');
    panel.id='account-popover';
    panel.setAttribute('role','menu');
    panel.setAttribute('aria-label','Account actions');
    panel.innerHTML=`<button role="menuitem" tabindex="-1">${icon('lock')}${appLock.enabled?'Lock now':'Set up app lock'}</button>
      <button role="menuitem" tabindex="-1">${icon('logout')}Sign out</button>`;
    const close=topbarPopover(button,panel);
    if(!close)return;
    const [lock,logout]=panel.querySelectorAll('button');
    if(last)logout.focus({preventScroll:true});
    lock.onclick=()=>{
      close(true);
      if(appLock.enabled)appLock.lock();
      else appLock.configure(openDialog,render,notify);
    };
    logout.onclick=()=>{close();window.CentletCloud.logout();};
    panel.onkeydown=e=>{
      if(e.key==='Tab'){close(true);return;}
      if(!['Home','End','ArrowUp','ArrowDown'].includes(e.key))return;
      e.preventDefault();
      (e.key==='Home'?lock:e.key==='End'?logout:e.target===lock?logout:lock).focus({preventScroll:true});
    };
  }
  root.addEventListener('keydown',e=>{
    if(e.target.matches('[data-action=account-menu]')&&['ArrowDown','ArrowUp'].includes(e.key)){
      e.preventDefault();accountMenu(e.target,e.key==='ArrowUp');
    }
  });
  function toggleAdd(show,focus=false) {
    const menu = root.querySelector('#add-menu');
    const add = root.querySelector('.dock-add');
    if (!menu || !add || add.dataset.action!=='add-new') return;
    menu.hidden=!show;
    add.setAttribute('aria-expanded',String(show));
    if(focus) (show?menu.querySelector('button'):add).focus({preventScroll:true});
  }
  document.addEventListener('pointerdown',e=>{
    if(!e.target.closest('.quick-menu,.dock-add')) toggleAdd(false);
  });
  document.addEventListener('keydown',e=>{
    if(root.querySelector('#add-menu')?.hidden!==false) return;
    if(e.key==='Escape') {e.preventDefault();toggleAdd(false,true);}
    if(['ArrowDown','ArrowUp'].includes(e.key)) {
      e.preventDefault();
      const buttons=[...root.querySelectorAll('#add-menu button')];
      buttons[(buttons.indexOf(e.target)+(e.key==='ArrowDown'?1:-1)+buttons.length)%buttons.length].focus();
    }
  });
  root.addEventListener('focusout',e=>{
    if(e.target.closest('.quick-menu,.dock-add') && e.relatedTarget && !e.relatedTarget.closest('.quick-menu,.dock-add')) toggleAdd(false);
  });
  // Only intercept a stationary touch. A normal scroll or second finger
  // cancels the gesture. Keyboard users can invoke the same sheet with Shift+F10.
  const quickRow='main .entry-row[data-action],main .group-heading';
  function quickActions(row){
    if(!row?.isConnected||document.querySelector('dialog[open]'))return;
    const {action,id,paymentId}=row.dataset;
    const tx=action==='edit-entry'?transaction(id):null;
    const debt=action==='edit-payment'?state().debts.find(r=>r.id===id):null;
    const sub=tx?.subscriptionId&&state().subscriptions.find(r=>r.id===tx.subscriptionId);
    const opts=[];
    const add=(name,symbol,run)=>opts.push({name,symbol,run});
    const show=()=>row.click();
    if(tx||debt){
      add(tx&&!tx.subscriptionId?'Edit entry':'Edit payment','edit',show);
      const item=tx||debt.payments.find(p=>p.id===paymentId);
      if(item?.attachments?.length)add('View attachments','paperclip',()=>receipts.preview(item.attachments,0));
      if(tx?.warranty)add('View warranty','shield',()=>warranties.detail(id));
      if(debt?.warranty)add('View warranty','shield',()=>warranties.detail(window.CentletWarranty.debtPurchase(debt).id));
      if(!recordView&&debt)add('View debt','layers',()=>debtDetail(id));
      if(!recordView&&sub)add('View subscription','calendar',()=>subscriptionDetail(sub.id));
      if(!categoryView&&!recordView&&tx?.type==='expense'&&tx.categoryId&&tx.date.startsWith(month))
        add('View category','groups',()=>openCategory(tx.categoryId));
      if(tx&&!tx.subscriptionId)add('Delete entry','delete',()=>{entryForm(id);dialogRoot.querySelector('[data-delete-entry]')?.click();});
    }else if(action==='warranty-detail'){
      add('View warranty','shield',show);
      const files=warranties.lookup(id)?.attachments;
      if(files?.length)add('View receipt','paperclip',()=>receipts.preview(files,0));
      add(window.CentletWarranty.fromDebt(id)?'Edit debt':'Edit expense','edit',()=>warranties.edit(id));
    }else if(action==='subscription-detail'){
      const sub=state().subscriptions.find(r=>r.id===id);
      add('View subscription','calendar',show);
      if(sub?.nextDue&&!sub.paused)add('Mark paid','check',()=>markPaid(id));
      if(sub?.nextDue)add('Edit subscription','edit',()=>subscriptionForm(id));
    }else if(action==='debt-detail'){
      add('View debt','layers',show);
      const debt=state().debts.find(d=>d.id===id);
      if(debt.warranty)add('View warranty','shield',()=>warranties.detail(window.CentletWarranty.debtPurchase(debt).id));
      if(remaining(debt))add(debt.direction==='owe'?'Record payment':'Record receipt','plus',()=>paymentForm(id));
      add('Edit debt','edit',()=>debtForm(id));
    }else if(action==='category-detail'){
      add('View category','groups',show);
      if(!debtGroup(id)&&row.dataset.flow!=='income')add('Add entry','plus',()=>entryForm(null,false,id));
    }else return;
    openDialog('Quick actions',`<div class="choice-list quick-actions">${opts.map(({name,symbol},i)=>`<button type="button" data-quick="${i}" class="${symbol==='delete'?'cash-out':''}"><span class="entry-icon">${icon(symbol)}</span>${name}</button>`).join('')}</div>`,dialog=>{
      dialog.querySelectorAll('[data-quick]').forEach(b=>b.onclick=()=>motion.dismiss(dialog,opts[b.dataset.quick].run));
    });
  }
  let hold,suppressRelease=false;
  function cancelHold(){clearTimeout(hold?.timer);hold=null;}
  // The original touch can end over the newly opened sheet or its backdrop.
  // Swallow just its synthesized click, before either can act on it.
  document.addEventListener('pointerdown',()=>{
    cancelHold();suppressRelease=false;
  },{capture:true,passive:true});
  document.addEventListener('click',e=>{
    if(!suppressRelease||!e.detail)return;
    suppressRelease=false;
    e.preventDefault();e.stopImmediatePropagation();
  },true);
  root.addEventListener('pointerdown',e=>{
    if(e.pointerType!=='touch'||!e.isPrimary)return;
    const row=e.target.closest(quickRow);
    if(!row)return;
    hold={x:e.clientX,y:e.clientY,timer:setTimeout(()=>{
      hold=null;suppressRelease=true;quickActions(row);
    },485)};
  },{passive:true});
  root.addEventListener('pointermove',e=>{
    if(hold&&Math.hypot(e.clientX-hold.x,e.clientY-hold.y)>9)cancelHold();
  },{passive:true});
  for(const event of ['pointercancel','pointerup'])document.addEventListener(event,cancelHold,{passive:true});
  root.addEventListener('contextmenu',e=>{
    if(e.target.closest(quickRow)&&(hold||suppressRelease||e.pointerType==='touch'))e.preventDefault();
  });
  root.addEventListener('keydown',e=>{
    const row=e.target.closest(quickRow);
    if(row&&(e.key==='ContextMenu'||(e.shiftKey&&e.key==='F10'))){e.preventDefault();quickActions(row);}
  });
  root.addEventListener('click', async event => {
    if (ignoreClick && event.detail) { ignoreClick = false; return; }
    if(!event.target.closest('[data-action="add-new"]')) toggleAdd(false,!!event.target.closest('.quick-menu'));
    // Closing on blur can move a neighboring view switch between press and release.
    const openSearch=root.querySelector('.compact-search.is-open');
    if(openSearch&&!openSearch.contains(event.target)&&!openSearch.querySelector('input').value)expandSearch(openSearch,false);
    const search=event.target.closest('[data-search-toggle],[data-close-search]');
    if(search) {
      const box=search.parentElement;
      if(search.hasAttribute('data-close-search')) closeSearch(box);
      else expandSearch(box,true);
      return;
    }
    const editBudget=event.target.closest('[data-budget-id]');
    if(editBudget&&state().budgetEnabled){
      budgets.edit(editBudget,page==='settings'?today().slice(0,7):month);
      return;
    }
    const pageButton = event.target.closest('[data-page]');
    if (pageButton) {
      const samePage=page===pageButton.dataset.page;
      page = pageButton.dataset.page;
      chart = 0;
      fullUpcoming = false;
      resetFilters();
      render(event.detail ? null : `.nav-link[data-page="${page}"]`);
      if(samePage)scroller()?.scrollTo({top:0,behavior:'instant'});
      return;
    }
    const button = event.target.closest('[data-action]');
    if (!button) return;
    const action = button.dataset.action;
    const focus = event.detail ? null : `[data-action="${action}"]`;
    if (action === 'previous-month' || action === 'next-month') {
      const direction = action === 'next-month' ? 1 : -1;
      changeMonth(store.addMonths(month + '-01', direction).slice(0,7),focus);
    }
    else if(action==='record-back')closeRecord();
    else if(recordView&&['edit-plan','pay-plan','pause-plan','delete-plan'].includes(action))planAction(action);
    else if(action==='category-detail')openCategory(button.dataset.id,button.dataset.flow==='income');
    else if(action==='category-back')closeCategory();
    else if(action==='category-add')entryForm(null,false,categoryView.id);
    else if(action==='compare-month')monthly.compare(month);
    else if(action==='monthly-pdf'){
      const scope=sliceId?{name:category(sliceId).name,entries:allActivity().filter(t=>t.type==='expense'&&t.categoryId===sliceId)}:null;
      monthly.preview(month,1,undefined,undefined,scope);
    }
    else if(action==='budget-summary')monthly.preview(month,1,undefined,undefined,categorySelection());
    else if (action === 'warranty-detail') warranties.detail(button.dataset.id);
    else if (action === 'expand-report'||action==='all-warranties') window.CentletInsights({state,month,chart:action==='all-warranties'?3:chart,
      sliceId:action==='all-warranties'?null:sliceId,budgets,monthly,warranties,budgetView:action!=='all-warranties'&&showingBudget(),icon,esc,number,money,formatDate,openDialog,pickers,entryForm});
    else if (action === 'account-menu') accountMenu(button);
    else if (action === 'theme') {
      const dark = document.documentElement.dataset.theme === 'dark';
      if(await saveChange(next=>{next.theme=dark?'light':'dark';}))changeAppearance(focus);
    }
    else if (action === 'chart-prev' || action === 'chart-next' || action === 'chart') {
      const next = action === 'chart' ? Number(button.dataset.index) : chart + (action === 'chart-prev' ? -1 : 1);
      switchChart(next, Math.sign(next-chart), !focus ? null : action === 'chart' ? '.pip[aria-pressed="true"]' : focus);
    }
    else if (action === 'slice') {
      const index = Number(button.dataset.index);
      const slice = homeReport().slices[index];
      if (!slice) return;
      const target = button.matches('.legend-row') ? `.legend-row[data-index="${index}"]` : focus && `.slice[data-index="${index}"]`;
      selectSlice(slice.id === sliceId ? null : slice.id, target);
    }
    else if (action === 'clear-slice') selectSlice(null, focus && '.pip[aria-pressed="true"]');
    else if (action === 'all-activity') {
      fullActivity = !fullActivity;
      activityQuery = '';
      activityType = 'all';
      activityCategory='';
      render(focus);
    }
    else if (action === 'all-upcoming') { fullUpcoming = !fullUpcoming; render(focus); }
    else if(action==='browse-months') {
      window.CentletHistory.browse({
        ledger:state(),selected:month,openDialog,icon,close:motion.dismiss,
        choose:key=>changeMonth(key,'.month-title')
      });
    }
    else if(action==='toggle-settings') toggleSettings(button);
    else if(action==='browse-logs') window.CentletCloud.showLogs(openDialog,icon);
    else if(action==='add-new') toggleAdd(root.querySelector('#add-menu').hidden,!event.detail);
    else if(action==='toggle-day'){
      const day=button.dataset.date;
      if(closedDays.has(day))closedDays.delete(day);else closedDays.add(day);
      button.setAttribute('aria-expanded',String(!closedDays.has(day)));
      shadeEdges(scroller());
      if(button.getBoundingClientRect().top<scroller().getBoundingClientRect().top){
        button.scrollIntoView({block:'start',behavior:'instant'});
      }
    }
    else if(action==='expense-tab' || action==='expense-view') {
      if (button.classList.contains('active')) return;
      motion.selectTab(button.parentElement,button.dataset.tab);
      if (action==='expense-tab') {
        const switchingCoverage=expenseTab==='warranties'||button.dataset.tab==='warranties';
        closedDays.clear();
        expenseTab=button.dataset.tab;
        const clearSource=expenseTab==='income'&&transactionSource==='subscriptions';
        if(clearSource)transactionSource='all';
        if(switchingCoverage||clearSource){
          render(`[data-action="expense-tab"][data-tab="${expenseTab}"]`);
          startResults();
          return;
        }
        alignExpenseTabs();
      } else {
        expensesGrouped=button.dataset.tab==='category';
      }
      motion.animateList(refreshActivity());
      rememberView();
    }
    else if(action==='debt-direction') {debtDirection=button.dataset.tab;closedDays.clear();render();startResults();}
    else if(action==='debt-tab') {debtTab=button.dataset.tab;closedDays.clear();render();startResults();}
    else if(action==='filter-category') {
      const plans=page==='subscriptions',loans=page==='debts';
      const transactionList=page==='expenses';
      const cats=plans?state().categories:store.spendingCategories(state(),loans||transactionList||activityType!=='expense');
      pickers.categoryPicker(button,plans?planCategory:loans?debtCategory:activityCategory,(value,source)=>{
        if(plans) planCategory=value;
        else if(loans)debtCategory=value;
        else{
          activityCategory=value;
          if(source){
            transactionSource=source;
            if(source==='subscriptions'&&expenseTab==='income')expenseTab='all';
          }
        }
        closedDays.clear();
        render('.filter-field');
        startResults();
      },{filter:true,cats:loans?cats.filter(c=>c.id!==store.lendingCategory.id):cats,
        sourceTabs:transactionList?statusTabs('source',sources,transactionSource,'Transaction source'):''});
    }
    else if (action === 'add-entry') entryForm(null,false,categoryView&&!debtGroup(categoryView.id)?categoryView.id:'');
    else if (action === 'edit-entry') entryForm(button.dataset.id);
    else if (action === 'edit-payment') paymentForm(button.dataset.id,button.dataset.paymentId);
    else if (action === 'add-subscription') subscriptionForm();
    else if (action === 'subscription-detail') subscriptionDetail(button.dataset.id);
    else if (action === 'subscription-tab') { subscriptionTab = button.dataset.tab; paymentFilter='all';closedDays.clear();render();startResults(); }
    else if (action === 'payment-filter') { paymentFilter=button.dataset.tab;closedDays.clear();render();startResults(); }
    else if (action === 'add-debt') debtForm();
    else if (action === 'debt-detail') debtDetail(button.dataset.id);
    else if (action === 'rename-category') categoryForm(button.dataset.id);
    else if (action === 'add-category') categoryForm();
    else reminders.action(action,button);
  });
  root.addEventListener('input', event => {
    if(event.target.id==='category-search') {
      categoryQuery=event.target.value;
      root.querySelector('.category-window').innerHTML=categoryRows();
    }
    if(event.target.id==='plan-search'||event.target.id==='debt-search') {
      closedDays.clear();
      const isPlan=event.target.id==='plan-search';
      if(isPlan) planQuery=event.target.value;
      else debtQuery=event.target.value;
      const panel=root.querySelector('main .records');
      const template=document.createElement('template');
      template.innerHTML=isPlan?subscriptions():debts();
      for(const selector of ['.unit','.entry-list']) panel.querySelector(selector).replaceWith(template.content.querySelector(selector));
      startResults();
    }
    if (event.target.id === 'activity-search') {
      closedDays.clear();
      activityQuery = event.target.value;
      clearTimeout(searchTimer);
      if(allActivity().length>250)searchTimer=setTimeout(refreshActivity,100);
      else refreshActivity();
    }
  });
  root.addEventListener('change', async event => {
    const target = event.target;
    if (target.id === 'activity-type') { activityType = target.value; activityCategory=''; render('#activity-type'); }
    else if (target.id==='reminder-zone') reminders.changeZone(target.value);
    else if (target.id==='reminder-days') {reminders.changeDays(target.value);}
    else if(target.id==='setting-theme'){
      const theme=target.value;
      if(await saveChange(next=>{next.theme=theme;})){changeAppearance();notify('Appearance updated');}
      else {target.value=state().theme;target.refreshChoice?.();}
    }
    else if (target.id === 'setting-currency') changeCurrency(target);
    else if(target.id==='setting-budget'||target.id==='setting-income'){
      const budget=target.id==='setting-budget',key=budget?'budgetEnabled':'incomeEnabled';
      const enabled=target.checked;
      target.disabled=true;
      const saved=await saveChange(next=>{next[key]=enabled;});
      target.disabled=false;
      target.checked=!!state()[key];
      if(!saved)return;
      if(budget)budgetView=false;
      renderInPlace();
      if(!budget)notify('Income setting updated');
    }
    else if(target.id==='budget-view'){
      budgetView=target.checked;
      sliceId=null;
      const toggle=target.closest('.budget-toggle');
      renderKeepingLegend();
      // Keep the live switch so the thumb can complete its transition.
      root.querySelector('.budget-toggle').replaceWith(toggle);
      target.focus({preventScroll:true});
      if(!matchMedia('(prefers-reduced-motion: reduce)').matches){
        for(const node of root.querySelectorAll('.dashboard .dial,.dashboard .legend,.dashboard .metrics')){
          node.animate([{opacity:.28,transform:'translateY(4px)'},{opacity:1,transform:'none'}],
            {duration:270,easing:'cubic-bezier(.2,.8,.2,1)'});
        }
      }
    }
  });
  matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => { if (state().theme === 'system') changeAppearance(); });
  async function boot() {
    resumeView();
    applyTheme();
    try {
      let count=0;
      if(store.hasRenewals())await receipts.commit([],()=>store.update(next=>{count=store.recordAutomatic(next);}));
      render();
      if (count) notify(`${count} due renewal${count === 1 ? '' : 's'} recorded`);
    } catch (error) {
      render();
      notify('Renewals not confirmed. Reconnect and reload to check.');
    }
    window.CentletCloud.reveal(()=>{
      root.inert=false;
      reminders.start();
      if (page === 'settings' && backupTab) window.CentletCloud.showBackups(backupTab);
    });
  }
  boot();
})();
