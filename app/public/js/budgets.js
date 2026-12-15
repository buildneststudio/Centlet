// Monthly allowances are encrypted ledger records. '' identifies the overall budget.
// A one-month exception wins over the recurring rule, even when it suspends it (zero).
'use strict';
(()=>{
  function limits(ledger,month){
    const current=new Map();
    for(const rule of ledger.budgets||[]){
      if(rule.month>month || (rule.scope==='once'&&rule.month!==month))continue;
      const prior=current.get(rule.categoryId);
      if(!prior||rule.month>prior.month||rule.scope==='once')current.set(rule.categoryId,rule);
    }
    return new Map([...current].map(([key,r])=>[key,r.amount]));
  }

  function setLimit(ledger,categoryId,month,scope,amount){
    const rules=ledger.budgets ||= [];
    const same=r=>r.categoryId===categoryId&&r.month===month;
    const existing=rules.find(r=>same(r)&&r.scope===scope);
    // Starting a recurring rule also replaces this month's exception. Preserve
    // explicitly scheduled changes in other months, including future exceptions.
    ledger.budgets=rules.filter(r=>!same(r)||(scope==='once'&&r.scope==='monthly'));
    if(amount||limits(ledger,month).get(categoryId)){
      ledger.budgets.push({id:existing?.id||window.CentletStore.id(),categoryId,scope,month,amount});
    }
  }

  const monthNumber=m=>Number(m.slice(0,4))*12+Number(m.slice(5,7))-1;
  // Sum monthly allowances over a report period. Accumulate intervals rather
  // than scanning the entire ledger once per month or once per category.
  function period(ledger,start,end,today){
    const reports=window.CentletReports;
    const data=reports.timeline(ledger,start,end);
    const first=monthNumber(start),last=monthNumber(end),months=last-first+1;
    const amounts=new Map(),coverage=new Map(),rules=new Map();
    const bins=data.bins.map((b,i)=>({...b,i,limit:0}));
    for(const rule of ledger.budgets||[]){
      if(monthNumber(rule.month)>last)continue;
      if(!rules.has(rule.categoryId))rules.set(rule.categoryId,[]);
      rules.get(rule.categoryId).push(rule);
    }
    const perMonth=Array(months).fill(0);
    for(const [key,changes] of rules){
      changes.sort((a,b)=>a.month.localeCompare(b.month)||a.scope.localeCompare(b.scope));
      let recurring=0,cursor=first,total=0,count=0;
      function add(to,value){
        if(value&&to>cursor){
          total+=value*(to-cursor);
          count+=to-cursor;
          if(!key)perMonth.fill(value,cursor-first,to-first);
        }
        cursor=to;
      }
      for(const rule of changes){
        const m=monthNumber(rule.month);
        if(m>=first)add(m,recurring);
        if(rule.scope==='monthly')recurring=rule.amount;
        else if(m>=first)add(m+1,rule.amount);
      }
      add(last+1,recurring);
      amounts.set(key,total);
      coverage.set(key,count);
    }
    let running=0;
    if(months===1){
      for(const b of bins){b.limit=perMonth[0];running+=b.spending;b.spending=running;}
    }else{
      for(let i=0;i<months;i++){
        const index=data.unit==='year'?Math.floor((first+i)/12)-Math.floor(first/12):i;
        bins[index].limit+=perMonth[i];
      }
    }
    // Stop the line at today's date unless a later expense was explicitly posted.
    const through=bins.reduce((n,b)=>b.count||b.date<=today.slice(0,b.date.length)?b.i:n,-1);
    return {months,amounts,coverage,bins,through,unit:data.unit,spent:data.spending,
      rows:categories(ledger,data.categories,amounts)};
  }

  function categories(ledger,spent,amounts){
    const byId=new Map(spent.map(s=>[s.id,s]));
    const list=window.CentletStore.spendingCategories(ledger).map(c=>({...c,...window.CentletStore.categoryStyle(c),
      amount:byId.get(c.id)?.amount||0,limit:amounts.get(c.id)||0}));
    // Legacy entries without a current category still count towards the total.
    const ids=new Set(list.map(c=>c.id));
    for(const s of spent)if(!ids.has(s.id))list.push({...s,limit:0,legacy:true});
    // Preserve category order for equal spending, even when a limit changes.
    return list.sort((a,b)=>b.amount-a.amount);
  }

  function create({state,icon,esc,number,money,unit,pickers,render,notify,amountError,ask,categoryLink}){
    const store=window.CentletStore;
    const currentMonth=()=>store.localDate().slice(0,7);
    const monthName=m=>store.parseDate(m+'-01').toLocaleString('en',{month:'long',year:'numeric'});
    function percentage(spent,limit,digits){
      const value=100*spent/limit;
      if(spent>limit&&value.toFixed(digits)<=100)return '>100%';
      if(spent<limit&&value.toFixed(digits)>=100)return '<100%';
      return value.toFixed(digits)+'%';
    }
    function ring(spent,limit,mini=false){
      const progress=limit?Math.min(100,100*spent/limit):0;
      const pct=limit?percentage(spent,limit,mini?0:1):'';
      const graphic=`<svg viewBox="0 0 100 100" aria-hidden="true" class="usage-ring ${spent>limit&&limit?'over':''}">
        <circle cx="50" cy="50" r="44" stroke="var(--track)"/>
        ${progress?`<circle class="usage-ink" cx="50" cy="50" r="44" pathLength="100" stroke-dasharray="${progress} 100" transform="rotate(-90 50 50)"/>`:''}</svg>`;
      if(mini)return `<span class="budget-percent">${graphic}${esc(pct)}</span>`;
      return `<div class="usage-dial">${graphic}<div class="dial-copy" aria-live="polite">
        <span>${limit?'Budget used':'Total spent'}</span>
        <strong style="--digits:${Math.max(6,(pct||number(spent)).length)}">${esc(pct||number(spent))}</strong>
        ${limit?'':`<small>${esc(state().currency)}</small>`}</div></div>`;
    }
    function button(limit,label){
      const title=(limit?'Edit ':'Set ')+label;
      return `<button type="button" class="budget-edit" aria-haspopup="dialog" aria-label="${title}" title="${title}" data-budget-id="">${icon(limit?'edit':'plus')}</button>`;
    }
    function settings(){
      const on=state().budgetEnabled;
      const limit=on&&limits(state(),currentMonth()).get('');
      return `<div class="settings-row"><div><div class="settings-row-title">Track budget</div>
        <div class="settings-row-note">Show budget controls on Home and in Reports.</div></div>
        <label class="switch"><input id="setting-budget" type="checkbox" aria-label="Track budget" ${on?'checked':''}><span></span></label></div>
        ${on?`<div class="settings-row"><div><div class="settings-row-title">Monthly budget</div>
          <div class="settings-row-note">${monthName(currentMonth())} · ${limit?money(limit):'Optional'}</div></div>
          ${button(limit,'monthly budget')}</div>`:''}`;
    }
    function summary(report,limit){
      const metric=(glyph,label,value,action='')=>`<div class="metric"><span>${icon(glyph)}${label}${action}</span>
        <strong style="--digits:${Math.max(6,number(value).length)}">${value===null?'—':number(value)}</strong></div>`;
      return `<div class="metrics budget-metrics">
        ${state().incomeEnabled?metric('income','Income',report.income):''}
        ${metric('target','Budget',limit||null,button(limit,'monthly budget'))}
        ${state().incomeEnabled?metric('wallet','Remaining',report.income-report.total):''}</div>`;
    }
    const categoryName=row=>`${icon(row.icon)}<span class="label" title="${esc(row.name)}">${esc(row.name)}</span>`;
    function rowAction(row,editable){
      if(!editable||row.legacy)return 'disabled';
      const title=esc((row.limit?'Edit':'Set')+' budget for '+row.name);
      return `aria-haspopup="dialog" data-budget-id="${esc(row.id)}" title="${title}"`;
    }
    function legend(report,amounts){
      const rows=categories(state(),report.slices,amounts);
      return `<div class="legend budget-legend spending-legend">
        <div class="panel-header"><h2>Budget by category</h2><span class="unit">${esc(state().currency)}</span></div>
        <div class="budget-head"><span>Category</span><span>Budget used</span><span>Spent</span></div>
        <div class="budget-scroll">${rows.map(r=>`<div class="spending-line">${categoryLink(r)}<button class="legend-row" style="--tint:${r.color}" ${rowAction(r,true)}>
          ${categoryName(r)}${r.limit?ring(r.amount,r.limit,true):r.legacy?'—':`<span class="budget-add">${icon('plus')}</span>`}
          <b>${number(r.amount)}</b></button></div>`).join('')}</div></div>`;
    }

    function report(data,start,end,chartShell){
      const {months,spent,coverage,amounts}=data;
      const limit=amounts.get('')||0;
      const partial=!start.endsWith('-01')||store.addDays(end,1).slice(8)!=='01';
      const editable=months===1,over=limit<spent;
      const metric=(label,value,tone='',edit='')=>`<div><span>${label}${edit}</span>
        <strong class="${tone}">${value===null?'—':number(value)}</strong></div>`;
      function row(category){
        const {limit,amount,id}=category,over=amount>limit;
        const count=coverage.get(id);
        return `<button type="button" class="ins-row budget-row" style="--tint:${category.color}" ${rowAction(category,editable)}>
          <span class="budget-name">${categoryName(category)}
            ${limit?`<small class="budget-balance ${over?'is-over':'is-under'}">${number(Math.abs(limit-amount))}${over?' over':' left'}</small>`:''}</span>
          <span class="budget-limit${limit?'':' unset'}">${limit?number(limit):editable&&!category.legacy?icon('plus'):'—'}
            ${limit&&count<months?`<small>${count} of ${months} months</small>`:''}</span>
          ${limit?ring(amount,limit,true):'<span class="budget-percent">—</span>'}
          <span class="budget-spent">${number(amount)}</span>
        </button>`;
      }
      const note=[];
      if(partial)note.push('Spending covers the selected dates. Limits are for full months.');
      if(!editable)note.push('Select one month to edit budgets.');
      if(limit&&coverage.get('')<months)note.push(`Budget set for ${coverage.get('')} of ${months} months. Spending includes the whole period.`);
      const heading=editable?partial?'Cumulative spending':start.startsWith(currentMonth())?'Spending this month':'Monthly spending':'Budget and spending';
      const overview=`<div class="ins-heading budget-heading"><h3>${heading} <small>${esc(state().currency)}</small></h3>
          ${limit?`<div class="budget-usage">${ring(spent,limit,true)} used</div>`:''}</div>
        <div class="ins-stats budget-stats">
          ${metric('Total spent',spent)}
          ${metric(editable?'Monthly budget':'Period budget',limit||null,'',editable?button(limit,'monthly budget'):'')}
          ${metric(limit&&over?'Over budget':'Budget left',limit?Math.abs(limit-spent):null,limit?over?'is-over':'is-under':'')}
        </div>
        ${spent||limit?chartShell():'<div class="ins-empty">No spending or monthly budget in this period.</div>'}
        ${note.length?`<p class="ins-note">${note.join(' ')}</p>`:''}`;
      return {overview,row};
    }

    function edit(trigger,month,refresh){
      const ledger=state(),id=trigger.dataset.budgetId;
      const amounts=limits(ledger,month),limit=amounts.get(id)||0;
      const data=window.CentletReports.expenses(ledger,month);
      const spent=id?data.slices.find(c=>c.id===id)?.amount||0:data.total;
      const name=id?store.spendingCategories(ledger).find(c=>c.id===id)?.name:'Monthly budget';
      if(!name)return;
      const recurring=trigger.closest('.settings-row') || !limit && !ledger.budgets?.some(r=>r.categoryId===id);
      const dialog=pickers.panel(name,`<form class="form-stack budget-form" novalidate>
        <div class="budget-context"><span>${monthName(month)}</span><span>Spent <b>${number(spent)}</b></span></div>
        <label><span class="field-label">Budget (${esc(ledger.currency)})</span>
          <input name="amount" type="text" inputmode="decimal" maxlength="20" value="${unit().input(limit)}" placeholder="${unit().placeholder}" autocomplete="off"></label>
        <div class="budget-left" aria-live="polite"></div>
        <div class="budget-scope">
          <label><input type="radio" name="scope" value="once" ${recurring?'':'checked'}>This month only</label>
          <label><input type="radio" name="scope" value="monthly" ${recurring?'checked':''}>This month and future months</label>
        </div>
        <p class="field-note" data-budget-warning hidden></p>
        <div class="form-error" role="alert"></div>
        <div class="form-actions">${limit?'<button type="button" class="btn btn-danger" data-remove-limit>Remove</button>':'<button type="button" class="btn" data-cancel>Cancel</button>'}
          <button type="submit" class="btn btn-primary">Save budget</button></div>
      </form>`,'budget-sheet',trigger);
      const form=dialog.querySelector('form'),field=form.elements.amount;
      const warning=form.querySelector('[data-budget-warning]'),error=form.querySelector('.form-error');
      const left=form.querySelector('.budget-left');
      const other=[...amounts].reduce((n,[key,value])=>key&&key!==id?n+value:n,0);
      const read=()=>unit().parse(field.value.trim().replace(',','.'));
      const valid=n=>n>0&&n<=100000000000;
      function preview(){
        const amount=read(),total=id?amounts.get(''):amount;
        error.textContent='';
        left.textContent=valid(amount)?money(Math.abs(amount-spent))+(spent>amount?' over budget':' left'):'';
        left.classList.toggle('is-over',spent>amount);
        left.classList.toggle('is-under',spent<=amount);
        const excess=other+(id?amount:0)-total;
        warning.hidden=!(valid(amount)&&total&&excess>0);
        warning.textContent=warning.hidden?'':`Category limits exceed the monthly budget by ${money(excess)}. You can still save.`;
      }
      async function submit(amount){
        if(form.inert)return;
        if(state()!==ledger){error.textContent='Your records changed. Reopen this budget to continue.';return;}
        if(amount!==0&&!valid(amount)){error.textContent=amount>100000000000?'This amount exceeds the record limit.':amountError();field.focus();return;}
        form.inert=true;
        dialog.inert=true;
        dialog.dataset.saving='';
        try{
          await window.CentletCloud.commit([],()=>store.update(next=>setLimit(next,id,month,form.elements.scope.value,amount)));
        }catch{
          delete dialog.dataset.saving;
          dialog.inert=false;
          form.inert=false;
          error.textContent='Budget not confirmed. Check your connection and reload.';
          return;
        }
        delete dialog.dataset.saving;
        const same=rule=>rule.categoryId===id&&rule.month===month;
        const before=(ledger.budgets||[]).filter(same);
        const saved=state();
        // The dashboard cannot receive focus while the mobile sheet is still modal.
        pickers.dismiss(dialog,()=>{
          render(trigger.closest('.dashboard') ? `.dashboard [data-budget-id="${CSS.escape(id)}"]` : null);
          refresh?.();
          // A nested report owns the screen while open, so its background toast
          // cannot be used as an interactive control.
          const undo=!refresh&&saved===state()?next=>{
            next.budgets=next.budgets.filter(rule=>!same(rule)).concat(before);
          }:null;
          notify(amount?'Budget saved':'Budget removed',undo);
        });
      }
      dialog.addEventListener('cancel',event=>{if(form.inert)event.preventDefault();});
      field.oninput=preview;
      form.onsubmit=e=>{e.preventDefault();const amount=read();submit(amount===0?NaN:amount);};
      const remove=form.querySelector('[data-remove-limit]');
      if(remove)remove.onclick=async()=>{
        const when=form.elements.scope.value==='once'?monthName(month)+' only':'the months from '+monthName(month)+' until your next scheduled change';
        if(await ask({title:'Remove budget?',action:'Remove',message:`Remove the ${money(limit)} limit for ${when}?`,
          detail:'Your recorded spending stays the same.'}))submit(0);
      };
      else form.querySelector('[data-cancel]').onclick=()=>pickers.dismiss(dialog);
      preview();
      if(matchMedia('(pointer:fine)').matches)field.select();
    }
    return {settings,edit,summary,legend,ring,report};
  }
  window.CentletBudgets={limits,setLimit,period,create};
})();
