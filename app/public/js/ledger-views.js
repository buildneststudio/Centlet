// Rendering only. All list, history and report edits use the account ledger.
window.createLedgerViews=({icon,esc,store,number,money,category,formatDate,shortDate,frequencyLabel,receipts,remaining})=>{
  const count=n=>n.toLocaleString('en-US')+(n===1?' entry':' entries');
  const date=new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'long'});
  const month=new Intl.DateTimeFormat('en-GB',{month:'short'});
  const tile=(glyph,color)=>`<span class="entry-icon" style="--tint:${color}">${icon(glyph)}</span>`;
  // One continuous list. Let the browser defer off-screen layout for long ledgers.
  function rows(items,row,defer=items.length>=80){
    if(!defer)return items.map(row).join('');
    let html='';
    for(let i=0;i<items.length;i+=32){
      const batch=items.slice(i,i+32);
      html+=`<div class="entry-batch" style="--batch:${batch.length}">${batch.map((item,j)=>row(item,i+j)).join('')}</div>`;
    }
    return html;
  }
  const dayLabel=new Intl.DateTimeFormat('en-US',{weekday:'short',month:'short',day:'numeric'});
  const otherYear=new Intl.DateTimeFormat('en-US',{weekday:'short',month:'short',day:'numeric',year:'numeric'});
  const todayLabel=new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric'});
  // Each list supplies filtered rows in display order and amounts in minor units.
  // A loan opened on an installment date is a balance, not another payment due.
  function daily(items,row,closed){
    const days=new Map(),today=store.localDate();
    for(const item of items){
      const key=item.date||'undated',kind=item.subtotal||(item.type==='income'?'In':item.type==='expense'?'Out':'');
      if(!days.has(key))days.set(key,{entries:[],totals:new Map()});
      const day=days.get(key);
      day.entries.push(item);
      day.totals.set(kind,(day.totals.get(kind)||0)+item.amount);
    }
    return Array.from(days,([key,{entries,totals}])=>{
      const {date,fallback}=entries[0];
      const when=date&&store.parseDate(date);
      const label=!date?fallback:date===today?'Today, '+todayLabel.format(when):
        (date.slice(0,4)===today.slice(0,4)?dayLabel:otherYear).format(when);
      const id='day-'+esc(key);
      const amounts=Array.from(totals,([kind,total])=>{
        const caption=kind==='Balance'&&totals.size>1?'Flexible':kind==='Out'&&totals.size===1?'':kind;
        return `<span class="day-total" data-figure="${id}-${esc(kind)}">${caption?esc(caption)+' · ':''}${money(total)}</span>`;
      }).join('');
      const multi=entries.length>1;
      const stamp=date?`<time datetime="${esc(date)}">${label}</time>`:esc(label);
      const heading=multi?`<button type="button" class="day-heading day-toggle" data-action="toggle-day" data-date="${esc(key)}" aria-expanded="${!closed.has(key)}" aria-controls="${id}">
          <span>${stamp}${icon('right')}</span>
          ${amounts}
          <span class="day-reopen">Show ${count(entries.length)}</span>
        </button>`:`<div class="day-heading"><span>${stamp}</span>${amounts}</div>`;
      return `<div class="ledger-day">
        ${heading}
        <div id="${id}" class="day-entries">${rows(entries,row,items.length>=80)}</div>
      </div>`;
    }).join('');
  }
  const headings=labels=>`<div class="ledger-columns" aria-hidden="true">${labels.map(x=>`<span>${x}</span>`).join('')}</div>`;
  const coverage=(item,n)=>{
    if(!item&&!n)return '<span class="coverage"></span>';
    if(n)return `<span class="coverage" aria-label="${n} ${n===1?'warranty':'warranties'}">${icon('shield')}<span>Warranty (${n})</span><b>${n}</b></span>`;
    const status=window.CentletWarranty.status(item,store.localDate());
    const caption={active:'Warranty',soon:'Expiring',expired:'Expired',future:'Upcoming'}[status];
    const detail=caption+' · '+formatDate(item.warranty.expiry);
    return `<span class="coverage ${status}" title="${detail}" aria-label="${detail}">${icon('shield')}<span>${caption}</span></span>`;
  };
  function groups(slices){
    return rows(slices,g=>{
      const n=g.rows.length,covered=new Set(g.rows.filter(r=>r.warranty||r.purchase).map(r=>r.purchase?.id||r.id)).size;
      const incoming=g.type==='income';
      return `<button type="button" data-action="category-detail" data-id="${esc(g.id)}" data-flow="${incoming?'income':'expense'}" class="group-heading">
        <span class="row-label">${tile(g.icon,g.color)}<span class="entry-title">${esc(g.name)}</span></span>
        <span class="group-count" aria-label="${count(n)}">${n.toLocaleString('en-US')}<span> ${n===1?'entry':'entries'}</span></span>
        ${coverage(null,covered)}
        <span class="entry-amount ${incoming?'cash-in':'cash-out'}"><span class="flow-label">${incoming?'Incoming':'Outgoing'} </span>${icon(incoming?'incoming':'outgoing','flow-arrow')}${number(g.amount)}${icon('right')}</span></button>`;
    });
  }
  function stamp(key,fallback,caption){
    const full=caption+(key?' · '+formatDate(key):'');
    return `<span class="plan-date entry-meta" title="${esc(full)}" aria-label="${esc(full)}">${key?shortDate(key):fallback}</span>`;
  }
  function identity(item,cat){
    return `<span class="row-label">${tile(cat.icon,cat.color)}<span class="entry-title">${esc(item.name)}${item.warranty?icon('shield'):''}${item.attachments?.length?icon('paperclip'):''}</span></span>
      <span class="row-category entry-meta">${esc(cat.name)}</span>`;
  }
  function subscriptionCategory(sub){
    const cat=category(sub.categoryId);
    // Retain the existing service glyphs only for the default calendar category.
    if(cat.id==='subscriptions'&&cat.icon==='calendar'){
      if(/music/i.test(sub.name))Object.assign(cat,store.categoryStyle({icon:'music'}));
      else if(/cloud/i.test(sub.name))cat.icon='cloud';
      else if(/domain/i.test(sub.name))cat.icon='globe';
    }
    return cat;
  }
  function subscription({sub,info,date,value,paid}){
    const cat=subscriptionCategory(sub);
    const status=paid?'Last payment':!sub.nextDue?'Completed':sub.paused?'Paused':info.overdue?'Overdue':sub.automatic?'Automatic':'Next payment';
    const marker=info.review?'Review charge':info.overdue&&!paid?'Overdue':info.due&&!paid?'Due this month':info.paid?'Paid this month':'';
    const mark=marker?icon(marker==='Paid this month'?'check':'clock',marker==='Paid this month'?'paid-mark':'due-mark'):'';
    const frequency=frequencyLabel(sub.frequency);
    const detail=esc([frequency,status,marker!==status&&marker].filter(Boolean).join(' · '));
    return `<button type="button" class="entry-row plan-row" data-action="subscription-detail" data-id="${esc(sub.id)}">
      ${stamp(date,'Completed',status)}
      ${identity(sub,cat)}<span class="row-frequency entry-meta" title="${detail}" aria-label="${detail}">${frequency}${mark}</span>
      <span class="entry-amount">${number(value)}</span></button>`;
  }
  function progress(paid,original){
    const ratio=100*paid/original;
    const stage=paid>=original?'complete':ratio<35?'early':ratio<70?'middle':'late';
    return `<span class="meter progress-${stage}"><span style="width:${ratio}%"></span></span>`;
  }
  const debtCategory=d=>d.categoryId?category(d.categoryId):store.paymentCategory;
  function debtEntry(debt){
    const left=remaining(debt),received=debt.direction==='owed';
    if(!left){
      const date=debt.payments.reduce((max,p)=>p.date>max?p.date:max,'');
      const amount=date?debt.payments.reduce((n,p)=>p.date===date?n+p.amount:n,0):debt.original;
      return {debt,left,date,amount,subtotal:date?(received?'Received':'Paid'):'',fallback:'Settled'};
    }
    if(debt.nextDue&&debt.installment){
      return {debt,left,date:debt.nextDue,amount:store.dueAmount(debt),subtotal:received?'Expected':'Due'};
    }
    return {debt,left,date:debt.startDate,amount:left,subtotal:'Balance',fallback:'Flexible'};
  }
  function debtRow({debt:d,left,date,subtotal,fallback}){
    const paid=d.original-left,received=d.direction==='owed';
    const caption=!left?'Settled':subtotal==='Balance'?'Debt date':subtotal;
    const hint=number(paid)+' of '+number(d.original)+(received?' received':' paid');
    return `<button type="button" class="entry-row debt-row" data-action="debt-detail" data-id="${esc(d.id)}">
      ${stamp(date,fallback,caption)}${identity(d,debtCategory(d))}
      <span class="repayment-progress" aria-label="${hint}" title="${hint}">${progress(paid,d.original)}<span>${Math.floor(100*paid/d.original)}%</span></span>
      <span class="entry-amount" aria-label="${money(left)} remaining of ${money(d.original)}">${number(left)}<span class="original-value"> / ${number(d.original)}</span></span>
    </button>`;
  }
  function payment(item,history=false,previous){
    const debt=!!item.debtId,incoming=item.type==='income',when=store.parseDate(item.date);
    const action=item.activityType==='lending'?`data-action="debt-detail" data-id="${esc(item.debtId)}"`:
      debt?`data-action="edit-payment" data-id="${esc(item.debtId)}" data-payment-id="${esc(item.id)}"`:
      `data-action="edit-entry" data-id="${esc(item.id)}"`;
    const review=item.automatic&&!item.confirmed;
    const label=history?date.format(when):store.entryTitle(item,incoming&&!item.categoryId?'Income':category(item.categoryId).name);
    const change=item.subscriptionId&&previous&&previous.amount!==item.amount;
    const hint=review?'Review charge':change?'Previously '+money(previous.amount):item.note||
      (debt?item.sequence:history?'Paid':item.subscriptionId?'Subscription':'');
    const stamp=history?`<span class="history-mark ${review?'review':''}">${icon(review?'clock':'check')}</span>`:
      `<time class="date-tile" datetime="${item.date}"><b>${when.getDate()}</b>${month.format(when)}</time>`;
    return `<button class="entry-row payment-row" ${action}>${stamp}
      <span class="entry-copy"><span class="entry-title">${esc(label)}</span>
        ${hint?`<span class="entry-meta${change?' price-change':''}">${esc(hint)}</span>`:''}</span>
      ${item.attachments?.length?`<span class="payment-files" aria-label="${item.attachments.length} ${item.attachments.length===1?'attachment':'attachments'}">${icon('paperclip')}${item.attachments.length>1?item.attachments.length:''}</span>`:''}
      <span class="entry-amount ${history?'':incoming?'cash-in':'cash-out'}"><span class="flow-label">${incoming?'Incoming':'Outgoing'} </span>${history?'':icon(incoming?'incoming':'outgoing','flow-arrow')}${number(item.amount)}</span>${icon('right','row-chevron')}</button>`;
  }
  function yearRows(payments){
    const years=new Map();
    for(const p of payments){
      const year=p.date.slice(0,4);
      if(!years.has(year))years.set(year,{list:[],sum:0});
      const group=years.get(year);
      group.list.push(p);
      group.sum+=p.amount;
    }
    let index=0;
    return Array.from(years,([year,{list,sum}])=>`<section class="history-year">
      <h3>${year}<span>${number(sum)}</span></h3>
      ${rows(list,p=>payment(p,true,payments[++index]))}</section>`).join('');
  }
  function history(view,item){
    const debt=view.kind==='debt',incoming=debt&&item.direction==='owed';
    const payments=(debt?item.payments.map((p,i)=>window.CentletReports.repayment(item,p,i))
      :store.get().transactions.filter(t=>t.subscriptionId===item.id)).reverse().sort((a,b)=>b.date.localeCompare(a.date));
    const left=debt?remaining(item):0,paid=debt?item.original-left:0;
    const cat=debt?debtCategory(item):subscriptionCategory(item);
    const name=debt?'debt':'subscription';
    const options=`<div class="history-tools">
      ${debt||item.nextDue?`<button class="icon-button" data-action="edit-plan" aria-label="Edit ${name}" title="Edit ${name}">${icon('edit')}</button>`:''}
      ${!debt&&item.nextDue?`<button class="text-link" data-action="pause-plan">${item.paused?'Resume':'Pause'}</button>`:''}
      <button class="icon-button btn-danger" data-action="delete-plan" aria-label="Delete ${name}" title="Delete ${name}">${icon('delete')}</button></div>`;
    const percent=debt?100*paid/item.original:0;
    const details=debt?`<div class="history-progress">${progress(paid,item.original)}
      <div class="month-line"><span>${money(paid)} ${incoming?'received':'paid'}</span><span>${(Math.floor(percent*10)/10).toFixed(1)}%</span></div></div>
      <div class="history-facts">${item.categoryId?esc(cat.name)+' · ':''}${item.installment?frequencyLabel(item.frequency)+' · '+money(item.installment):'Flexible payments'}
      ${item.startDate?`<span>Debt date</span> ${formatDate(item.startDate)}`:''}</div>`:
      `<div class="history-facts">${esc(cat.name)} · ${item.automatic?'Automatic recording':'Manual recording'}</div>`;
    const status=debt?left?'Remaining of '+money(item.original):'Settled':frequencyLabel(item.frequency)+(item.paused?' · Paused':'');
    const canPay=debt?left:(!item.paused&&item.nextDue);
    const due=debt?left&&item.nextDue?formatDate(item.nextDue)+`<span class="due-amount">${money(store.dueAmount(item))}</span>`:left?'Flexible':'Settled':
      item.paused?'Paused':item.nextDue?formatDate(item.nextDue):'Completed';
    return `<section class="panel ledger-detail plan-detail" style="--tint:${cat.color}">
      <header class="panel-header ledger-back"><button class="text-link" data-action="record-back">${icon('left')}${esc(view.from)}</button><strong class="current-item" aria-hidden="true">${esc(item.name)}</strong>${options}</header>
      <div class="history-summary"><div><h1>${tile(cat.icon,cat.color)}${esc(item.name)}</h1>
        <div class="focus-amount" data-figure="plan">${money(debt?left:item.amount)}</div>
        <div class="history-facts">${debt?(incoming?'Owed to me':'I owe')+' · ':''}${status}</div>${details}</div>
        <div class="history-next"><div><span>${debt?'Next payment':'Next renewal'}</span><strong>${due}</strong></div>
          ${canPay?`<button class="btn btn-primary" data-action="pay-plan" ${debt?'data-record-payment':'data-mark-paid'}>${debt?incoming?'Record receipt':'Record payment':'Mark paid'}</button>`:''}</div>
      </div>
      ${item.warranty?`<button class="text-link plan-warranty" data-action="warranty-detail" data-id="${esc(window.CentletWarranty.debtPurchase(item).id)}">${icon('shield')} ${esc(item.warranty.name)} · Warranty ${icon('right')}</button>`:''}
      ${item.recordLending?`<p class="field-note">${money(item.original)} recorded as money lent on ${formatDate(item.startDate)}.</p>`:''}
      ${item.attachments?.length?`<div data-plan-files>${receipts.summary(item)}</div>`:''}
      <div class="focus-list"><div class="panel-header"><h2>Payment history</h2><span class="unit">${count(payments.length)} · ${esc(store.get().currency)}</span></div>
      <div class="entry-list">${yearRows(payments)||`<p class="empty">${debt?'Record the first payment to start tracking this balance.':'Your recorded renewals will appear here.'}</p>`}</div></div>
    </section>`;
  }
  return {daily,groups,rows,payment,history,coverage,headings,subscription,debtEntry,debtRow,debtCategory};
};
