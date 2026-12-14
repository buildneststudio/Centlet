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
  let fullActivity = false;
  let fullUpcoming = false;
  let subscriptionTab = 'active', paymentFilter = 'all';
  let activityQuery = '';
  let activityType = 'all';
  let activityCategory = '', planCategory = '', categoryQuery = '';
  let debtTab = 'open', debtDirection = 'owe', expenseTab = 'all';
  let planQuery = '', debtQuery = '';
  const openSettings = new Set();
  let backupTab = null;
  const catalog = window.CentletCurrencies;
  const currencies = catalog.codes;
  let toastTimer;
  const motion = window.CentletMotion;
  const appLock = window.CentletLock;

  const {icon,esc} = window.CentletCloud;
  const state = () => store.get();
  const transaction = id => state().transactions.find(t=>t.id===id);
  const repayments = debt => debt.payments;
  function changeMonth(key,focus) {
    const direction=key>month?1:-1;
    month=key;
    sliceId=null;
    render(focus,direction);
  }
  function category(id) {
    if(id===store.paymentCategory.id)return store.paymentCategory;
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
  const cycles = [['weekly','Weekly'], ['monthly','Monthly'], ['quarterly','Quarterly'], ['yearly','Annually'], ['once','One time']];
  const frequencyLabel = freq => cycles.find(([k])=>k===freq)?.[1] || '';
  const receipts = window.CentletReceipts;
  const pickers = window.createPickers({store,icon,esc,formatDate});
  const budgets=window.CentletBudgets.create({state,icon,esc,number,money,unit,pickers,render:renderKeepingLegend,notify,amountError,ask});
  const reminders = window.createReminders({store,esc,icon,notify,render,openDialog,upcomingItems,upcomingRow,topbarPopover,
    openItem:(action,id)=> action==='subscription-detail' ? subscriptionDetail(id) : debtDetail(id)});
  const categoryFilter = id => {
    const label=id ? 'Filter by category, '+esc(category(id).name) : 'Filter by category';
    return `<button class="icon-button tool-button filter-field ${id?'is-filtered':''}" data-action="filter-category"
      aria-haspopup="dialog" aria-label="${label}" title="${label}">${icon('list')}</button>`;
  };
  const nav = [ ['overview', 'Home', 'home'], ['expenses', 'Expenses', 'wallet'], ['subscriptions', 'Subscriptions', 'calendar'], ['debts', 'Debts', 'layers'] ];

  // Use this history entry only. Neither the URL nor shared storage needs
  // account identifiers, search text, form values or actions to resume a view.
  function rememberView() {
    const view = {page, month, theme:state().theme};
    if (page === 'overview') view.chart = chart;
    if (page === 'expenses') view.expenseTab = expenseTab;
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
    if (['personal','subscriptions'].includes(view.expenseTab)) expenseTab = view.expenseTab;
    if (['paused','completed'].includes(view.subscriptionTab)) subscriptionTab = view.subscriptionTab;
    if (['due','paid'].includes(view.paymentFilter)) paymentFilter = view.paymentFilter;
    if (view.debtDirection === 'owed') debtDirection = 'owed';
    if (view.debtTab === 'settled') debtTab = 'settled';
    if (page === 'settings' && Array.isArray(view.sections)) {
      for (const id of ['cloud-account','preferences','reminders','category-settings','backups','logs']) {
        if (view.sections.includes(id)) openSettings.add(id);
      }
      if (openSettings.has('backups') && ['saved','automatic'].includes(view.backupTab)) backupTab = view.backupTab;
    }
  }

  function notify(message) {
    toastNode.textContent = message;
    toastNode.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastNode.classList.remove('show'), 3000);
  }
  function save(change) {
    try { store.update(change); return true; }
    catch (error) { console.error(error); return false; }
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
        ${page === 'overview' && chart === 2 ? '<div class="current-label">Current balances</div>' : ['overview','expenses'].includes(page) ? monthPicker() : ''}
        <div class="utilities">
          <button class="icon-button lock-now" data-action="account-menu" title="App lock and sign out" aria-label="App lock and sign out" aria-haspopup="menu" aria-expanded="false">${icon('lock')}</button>
          ${reminders.bell()}
          <button class="icon-button" data-action="theme" aria-label="Switch to ${dark ? 'light' : 'dark'} mode">${icon(dark ? 'sun' : 'moon')}</button>
          <button class="icon-button ${page === 'settings' ? 'chosen' : ''}" data-page="settings" aria-label="Settings">${icon('settings')}</button>
        </div>
      </header>
      <main>${page==='overview'?reminders.prompt():''}${content}</main>
      <div class="dock">
        <nav class="bottom-nav" aria-label="Main navigation"><span class="nav-lens" aria-hidden="true"></span>${links}</nav>
        <div class="quick-menu" id="add-menu" role="group" aria-label="Add new" hidden>
          <button data-action="add-entry"><span class="entry-icon" style="--tint:#347aff">${icon('wallet')}</span>Add expense</button>
          <button data-action="add-subscription"><span class="entry-icon" style="--tint:#0cb99c">${icon('calendar')}</span>Add subscription</button>
          <button data-action="add-debt"><span class="entry-icon" style="--tint:#9973fa">${icon('layers')}</span>Add debt</button>
        </div>
        <button class="dock-add" data-action="add-${add}" aria-label="Add ${add}">${icon('plus')}<span>Add ${add}</span></button>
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
  // Bound the number of live DOM nodes without changing the totals or
  // limiting search to the visible page. Each list can page independently.
  const lists=new Map();
  function listRows(key,items,row){
    const {top,body}=pageList(key,items,row);
    return top+body;
  }
  const toolbarPager=top=>`<div class="toolbar-pages">${top}</div>`;
  function pageList(key,items,row){
    const size=50;
    if(items.length<=size) {
      lists.delete(key);
      return {top:'',body:items.map(row).join('')};
    }
    const last=Math.floor((items.length-1)/size);
    const build=index=>{
      const start=index*size,end=Math.min(start+size,items.length);
      const jump=(target,label,glyph)=>`<button type="button" class="icon-button" data-list="${key}" data-jump="${target}"
        aria-label="${label} page" ${index===target?'disabled':''}>${icon(glyph)}</button>`;
      const format=n=>n.toLocaleString('en-US');
      const range=start+1===end ? format(end) : `${format(start+1)}–${format(end)}`;
      const controls=`<div class="list-pages" role="group" aria-label="Page navigation">
        ${jump(0,'First','first')}${jump(Math.max(index-1,0),'Previous','left')}
        <span>${range} of ${format(items.length)}</span>
        ${jump(Math.min(index+1,last),'Next','right')}${jump(last,'Last','last')}</div>`;
      return {top:controls,body:items.slice(start,end).map(row).join('')+controls};
    };
    lists.set(key,build);
    return build(0);
  }
  document.addEventListener('click',event=>{
    const button=event.target.closest('[data-jump]');
    if(!button) return;
    const panel=button.closest('.ledger-panel,.records');
    const list=button.closest('.entry-list') || panel?.querySelector('.entry-list');
    const toolbar=panel?.querySelector('.toolbar-pages');
    const build=lists.get(button.dataset.list);
    if(!list||!build)return;
    const label=button.getAttribute('aria-label');
    const {top,body}=build(Number(button.dataset.jump));
    if(toolbar) toolbar.innerHTML=top;
    list.innerHTML=(toolbar?'':top)+body;
    list.scrollTop=0;
    const parent=list.closest('.dialog-content');
    if (parent) {
      if(list.getBoundingClientRect().top<parent.getBoundingClientRect().top+60) list.scrollIntoView({block:'nearest'});
    } else {
      const anchor=panel?.querySelector('.toolbar .list-tools') || list;
      if(anchor.getBoundingClientRect().top<0) {
        if(panel) window.scrollTo(0,0);
        else list.scrollIntoView({block:'start'});
      }
    }
    const controls=toolbar||list;
    if(!event.detail) (controls.querySelector(`[aria-label="${label}"]:enabled`)||controls.querySelector('button:enabled'))?.focus({preventScroll:true});
  });
  let activityCache;
  function allActivity() {
    const data=state();
    if(activityCache?.data===data && activityCache.key===month) return activityCache.rows;
    const rows=Array.from(reports.cashEntries(data,month+'-01',month+'-31'),
      item=>({...item,activityType:item.activityType||item.type}));
    rows.sort((a,b)=>b.date.localeCompare(a.date));
    activityCache={data,key:month,rows};
    return rows;
  }
  const shortDate = date => date === today() ? 'Today' : date === store.addDays(today(), -1) ? 'Yesterday' :
    store.parseDate(date).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  function activityRow(item, compact = false) {
    const isDebt = item.activityType === 'debt';
    const incoming = item.type === 'income';
    const cat = isDebt ? { name: incoming ? 'Debt received' : 'Debt payment', icon: 'layers' } :
      incoming && !item.categoryId ? { name:'Income', icon:'income' } : category(item.categoryId);
    const sample = item.sampleBatch && !item.description?.endsWith('· Sample');
    const suffix = sample ? ' · Sample' : item.automatic ? (item.confirmed?' · Confirmed':' · Automatic') : item.subscriptionId && cat.id!=='subscriptions' ? ' · Subscription' : '';
    const color = cat.color || (incoming ? '#119b58' : store.paymentCategory.color);
    const action = isDebt ? `data-action="edit-payment" data-id="${esc(item.debtId)}" data-payment-id="${esc(item.id)}"` : `data-action="edit-entry" data-id="${esc(item.id)}"`;
    return `<button class="entry-row ${compact ? 'compact-row' : ''}" ${action}>
      <span class="entry-icon" style="--tint:${color}">${icon(cat.icon)}</span>
      <span class="entry-copy"><span class="entry-title">${esc(item.description?.split('\n')[0] || cat.name)}${sample && compact?'<small class="sample-label">Sample</small>':''}${item.attachments?.length ? icon('paperclip') : ''}</span>
      ${compact ? '' : `<span class="entry-meta">${esc(cat.name)}${suffix}</span>`}</span>
      ${compact ? `<time datetime="${esc(item.date)}">${shortDate(item.date)}</time>` : ''}
      <span class="entry-amount ${incoming?'cash-in':'cash-out'}"><span class="flow-label">${incoming?'Incoming':'Outgoing'} </span>${icon(incoming?'incoming':'outgoing','flow-arrow')}${number(item.amount)}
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
    ['debts', 'Debts', 'Open debts', 'Outstanding balances', 'No open debts.']
  ];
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
      const value = chart === 2 ? slice.amount + ' open' : money(slice.amount);
      return `<g role="button" tabindex="0" data-action="slice" data-index="${i}" aria-pressed="${selected}"
        aria-label="${esc(slice.name)}, ${value}" class="slice ${selection && !selected ? 'faded' : ''}">
        <path d="${path}" fill="${slice.color}"/><path d="${path}" fill="url(#polish)" pointer-events="none"/>
      </g>`;
    }).join('');
    const value = selection?.amount ?? report.total;
    const display = chart === 2 ? String(value) : number(value);
    return `<div class="chart-area" role="group" aria-label="${title} chart, ${chart + 1} of 3" aria-roledescription="carousel">
      ${!chart&&state().budgetEnabled?`<label class="budget-toggle"><span class="switch"><input type="checkbox" id="budget-view" role="switch" autocomplete="off" ${allowances?'checked':''}><span></span></span>Budget</label>`:''}
      <button class="icon-button expand-report" data-action="expand-report" title="Open reports" aria-label="Open ${title} report">${icon('expand')}</button>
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
          <span title="${esc(selection?.name || label)}">${esc(selection?.name || label)}</span>
          <strong style="--digits:${Math.max(8,display.length)}">${display}</strong>
          <small>${chart === 2 ? (value === 1 ? 'account' : 'accounts') : esc(state().currency)}</small>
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
    if (chart === 2 || (!chart && !state().incomeEnabled)) return '';
    const pairs = chart === 0 ? [['income','Income',report.income], ['wallet','Remaining',report.income-report.total]] :
      [['income','Recorded',report.recorded], ['calendar','Scheduled',report.scheduled]];
    return `<div class="metrics">${pairs.map(([glyph,label,value]) => `<div class="metric">
      <span>${icon(glyph)}${label}</span><strong style="--digits:${number(value).length}">${number(value)}</strong></div>`).join('')}</div>`;
  }
  function legend(report, selection) {
    const rows = report.slices.map((slice, i) =>
      `<button class="legend-row" style="--tint:${slice.color}" data-action="slice" data-index="${i}" aria-pressed="${slice === selection}">
        ${icon(slice.icon)}<span class="label" title="${esc(slice.name)}">${esc(slice.name)}</span>
        <span class="share">${chart === 2 ? slice.amount + ' open' : (slice.amount / report.total * 100).toFixed(1) + '%'}</span>
        <b>${number(slice.balance ?? slice.amount)}</b>
      </button>`).join('');
    const showShare=!chart&&state().budgetEnabled;
    return `<div class="legend ${showShare?'budget-legend':''}">
      <div class="panel-header"><h2>${report.byFrequency ? 'By renewal frequency' : chartTypes[chart][3]}</h2><span class="unit">${esc(state().currency)}</span></div>
      ${chart === 2 ? `<span class="mobile-unit">Balances in ${esc(state().currency)}</span>` : ''}
      ${showShare?'<div class="budget-head"><span>Category</span><span>Share</span><span>Spent</span></div><div class="budget-scroll">':''}
      ${rows || `<p class="empty">${chartTypes[chart][4]}</p>`}
      ${showShare?'</div>':''}
    </div>`;
  }
  const link = (text, action) => `<button class="text-link" data-action="${action}">${text}${icon('right')}</button>`;
  function detailRow(item) {
    if (item.scheduled) return upcomingRow(item);
    if (item.activityType) return activityRow(item, chart === 0);
    return `<button class="entry-row" data-action="debt-detail" data-id="${esc(item.id)}">
      <span class="entry-icon">${icon('layers')}</span>
      <span class="entry-copy"><span class="entry-title">${esc(item.name)}</span>
        <span class="entry-meta">${item.direction === 'owe' ? 'I owe' : 'Owed to me'}${item.nextDue ? ' · ' + formatDate(item.nextDue) : ''}</span></span>
      <span class="entry-amount ${item.direction==='owe'?'cash-out':'cash-in'}">${number(item.amount)}</span></button>`;
  }
  function activityPanel() {
    const onHome = page === 'overview';
    const expanded = !onHome || fullActivity;
    let rows = allActivity();
    if (!onHome) {
      rows = rows.filter(item => item.type === 'expense');
      if (expenseTab !== 'all') rows = rows.filter(item => !!item.subscriptionId === (expenseTab === 'subscriptions'));
    }
    if (expanded) {
      if (activityCategory) rows = rows.filter(item=>item.categoryId === activityCategory);
      if (onHome && activityType !== 'all') rows = rows.filter(item =>
        activityType==='debt' ? item.activityType==='debt' : item.type===activityType);
      const query = activityQuery.trim().toLowerCase();
      if (query) rows = rows.filter(item => `${item.description || ''} ${item.note || ''} ${item.categoryId ? category(item.categoryId).name : ''}`.toLowerCase().includes(query));
    }
    const records=pageList('activity',expanded ? rows : rows.slice(0,6),item=>activityRow(item,!expanded));
    const filters = [['all','All activity'],['expense','Expenses'],['income','Income'],['debt','Debt payments']];
    return `<section class="panel list-panel activity-panel ${onHome ? '' : 'ledger-panel'} ${expanded ? 'expanded' : ''}">
      <div class="panel-header">
        <h2>${onHome ? (expanded ? 'All activity' : 'Recent activity') : 'Expenses'}</h2>
        ${onHome ? link(expanded ? 'Show less' : 'View all','all-activity') : `<span class="unit">${rows.length.toLocaleString('en-US')} · ${esc(state().currency)} ${number(rows.reduce((n,r)=>n+r.amount,0))}</span>`}
      </div>
      ${expanded ? `<div class="toolbar">
        ${onHome?'':statusTabs('expense-tab',[['all','All'],['personal','Personal expenses'],['subscriptions','Subscriptions']],expenseTab)}
        ${onHome?'':toolbarPager(records.top)}
        <div class="list-tools">
        ${searchField('activity-search',onHome?'activity':'expenses',activityQuery)}
        ${onHome ? `<select id="activity-type" aria-label="Filter activity">${selectOptions(filters,activityType)}</select>` : ''}
        ${!onHome || activityType!=='debt' ? categoryFilter(activityCategory) : ''}</div>
      </div>` : ''}
      <div class="entry-list">${rows.length ? (onHome?records.top:'')+records.body : '<p class="empty">No matching entries this month.</p>'}</div>
    </section>`;
  }
  function overview() {
    const report = reports[chartTypes[chart][0]](state(), month);
    const selection = report.slices.find(item => item.id === sliceId);
    if (!selection) sliceId = null;
    const upcoming = upcomingItems();
    const allowances=showingBudget()?window.CentletBudgets.limits(state(),month):null;
    const metrics = allowances?budgets.summary(report,allowances.get('')):summary(report);
    return `<div class="home ${selection ? 'filtered' : ''} ${chart === 0 ? 'spending' : ''}">
      <section class="dashboard panel ${metrics ? '' : 'no-metrics'} ${!chart&&state().budgetEnabled?'budget-ready':''}" aria-label="Summary">
        ${dial(report,selection,allowances)}${metrics}${allowances?budgets.legend(report,allowances):legend(report,selection)}
      </section>
      <div class="overview-bottom">
        ${selection ? `<section class="panel list-panel matches" aria-live="polite">
          <div class="panel-header"><h2>${esc(selection.name)}</h2><button class="text-link" data-action="clear-slice">Show all ${icon('close')}</button></div>
          <div class="entry-list">${listRows('matching',selection.rows,detailRow)}</div>
        </section>` : ''}
        ${selection ? '' : chart === 2 ? `<section class="panel list-panel"><div class="panel-header"><h2>Open debts</h2><button class="text-link" data-page="debts">View all ${icon('right')}</button></div>
          <div class="entry-list">${listRows('balances',report.slices.flatMap(group => group.rows),detailRow) || '<p class="empty">No open debts.</p>'}</div></section>` : activityPanel()}
        <section class="panel list-panel upcoming">
          <div class="panel-header"><h2>${fullUpcoming ? 'Payment schedule' : 'Upcoming'}</h2>${upcoming.length ? link(fullUpcoming ? 'Show less' : 'View all','all-upcoming') : ''}</div>
          ${fullUpcoming && upcoming.length ? '<p class="schedule-note">Next payment for each active plan or debt with a due date.</p>' : ''}
          <div class="entry-list">${upcoming.length ? listRows('upcoming',fullUpcoming ? upcoming : upcoming.slice(0,4),upcomingRow) : '<p class="empty">No upcoming payments.</p>'}</div>
        </section>
      </div>
    </div>`;
  }
  function searchField(id,subject,value) {
    const label='Search '+subject;
    return `<div class="search-wrap compact-search${value?' is-open':''}">
      <button class="icon-button tool-button" type="button" data-search-toggle aria-expanded="${!!value}" aria-controls="${id}"
        title="${label}" aria-label="${label}">${icon('search')}</button>
      <input id="${id}" type="search" value="${esc(value)}" placeholder="${label}" aria-label="${label}" ${value?'':'inert'}>
    </div>`;
  }
  function expandSearch(box,open) {
    const input=box.querySelector('input');
    box.classList.toggle('is-open',open);
    input.inert=!open;
    box.querySelector('button').setAttribute('aria-expanded',String(open));
    if(open) input.focus({preventScroll:true});
  }
  root.addEventListener('focusout',event=>{
    const box=event.target.closest('.compact-search');
    if(box && !box.contains(event.relatedTarget) && !box.querySelector('input').value) expandSearch(box,false);
  });
  root.addEventListener('keydown',event=>{
    const box=event.target.closest('.compact-search');
    if(!box || event.key!=='Escape') return;
    event.preventDefault();
    const input=box.querySelector('input');
    if(input.value){
      input.value='';
      input.dispatchEvent(new Event('input',{bubbles:true}));
    }
    box.querySelector('button').focus({preventScroll:true});
    expandSearch(box,false);
  });
  function statusTabs(action,options,selected) {
    return `<div class="segmented tab-count-${options.length}" data-group="${action}">${options.map(([value,label])=>`<button class="${selected===value?'active':''}" aria-pressed="${selected===value}" data-action="${action}" data-tab="${value}">${label}</button>`).join('')}</div>`;
  }
  function subscriptions() {
    const query=planQuery.trim().toLowerCase();
    const plans = state().subscriptions.filter(s=>(!planCategory || s.categoryId===planCategory)
      && (s.name+' '+category(s.categoryId).name).toLowerCase().includes(query));
    const status=reports.paymentStatus(state(),today());
    const plansInTab=plans.filter(s=>(!s.nextDue?'completed':s.paused?'paused':'active')===subscriptionTab);
    const items=plansInTab.filter(s=>paymentFilter==='all' || status.get(s.id)[paymentFilter]>0)
      .sort((a,b)=>paymentFilter==='paid'
        ? status.get(b.id).lastPaid.localeCompare(status.get(a.id).lastPaid)
        : a.nextDue.localeCompare(b.nextDue));
    const metric=paymentFilter==='all'?'next30':paymentFilter;
    const total=items.reduce((n,s)=>n+status.get(s.id)[metric],0);
    const label=metric==='paid'?'Paid this month':metric==='due'?'Due through month end':'Due in the next 30 days';
    const summary=metric==='next30' && subscriptionTab!=='active'
      ? `<span>${icon('calendar')} ${subscriptionTab==='paused'?'Paused':'Completed'} subscriptions</span><strong>${items.length}</strong>`
      : `<span>${icon(metric==='paid'?'check':'calendar')} ${label}</span><strong>${number(total)}</strong>`;
    const rows = pageList('subscriptions',items,sub=>{
      const cat = category(sub.categoryId);
      const defaultPlan=cat.id==='subscriptions'&&cat.icon==='calendar';
      const glyph = !defaultPlan?cat.icon:/music/i.test(sub.name)?'music':/cloud/i.test(sub.name)?'cloud':/domain/i.test(sub.name)?'globe':cat.icon;
      const tint = defaultPlan?reports.colorAt(state().subscriptions.indexOf(sub)):cat.color;
      const info=status.get(sub.id);
      const date=paymentFilter==='paid' ? formatDate(info.lastPaid) : sub.nextDue ? formatDate(sub.nextDue) : 'Completed';
      const amount=paymentFilter==='all'?sub.amount:info[paymentFilter];
      const caption=paymentFilter==='paid'?'Last payment':!sub.nextDue?'One time':
        sub.paused?'Paused':info.overdue?'Overdue':sub.automatic?'Next · Automatic':'Next · Manual';
      const tags=[
        info.paid?`<span class="payment-tag paid" title="Paid this month">${icon('check')} Paid</span>`:'',
        info.due?`<span class="payment-tag due">${info.overdue?'Overdue':'Due'}</span>`:'',
        info.review?'<span class="payment-tag review">Review</span>':''
      ].join('');
      return `<button class="entry-row plan-row" data-action="subscription-detail" data-id="${esc(sub.id)}">
        <span class="entry-icon" style="--tint:${tint}">${icon(glyph)}</span>
        <span class="entry-copy"><span class="entry-title">${esc(sub.name)}${sub.attachments?.length?icon('paperclip'):''}</span>
          <span class="entry-meta"><span class="wide-meta">${esc(cat.name)}</span><span class="small-meta">${info.paid && sub.nextDue && paymentFilter==='all'?'Next · ':''}${date}</span></span></span>
        <span class="payment-tags">${tags}</span>
        <span class="plan-date wide-meta">${date}<span class="entry-meta">${caption}</span></span>
        <span class="entry-amount">${number(amount)}<span class="entry-meta">${paymentFilter==='all'?frequencyLabel(sub.frequency):'Total'}</span></span>
        ${icon('right','row-chevron')}</button>`;
    });
    return `<section class="panel list-panel records">
      <div class="panel-header"><h2>Subscriptions</h2><span class="unit">${esc(state().currency)}</span></div>
      <div class="toolbar"><div class="plan-controls">${statusTabs('subscription-tab',[['active','Active'],['paused','Paused'],['completed','Completed']],subscriptionTab)}
        ${statusTabs('payment-filter',[['all','All'],['due','Due'],['paid','Paid']],paymentFilter)}</div>
        ${toolbarPager(rows.top)}
        <div class="list-tools">${searchField('plan-search','subscriptions',planQuery)}${categoryFilter(planCategory)}</div></div>
      <div class="rollup">${summary}</div>
      <div class="entry-list">${rows.body || `<p class="empty">${paymentFilter==='paid'?'No payments this month':paymentFilter==='due'?'Nothing due through month end':'No '+subscriptionTab+' subscriptions'}${query||planCategory?' for these filters':''}.</p>`}</div>
    </section>`;
  }
  function debtGroup(direction, heading) {
    const query=debtQuery.trim().toLowerCase();
    const all=state().debts.filter(d=>d.direction===direction && (remaining(d)>0)===(debtTab==='open')
      && d.name.toLowerCase().includes(query));
    const total=all.reduce((n,d)=>n+(debtTab==='open'?remaining(d):d.original),0);
    const out=direction==='owe';
    const rows=pageList('debts',all,d=>{
        const left = remaining(d);
        return `<button class="entry-row debt-row" data-action="debt-detail" data-id="${esc(d.id)}">
          <span class="entry-icon" style="--tint:var(--accent)">${icon(!left?'check':d.installment?'calendar':'layers')}</span>
          <span class="entry-copy"><span class="entry-title">${esc(d.name)}${d.attachments?.length?icon('paperclip'):''}</span>
            <span class="entry-meta">${!left?'Settled':d.installment?'Due '+formatDate(d.nextDue):d.startDate?'Since '+formatDate(d.startDate):'Flexible payments'}</span></span>
          <span class="repayment-progress"><span>${number(d.original-left)} of ${number(d.original)} ${out?'paid':'received'}</span>
            <span class="meter"><span style="width:${100*(d.original-left)/d.original}%"></span></span></span>
          <span class="entry-amount ${left?(out?'cash-out':'cash-in'):''}">${number(left)}<span class="entry-meta">${left?'Remaining':'Settled'}</span></span>${icon('right','row-chevron')}
        </button>`;
    });
    return {top:rows.top,body:`<section class="debt-list" style="--accent:var(--${out?'outgoing':'incoming'})">
      <div class="rollup"><span>${icon(out?'outgoing':'incoming')} ${heading}</span><strong>${number(total)}</strong></div>
      <div class="entry-list">${rows.body || `<p class="empty">No ${debtTab} debts${query?' match your search':' here'}.</p>`}</div></section>`};
  }
  function debts() {
    const group=debtGroup(debtDirection,debtDirection==='owe'?(debtTab==='open'?'I owe':'I paid'):(debtTab==='open'?'Owed to me':'I received'));
    return `<section class="panel list-panel records">
      <div class="panel-header"><h2>Debts</h2><span class="unit">${esc(state().currency)}</span></div>
      <div class="toolbar">
        <div class="debt-controls">
          ${statusTabs('debt-direction',[['owe','I owe'],['owed','Owed to me']],debtDirection)}
          ${statusTabs('debt-tab',[['open','Open'],['settled','Settled']],debtTab)}
        </div>
        ${toolbarPager(group.top)}
        <div class="list-tools">${searchField('debt-search','debts',debtQuery)}</div>
      </div>
      ${group.body}
    </section>`;
  }
  function categoryRows() {
    const cats=state().categories;
    return cats.filter(c=>c.name.toLowerCase().includes(categoryQuery.toLowerCase().trim())).map(c=>{
      const style=store.categoryStyle(c);
      return `<button
      class="category-edit" data-action="rename-category" data-id="${esc(c.id)}" aria-label="Edit ${esc(c.name)}">
      <span class="entry-icon" style="--tint:${style.color}">${icon(style.icon)}</span>
      <span>${esc(c.name)}</span>${icon('edit')}</button>`;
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
      <div class="settings-row"><div><div class="settings-row-title">Track income</div><div class="settings-row-note">Show income and remaining money on Home.</div></div><label class="switch"><input id="setting-income" type="checkbox" aria-label="Track income" ${state().incomeEnabled ? 'checked' : ''}><span></span></label></div>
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
        ${settingsCard('reminders','Reminders','bell','Timing, browser, email and Telegram',reminders.settings())}
      </div>
      <div class="settings-column">
        ${settingsCard('category-settings','Categories','list',state().categories.length+' categories · Add, edit or remove',categories)}
        ${settingsCard('backups','Backup &amp; restore','cloud','Personal ZIP files and automatic backups',backups)}
        ${settingsCard('logs','Logs','file','Review and download account diagnostics',
          '<p class="section-description">Browse technical events for this account. Financial records, attachments and sign-in details stay out of diagnostic files.</p><div class="settings-actions"><button class="btn" data-action="browse-logs">Browse logs</button></div>')}
      </div>
    </div>${window.CentletCloud.licenseNotice}`;
  }
  function toggleSettings(button) {
    const card=button.closest('[data-card]');
    const id=card.dataset.card;
    const expand=!openSettings.has(id);
    if(expand) openSettings.add(id); else openSettings.delete(id);
    button.setAttribute('aria-expanded',String(expand));
    card.querySelector('.settings-drawer').inert=!expand;
    rememberView();
  }
  // The three expense labels have different widths, including when they wrap on a phone.
  function alignExpenseTabs(){
    const group=root.querySelector('main [data-group="expense-tab"]');
    const active=group?.querySelector('.active');
    if(!active) return;
    group.style.setProperty('--selected-x',(active.offsetLeft-3)+'px');
    group.style.setProperty('--selected-width',active.offsetWidth+'px');
  }
  window.addEventListener('resize', () => {
    alignExpenseTabs();
    root.querySelector('.spending.filtered .dashboard')?.style.removeProperty('flex');
  });
  function render(focus, monthDirection = 0) {
    dismissPopover?.();
    applyTheme();
    const categoryScroll = page === 'settings' && root.querySelector('.category-window')?.scrollTop;
    const content = { overview, expenses: activityPanel, subscriptions, debts, settings }[page]();
    motion.update(root, shell(content), page, nav.map(([id]) => id), monthDirection);
    if (categoryScroll) root.querySelector('.category-window').scrollTop = categoryScroll;
    pickers.bindSelects(root.querySelector('main'));
    alignExpenseTabs();
    document.title = (nav.find(item => item[0] === page)?.[1] || 'Settings') + ' · Centlet';
    rememberView();
    const add = root.querySelector('.dock-add');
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
    sliceId = null;
    fullActivity = false;
    activityQuery = '';
    activityType = 'all';
    activityCategory = '';
    planCategory = '';
    categoryQuery = '';
    planQuery = debtQuery = '';
    paymentFilter='all';
    expenseTab = 'all';
  }
  function selectSlice(id, focus) {
    sliceId = id;
    renderKeepingLegend(focus);
  }
  function renderKeepingLegend(focus) {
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
      <div class="dialog-head"><h2 id="dialog-title">${esc(title)}</h2><button type="button" class="icon-button" data-close aria-label="Close">${icon('close')}</button></div>
      ${body}</div>`;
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
  function finish(dialog, message) {
    motion.dismiss(dialog);
    render();
    notify(message);
    reminders.schedule();
  }
  function selectOptions(options, selected) { return options.map(([value, label]) => `<option value="${esc(value)}" ${value === selected ? 'selected' : ''}>${esc(label)}</option>`).join(''); }

  // Save new blobs first. Roll back if committing the record fails.
  async function commitRecord(dialog, files, update) {
    const content=dialog.querySelector('.dialog-content');
    if(content.inert) return false;
    content.inert=true;
    try {
      await receipts.commit(files,refs=>store.update(next=>update(next,refs)));
      return true;
    } catch {
      content.inert=false;
      errorAt(dialog,'Save not confirmed. Close this form to check the sync status.');
      return false;
    }
  }
  function entryForm(entryId, fromHistory = false) {
    const existing = entryId ? transaction(entryId) : null;
    let chosenType = existing?.type || 'expense';
    const choices={expense:'',income:'',[chosenType]:existing?.categoryId||''};
    const categoriesBlock = `<div id="entry-category-block">
      <span class="field-label">Category <span class="optional" hidden>(optional)</span></span>
      ${pickers.categoryField(choices[chosenType])}</div>`;

    const typeBlock = !existing?.subscriptionId && (state().incomeEnabled || chosenType === 'income') ? `<div class="segmented type-switch"><button type="button" data-type="expense" aria-pressed="${chosenType === 'expense'}" class="${chosenType === 'expense' ? 'active' : ''}">Expense</button><button type="button" data-type="income" aria-pressed="${chosenType === 'income'}" class="${chosenType === 'income' ? 'active' : ''}">Income</button></div>` : '';
    openDialog(existing?.subscriptionId?'Edit payment':existing?'Edit entry':'Add entry', `<form id="entry-form" class="form-stack" novalidate>${typeBlock}<div><label class="field-label" for="entry-amount">Amount</label><div class="amount-field"><span>${esc(state().currency)}</span><input id="entry-amount" name="amount" type="number" inputmode="decimal" min="${unit().step}" step="${unit().step}" placeholder="${unit().placeholder}" value="${amountInput(existing?.amount)}" required></div></div>${categoriesBlock}<div><label class="field-label" for="entry-date">Date</label><input id="entry-date" name="date" type="date" value="${esc(existing?.date || (['overview','expenses'].includes(page) && chart !== 2 && !today().startsWith(month) ? month + '-01' : today()))}" required></div><div><label class="field-label" for="entry-description">Notes <span class="optional">(optional)</span></label>
        <textarea id="entry-description" name="description" rows="3" maxlength="10000" placeholder="What was it for? Add details here.">${esc((existing?.subscriptionId?existing.note:existing?.description) || '')}</textarea></div>
        ${receipts.field(icon)}${existing?.automatic && !existing.confirmed ? '<p class="field-note">Confirm the charge in subscription payment history after checking your statement.</p>' : ''}<div class="form-error" role="alert"></div><div class="form-actions">${existing ? '<button type="button" class="btn btn-danger" data-delete-entry>Delete</button><span class="spacer"></span>' : ''}<button type="button" class="btn" data-close>Cancel</button><button class="btn btn-primary" type="submit">${existing ? 'Save changes' : 'Save entry'}</button></div></form>`, dialog => {
      const form = dialog.querySelector('form');
      const attachments = receipts.bind(dialog,existing?.attachments||[],icon,esc);
      const field=form.elements.categoryId,trigger=form.querySelector('[data-choose-category]');
      function syncCategory(){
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
        if (!await ask({title:'Delete entry?',message:`This removes the ${money(existing.amount)} entry from ${formatDate(existing.date)} and its attachments.`})) return;
        try {
          form.inert=true;
          await receipts.commit([],()=>store.update(next=>{
            next.transactions=next.transactions.filter(item=>item.id!==existing.id);
          }));
        } catch {form.inert=false;errorAt(dialog,'Could not delete your entry.');return;}
        finish(dialog, 'Entry deleted');
      });
      form.addEventListener('submit', async event => {
        event.preventDefault();
        const data = new FormData(form);
        const amount = unitsFrom(data.get('amount'));
        const date = String(data.get('date'));
        if (!Number.isSafeInteger(amount) || amount <= 0 || amount > 100000000000) { errorAt(dialog, amountError()); return; }
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { errorAt(dialog, 'Choose a valid date.'); return; }
        const chosenCategory=data.get('categoryId');
        if(chosenType==='expense'&&!state().categories.some(c=>c.id===chosenCategory)){
          errorAt(dialog,'Choose a category for this expense.');
          trigger.setAttribute('aria-invalid','true');
          trigger.focus();
          return;
        }
        const values = {amount,date,type:chosenType,categoryId:chosenCategory,description:String(data.get('description')).trim()};
        if(existing?.subscriptionId){
          values.note=values.description;
          values.description=existing.description;
        }
        try {
          form.inert=true;
          await receipts.commit(attachments,refs=>store.update(next=>{
            values.attachments=refs;
            const target=existing && next.transactions.find(t=>t.id===existing.id);
            if(target) {Object.assign(target,values);delete target.sampleBatch;}
            else next.transactions.push({...(existing||{id:store.id()}),...values});
          }));
        } catch {
          form.inert=false;
          errorAt(dialog,'Save not confirmed. Close this form to check the sync status.');
          return;
        }
        if(activityCategory!==chosenCategory) activityCategory='';
        if(!existing && page==='expenses') {
          if(expenseTab==='subscriptions') expenseTab='all';
          activityQuery='';
        }

        // A history can span years. Editing one payment there must not change
        // the month used for the next expense.
        if (!fromHistory) {
          if (date.slice(0,7) !== month || chosenType !== 'expense' || (sliceId && chosenCategory !== sliceId)) sliceId = null;
          month = date.slice(0,7);
        }
        if (page === 'expenses' && chosenType === 'income') page = 'overview';
        finish(dialog, existing ? 'Entry updated' : 'Entry saved');
      });
      if (!matchMedia('(pointer: coarse)').matches) dialog.querySelector('#entry-amount').focus({ preventScroll:true });
    }, !existing);
  }
  function subscriptionForm(subId) {
    const existing = state().subscriptions.find(item => item.id === subId);

    openDialog(existing ? 'Edit subscription' : 'Add subscription', `<form class="form-stack" novalidate><div><label class="field-label" for="sub-name">Name</label><input id="sub-name" name="name" maxlength="100" value="${esc(existing?.name || '')}" placeholder="e.g. Cloud storage" required></div><div class="form-row"><div><label class="field-label" for="sub-amount">Amount (${esc(state().currency)})</label><input id="sub-amount" name="amount" type="number" inputmode="decimal" min="${unit().step}" step="${unit().step}" value="${amountInput(existing?.amount)}" placeholder="${unit().placeholder}" required></div><div><label class="field-label" for="sub-frequency">Frequency</label><select id="sub-frequency" name="frequency">${selectOptions(cycles, existing?.frequency || 'monthly')}</select></div></div><div class="form-row"><div><label class="field-label" for="sub-date">Next renewal</label><input id="sub-date" name="nextDue" type="date" value="${esc(existing?.nextDue || today())}" required></div><div><span class="field-label">Category</span>${pickers.categoryField(existing?.categoryId || planCategory || state().categories.find(c=>c.id==='subscriptions')?.id || state().categories[0].id)}</div></div>${existing?'<p class="field-note">Amount changes apply from the next renewal. Previous payments keep their original prices.</p>':''}<div class="settings-row"><div><div class="settings-row-title">Record automatically</div><div class="settings-row-note">When Centlet is opened, record due renewals as expected expenses. This does not verify a bank charge.</div></div><label class="switch"><input name="automatic" type="checkbox" aria-label="Record automatically" ${existing?.automatic ? 'checked' : ''}><span></span></label></div>${receipts.field(icon)}<div class="form-error" role="alert"></div><div class="form-actions"><button type="button" class="btn" data-close>Cancel</button><button class="btn btn-primary" type="submit">${existing ? 'Save changes' : 'Add subscription'}</button></div></form>`, dialog => {
      const form = dialog.querySelector('form');
      const files=receipts.bind(dialog,existing?.attachments,icon,esc);
      const frequency = form.querySelector('#sub-frequency');
      const showFrequency = () => {
        form.querySelector('[for=sub-date-trigger]').textContent=frequency.value==='once'?'Payment date':'Next renewal';
        form.querySelector('#sub-date').dispatchEvent(new Event('change'));
      };
      frequency.onchange=showFrequency;
      showFrequency();
      form.addEventListener('submit', async event => {
        event.preventDefault();
        const data = new FormData(form), amount = unitsFrom(data.get('amount'));
        const name = String(data.get('name')).trim(), nextDue = String(data.get('nextDue'));
        if (!name) { errorAt(dialog, 'Enter a subscription name.'); return; }
        if (!Number.isSafeInteger(amount) || amount <= 0 || amount > 100000000000) { errorAt(dialog, amountError()); return; }
        if (!/^\d{4}-\d{2}-\d{2}$/.test(nextDue)) { errorAt(dialog, 'Choose the next renewal date.'); return; }
        const anchorDay = existing && existing.nextDue === nextDue ? (existing.anchorDay || store.parseDate(nextDue).getDate()) : store.parseDate(nextDue).getDate();
        const values = { name, amount, frequency: data.get('frequency'), nextDue, anchorDay, categoryId: data.get('categoryId'), automatic: data.has('automatic') };
        if(!await commitRecord(dialog,files,(next,attachments)=>{
          values.attachments=attachments;
          if(existing) {
            const plan=next.subscriptions.find(item=>item.id===existing.id);
            Object.assign(plan,values);
            delete plan.sampleBatch;
          }
          else next.subscriptions.push({id:store.id(),...values,paused:false});
        })) return;
        if(!existing) planQuery='';
        if(planCategory!==values.categoryId) planCategory='';
        paymentFilter='all';
        subscriptionTab=existing?.paused?'paused':'active';
        let autoCount = 0, autoError = false;
        try { autoCount = store.recordAutomatic(); } catch (error) { console.error(error); autoError = true; }
        if(values.frequency==='once' && values.automatic && nextDue<=today() && !existing?.paused && !autoError) subscriptionTab='completed';
        finish(dialog, autoError ? 'Saved, but due renewals could not be recorded' : autoCount ? `Saved · ${autoCount} due renewal${autoCount === 1 ? '' : 's'} recorded` : existing ? 'Subscription updated' : 'Subscription added');
      });
    }, !existing);
  }
  async function subscriptionDetail(subId) {
    const sub = state().subscriptions.find(item => item.id === subId);
    if (!sub) return;
    const payments = state().transactions.filter(item => item.subscriptionId === sub.id).sort((a, b) => b.date.localeCompare(a.date));
    const history=listRows('planHistory',payments,tx=>{
      const status=tx.automatic && !tx.confirmed?'Review charge':'Paid';
      return `<button class="entry-row history-row" data-history="${esc(tx.id)}">
        <span class="entry-copy"><span class="entry-title">${formatDate(tx.date)}${tx.attachments?.length?icon('paperclip'):''}</span>
        <span class="entry-meta">${status}${tx.note?' · '+esc(tx.note):''}</span></span>
        <span class="entry-amount cash-out">${money(tx.amount)}</span>${icon('right')}</button>`;
    });
    openDialog('Subscription', `<div class="detail-hero"><div class="detail-title">${esc(sub.name)}</div>
      <div class="detail-amount">${money(sub.amount)}</div>
      <div class="field-note">${frequencyLabel(sub.frequency)} ${sub.paused?'· Paused':''}</div></div>
      <div class="detail-row"><span class="muted">${sub.frequency==='once'?'Payment':'Next renewal'}</span>
        <strong>${sub.nextDue?formatDate(sub.nextDue):'Completed'}</strong></div>
      <div class="detail-row"><span class="muted">Category</span><strong>${esc(category(sub.categoryId).name)}</strong></div>
      <div class="detail-row"><span class="muted">Recording</span><strong>${sub.automatic?'Automatic, when app opens':'Manual'}</strong></div>
      ${sub.automatic?'<p class="field-note">Review automatic entries to confirm the actual charge.</p>':''}
      ${receipts.summary(sub)}
      <div class="detail-row"><strong>Payment history</strong><span class="muted">${payments.length.toLocaleString('en-US')}</span></div>
      <div class="entry-list">${history||'<p class="field-note">No payments recorded yet.</p>'}</div>
      <div class="form-error" role="alert"></div>
      <div class="dialog-actions">
        <button class="btn btn-primary" data-mark-paid ${!sub.nextDue?'hidden':''} ${sub.paused?'disabled':''}>Mark paid</button>
        <button class="btn action-glyph" data-edit-sub aria-label="Edit subscription" title="Edit subscription" ${!sub.nextDue?'hidden':''}>${icon('edit')}</button>
        <button class="btn" data-pause-sub ${!sub.nextDue?'hidden':''}>${sub.paused?'Resume':'Pause'}</button>
        <button class="btn btn-danger" data-delete-sub>Delete</button>
      </div>`, dialog => {
      receipts.bind(dialog,sub.attachments,icon,esc);
      dialog.querySelector('.entry-list').onclick=e=>{
        const button=e.target.closest('[data-history]');
        if(button) paymentDetail(sub.id,button.dataset.history);
      };
      dialog.querySelector('[data-mark-paid]').addEventListener('click', () => markPaid(sub.id));
      dialog.querySelector('[data-edit-sub]').addEventListener('click', () => subscriptionForm(sub.id));
      dialog.querySelector('[data-pause-sub]').addEventListener('click', () => {
        if (!save(next => { const plan=next.subscriptions.find(item => item.id === sub.id); plan.paused = !sub.paused; delete plan.sampleBatch; })) { notify('Could not save the change'); return; }
        let count = 0, autoError = false;
        try { count = store.recordAutomatic(); } catch (error) { console.error(error); autoError = true; }
        finish(dialog, autoError ? 'Saved, but due renewals could not be recorded' : count ? `Subscription resumed · ${count} due renewal${count === 1 ? '' : 's'} recorded` : sub.paused ? 'Subscription resumed' : 'Subscription paused');
      });
      dialog.querySelector('[data-delete-sub]').addEventListener('click', async () => {
        if (!await ask({title:'Delete subscription?',message:`This removes ${sub.name} and its attachments.`,detail:'Recorded expenses and payment receipts will stay in your account.'})) return;
        if(!await commitRecord(dialog,[],next=>{next.subscriptions=next.subscriptions.filter(s=>s.id!==sub.id);})) return;
        finish(dialog, 'Subscription deleted');
      });
    });
  }
  function paymentDetail(subId,txId,back) {
    const sub=state().subscriptions.find(s=>s.id===subId);
    const tx=transaction(txId);
    if(!sub || tx?.subscriptionId!==subId) return;
    const renewal=typeof tx.occurrence==='string' && /\d{4}-\d{2}-\d{2}$/.test(tx.occurrence) ? tx.occurrence.slice(-10) : '';
    const pending=tx.automatic && !tx.confirmed;
    openDialog('Payment details',`<div class="detail-hero">
      <div class="detail-title">${esc(sub.name)}</div><div class="detail-amount cash-out">${money(tx.amount)}</div>
      <span class="payment-tag ${pending?'review':'paid'}">${pending?'Automatic · Unconfirmed':icon('check')+' Paid'}</span></div>
      <div class="detail-row"><span class="muted">Payment date</span><strong>${formatDate(tx.date)}</strong></div>
      ${renewal?`<div class="detail-row"><span class="muted">Scheduled date</span><strong>${formatDate(renewal)}</strong></div>`:''}
      <div class="detail-row"><span class="muted">Category</span><strong>${esc(category(tx.categoryId).name)}</strong></div>
      <div class="payment-notes"><strong>Notes</strong><p>${esc(tx.note||'No notes added.')}</p></div>
      ${receipts.summary(tx)}
      <div class="dialog-actions">
        <button class="btn" data-history-back>${icon('left')} Back</button>
        <button class="btn action-glyph" data-history-edit title="Edit payment" aria-label="Edit payment">${icon('edit')}</button>
        ${pending?'<button class="btn btn-primary" data-confirm-payment>Confirm paid</button>':''}
      </div>`,dialog=>{
      receipts.bind(dialog,tx.attachments,icon,esc);
      dialog.querySelector('[data-history-back]').onclick=back||(()=>subscriptionDetail(subId));
      dialog.querySelector('[data-history-edit]').onclick=()=>entryForm(txId, true);
      const confirmButton=dialog.querySelector('[data-confirm-payment]');
      if(confirmButton) confirmButton.onclick=()=>{
        if(!save(next=>{next.transactions.find(t=>t.id===txId).confirmed=true;})) return notify('Could not confirm payment');
        render();
        paymentDetail(subId,txId,back);
      };
    });
  }
  function markPaid(subId) {
    const sub = state().subscriptions.find(item => item.id === subId);
    if (!sub || sub.paused || !sub.nextDue) return;
    openDialog('Mark as paid', `<form class="form-stack" novalidate><p class="section-description" style="margin:0">Record the ${formatDate(sub.nextDue)} payment for <strong>${esc(sub.name)}</strong>.</p><div><label class="field-label" for="paid-amount">Amount (${esc(state().currency)})</label><input id="paid-amount" name="amount" type="number" min="${unit().step}" step="${unit().step}" value="${amountInput(sub.amount)}" required></div><div><label class="field-label" for="paid-date">Payment date</label><input id="paid-date" name="date" type="date" value="${today()}" required></div><div><label class="field-label" for="paid-note">Notes <span class="optional">(optional)</span></label>
      <textarea id="paid-note" name="note" rows="3" maxlength="10000" placeholder="Add payment details"></textarea></div>
      ${sub.frequency==='once'?'':`<div class="settings-row" hidden><div><div class="settings-row-title">Use this amount for future renewals</div><div class="settings-row-note">Otherwise the next renewal stays at ${money(sub.amount)}.</div></div><label class="switch"><input name="updatePrice" type="checkbox" aria-label="Use this amount for future renewals"><span></span></label></div>`}
      ${receipts.field(icon)}
      <div class="form-error" role="alert"></div><div class="form-actions"><button type="button" class="btn" data-close>Cancel</button><button type="submit" class="btn btn-primary">Record payment</button></div></form>`, dialog => {
      const files=receipts.bind(dialog,[],icon,esc);
      const price=dialog.querySelector('#paid-amount'),renew=dialog.querySelector('[name=updatePrice]');
      if(renew) price.addEventListener('input',()=>{
        const amount=unitsFrom(price.value), show=amount>0&&amount!==sub.amount;
        renew.closest('.settings-row').hidden=!show;
        if(!show) renew.checked=false;
      });
      dialog.querySelector('form').addEventListener('submit', async event => {
        event.preventDefault();
        const data = new FormData(event.target), amount = unitsFrom(data.get('amount')), date = String(data.get('date'));
        if (!Number.isSafeInteger(amount) || amount <= 0 || amount > 100000000000) { errorAt(dialog, amountError()); return; }
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { errorAt(dialog, 'Choose a payment date.'); return; }
        const occurrence = `${sub.id}:${sub.nextDue}`;
        if (state().transactions.some(item => item.occurrence === occurrence)) { errorAt(dialog, 'This renewal has already been recorded.'); return; }
        if (!await commitRecord(dialog,files,(next,attachments) => {
          if(next.transactions.some(tx=>tx.occurrence===occurrence)) throw Error('Already recorded');
          next.transactions.push({ id: store.id(), description: sub.name, categoryId: sub.categoryId, amount, date, type: 'expense', subscriptionId: sub.id, occurrence, automatic: false, note:String(data.get('note')).trim(), attachments });
          const current = next.subscriptions.find(item => item.id === sub.id);
          if(renew?.checked) current.amount=amount;
          current.anchorDay = current.anchorDay || store.parseDate(sub.nextDue).getDate();
          current.nextDue = store.nextDate(sub.nextDue, sub.frequency, current.anchorDay);
        })) return;
        paymentFilter='all';
        if(sub.frequency==='once') subscriptionTab='completed';
        finish(dialog, 'Payment recorded');
      });
    });
  }
  function debtForm(debtId) {
    const existing = state().debts.find(item => item.id === debtId);
    // Leave unknown start dates blank when editing a debt from an earlier release.
    const start=existing ? existing.startDate||'' : today();
    let fixed = !!existing?.installment;
    openDialog(existing?'Edit debt':'Add debt',`<form class="form-stack" novalidate>
      <div class="form-row"><div><label class="field-label" for="debt-direction">Type</label>
        <select id="debt-direction" aria-label="Debt type" name="direction" ${existing?'disabled':''}>${selectOptions([['owe','I owe'],['owed','Owed to me']],existing?.direction || (page==='debts'?debtDirection:'owe'))}</select></div>
        <div><label class="field-label" for="debt-original">Original amount (${esc(state().currency)})</label>
        <input id="debt-original" name="original" type="number" inputmode="decimal" min="${unit().step}" step="${unit().step}" value="${amountInput(existing?.original)}" placeholder="${unit().placeholder}" required></div></div>
      <div class="form-row"><div><label class="field-label" for="debt-name">Person or company</label>
        <input id="debt-name" name="name" maxlength="100" value="${esc(existing?.name || '')}" placeholder="Name" required></div>
        <div><label class="field-label" for="debt-start-date">Debt date</label>
          <input id="debt-start-date" name="startDate" type="date" value="${esc(start)}"></div></div>
      <div><span class="field-label">Repayment plan</span><div class="segmented type-switch">
        <button type="button" data-plan="flexible">Flexible</button>
        <button type="button" data-plan="fixed">Fixed installments</button>
      </div><p class="field-note" id="plan-hint"></p></div>
      <div class="form-stack" id="fixed-plan">
        <div class="form-row"><div><label class="field-label" for="debt-installment">Installment (${esc(state().currency)})</label>
          <input id="debt-installment" name="installment" type="number" inputmode="decimal" min="${unit().step}" step="${unit().step}" value="${amountInput(existing?.installment)}" placeholder="${unit().placeholder}"></div>
          <div><label class="field-label" for="debt-frequency">Frequency</label>
            <select id="debt-frequency" name="frequency">${selectOptions(cycles.filter(([value])=>value!=='once'),existing?.frequency||'monthly')}</select></div></div>
        <div><label class="field-label" for="debt-date">Next due date</label>
          <input id="debt-date" name="nextDue" type="date" value="${esc(existing?.nextDue || '')}"></div>
      </div>
      ${receipts.field(icon)}
      <div class="form-error" role="alert"></div>
      <div class="form-actions"><button type="button" class="btn" data-close>Cancel</button>
        <button class="btn btn-primary" type="submit">${existing?'Save changes':'Add debt'}</button></div></form>`,dialog=>{
      const files=receipts.bind(dialog,existing?.attachments,icon,esc);
      const modeButtons = dialog.querySelectorAll('[data-plan]');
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
        if(!startDate && (!existing || existing.startDate)){errorAt(dialog,'Choose the debt date.');return;}
        if(startDate && existing?.payments.some(p=>p.date<startDate)){errorAt(dialog,'The debt date must be on or before the first payment.');return;}
        if(nextDue && nextDue<startDate){errorAt(dialog,'The next due date cannot be before the debt date.');return;}
        if (!Number.isSafeInteger(original) || original <= 0 || original > 100000000000) { errorAt(dialog, amountError()); return; }
        if (original < paid) { errorAt(dialog, 'The original amount cannot be less than the payments already recorded.'); return; }
        if (!Number.isSafeInteger(installment) || installment < 0 || installment > 100000000000) { errorAt(dialog, 'Enter a valid installment amount.'); return; }
        if (fixed && (!installment || installment>original || !nextDue)) {errorAt(dialog,'Choose a due date and an installment up to the original amount.');return;}
        const values = { name, direction: existing?.direction || data.get('direction'), original, installment, frequency: data.get('frequency'), nextDue };
        if(startDate)values.startDate=startDate;
        if (!await commitRecord(dialog,files,(next,attachments)=>{
          const debt=existing?next.debts.find(d=>d.id===existing.id):{id:store.id(),payments:[]};
          const changed=debt.nextDue!==nextDue || debt.frequency!==values.frequency || debt.installment!==installment;
          Object.assign(debt,values,{attachments});
          delete debt.sampleBatch;
          store.updateSchedule(debt,changed);
          if(!existing) next.debts.push(debt);
        })) return;
        debtDirection=values.direction;
        if(!existing) debtQuery='';
        debtTab = paid===original?'settled':'open';
        finish(dialog, existing ? 'Debt updated' : 'Debt added');
      });
    }, !existing);
  }
  async function debtDetail(debtId) {
    const debt = state().debts.find(item => item.id === debtId);
    if (!debt) return;
    const payments = [...repayments(debt)].sort((a, b) => b.date.localeCompare(a.date));
    openDialog(debt.direction === 'owe' ? 'I owe' : 'Owed to me', `<div class="detail-hero"><div class="detail-title">${esc(debt.name)}</div><div class="detail-amount ${remaining(debt)?(debt.direction==='owe'?'cash-out':'cash-in'):''}">${money(remaining(debt))}</div><div class="field-note">Remaining of ${money(debt.original)}</div></div><div class="detail-row"><span class="muted">Repayment plan</span><strong>${!remaining(debt)?'Settled':debt.installment?frequencyLabel(debt.frequency)+' · '+money(debt.installment):'Flexible'}</strong></div>
      ${debt.startDate ? `<div class="detail-row"><span class="muted">Debt date</span><strong>${formatDate(debt.startDate)}</strong></div>` : ''}
      ${debt.nextDue && remaining(debt) ? `<div class="detail-row"><span class="muted">Next due</span><strong>${formatDate(debt.nextDue)} · ${money(store.dueAmount(debt))}</strong></div>` : ''}
      ${receipts.summary(debt)}<div class="detail-row"><span class="muted">Payments</span><strong>${payments.length} recorded</strong></div><div class="entry-list">${listRows('debtHistory',payments,payment => `<button class="entry-row" data-payment="${esc(payment.id)}"><span class="entry-copy"><span class="entry-title">${esc(payment.note || 'Payment')}</span><span class="entry-meta">${formatDate(payment.date)} · Select to edit${payment.attachments?.length?icon('paperclip'):''}</span></span><span class="entry-amount ${debt.direction==='owe'?'cash-out':'cash-in'}">${money(payment.amount)}</span></button>`) || '<p class="field-note">No payments recorded yet.</p>'}</div><p class="field-note">${debt.direction==='owe'?'Payments count as expenses on the payment date.':'Payments received count as income on the payment date.'}</p><div class="form-error" role="alert"></div><div class="dialog-actions"><button class="btn btn-primary" data-record-payment ${remaining(debt) === 0 ? 'disabled' : ''}>Record payment</button><button class="btn action-glyph" data-edit-debt title="Edit debt" aria-label="Edit debt">${icon('edit')}</button><button class="btn btn-danger" data-delete-debt>Delete</button></div>`, dialog => {
      receipts.bind(dialog,debt.attachments,icon,esc);
      dialog.querySelector('[data-record-payment]').addEventListener('click', () => paymentForm(debt.id));
      dialog.querySelector('[data-edit-debt]').addEventListener('click', () => debtForm(debt.id));
      dialog.querySelector('.entry-list').onclick=e=>{
        const button=e.target.closest('[data-payment]');
        if(button) paymentForm(debt.id,button.dataset.payment);
      };
      dialog.querySelector('[data-delete-debt]').addEventListener('click', async () => {
        if (!await ask({title:'Delete debt?',message:`This removes the debt for ${debt.name}, its payment history and all related attachments.`,detail:payments.length?`Recorded payments will also be removed from ${debt.direction==='owe'?'spending':'income'}. You can’t undo this action.`:'You can’t undo this action.'})) return;
        if(!await commitRecord(dialog,[],next=>{next.debts=next.debts.filter(d=>d.id!==debt.id);})) return;
        finish(dialog, 'Debt deleted');
      });
    });
  }
  function paymentForm(debtId, paymentId) {
    const debt = state().debts.find(item => item.id === debtId);
    const existing = debt && paymentId ? repayments(debt).find(item => item.id === paymentId) : null;
    if (!debt || (paymentId && !existing)) return;
    const max = remaining(debt) + (existing?.amount || 0);
    openDialog(existing ? 'Edit payment' : 'Record payment', `<form class="form-stack" novalidate><p class="section-description" style="margin:0">${esc(debt.name)} · ${debt.direction === 'owe' ? 'I owe' : 'Owed to me'}</p><div><label class="field-label" for="payment-amount">Amount (${esc(state().currency)})</label><input id="payment-amount" name="amount" type="number" inputmode="decimal" min="${unit().step}" step="${unit().step}" value="${amountInput(existing?.amount || store.dueAmount(debt))}" placeholder="${unit().placeholder}" required><p class="field-note" id="remaining-preview">Remaining after payment: ${money(max)}</p></div><div><label class="field-label" for="payment-date">Date</label><input id="payment-date" name="date" type="date" value="${esc(existing?.date || (debt.startDate>today()?debt.startDate:today()))}" required></div><div><label class="field-label" for="payment-note">Note <span class="optional">(optional)</span></label><textarea id="payment-note" name="note" rows="3" maxlength="10000">${esc(existing?.note || '')}</textarea></div>${receipts.field(icon)}<div class="form-error" role="alert"></div><div class="form-actions">${existing ? '<button type="button" class="btn btn-danger" data-delete-payment>Delete</button><span class="spacer"></span>' : ''}<button type="button" class="btn" data-close>Cancel</button><button class="btn btn-primary" type="submit">${existing ? 'Save changes' : 'Record payment'}</button></div></form>`, dialog => {
      const files=receipts.bind(dialog,existing?.attachments,icon,esc);
      const amountField = dialog.querySelector('#payment-amount');
      const preview = () => { const entered = unitsFrom(amountField.value) || 0; dialog.querySelector('#remaining-preview').textContent = `Remaining after payment: ${state().currency} ${number(Math.max(0, max - entered))}`; };
      amountField.addEventListener('input', preview);
      preview();
      dialog.querySelector('[data-delete-payment]')?.addEventListener('click', async () => {
        if (!await ask({title:'Delete payment?',message:`Removing this payment will increase the remaining balance for ${debt.name} by ${money(existing.amount)}.`})) return;
        if (!await commitRecord(dialog,[],next => { const item = next.debts.find(value => value.id === debt.id); delete item.sampleBatch; store.updateSchedule(item); item.payments = item.payments.filter(payment => payment.id !== existing.id); store.updateSchedule(item); })) return;
        debtDirection=debt.direction;
        debtTab="open";
        finish(dialog, 'Payment deleted');
      });
      dialog.querySelector('form').addEventListener('submit', async event => {
        event.preventDefault();
        const data = new FormData(event.target), amount = unitsFrom(data.get('amount')), date = String(data.get('date'));
        if (!Number.isSafeInteger(amount) || amount <= 0) { errorAt(dialog, amountError()); return; }
        if (amount > max) { errorAt(dialog, 'The payment cannot be more than the remaining debt.'); return; }
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { errorAt(dialog, 'Choose a payment date.'); return; }
        if (debt.startDate && date<debt.startDate) { errorAt(dialog,'The payment date cannot be before the debt date.'); return; }
        const values = { amount, date, note: String(data.get('note')).trim() };
        if (!await commitRecord(dialog,files,(next,attachments) => { values.attachments=attachments; const item = next.debts.find(value => value.id === debt.id); store.updateSchedule(item); const target=existing && item.payments.find(payment=>payment.id===existing.id);
          delete item.sampleBatch;
          if(target) Object.assign(target,values);
          else {
            item.payments.push({id:existing?.id||store.id(),...values});
          }
          store.updateSchedule(item); })) return;
        debtDirection=debt.direction;
        debtTab=amount===max?'settled':'open';
        if(!existing || existing.date!==date) month=date.slice(0,7);
        finish(dialog,amount===max?'Debt settled':existing?'Payment updated':'Payment recorded');
      });
    });
  }
  function categoryForm(categoryId) {
    const existing = state().categories.find(item => item.id === categoryId);
    const canRemove = existing && !store.initialState().categories.some(c=>c.id===categoryId)
      && state().categories.length>1 && ![...state().transactions,...state().subscriptions].some(t=>t.categoryId===categoryId);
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
        }))return;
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
  function changeCurrency(field) {
    const to=field.value,current=state(),from=current.currency;
    if(to===from||!currencies.includes(to))return;
    field.value=from;
    field.refreshChoice();
    if(!current.transactions.length&&!current.subscriptions.length&&!current.debts.length&&!current.budgets?.some(r=>r.amount)){
      if(save(next=>{next.currency=to;})){render();notify('Currency updated');}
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
        dialog.dataset.saving='';
        dialog.querySelector('[data-close]').disabled=true;
        try{await store.changeCurrency(request());}
        finally{
          delete dialog.dataset.saving;
          dialog.querySelector('[data-close]').disabled=false;
        }
        finish(dialog,'Currency updated to '+to);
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
    if (!value.transactions.every(item => str(item.id) && note(item.description) && (item.categoryId==null || str(item.categoryId)) && positive(item.amount) && date(item.date) && ['expense', 'income'].includes(item.type) && note(item.note) && Array.isArray(item.attachments))) return false;
    if (!value.subscriptions.every(sub => str(sub.id) && str(sub.name) && positive(sub.amount) && cycles.some(([k])=>k===sub.frequency) && (date(sub.nextDue) || (sub.frequency==='once' && sub.nextDue==='')) && str(sub.categoryId) && typeof sub.paused === 'boolean' && typeof sub.automatic === 'boolean')) return false;
    if (!value.debts.every(debt => str(debt.id) && (debt.startDate===undefined||date(debt.startDate)) && str(debt.name) && ['owe', 'owed'].includes(debt.direction) && positive(debt.original) && Number.isSafeInteger(debt.installment) && debt.installment >= 0 && ['weekly', 'monthly', 'quarterly', 'yearly'].includes(debt.frequency) && (!debt.nextDue || date(debt.nextDue)) && (!debt.schedule || (date(debt.schedule.date) && Number.isSafeInteger(debt.schedule.paid))) && Array.isArray(debt.payments) && debt.payments.every(payment => str(payment.id) && positive(payment.amount) && date(payment.date) && note(payment.note)))) return false;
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
  root.addEventListener('click', event => {
    if (ignoreClick && event.detail) { ignoreClick = false; return; }
    if(!event.target.closest('[data-action="add-new"]')) toggleAdd(false,!!event.target.closest('.quick-menu'));
    const search=event.target.closest('[data-search-toggle]');
    if(search) {
      const box=search.parentElement;
      expandSearch(box,!box.classList.contains('is-open') || !!box.querySelector('input').value);
      return;
    }
    const editBudget=event.target.closest('[data-budget-id]');
    if(editBudget&&state().budgetEnabled){
      budgets.edit(editBudget,page==='settings'?today().slice(0,7):month);
      return;
    }
    const pageButton = event.target.closest('[data-page]');
    if (pageButton) {
      page = pageButton.dataset.page;
      chart = 0;
      fullUpcoming = false;
      resetFilters();
      render(event.detail ? null : `.nav-link[data-page="${page}"]`);
      window.scrollTo(0,0);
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
    else if (action === 'expand-report') window.CentletInsights({state,month,chart,sliceId,budgets,budgetView:showingBudget(),icon,esc,number,money,formatDate,openDialog,pickers,paymentDetail,entryForm});
    else if (action === 'account-menu') accountMenu(button);
    else if (action === 'theme') {
      const dark = document.documentElement.dataset.theme === 'dark';
      if (save(next => { next.theme = dark ? 'light' : 'dark'; })) changeAppearance(focus);
      else notify('Could not save appearance');
    }
    else if (action === 'chart-prev' || action === 'chart-next' || action === 'chart') {
      const next = action === 'chart' ? Number(button.dataset.index) : chart + (action === 'chart-prev' ? -1 : 1);
      switchChart(next, Math.sign(next-chart), !focus ? null : action === 'chart' ? '.pip[aria-pressed="true"]' : focus);
    }
    else if (action === 'slice') {
      const index = Number(button.dataset.index);
      const slice = reports[chartTypes[chart][0]](state(),month).slices[index];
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
    else if(action==='expense-tab') {expenseTab=button.dataset.tab;render();}
    else if(action==='debt-direction') {debtDirection=button.dataset.tab;render();}
    else if(action==='debt-tab') {debtTab=button.dataset.tab;render();}
    else if(action==='filter-category') {
      const plans=page==='subscriptions';
      pickers.categoryPicker(button,plans?planCategory:activityCategory,value=>{
        if(plans) planCategory=value;
        else activityCategory=value;
        render('.filter-field');
      },{filter:true,cats:plans?state().categories:store.spendingCategories(state(),page==='overview' && activityType!=='expense')});
    }
    else if (action === 'add-entry') entryForm();
    else if (action === 'edit-entry') entryForm(button.dataset.id);
    else if (action === 'edit-payment') paymentForm(button.dataset.id,button.dataset.paymentId);
    else if (action === 'add-subscription') subscriptionForm();
    else if (action === 'subscription-detail') subscriptionDetail(button.dataset.id);
    else if (action === 'subscription-tab') { subscriptionTab = button.dataset.tab; paymentFilter='all'; render(); }
    else if (action === 'payment-filter') { paymentFilter=button.dataset.tab;render(); }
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
      const isPlan=event.target.id==='plan-search';
      if(isPlan) planQuery=event.target.value;
      else debtQuery=event.target.value;
      const panel=root.querySelector('main .records');
      const template=document.createElement('template');
      template.innerHTML=isPlan?subscriptions():debts();
      for(const selector of ['.rollup','.entry-list','.toolbar-pages']) panel.querySelector(selector).replaceWith(template.content.querySelector(selector));
    }
    if (event.target.id === 'activity-search') {
      activityQuery = event.target.value;
      const panel = root.querySelector('.activity-panel');
      const template = document.createElement('template');
      template.innerHTML = activityPanel();
      panel.querySelector('.entry-list').replaceWith(template.content.querySelector('.entry-list'));
      if (page === 'expenses') {
        for (const selector of ['.unit','.toolbar-pages']) panel.querySelector(selector).replaceWith(template.content.querySelector(selector));
      }
    }
  });
  root.addEventListener('change', event => {
    const target = event.target;
    if (target.id === 'activity-type') { activityType = target.value; activityCategory=''; render('#activity-type'); }
    else if (target.id==='reminder-zone') reminders.changeZone(target.value);
    else if (target.id==='reminder-days') {reminders.changeDays(target.value);}
    else if (target.id === 'setting-theme') { if (save(next => { next.theme = target.value; })) { changeAppearance(); notify('Appearance updated'); } }
    else if (target.id === 'setting-currency') changeCurrency(target);
    else if(target.id==='setting-budget'){
      if(save(next=>{next.budgetEnabled=target.checked;})){
        budgetView=false;
        render('#setting-budget');
      }else target.checked=!!state().budgetEnabled;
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
    else if (target.id === 'setting-income') { if (save(next => { next.incomeEnabled = target.checked; })) { render(); notify('Income setting updated'); } }
  });
  matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => { if (state().theme === 'system') changeAppearance(); });
  function boot() {
    resumeView();
    applyTheme();
    try {
      const count = store.recordAutomatic();
      render();
      if (count) notify(`${count} due renewal${count === 1 ? '' : 's'} recorded`);
    } catch (error) {
      console.error(error);
      render();
      notify('Could not record scheduled renewals. Check your connection.');
    }
    window.CentletCloud.reveal(()=>{
      root.inert=false;
      reminders.start();
      if (page === 'settings' && backupTab) window.CentletCloud.showBackups(backupTab);
    });
  }
  boot();
})();
