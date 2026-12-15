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
  let activityCategory = '', planCategory = '', categoryQuery = '';
  let debtTab = 'open', debtDirection = 'owe', expenseTab = 'all';
  let expensesGrouped = false;
  let recordView = null;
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
    if(categoryView)categoryView.restore=null;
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
  const ledgerViews=window.createLedgerViews({icon,esc,store,number,money,category,formatDate,frequencyLabel,receipts,remaining});
  const pickers = window.createPickers({store,icon,esc,formatDate});
  const budgets=window.CentletBudgets.create({state,icon,esc,number,money,unit,pickers,render:renderKeepingLegend,notify,amountError,ask,categoryLink,categoryName});
  const monthly=window.createMonthly({state,icon,esc,number,money,band,openDialog,openCategory});
  const reminders = window.createReminders({store,esc,icon,notify,render,openDialog,upcomingItems,upcomingRow,topbarPopover,
    openItem:(action,id)=> action==='subscription-detail' ? subscriptionDetail(id) : debtDetail(id)});
  const categoryFilter = id => {
    const label=id ? 'Filter by category, '+esc(category(id).name) : 'Filter by category';
    return `<button class="icon-button tool-button filter-field ${id?'is-filtered':''}" data-action="filter-category"
      aria-haspopup="dialog" aria-label="${label}" title="${label}">${icon(page==='expenses'?'filter':'list')}</button>`;
  };
  const nav = [ ['overview', 'Home', 'home'], ['expenses', 'Expenses', 'wallet'], ['subscriptions', 'Subscriptions', 'calendar'], ['debts', 'Debts', 'layers'] ];

  // Use this history entry only. Neither the URL nor shared storage needs
  // account identifiers, search text, form values or actions to resume a view.
  function rememberView() {
    const view = {page, month, theme:state().theme};
    if (page === 'overview') view.chart = chart;
    if (page === 'expenses') Object.assign(view, {expenseTab, expensesGrouped});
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
    expensesGrouped = page === 'expenses' && view.expensesGrouped === true;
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
        ${recordView?'':page === 'overview' && chart === 2 ? '<div class="current-label">Current balances</div>' : ['overview','expenses'].includes(page) ? monthPicker() : ''}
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
    rows.sort((a,b)=>b.date.localeCompare(a.date));
    activityCache={data,key:month,rows};
    return rows;
  }
  const briefDate=new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric'});
  const shortDate = date => date === today() ? 'Today' : date === store.addDays(today(), -1) ? 'Yesterday' :
    briefDate.format(store.parseDate(date));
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
      ${compact ? `<time class="entry-meta" datetime="${esc(item.date)}">${shortDate(item.date)}</time>` : `<span class="entry-meta">${esc(cat.name)}${suffix}</span>`}</span>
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
        <path data-segment="${esc(slice.id)}" d="${path}" color="${slice.color}" fill="currentColor"/><path class="polish" d="${path}" fill="url(#polish)" pointer-events="none"/>
      </g>`;
    }).join('');
    const value = selection?.amount ?? report.total;
    const display = chart === 2 ? String(value) : number(value);
    return `<div class="chart-area" role="group" aria-label="${title} chart, ${chart + 1} of 3" aria-roledescription="carousel">
      ${!chart&&state().budgetEnabled?`<label class="budget-toggle"><span class="switch"><input type="checkbox" id="budget-view" role="switch" autocomplete="off" ${allowances?'checked':''}><span></span></span>Budget</label>`:''}
      <div class="chart-tools">
        ${!chart?`<button type="button" class="icon-button pdf-button chart-pdf" data-action="monthly-pdf" aria-label="View monthly PDF" title="View monthly PDF">${icon('pdf')}</button>`:''}
        <button class="icon-button expand-report" data-action="expand-report" title="Open reports" aria-label="Open ${title} report">${icon('expand')}</button>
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
          <span title="${esc(selection?.name || label)}">${esc(selection?.name || label)}</span>
          <strong data-figure="summary" style="--digits:${Math.max(8,display.length)}">${display}</strong>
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
  function categoryName(row) {
    return `<span class="entry-icon">${icon(row.icon)}</span><span class="label" title="${esc(row.name)}">${esc(row.name)}</span>`;
  }
  function legend(report, selection) {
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
    if (item.scheduled) return upcomingRow(item);
    if (item.activityType) return activityRow(item, chart === 0);
    return `<button class="entry-row" data-action="debt-detail" data-id="${esc(item.id)}">
      <span class="entry-icon">${icon('layers')}</span>
      <span class="entry-copy"><span class="entry-title">${esc(item.name)}</span>
        <span class="entry-meta">${item.direction === 'owe' ? 'I owe' : 'Owed to me'}${item.nextDue ? ' · ' + formatDate(item.nextDue) : ''}</span></span>
      <span class="entry-amount ${item.direction==='owe'?'cash-out':'cash-in'}">${number(item.amount)}</span></button>`;
  }
  function activityRows(onHome,expanded) {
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
    return rows;
  }
  function activityPanel() {
    const onHome=page==='overview',expanded=!onHome||fullActivity;
    const rows=activityRows(onHome,expanded);
    const expenseReport=!onHome&&expensesGrouped?reports.groupExpenses(state(),rows):null;
    const records=expenseReport?ledgerViews.groups(expenseReport):
      ledgerViews.rows(expanded?rows:rows.slice(0,6),item=>activityRow(item,!expanded));
    const noActivity=activityQuery||activityCategory||activityType!=='all'||(!onHome&&expenseTab!=='all')
      ?'No matches. Try another search or clear your filters.':'Add your first entry to see this month’s activity.';
    const filters = [['all','All activity'],['expense','Expenses'],['income','Income'],['debt','Debt payments']];
    return `<section class="panel list-panel activity-panel ${onHome ? '' : 'ledger-panel'} ${expanded ? 'expanded' : 'preview-list'}">
      ${onHome?'':'<div class="ledger-controls">'}
      <div class="panel-header">
        <h2>${onHome ? (expanded ? 'All activity' : 'Recent activity') : 'Expenses'}</h2>
        ${onHome ? link(expanded ? 'Show less' : 'View all','all-activity') : `<span class="unit" data-figure="total">${rows.length.toLocaleString('en-US')} · ${money(expenseReport?.total ?? rows.reduce((n,r)=>n+r.amount,0))}</span>`}
      </div>
      ${expanded ? `<div class="toolbar">
        ${onHome?'':statusTabs('expense-tab',[['all','All'],['personal','Personal expenses'],['subscriptions','Subscriptions']],expenseTab)}
        <div class="list-tools">
        ${onHome ? '' : statusTabs('expense-view',[['date','List by date','list'],['category','Group by category','groups']],expensesGrouped?'category':'date','Expense view')}
        ${onHome ? searchField('activity-search','activity',activityQuery) : searchToggle('activity-search','Search expenses',activityQuery)}
        ${onHome ? `<select id="activity-type" aria-label="Filter activity">${selectOptions(filters,activityType)}</select>` : ''}
        ${!onHome || activityType!=='debt' ? categoryFilter(activityCategory) : ''}</div>
      </div>` : ''}
      ${onHome ? '' : `<div class="search-wrap expense-search"${activityQuery?'':' hidden'}>
        ${icon('search')}
        <input id="activity-search" type="search" value="${esc(activityQuery)}" placeholder="Search expenses" aria-label="Search expenses">
        <button type="button" class="icon-button" data-close-search aria-label="Close search" title="Close search">${icon('close')}</button>
      </div>`}
      ${onHome?'':'</div>'}
      <div class="entry-list">${records || `<p class="empty">${noActivity}</p>`}</div>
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
    </div>`;
  }
  // A pinned filter can change the result set from far down the page.
  // Bring the first match up to the controls without moving a visible top bar.
  function startResults(){
    const panel=root.querySelector('main > :is(.ledger-panel,.records)');
    if(panel?.getBoundingClientRect().top<0)panel.scrollIntoView({block:'start',behavior:'instant'});
  }
  // Only replace the results. Both sliding controls and the search field stay live.
  function refreshActivity() {
    const panel = root.querySelector('main .activity-panel');
    const template = document.createElement('template');
    template.innerHTML = activityPanel();
    const list = template.content.querySelector('.entry-list');
    panel.querySelector('.entry-list').replaceWith(list);
    if (page === 'expenses') {
      panel.querySelector('.unit').replaceWith(template.content.querySelector('.unit'));
      startResults();
    }
    return list;
  }
  function searchToggle(id,label,value) {
    return `<button class="icon-button tool-button" type="button" data-search-toggle aria-expanded="${!!value}" aria-controls="${id}"
      title="${label}" aria-label="${label}">${icon('search')}</button>`;
  }
  function searchField(id,subject,value) {
    const label='Search '+subject;
    return `<div class="search-wrap compact-search${value?' is-open':''}">
      ${searchToggle(id,label,value)}
      <input id="${id}" type="search" value="${esc(value)}" placeholder="${label}" aria-label="${label}" ${value?'':'inert'}>
    </div>`;
  }
  function expandSearch(box,open) {
    const input=box.querySelector('input');
    const toggle=(box.closest('.ledger-panel') || box).querySelector('[data-search-toggle]');
    if (box.classList.contains('expense-search')) box.hidden=!open;
    else {
      box.classList.toggle('is-open',open);
      input.inert=!open;
    }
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
  root.addEventListener('focusout',event=>{
    const box=event.target.closest('.compact-search');
    if(box && !box.contains(event.relatedTarget) && !box.querySelector('input').value) expandSearch(box,false);
  });
  root.addEventListener('keydown',event=>{
    const box=event.target.closest('.compact-search,.expense-search');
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
    const rows = ledgerViews.rows(items,sub=>{
      const cat = category(sub.categoryId);
      const defaultPlan=cat.id==='subscriptions'&&cat.icon==='calendar';
      const glyph = !defaultPlan?cat.icon:/music/i.test(sub.name)?'music':/cloud/i.test(sub.name)?'cloud':/domain/i.test(sub.name)?'globe':cat.icon;
      const tint = cat.color;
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
      <div class="ledger-controls">
        <div class="panel-header"><h2>Subscriptions</h2><span class="unit">${esc(state().currency)}</span></div>
        <div class="toolbar"><div class="plan-controls">${statusTabs('subscription-tab',[['active','Active'],['paused','Paused'],['completed','Completed']],subscriptionTab)}
          ${statusTabs('payment-filter',[['all','All'],['due','Due'],['paid','Paid']],paymentFilter)}</div>
          <div class="list-tools">${searchField('plan-search','subscriptions',planQuery)}${categoryFilter(planCategory)}</div></div>
      </div>
      <div class="rollup">${summary}</div>
      <div class="entry-list">${rows || (!state().subscriptions.length?'<p class="empty">Add a subscription to track renewals and see what’s due.</p>':`<p class="empty">${paymentFilter==='paid'?'No payments this month':paymentFilter==='due'?'Nothing due through month end':'No '+subscriptionTab+' subscriptions'}${query||planCategory?' for these filters':''}.</p>`)}</div>
    </section>`;
  }
  function debtGroup(direction, heading) {
    const query=debtQuery.trim().toLowerCase();
    const all=state().debts.filter(d=>d.direction===direction && (remaining(d)>0)===(debtTab==='open')
      && d.name.toLowerCase().includes(query));
    const total=all.reduce((n,d)=>n+(debtTab==='open'?remaining(d):d.original),0);
    const out=direction==='owe';
    const rows=ledgerViews.rows(all,d=>{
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
    return `<section class="debt-list" style="--accent:var(--${out?'outgoing':'incoming'})">
      <div class="rollup"><span>${icon(out?'outgoing':'incoming')} ${heading}</span><strong>${number(total)}</strong></div>
      <div class="entry-list">${rows || `<p class="empty">${query?'No debts match your search.':debtTab==='settled'?'Fully paid debts will appear here.':'Add a debt to track payments and the remaining balance.'}</p>`}</div></section>`;
  }
  function debts() {
    const group=debtGroup(debtDirection,debtDirection==='owe'?(debtTab==='open'?'I owe':'I paid'):(debtTab==='open'?'Owed to me':'I received'));
    return `<section class="panel list-panel records">
      <div class="ledger-controls">
        <div class="panel-header"><h2>Debts</h2><span class="unit">${esc(state().currency)}</span></div>
        <div class="toolbar">
          <div class="debt-controls">
            ${statusTabs('debt-direction',[['owe','I owe'],['owed','Owed to me']],debtDirection)}
            ${statusTabs('debt-tab',[['open','Open'],['settled','Settled']],debtTab)}
          </div>
          <div class="list-tools">${searchField('debt-search','debts',debtQuery)}</div>
        </div>
      </div>
      ${group}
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
  // Save real offsets, plus a visible record so a changed sort order or a
  // deferred batch measured on the way back cannot move the reader.
  function listPosition(){
    const selector='.dashboard .legend, .dashboard .budget-scroll, .category-window';
    const scroll=window.scrollY, offsets=Array.from(root.querySelectorAll(selector),el=>el.scrollTop);
    const rect=root.querySelector('main')?.getBoundingClientRect();
    const anchor=scroll&&rect&&document.elementFromPoint(rect.left+rect.width*.51,innerHeight*.44)?.closest('main .entry-row,main .group-heading');
    const key=anchor?.dataset?.id&&`[data-action="${anchor.dataset.action}"][data-id="${CSS.escape(anchor.dataset.id)}"]`+
      (anchor.dataset.paymentId?`[data-payment-id="${CSS.escape(anchor.dataset.paymentId)}"]`:'');
    const top=key&&anchor.getBoundingClientRect().top;
    return ()=>{
      root.querySelectorAll(selector).forEach((el,i)=>{if(offsets[i])el.scrollTop=offsets[i];});
      window.scrollTo({top:scroll,behavior:'instant'});
      const match=key&&root.querySelector('main '+key);
      if(match){
        const shift=match.getBoundingClientRect().top-top;
        if(Math.abs(shift)<innerHeight*.6)window.scrollBy({top:shift,behavior:'instant'});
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
    window.scrollTo({top:0,behavior:'instant'});
    motion.detail(root.querySelector('main'));
  }
  function openCategory(id){
    categoryView={id,restore:listPosition()};
    reveal('[data-action="category-back"]');
  }
  function closeCategory(){
    const {restore,id}=categoryView;
    categoryView=null;
    render(`[data-action="category-detail"][data-id="${CSS.escape(id)}"]`);
    restore?.();
    motion.detail(root.querySelector('main'),true);
  }
  function categoryPage(){
    const {id}=categoryView;
    const filtered=page==='expenses'&&!!(activityQuery.trim()||expenseTab!=='all');
    const source=filtered?activityRows(false,true):allActivity();
    const entries=source.filter(r=>r.type==='expense'&&r.categoryId===id);
    const list=ledgerViews.rows(entries,item=>ledgerViews.payment(item))||
      `<p class="empty">${filtered?'No payments match your filters.':id===store.paymentCategory.id?'Record a payment in Debts to see it here.':'Add an entry to start tracking this category.'}</p>`;
    const back=page==='overview'?'Home':'Expenses';
    return `<section class="panel ledger-detail category-view">
      <header class="panel-header ledger-back"><button class="text-link" data-action="category-back">${icon('left')}${back}</button>
        <strong class="current-item" aria-hidden="true">${esc(category(id).name)}</strong>
        <button type="button" class="icon-button pdf-button" data-action="budget-summary" aria-label="View monthly PDF by category" title="Open the category page in this month’s report">${icon('pdf')}</button></header>
      ${monthly.categoryDetail(month,id,entries,list,filtered)}
    </section>`;
  }
  const detailTitle=new IntersectionObserver(entries=>{
    for(const {target,boundingClientRect,rootBounds} of entries){
      const header=target.closest('.ledger-detail')?.querySelector('.ledger-back');
      header?.classList.toggle('condensed',boundingClientRect.bottom<(rootBounds?.top??60)+1);
    }
  },{rootMargin:'-60px 0px 0px 0px'});
  function render(focus, monthDirection = 0, preserving = false) {
    dismissPopover?.();
    applyTheme();
    const categoryScroll = page === 'settings' && root.querySelector('.category-window')?.scrollTop;
    root.querySelector('main [data-plan-files]')?.releaseFiles?.();
    detailTitle.disconnect();
    const content = recordView?ledgerViews.history(recordView,record()):categoryView?categoryPage():{ overview, expenses: activityPanel, subscriptions, debts, settings }[page]();
    motion.update(root, shell(content), page, nav.map(([id]) => id), monthDirection, preserving);
    const title=root.querySelector('main .ledger-detail h1');
    if(title)detailTitle.observe(title);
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
    categoryView=null;
    recordView=null;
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
      <div class="dialog-head"><h2 id="dialog-title">${esc(title)}</h2><button type="button" class="icon-button" data-close aria-label="Close">${icon('close')}</button></div>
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

  async function commitRecord(dialog, files, update) {
    const content=dialog.querySelector('.dialog-content');
    if(content.inert||dialog.hasAttribute('data-saving'))return false;
    const button=content.querySelector('[type="submit"]'),label=button?.textContent;
    content.inert=true;
    dialog.dataset.saving='';
    dialog.setAttribute('aria-busy','true');
    if(button)button.textContent='Saving…';
    try {
      await receipts.commit(files,refs=>store.update(next=>update(next,refs)));
      return true;
    } catch(error) {
      const message=error.retryable?'Save not confirmed. Your draft is here. Reconnect and try saving again.':
        error.status===400?'Check the entry and attachments, then try again.':'Save not confirmed. Close this form and check the sync status before trying again.';
      errorAt(dialog,message);
      content.querySelector('.form-error').scrollIntoView({block:'nearest'});
      return false;
    } finally {
      content.inert=false;
      delete dialog.dataset.saving;
      dialog.removeAttribute('aria-busy');
      if(button)button.textContent=label;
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
    let chosenType = existing?.type || 'expense';
    const choices={expense:'',income:'',[chosenType]:existing?.categoryId||preset};
    const typeBlock = !existing?.subscriptionId && (state().incomeEnabled || chosenType === 'income') ? `<div class="segmented type-switch"><button type="button" data-type="expense" aria-pressed="${chosenType === 'expense'}" class="${chosenType === 'expense' ? 'active' : ''}">Expense</button><button type="button" data-type="income" aria-pressed="${chosenType === 'income'}" class="${chosenType === 'income' ? 'active' : ''}">Income</button></div>` : '';
    editor({existing,typeBlock,categoryBlock:pickers.categoryField(choices[chosenType]),fromDock:!existing,
      title:existing?.subscriptionId?'Edit payment':existing?'Edit entry':'Add entry',submit:'Save entry',
      amount:existing?.amount,context:existing?.subscriptionId?existing.description+' · Subscription':'',
      note:(existing?.subscriptionId?existing.note:existing?.description)||'',
      date:existing?.date||(['overview','expenses'].includes(page)&&chart!==2&&!today().startsWith(month)?month+'-01':today())},
    (dialog,form,attachments)=>{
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
        const undoable=!existing.subscriptionId&&!existing.attachments?.length;
        if (!await ask({title:'Delete entry?',message:`This removes the ${money(existing.amount)} entry from ${formatDate(existing.date)}${existing.attachments?.length?' and its attachments':''}.`})) return;
        const position=state().transactions.findIndex(t=>t.id===existing.id);
        if(!await commitRecord(dialog,[],next=>{
          next.transactions=next.transactions.filter(item=>item.id!==existing.id);
        }))return;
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
            delete target.sampleBatch;
          }else next.transactions.push({id,...values});
        }))return;
        if(!existing&&!recordView&&!categoryView&&activityCategory!==chosenCategory)activityCategory='';
        if(!existing && page==='expenses'&&!categoryView) {
          if(expenseTab==='subscriptions') expenseTab='all';
          activityQuery='';
        }

        // A history can span years. Editing one payment there must not change
        // the month used for the next expense.
        if (!fromHistory&&!existing&&!categoryView) {
          if (date.slice(0,7) !== month || chosenType !== 'expense' || (sliceId && chosenCategory !== sliceId)) sliceId = null;
          month = date.slice(0,7);
        }
        if (!existing&&!categoryView&&page === 'expenses' && chosenType === 'income') {page = 'overview';resetFilters();}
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
        form.querySelector('[for=sub-date-trigger]').textContent=frequency.value==='once'?'Payment date':'Next renewal';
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
        if(!await commitRecord(dialog,files,(next,attachments)=>{
          values.attachments=attachments;
          if(existing) {
            const plan=next.subscriptions.find(item=>item.id===existing.id);
            Object.assign(plan,values);
            delete plan.sampleBatch;
          }
          else next.subscriptions.push({id:store.id(),...values,paused:false});
        })) return;
        if(!existing){planQuery='';planCategory='';paymentFilter='all';subscriptionTab='active';}
        let autoCount = 0, autoError = false;
        try { autoCount = store.recordAutomatic(); } catch (error) { console.error(error); autoError = true; }
        if(values.frequency==='once' && values.automatic && nextDue<=today() && !existing?.paused && !autoError) subscriptionTab='completed';
        finish(dialog, autoError ? 'Saved, but due renewals could not be recorded' : autoCount ? `Saved · ${autoCount} due renewal${autoCount === 1 ? '' : 's'} recorded` : existing ? 'Subscription updated' : 'Subscription added');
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
      if(!await changePlan(next=>{
        const plan=next.subscriptions.find(s=>s.id===item.id);
        plan.paused=!item.paused;
        delete plan.sampleBatch;
      }))return;
      let message=item.paused?'Subscription resumed':'Subscription paused';
      if(item.paused){
        try{const n=store.recordAutomatic();if(n)message+=` · ${n} due recorded`;}
        catch{message+=' · Check due payments';}
      }
      renderInPlace();notify(message);reminders.schedule();
      return;
    }
    if(!await ask(debt?{title:'Delete debt?',message:`This removes the debt for ${item.name}, its payment history and all related attachments.`,
      detail:item.payments.length?'Recorded payments will also be removed. You can’t undo this action.':''}:
      {title:'Delete subscription?',message:`This removes ${item.name} and its attachments.`,detail:'Recorded expenses and payment receipts will stay in your account.'}))return;
    const key=debt?'debts':'subscriptions';
    if(!await changePlan(next=>{next[key]=next[key].filter(r=>r.id!==item.id);}))return;
    if(recordView?.id===item.id)closeRecord();
    else renderInPlace();
    notify(debt?'Debt deleted':'Subscription deleted');reminders.schedule();
  }
  async function changePlan(update){
    try{await receipts.commit([],()=>store.update(update));return true;}
    catch{notify('Change not confirmed. Please check your connection.');return false;}
  }
  function markPaid(subId) {
    const sub = state().subscriptions.find(item => item.id === subId);
    if (!sub || sub.paused || !sub.nextDue) return;
    const extra=sub.frequency==='once'?'':`<div class="settings-row" hidden><div><div class="settings-row-title">Use this amount for future renewals</div><div class="settings-row-note">Otherwise the next renewal stays at ${money(sub.amount)}.</div></div><label class="switch"><input name="updatePrice" type="checkbox" aria-label="Use this amount for future renewals"><span></span></label></div>`;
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
          next.transactions.push({ id: paymentId, description: sub.name, categoryId: data.get('categoryId'), amount, date, type: 'expense', subscriptionId: sub.id, occurrence, automatic: false, note:String(data.get('note')).trim(), attachments });
          const current = next.subscriptions.find(item => item.id === sub.id);
          if(renew?.checked) current.amount=amount;
          current.anchorDay = current.anchorDay || store.parseDate(sub.nextDue).getDate();
          current.nextDue = store.nextDate(sub.nextDue, sub.frequency, current.anchorDay);
        })) return;
        const priorTab=subscriptionTab;
        if(sub.frequency==='once'&&!recordView) subscriptionTab='completed';
        const undo=!sub.automatic&&!files.length?next=>{
          restoreRecord(next.transactions,paymentId);
          restoreRecord(next.subscriptions,sub.id,sub);
        }:null;
        finish(dialog, 'Payment recorded',undo,()=>{
          if(sub.frequency==='once'&&subscriptionTab==='completed')subscriptionTab=priorTab;
        });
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
        if(!existing){debtDirection=values.direction;debtQuery='';debtTab='open';}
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
      categoryBlock:debt.direction==='owe'?'Debt payments':'Debt received',date:existing?.date||(debt.startDate>today()?debt.startDate:today()),
      note:existing?.note,hint:'<p class="field-note" id="remaining-preview" aria-live="polite"></p>'},(dialog,form,files)=>{
      const amountField = dialog.querySelector('#payment-amount');
      const preview = () => { const entered = unitsFrom(amountField.value) || 0; dialog.querySelector('#remaining-preview').textContent = `Remaining after payment: ${state().currency} ${number(Math.max(0, max - entered))}`; };
      amountField.addEventListener('input', preview);
      preview();
      dialog.querySelector('[data-delete-payment]')?.addEventListener('click', async () => {
        if (!await ask({title:'Delete payment?',message:`Removing this payment will increase the remaining balance for ${debt.name} by ${money(existing.amount)}.`})) return;
        if (!await commitRecord(dialog,[],next => { const item = next.debts.find(value => value.id === debt.id); delete item.sampleBatch; store.updateSchedule(item); item.payments = item.payments.filter(payment => payment.id !== existing.id); store.updateSchedule(item); })) return;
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
            item.payments.push({id:existing?.id||store.id(),...values});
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
      if(item?.attachments?.length)add('View attachments','paperclip',()=>receipts.preview(item.attachments,0,icon));
      if(!recordView&&debt)add('View debt','layers',()=>debtDetail(id));
      if(!recordView&&sub)add('View subscription','calendar',()=>subscriptionDetail(sub.id));
      if(!categoryView&&!recordView&&tx?.type==='expense'&&tx.categoryId&&tx.date.startsWith(month))
        add('View category','groups',()=>openCategory(tx.categoryId));
      if(tx&&!tx.subscriptionId)add('Delete entry','delete',()=>{entryForm(id);dialogRoot.querySelector('[data-delete-entry]')?.click();});
    }else if(action==='subscription-detail'){
      const sub=state().subscriptions.find(r=>r.id===id);
      add('View subscription','calendar',show);
      if(sub?.nextDue&&!sub.paused)add('Mark paid','check',()=>markPaid(id));
      if(sub?.nextDue)add('Edit subscription','edit',()=>subscriptionForm(id));
    }else if(action==='debt-detail'){
      add('View debt','layers',show);
      if(remaining(state().debts.find(d=>d.id===id)))add('Record payment','plus',()=>paymentForm(id));
      add('Edit debt','edit',()=>debtForm(id));
    }else if(action==='category-detail'){
      add('View category','groups',show);
      if(id!==store.paymentCategory.id)add('Add entry','plus',()=>entryForm(null,false,id));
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
  root.addEventListener('click', event => {
    if (ignoreClick && event.detail) { ignoreClick = false; return; }
    if(!event.target.closest('[data-action="add-new"]')) toggleAdd(false,!!event.target.closest('.quick-menu'));
    const search=event.target.closest('[data-search-toggle],[data-close-search]');
    if(search) {
      const field=search.closest('.ledger-panel')?.querySelector('.expense-search');
      if (field) {
        if (field.hidden) expandSearch(field,true);
        else closeSearch(field);
        return;
      }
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
    else if(action==='record-back')closeRecord();
    else if(recordView&&['edit-plan','pay-plan','pause-plan','delete-plan'].includes(action))planAction(action);
    else if(action==='category-detail')openCategory(button.dataset.id);
    else if(action==='category-back')closeCategory();
    else if(action==='category-add')entryForm(null,false,categoryView.id);
    else if(action==='compare-month')monthly.compare(month);
    else if(action==='monthly-pdf')monthly.preview(month);
    else if(action==='budget-summary')monthly.preview(month,3);
    else if (action === 'expand-report') window.CentletInsights({state,month,chart,sliceId,budgets,monthly,budgetView:showingBudget(),icon,esc,number,money,formatDate,openDialog,pickers,entryForm});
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
    else if(action==='expense-tab' || action==='expense-view') {
      if (button.classList.contains('active')) return;
      motion.selectTab(button.parentElement,button.dataset.tab);
      if (action==='expense-tab') {
        expenseTab=button.dataset.tab;
        alignExpenseTabs();
      } else {
        expensesGrouped=button.dataset.tab==='category';
      }
      motion.animateList(refreshActivity());
      rememberView();
    }
    else if(action==='debt-direction') {debtDirection=button.dataset.tab;render();startResults();}
    else if(action==='debt-tab') {debtTab=button.dataset.tab;render();startResults();}
    else if(action==='filter-category') {
      const plans=page==='subscriptions';
      pickers.categoryPicker(button,plans?planCategory:activityCategory,value=>{
        if(plans) planCategory=value;
        else activityCategory=value;
        render('.filter-field');
        startResults();
      },{filter:true,cats:plans?state().categories:store.spendingCategories(state(),page==='overview' && activityType!=='expense')});
    }
    else if (action === 'add-entry') entryForm(null,false,categoryView&&categoryView.id!==store.paymentCategory.id?categoryView.id:'');
    else if (action === 'edit-entry') entryForm(button.dataset.id);
    else if (action === 'edit-payment') paymentForm(button.dataset.id,button.dataset.paymentId);
    else if (action === 'add-subscription') subscriptionForm();
    else if (action === 'subscription-detail') subscriptionDetail(button.dataset.id);
    else if (action === 'subscription-tab') { subscriptionTab = button.dataset.tab; paymentFilter='all'; render();startResults(); }
    else if (action === 'payment-filter') { paymentFilter=button.dataset.tab;render();startResults(); }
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
      for(const selector of ['.rollup','.entry-list']) panel.querySelector(selector).replaceWith(template.content.querySelector(selector));
      startResults();
    }
    if (event.target.id === 'activity-search') {
      activityQuery = event.target.value;
      refreshActivity();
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
