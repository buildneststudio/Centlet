window.createWarranties=({state,icon,esc,category,formatDate,number,money,band,ledgerViews,receipts,openDialog,entryForm,debtForm,commitRecord,finish,errorAt,ask})=>{
  const model=window.CentletWarranty;
  const dates=new Map();
  function today(){
    const zone=window.CentletCloud.user.messages.zone;
    if(!dates.has(zone))dates.set(zone,new Intl.DateTimeFormat('sv-SE',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'}));
    return dates.get(zone).format(new Date());
  }
  let cached,source;
  function report(){
    const data=state(),day=today();
    if(source!==data||cached?.today!==day){
      cached=model.report(model.purchases(data),day);
      source=data;
    }
    return cached;
  }
  const lookup=id=>report().rows.find(t=>t.id===id);
  function edit(id){
    if(model.fromDebt(id))debtForm(lookup(id).debtId);
    else entryForm(id,true);
  }
  const choice=(id,label,options,value)=>`<div><label class="field-label" for="${id}">${label}</label>
    <select id="${id}" name="${id}" aria-label="${label}">${options.map(([key,name])=>`<option value="${esc(String(key))}" ${key===value?'selected':''}>${esc(name)}</option>`).join('')}</select></div>`;
  const dateField=(id,label,value)=>`<div><label class="field-label" for="${id}">${label}</label>
    <input id="${id}" name="${id}" type="date" value="${esc(value)}"></div>`;

  function field(tx){
    const w=tx?.warranty;
    return `<div class="warranty-field" data-warranty-field>
      <label class="warranty-switch" for="track-warranty">${icon('shield')}Track warranty
        <span class="switch"><input type="checkbox" role="switch" name="trackWarranty" id="track-warranty" aria-controls="warranty-options" ${w?'checked':''}><span></span></span></label>
      <div class="warranty-fields" id="warranty-options" hidden>
        <div><label class="field-label" for="w-item">Item</label><input id="w-item" name="wItem" maxlength="120" placeholder="Item name" value="${esc(w?.name||'')}"></div>
        <div><label class="field-label" for="w-seller">Store <span class="optional">(optional)</span></label><input id="w-seller" name="wSeller" maxlength="120" placeholder="Store name" value="${esc(w?.seller||'')}"></div>
        ${choice('wMonths','Coverage',model.periods,w?.months??12)}
        ${dateField('wExpiry','Expires on',w?.expiry||'')}
        ${choice('wLead','Remind me',model.reminders,w?.lead||0)}
        <p class="field-note" aria-live="polite"></p>
      </div></div>`;
  }
  function bindField(form,tx){
    const box=form.querySelector('[data-warranty-field]');
    if(!box)return;
    const options=box.querySelector('#warranty-options'),hint=options.querySelector('.field-note');
    const {trackWarranty:toggle,wMonths:period,wExpiry:end,wLead:lead,wItem:item,wSeller:seller}=form.elements;
    const date=form.elements.date||form.elements.startDate;
    function explain(){
      const when=model.notifyOn({lead:Number(lead.value),expiry:end.value||date.value});
      hint.textContent=!when?'':when<date.value?'Choose a shorter reminder or turn it off.':
        end.value<today()?'This warranty has expired. No reminder will be sent.':
        when<today()?'One reminder at the next check via your enabled channels.':
        'One reminder on '+formatDate(when)+' via your enabled channels.';
      hint.hidden=!when;
    }
    function calculate(){
      if(Number(period.value)){
        end.value=model.expiry(date.value,Number(period.value));
        end.onchange();
      }
      explain();
    }
    function show(type){
      box.hidden=type==='income'||type==='owed';
      if(form.elements.startDate){
        form.querySelector('label[for="debt-start-date-trigger"]').textContent=toggle.checked&&!box.hidden?'Purchase date':'Debt date';
        date.onchange();
      }
      options.hidden=!toggle.checked;
      form.classList.toggle('tracking-warranty',toggle.checked&&!box.hidden);
      if(toggle.checked&&!box.hidden){
        if(!item.value)item.value=(form.elements.title?.value.trim()||form.elements.description?.value.trim()||'').split(/[\r\n]/)[0].slice(0,120).replace(/[\ud800-\udbff]$/,'');
        calculate();
      }
    }
    toggle.onchange=()=>{
      show('expense');
      if(toggle.checked)box.scrollIntoView({block:'nearest',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
    };
    date.addEventListener('change',calculate);
    period.addEventListener('change',calculate);
    end.addEventListener('change',()=>{
      period.value='0';
      period.refreshChoice();
      explain();
    });
    lead.addEventListener('change',explain);
    async function collect(values){
      const previous=tx?.warranty;
      if(!toggle.checked||values.type!=='expense'){
        if(!previous)return true;
        return ask({title:'Stop tracking this warranty?',message:'This removes coverage and reminders'+(previous.claim?' along with the saved claim':'')+'. The entry and its attachments will stay.',action:'Stop tracking'});
      }
      const w={name:item.value.trim(),seller:seller.value.trim(),months:Number(period.value),expiry:end.value,lead:Number(lead.value)};
      if(previous?.claim)w.claim=previous.claim;
      const invalid=(message,focus)=>{
        errorAt(form,message);
        focus?.focus();
        return false;
      };
      if(!w.name)return invalid('Enter the item name for this warranty.',item);
      if(!w.expiry||w.expiry<values.date)return invalid('Choose an expiry date on or after the purchase.',form.querySelector('#wExpiry-trigger'));
      if(w.lead&&model.notifyOn(w)<values.date)return invalid('Choose a reminder after purchase or turn it off.',form.querySelector('#wLead-trigger'));
      if(w.claim&&w.claim.filed<values.date)return invalid('The purchase cannot be after the claim date.',form.querySelector('#'+date.id+'-trigger'));
      values.warranty=w;
      return model.valid(values)||invalid('Check the warranty dates, item and store.',item);
    }
    return {show,collect};
  }

  function statusLabel(tx,day){
    const status=model.status(tx,day),left=model.days(day,tx.warranty.expiry);
    if(status==='soon')return left?left+(left===1?' day left':' days left'):'Ends today';
    return {active:'Active',expired:'Expired',future:'Starts later'}[status];
  }
  function tile(tx){
    const cat=category(tx.categoryId);
    return `<span class="entry-icon" style="--tint:${cat.color}">${icon(cat.icon)}</span>`;
  }
  function row(tx){
    const w=tx.warranty,day=cached.today,status=model.status(tx,day);
    const sub=[w.seller||category(tx.categoryId).name,w.claim?(model.openClaim(w)?'Claim open':w.claim.status):''].filter(Boolean);
    return `<button type="button" class="entry-row warranty-row" data-action="warranty-detail" data-id="${esc(tx.id)}">
      ${tile(tx)}<span class="entry-copy"><span class="entry-title">${esc(w.name)}${tx.attachments?.length?icon('paperclip'):''}</span>
      <span class="entry-meta">${esc(sub.join(' · '))}</span></span>
      <span class="entry-amount w-${status}">${statusLabel(tx,day)}<span class="entry-meta">${formatDate(status==='future'?tx.date:w.expiry)}</span></span>${icon('right')}</button>`;
  }
  function preview(){
    const data=report();
    if(!data.total)return '';
    return `<section class="panel list-panel warranty-preview">
      <div class="panel-header"><div><h2>Warranties</h2><span class="entry-meta">Today · All purchases</span></div>
        <button class="text-link" data-action="all-warranties">View all ${icon('right')}</button></div>
      <div class="entry-list">${ledgerViews.rows(data.preview,row)}</div></section>`;
  }
  function summary(data){
    const amount=number(data.value);
    return `<div class="metrics"><div class="metric"><span>${icon('shield')}Covered now</span>
      <strong style="--digits:7">${data.covered} of ${data.total}</strong></div>
      <div class="metric"><span>${icon('wallet')}Covered value</span>
      <strong style="--digits:${amount.length}">${amount}</strong></div></div>`;
  }
  const empty='Turn on Track warranty on an expense or a purchase under I owe.';
  function statusRows(data,selection,home){
    return data.groups.map(group=>`<button type="button" class="legend-row warranty-key" style="--tint:${group.color}"
      ${home?`data-action="slice" data-index="${data.slices.indexOf(group)}"`:`data-status="${group.id}"`}
      aria-pressed="${selection===group.id}" ${group.amount?'':'disabled'}>
      <i></i><span>${group.name}</span><b>${group.amount}</b>${icon('right')}</button>`).join('');
  }
  function legend(data,selection){
    return `<div class="legend warranty-legend"><div class="panel-header"><h2>Warranty status</h2>
      <span class="unit">${esc(state().currency)}</span></div><span class="entry-meta">Today · All purchases</span>
      ${data.total?statusRows(data,selection?.id,true):`<p class="empty">${empty}</p>`}</div>`;
  }
  const newFilter=(status='all')=>({status,query:''});
  const expensesFilter=newFilter();
  function matches(tx,filter){
    const w=tx.warranty;
    if(filter.status==='claims'?!w.claim:filter.status!=='all'&&model.status(tx,cached.today)!==filter.status)return false;
    const query=filter.query.trim().toLowerCase();
    return !query||[w.name,w.seller,w.claim?.reference,tx.title,tx.description,category(tx.categoryId).name,
      ...(tx.attachments||[]).map(f=>f.name)].join(' ').toLowerCase().includes(query);
  }
  function results(filter){
    const data=report();
    const records=data.rows.filter(tx=>matches(tx,filter));
    return ledgerViews.rows(records,row)||`<p class="empty">${data.total?'No matches. Try a different search or filter.':empty}</p>`;
  }
  function filters(filter,inlineSearch=true){
    const options=[['all','All'],['active','Active'],['soon','Expiring soon'],['expired','Expired'],['claims','Claims']];
    if(report().groups.length>3)options.splice(3,0,['future','Starts later']);
    return `<div class="warranty-filters">
      <div class="warranty-chips" role="group" aria-label="Warranty status">${options.map(([id,label])=>
        `<button type="button" data-status="${id}" aria-pressed="${filter.status===id}">${label}</button>`).join('')}</div>
      ${inlineSearch?`<div class="search-wrap">${icon('search')}<input type="search" data-warranty-search aria-label="Search warranties" placeholder="Search item, store or receipt" value="${esc(filter.query)}"></div>`:''}</div>`;
  }
  function browser(tabs,search){
    const data=report();
    return `<section class="panel list-panel ledger-panel warranty-list">
      <div class="ledger-controls"><div class="panel-header"><h2>Transactions</h2><span class="unit">${data.total} tracked · All purchases</span></div>
        <div class="toolbar">${tabs}<div class="list-tools">${search}</div></div>${filters(expensesFilter,false)}</div>
      <div class="entry-list warranty-results">${results(expensesFilter)}</div></section>`;
  }
  function bindBrowser(panel,filter=expensesFilter,onFilter){
    if(!panel)return;
    const list=panel.querySelector('.warranty-results');
    function refresh(){
      list.innerHTML=results(filter);
      list.scrollTop=0;
      onFilter?.();
    }
    for(const b of panel.querySelectorAll('[data-status]'))b.onclick=()=>{
      filter.status=b.dataset.status===filter.status&&b.classList.contains('warranty-key')?'all':b.dataset.status;
      panel.querySelectorAll('[data-status]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.status===filter.status)));
      refresh();
      if(b.classList.contains('warranty-key')&&matchMedia('(max-width:900px)').matches)
        panel.querySelector('.warranty-purchases').scrollIntoView({block:'start',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
    };
    panel.querySelector('#warranty-search,[data-warranty-search]').oninput=e=>{filter.query=e.target.value;refresh();};
  }
  function reportView(filter){
    const data=report();
    let angle=30;
    const parts=data.slices.map(group=>{
      const start=angle,span=300*group.amount/data.total,gap=Math.min(.85,span*.09);
      angle+=span;
      return `<path fill="${group.color}" d="${band(start+gap,angle-gap)}"/>`;
    }).join('');
    return `<section class="warranty-report">
      <div class="warranty-plot">
        <h3>Warranties</h3>
        <div class="warranty-ring"><svg viewBox="0 0 300 300" aria-hidden="true">${parts||`<path fill="var(--track)" d="${band(30,330)}"/>`}</svg>
          <div><strong>${data.total}</strong><span>Tracked</span></div></div>
        ${statusRows(data,filter.status,false)}
        ${data.rows.some(t=>t.warranty.lead)?`<button type="button" class="text-link" data-warranty-mail>${icon('mail')}Preview reminder email</button>`:''}
      </div>
      <div class="warranty-purchases"><h3>Purchases</h3>${filters(filter)}
        <div class="entry-list warranty-results">${results(filter)}</div></div>
      </section>`;
  }
  function previewMail(){
    const day=report().today;
    const enabled=report().rows.map(t=>t.warranty).filter(w=>w.lead);
    const next=enabled.map(model.notifyOn).filter(d=>d>=day).sort()[0];
    const items=enabled.filter(w=>model.notifyOn(w)===next);
    const info=next?'For '+formatDate(next)+' · Preview only':'No upcoming reminder dates.';
    openDialog('Email preview',`<p class="section-description">${info}</p>
      ${next?`<div class="warranty-mail">${model.digest(items).html}</div>`:''}`);
  }
  function alerts(){
    const data=report();
    return data.rows.filter(tx=>tx.warranty.lead&&model.notifyOn(tx.warranty)<=data.today&&tx.warranty.expiry>=data.today)
      .map(tx=>({type:'Warranty',id:model.fromDebt(tx.id)?tx.debtId:tx.id,name:tx.warranty.name,
        date:tx.warranty.expiry,tx,notifyToday:model.notifyOn(tx.warranty)===data.today}));
  }

  function detail(id){
    const tx=lookup(id);
    if(!tx)return;
    const financed=model.fromDebt(id),owner=financed?'debt':'expense';
    const day=report().today,w=tx.warranty,c=w.claim,files=tx.attachments||[];
    const info=(label,value)=>`<div><dt>${label}</dt><dd>${esc(value)}</dd></div>`;
    const coverage=model.periods.find(([key])=>key===w.months)[1];
    const notice=model.notifyOn(w);
    const title=c?'Update claim':'Record claim';
    openDialog('Warranty',`<div class="warranty-item">${tile(tx)}
      <div><strong>${esc(w.name)}</strong><span>${w.seller?esc(w.seller)+' · ':''}${money(tx.amount)}</span></div></div>
      <div class="warranty-summary">
        <dl class="warranty-info">
          ${info('Purchased',formatDate(tx.date))}
          ${financed?info('Linked debt',tx.description):''}
          ${info('Coverage',coverage)}
          ${info('Expires',formatDate(w.expiry)+' · '+statusLabel(tx,day))}
          ${info('Reminder',notice?formatDate(notice):'Off')}
        </dl>
        <div class="warranty-files">${files.map((file,i)=>`<button type="button" data-receipt="${i}" aria-label="View receipt, ${esc(file.name)}">${icon('paperclip')}<span>${esc(file.name)}</span>${icon('right')}</button>`).join('')||`<p class="field-note">Edit the ${owner} to add a receipt.</p>`}</div>
        ${c?`<div class="warranty-claim"><strong>${esc(c.status)}</strong><span>Filed ${formatDate(c.filed)}${c.reference?' · '+esc(c.reference):''}</span>${c.note?`<p>${esc(c.note)}</p>`:''}</div>`:''}
        <div class="form-actions"><button type="button" class="btn" data-edit-expense>Edit ${owner}</button>
          ${tx.date<=day?`<button type="button" class="btn btn-primary" data-log-claim>${title}</button>`:''}</div>
      </div>
      <form class="form-stack warranty-log" hidden novalidate>
        <div class="warranty-fields">
          ${choice('claimStatus','Status',model.outcomes.map(label=>[label,label]),c?.status||'Filed')}
          ${dateField('claimDate','Filed on',c?.filed||day)}
        </div>
        <div><label class="field-label" for="claimReference">Reference number <span class="optional">(optional)</span></label>
          <input id="claimReference" name="reference" maxlength="100" value="${esc(c?.reference||'')}"></div>
        <div><label class="field-label" for="claimNote">Note <span class="optional">(optional)</span></label>
          <textarea id="claimNote" name="note" rows="3" maxlength="1000">${esc(c?.note||'')}</textarea></div>
        <p class="field-note">Contact the seller to file a claim. This log only updates your records in Centlet.</p>
        <div class="form-error" role="alert"></div>
        <div class="form-actions">${c?'<button type="button" class="btn btn-danger" data-remove-claim>Remove</button>':''}
          <button type="button" class="btn" data-cancel-claim>Cancel</button>
          <button type="submit" class="btn btn-primary">${c?'Save update':'Save claim'}</button></div>
      </form>`,dialog=>{
      const form=dialog.querySelector('.warranty-log'),body=dialog.querySelector('.warranty-summary');
      const log=dialog.querySelector('[data-log-claim]');
      function changeMode(editing){
        body.hidden=editing;
        form.hidden=!editing;
        dialog.querySelector('.dialog-head h2').textContent=editing?title:'Warranty';
        (editing?form.querySelector('.select-trigger'):log)?.focus({preventScroll:true});
      }
      dialog.querySelectorAll('[data-receipt]').forEach(b=>b.onclick=()=>receipts.preview(files,Number(b.dataset.receipt),icon));
      dialog.querySelector('[data-edit-expense]').onclick=()=>{
        if(document.querySelector('dialog[open] .insights'))window.CentletMotion.dismiss(dialog,()=>edit(id));
        else edit(id);
      };
      if(log)log.onclick=()=>changeMode(true);
      form.querySelector('[data-cancel-claim]').onclick=()=>changeMode(false);
      async function saveClaim(claim){
        if(await commitRecord(dialog,[],next=>{
          const target=financed?next.debts.find(item=>item.id===tx.debtId):next.transactions.find(item=>item.id===id);
          if(claim)target.warranty.claim=claim;
          else delete target.warranty.claim;
          delete target.sampleBatch;
        },financed?undefined:id,claim?null:remove))finish(dialog,claim?'Claim saved':'Claim removed');
      }
      const remove=form.querySelector('[data-remove-claim]');
      if(remove)remove.onclick=async()=>{
        if(await ask({title:'Remove claim?',message:'The warranty, purchase and receipts will stay.'}))await saveClaim(null);
      };
      form.onsubmit=async e=>{
        e.preventDefault();
        const inputs=form.elements;
        const claim={filed:inputs.claimDate.value,status:inputs.claimStatus.value,
          reference:inputs.reference.value.trim(),note:inputs.note.value.trim()};
        if(!claim.filed||claim.filed<tx.date||claim.filed>today())return errorAt(form,'Choose a filing date between purchase and today.');
        if(!model.valid({...tx,warranty:{...w,claim}}))return errorAt(form,'Check the filing date, reference and note.');
        await saveClaim(claim);
      };
    });
  }
  return {report,field,bindField,summary,legend,row,preview,detail,lookup,edit,browser,bindBrowser,newFilter,expensesFilter,reportView,previewMail,alerts};
};
