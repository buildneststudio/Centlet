// Rendering only. All list, history and report edits use the account ledger.
window.createLedgerViews=({icon,esc,store,number,money,category,formatDate,frequencyLabel,receipts,remaining})=>{
  const count=n=>n.toLocaleString('en-US')+(n===1?' entry':' entries');
  const date=new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'long'});
  const month=new Intl.DateTimeFormat('en-GB',{month:'short'});
  const tile=(glyph,color)=>`<span class="entry-icon" style="--tint:${color}">${icon(glyph)}</span>`;
  // One continuous list. Let the browser defer off-screen layout for long ledgers.
  function rows(items,row){
    if(items.length<80)return items.map(row).join('');
    let html='';
    for(let i=0;i<items.length;i+=32){
      const batch=items.slice(i,i+32);
      html+=`<div class="entry-batch" style="--batch:${batch.length}">${batch.map((item,j)=>row(item,i+j)).join('')}</div>`;
    }
    return html;
  }
  function groups({slices,total}){
    return rows(slices,g=>{
      const percent=100*g.amount/total;
      return `<button type="button" data-action="category-detail" data-id="${esc(g.id)}" class="group-heading" style="--tint:${g.color}">
        ${tile(g.icon,g.color)}<span class="entry-copy"><span class="entry-title">${esc(g.name)}</span><span class="entry-meta">${count(g.rows.length)}</span></span>
        <span class="group-share"><span class="meter"><span style="width:${percent}%"></span></span>${percent.toFixed(1)}%</span>
        <span class="entry-amount">${number(g.amount)}</span>${icon('right')}</button>`;
    });
  }
  function payment(item,history=false,previous){
    const debt=!!item.debtId,incoming=item.type==='income',when=store.parseDate(item.date);
    const action=debt?`data-action="edit-payment" data-id="${esc(item.debtId)}" data-payment-id="${esc(item.id)}"`:
      `data-action="edit-entry" data-id="${esc(item.id)}"`;
    const review=item.automatic&&!item.confirmed;
    const label=history?date.format(when):item.description?.split('\n')[0]||category(item.categoryId).name;
    const change=item.subscriptionId&&previous&&previous.amount!==item.amount;
    const hint=review?'Review charge':change?'Previously '+money(previous.amount):item.note||
      (debt?item.sequence:history?'Paid':item.subscriptionId?'Subscription':'');
    const stamp=history?`<span class="history-mark ${review?'review':''}">${icon(review?'clock':'check')}</span>`:
      `<time class="date-tile" datetime="${item.date}"><b>${when.getDate()}</b>${month.format(when)}</time>`;
    return `<button class="entry-row payment-row" ${action}>${stamp}
      <span class="entry-copy"><span class="entry-title">${esc(label)}</span>
        ${hint?`<span class="entry-meta${change?' price-change':''}">${esc(hint)}</span>`:''}</span>
      ${item.attachments?.length?`<span class="payment-files" aria-label="${item.attachments.length} ${item.attachments.length===1?'attachment':'attachments'}">${icon('paperclip')}${item.attachments.length>1?item.attachments.length:''}</span>`:''}
      <span class="entry-amount ${incoming?'cash-in':'cash-out'}"><span class="flow-label">${incoming?'Incoming':'Outgoing'} </span>${icon(incoming?'incoming':'outgoing','flow-arrow')}${number(item.amount)}</span>${icon('right','row-chevron')}</button>`;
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
    const cat=debt?store.paymentCategory:category(item.categoryId);
    const name=debt?'debt':'subscription';
    const options=`<div class="history-tools">
      ${debt||item.nextDue?`<button class="icon-button" data-action="edit-plan" aria-label="Edit ${name}" title="Edit ${name}">${icon('edit')}</button>`:''}
      ${!debt&&item.nextDue?`<button class="text-link" data-action="pause-plan">${item.paused?'Resume':'Pause'}</button>`:''}
      <button class="icon-button btn-danger" data-action="delete-plan" aria-label="Delete ${name}" title="Delete ${name}">${icon('delete')}</button></div>`;
    const progress=debt?100*paid/item.original:0;
    const details=debt?`<div class="history-progress"><div class="meter"><span style="width:${progress}%"></span></div>
      <div class="month-line"><span>${money(paid)} ${incoming?'received':'paid'}</span><span>${progress.toFixed(1)}%</span></div></div>
      <div class="history-facts">${item.installment?frequencyLabel(item.frequency)+' · '+money(item.installment):'Flexible payments'}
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
      ${item.attachments?.length?`<div data-plan-files>${receipts.summary(item)}</div>`:''}
      <div class="focus-list"><div class="panel-header"><h2>Payment history</h2><span class="unit">${count(payments.length)} · ${esc(store.get().currency)}</span></div>
      <div class="entry-list">${yearRows(payments)||`<p class="empty">${debt?'Record the first payment to start tracking this balance.':'Your recorded renewals will appear here.'}</p>`}</div></div>
    </section>`;
  }
  return {groups,rows,payment,history};
};
