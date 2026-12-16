/* Read-only projections for Home, Transactions and reports. Money is in minor units. */
(() => {
  const store = window.CentletStore;
  const sum = rows => rows.reduce((total, row) => total + row.amount, 0);
  const remaining = debt => Math.max(0, debt.original - store.paidTotal(debt));
  const palette = ['#1164ff', '#15cdb7', '#ff9d46', '#9878fc', '#4dadf7', '#f86e87', '#6382ae', '#2ba36a', '#db68c3'];
  const colorAt = i => palette[i] || `hsl(${Math.round(i * 137.508) % 360} 68% 54%)`;
  const sortByAmount = (a, b) => b.amount - a.amount;
  // A payment has one identity in its history, cash flow and Transactions.
  function repayment(debt,p,index) {
    return {id:p.id,date:p.date,amount:p.amount,note:p.note,attachments:p.attachments,postedAt:p.postedAt,
      ...(debt.warranty?{purchase:window.CentletWarranty.debtPurchase(debt)}:{}),
      description:debt.name,debtId:debt.id,categoryId:store.paymentCategory.id,
      sequence:(debt.installment?'Installment ':'Payment ')+(index+1),
      type:debt.direction==='owe'?'expense':'income',activityType:'debt'};
  }
  // Derive both sides from the debt. Editing or deleting it cannot orphan a cash entry.
  function* cashEntries(state,start,end) {
    for(const tx of state.transactions) {
      if(tx.date>=start && tx.date<=end) yield tx;
    }
    for(const debt of state.debts) {
      if(debt.direction==='owed'&&debt.recordLending===true&&debt.startDate>=start&&debt.startDate<=end){
        yield {id:'/lent/'+debt.id,debtId:debt.id,date:debt.startDate,description:debt.name,
          amount:debt.original,postedAt:debt.postedAt,attachments:debt.attachments,categoryId:store.lendingCategory.id,
          type:'expense',activityType:'lending'};
      }
      for(const [i,p] of debt.payments.entries()) {
        if(p.date>=start && p.date<=end)yield repayment(debt,p,i);
      }
    }
  }
  // Keep inflows separate even when a category is used for both directions.
  // The spending donut and budgets continue to use groupExpenses alone.
  function incomeGroups(state,entries){
    const groups=new Map(),cats=new Map(state.categories.map(c=>[c.id,c]));
    for(const tx of entries){
      if(tx.type!=='income')continue;
      const id=tx.categoryId||'';
      if(!groups.has(id)){
        const cat=cats.get(id);
        const label=id===store.paymentCategory.id?{...store.paymentCategory,name:'Repaid me'}:
          cat?{name:cat.name,...store.categoryStyle(cat)}:{name:'Income',icon:'income',color:'#119b58'};
        groups.set(id,{...label,id,type:'income',amount:0,rows:[]});
      }
      const g=groups.get(id);
      g.rows.push(tx);
      g.amount+=tx.amount;
    }
    return [...groups.values()].sort(sortByAmount);
  }
  function expenses(state, month) {
    return groupExpenses(state, cashEntries(state,month+'-01',month+'-31'));
  }
  // Compare a month in progress with the same days last month. Home includes
  // explicitly dated entries beyond today, so extend both windows for those.
  function monthComparison(ledger,month,today) {
    const start=month+'-01', last=store.addDays(store.addMonths(start,1),-1);
    const previousStart=store.addMonths(start,-1);
    let end=today.startsWith(month)?today:last;
    const prior=new Map(), current=new Map();
    let income=0,spending=0,previousIncome=0,previousSpending=0,hasPrevious=false;
    const totals=new Map();
    for(const entry of cashEntries(ledger,previousStart,last)){
      if(entry.date<start){
        // Aggregate by day so a later posting can extend the comparison window.
        if(!totals.has(entry.date))totals.set(entry.date,{income:0,categories:new Map()});
        const day=totals.get(entry.date);
        if(entry.type==='income')day.income+=entry.amount;
        else day.categories.set(entry.categoryId,(day.categories.get(entry.categoryId)||0)+entry.amount);
      }else{
        if(entry.date>end)end=entry.date;
        if(entry.type==='income')income+=entry.amount;
        else{
          spending+=entry.amount;
          current.set(entry.categoryId,(current.get(entry.categoryId)||0)+entry.amount);
        }
      }
    }
    const previousEnd=end===last?store.addDays(start,-1):store.addMonths(end,-1);
    for(const [date,day] of totals){
      if(date>previousEnd)continue;
      hasPrevious=true;
      previousIncome+=day.income;
      for(const [id,value] of day.categories){
        previousSpending+=value;
        prior.set(id,(prior.get(id)||0)+value);
      }
    }
    const categories=new Map(store.spendingCategories(ledger).map(c=>[c.id,c]));
    const rows=Array.from(new Set([...current.keys(),...prior.keys()]),id=>{
      const cat=categories.get(id)||{id,name:'Other',icon:'more'};
      return {...cat,...store.categoryStyle(cat),amount:current.get(id)||0,previous:prior.get(id)||0};
    }).sort(sortByAmount);
    return {start,end,last,previousStart,previousEnd,spending,income,previousSpending,previousIncome,
      comparable:hasPrevious&&start<=today,rows};
  }
  // The ledger passes its filtered entries here before any pagination.
  function groupExpenses(state, entries) {
    const groups = new Map(store.spendingCategories(state).map(cat => [cat.id,
      { ...cat, ...store.categoryStyle(cat), amount: 0, rows: [] }]));
    let income = 0;
    for (const tx of entries) {
      if (tx.type === 'income') { income += tx.amount; continue; }
      if (!groups.has(tx.categoryId)) groups.set(tx.categoryId, {
        id: tx.categoryId, name: 'Other', ...store.categoryStyle({icon:'more'}), amount: 0, rows: []
      });
      const group = groups.get(tx.categoryId);
      group.amount += tx.amount;
      group.rows.push(tx.activityType ? tx : { ...tx, activityType: 'expense' });
    }
    const slices = [...groups.values()].filter(group => group.amount).sort(sortByAmount);
    slices.forEach(group => group.rows.sort((a,b) => b.date.localeCompare(a.date)));
    return { slices, total: sum(slices), income };
  }

  // Start at the next unrecorded occurrence and advance to the selected range.
  // Each jump preserves the original billing day across shorter months.
  function datesInRange(sub, start, end) {
    if (sub.paused || !sub.nextDue || sub.nextDue > end) return [];
    if (store.nonRecurring(sub.frequency)) return sub.nextDue >= start ? [sub.nextDue] : [];
    const anchor = sub.anchorDay || store.parseDate(sub.nextDue).getDate();
    let due = sub.nextDue;
    if (due < start) {
      const from = store.parseDate(due), to = store.parseDate(start);
      if (sub.frequency === 'weekly') {
        const utc = date => Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
        due = store.addDays(due, Math.floor((utc(to) - utc(from)) / 604800000) * 7);
      } else {
        const months = (to.getFullYear() - from.getFullYear()) * 12 + to.getMonth() - from.getMonth();
        const step = store.monthsPerCycle(sub.frequency);
        const advance = Math.floor(months / step) * step;
        if (advance) due = store.addMonths(due, advance, anchor);
      }
    }
    const dates = [];
    while (due <= end) {
      if (due >= start) dates.push(due);
      const next = store.nextDate(due, sub.frequency, anchor);
      if (next <= due) break;
      due = next;
    }
    return dates;
  }
  function subscriptions(state, month) {
    const start = month + '-01';
    const end = store.addDays(store.addMonths(start, 1), -1);
    const groups = new Map();
    function group(id, name) {
      if (!groups.has(id)) groups.set(id, {
        id, name, icon: 'calendar', color: colorAt(groups.size), amount: 0, rows: []
      });
      return groups.get(id);
    }
    const plans = new Map(state.subscriptions.map(sub=>[sub.id,sub]));
    const paid = new Set(state.transactions.map(tx => tx.occurrence).filter(Boolean));
    let scheduled = 0, recorded = 0;
    for (const sub of state.subscriptions) {
      for (const date of datesInRange(sub, start, end)) {
        if (paid.has(sub.id + ':' + date)) continue;
        const item = group(sub.id, sub.name);
        item.rows.push({ ...sub, date, scheduled: true });
        item.amount += sub.amount;
        scheduled += sub.amount;
      }
    }
    for (const tx of state.transactions) {
      if (!tx.subscriptionId || tx.type !== 'expense' || !tx.date.startsWith(month)) continue;
      const sub = plans.get(tx.subscriptionId);
      const item = group(tx.subscriptionId, sub?.name || tx.description || 'Subscription');
      item.rows.push({ ...tx, activityType: 'expense' });
      item.amount += tx.amount;
      recorded += tx.amount;
    }
    // Keep a large ring tappable, without hiding most of it in "Other".
    const byFrequency = groups.size > 12;
    if (byFrequency) {
      const labels = {weekly:'Weekly', monthly:'Monthly', quarterly:'Quarterly', yearly:'Yearly', once:'One-time', lifetime:'Lifetime'};
      const services = [...groups.values()];
      groups.clear();
      for (const service of services) {
        const frequency = plans.get(service.id)?.frequency;
        const bucket = group('frequency-' + (frequency || 'former'), labels[frequency] || 'Former plans');
        bucket.amount += service.amount;
        for (const row of service.rows) bucket.rows.push(row);
      }
    }
    const slices = [...groups.values()].sort(sortByAmount);
    slices.forEach(group => group.rows.sort((a,b) => a.date.localeCompare(b.date)));
    return { slices, total: recorded + scheduled, recorded, scheduled, byFrequency };
  }

  // A weekly plan can have both a paid charge and another renewal this month.
  // Automatically logged expenses stay unconfirmed until the user checks them.
  function paymentStatus(state, today) {
    const month=today.slice(0,7);
    const last=store.addDays(store.addMonths(month+'-01',1),-1);
    const plans=new Map(state.subscriptions.map(sub=>[sub.id,{
      paid:0, lastPaid:'', due:0, review:0, next30:0, overdue:false
    }]));
    for(const sub of state.subscriptions){
      const status=plans.get(sub.id);
      if(sub.paused || !sub.nextDue) continue;
      status.next30=datesInRange(sub,today,commitmentEnd(today)).length*sub.amount;
      status.overdue=sub.nextDue<today;
      if(sub.nextDue<=last) status.due=datesInRange(sub,sub.nextDue,last).length*sub.amount;
    }
    for(const tx of state.transactions){
      const status=plans.get(tx.subscriptionId);
      if(!status || tx.type!=='expense' || !tx.date.startsWith(month)) continue;
      if(tx.automatic && !tx.confirmed) status.review+=tx.amount;
      else {
        status.paid+=tx.amount;
        if(tx.date>status.lastPaid) status.lastPaid=tx.date;
      }
    }
    return plans;
  }
  function debts(state) {
    // Count open accounts. Combining receivables and liabilities into one
    // monetary total would make that number misleading.
    const slices = ['owe', 'owed'].map((id, index) => {
      const rows = state.debts.filter(d => d.direction === id && remaining(d) > 0)
        .map(d => ({ ...d, amount: remaining(d) })).sort(sortByAmount);
      return { id, name: index ? 'Owed to me' : 'I owe', icon: index ? 'incoming' : 'outgoing',
        color: colorAt(index), amount: rows.length, balance: sum(rows), rows };
    });
    return { total: sum(slices), owe: slices[0].balance, owed: slices[1].balance,
      slices: slices.filter(slice => slice.amount) };
  }
  // Rolling windows follow Home. Calendar shortcuts always follow the local date.
  function periodRange(period, month, today, excludeCurrent = false) {
    if (['year','ytd','last-year'].includes(period)) {
      const year = Number(today.slice(0,4)) - (period==='last-year' ? 1 : 0);
      return {start:year+'-01-01', end:period==='ytd' ? today : year+'-12-31'};
    }
    if (!['1','3','6','12','36'].includes(period)) return null;
    const skip = excludeCurrent && period!=='1' && month===today.slice(0,7);
    const after = store.addMonths(month+'-01',skip ? 0 : 1);
    return {start:store.addMonths(after,-Number(period)), end:store.addDays(after,-1)};
  }
  // Aggregate in minor units. Build the selected interval only when Reports opens.
  function timeline(state, start, end, categoryId) {
    const months = (Number(end.slice(0,4))-Number(start.slice(0,4)))*12
      + Number(end.slice(5,7))-Number(start.slice(5,7))+1;
    const unit = months===1 ? 'day' : months>36 ? 'year' : 'month';
    const length = {day:10, month:7, year:4}[unit];
    const bins = new Map();
    for(let date=start; date<=end;){
      const key = date.slice(0,length);
      bins.set(key,{date:key, income:0, spending:0, paid:0, received:0, count:0});
      if (key===end.slice(0,length)) break;
      date = unit==='day' ? store.addDays(date,1) : store.addMonths(key+(unit==='month'?'-01':'-01-01'),unit==='month'?1:12);
    }
    const groups = new Map(store.spendingCategories(state).map(cat=>[cat.id,{...cat,...store.categoryStyle(cat),amount:0}]));
    let income=0, spending=0, paid=0, received=0, outstanding=0, receivable=0;
    for (const tx of cashEntries(state,start,end)) {
      const bin=bins.get(tx.date.slice(0,length));
      if(tx.activityType==='debt'){
        if(tx.type==='expense'){bin.paid+=tx.amount;paid+=tx.amount;}
        else {bin.received+=tx.amount;received+=tx.amount;}
      }
      if(tx.type==='income') {
        income+=tx.amount;
        bin.income+=tx.amount;
      } else {
        if(!groups.has(tx.categoryId)) groups.set(tx.categoryId,{id:tx.categoryId,name:'Other',amount:0,...store.categoryStyle({icon:'more'})});
        groups.get(tx.categoryId).amount+=tx.amount;
        if(categoryId && tx.categoryId!==categoryId) continue;
        bin.spending+=tx.amount;
        bin.count++;
        spending+=tx.amount;
      }
    }
    for(const debt of state.debts){
      if(debt.direction==='owe') outstanding+=remaining(debt);
      else receivable+=remaining(debt);
    }
    const categories=[...groups.values()].filter(g=>g.amount).sort(sortByAmount);
    return {unit,bins:[...bins.values()],categories,income,spending,paid,received,outstanding,receivable};
  }

  function cashFlow({income,spending,categories}) {
    const total=Math.max(income,spending), balance=income-spending;
    const sources=[],targets=categories.slice(0,6);
    if(income) sources.push({name:'Income',amount:income,color:'#19bc74'});
    if(balance<0) sources.push({name:'Shortfall',amount:-balance,color:'#fa6575'});
    if(categories.length>6) targets.push({name:'Other categories',amount:sum(categories.slice(6)),color:'#8b9bb7'});
    if(balance>0) targets.push({name:'Remaining',amount:balance,color:'#19bc74'});
    return {sources,targets,total};
  }

  function priceHistory(state, id, start, end, today) {
    const plan=state.subscriptions.find(s=>s.id===id);
    const paid=[],review=[],occurrences=new Set();
    for(const tx of state.transactions){
      if(tx.subscriptionId!==id || tx.type!=='expense') continue;
      if(tx.occurrence) occurrences.add(tx.occurrence);
      if(tx.date<start || tx.date>end) continue;
      (tx.automatic && !tx.confirmed ? review : paid).push(tx);
    }
    const chronological=(a,b)=>a.date.localeCompare(b.date);
    paid.sort(chronological);
    review.sort(chronological);
    const projected=[];
    let annual=0;
    if(plan && !plan.paused && plan.nextDue){
      const yearEnd=store.addDays(store.addMonths(today,12),-1);
      for(const date of datesInRange(plan,today,yearEnd)){
        if(occurrences.has(id+':'+date)) continue;
        annual+=plan.amount;
        if(end>=today && date>=start && (date<=end || projected.length<3)) projected.push({date,amount:plan.amount});
      }
    }
    const first=paid[0]?.amount,last=paid.at(-1)?.amount;
    const change=paid.length>1 && first ? (last-first)*100/first : null;
    return {plan,paid,review,projected,annual,first,last,change,total:sum(paid)};
  }
  // Both endpoints are inclusive, including today.
  const commitmentEnd=today=>store.addDays(today,29);
  function recentFirst(rows){
    // The previous format only recorded the posting day. Use insertion order
    // as the tiebreaker for those rows and for simultaneous renewals.
    return rows.reverse().sort((a,b)=>b.date.localeCompare(a.date)||(b.postedAt||0)-(a.postedAt||0));
  }
  window.CentletReports = { cashEntries, repayment, recentFirst, commitmentEnd, expenses, groupExpenses, incomeGroups, subscriptions, debts, remaining, colorAt, datesInRange, paymentStatus,
    periodRange, timeline, cashFlow, priceHistory, monthComparison };
})();
