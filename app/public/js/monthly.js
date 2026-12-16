/* On-demand monthly comparisons and local print preview. Reuse the ledger's
   cash basis, currency formatter, budget rules and Centlet's ring geometry. */
(() => {
  'use strict';
  window.createMonthly = ({state,icon,esc,number,money,band,openDialog,openCategory}) => {
    const store=window.CentletStore,reports=window.CentletReports,motion=window.CentletMotion;
    const label=(date,options)=>store.parseDate(date).toLocaleDateString('en-GB',options);
    const day=date=>label(date,{day:'numeric',month:'short'});
    const title=date=>label(date,{month:'long',year:'numeric'});
    const range=(start,end)=>end===store.addDays(store.addMonths(start,1),-1)
      ? title(start) : (start===end?'':'1–')+day(end)+' '+start.slice(0,4);
    let cache;
    function data(month) {
      const ledger=state(),today=store.localDate();
      if(cache?.ledger===ledger&&cache.month===month&&cache.today===today)return cache;
      const stats=reports.monthComparison(ledger,month,today);
      const limits=ledger.budgetEnabled?window.CentletBudgets.limits(ledger,month):new Map();
      return cache={...stats,month,today,ledger,limits,current:range(stats.start,stats.end),prior:range(stats.previousStart,stats.previousEnd)};
    }
    function difference(stats,row) {
      const delta=row?row.amount-row.previous:stats.spending-stats.previousSpending;
      if(!stats.comparable)return stats.start>stats.today?'Future month':'No previous activity to compare';
      return delta?`<b>${money(Math.abs(delta))} ${delta<0?'less':'more'}</b> than ${stats.prior}`
        : `Same spending as ${stats.prior}`;
    }
    function trend(delta){
      return delta?icon(delta<0?'trendDown':'trendUp',delta<0?'cash-in':'cash-out'):icon('calendar');
    }
    function balance(value) {
      return `${money(Math.abs(value))} ${value<0?'over':'left'}`;
    }
    function insight(month,budget) {
      const stats=data(month),limit=stats.limits.get('');
      if(budget&&limit)return `<button class="month-insight" data-action="budget-summary" title="View budget in the monthly PDF">${icon('target')}<span><b>${balance(limit-stats.spending)}</b> ${stats.spending>limit?'your monthly budget':'in your budget'}</span><span class="flow-label">View budget in the monthly PDF</span>${icon('pdf')}</button>`;
      if(!stats.comparable&&!stats.spending)return '';
      const milestone=stats.last<stats.today&&limit&&stats.spending>0&&limit>stats.spending;
      const text=milestone?`Month complete · <b>${money(limit-stats.spending)} under budget</b>`:
        stats.comparable?difference(stats):'Review this month’s spending';
      return `<button class="month-insight" data-action="compare-month">${milestone?icon('check','cash-in'):stats.comparable?trend(stats.spending-stats.previousSpending):icon('calendar')}<span>${text}</span>${icon('right')}</button>`;
    }
    const track=(n,max,color)=>`<div class="month-track"><i style="width:${Math.min(100,100*n/(max||1))}%;background:${color}"></i></div>`;
    const line=(key,value)=>`<div class="month-line"><span>${key}</span><b>${value}</b></div>`;
    function bars(stats,income=false) {
      const a=income?stats.previousIncome:stats.previousSpending,b=income?stats.income:stats.spending;
      const max=Math.max(a,b);
      return `<div class="month-bars">${stats.comparable?line(stats.prior,number(a))+track(a,max,'var(--month-gray)'):''}
        ${line(stats.current,number(b))+track(b,max,'var(--blue)')}</div>`;
    }
    function compare(month){
      const stats=data(month);
      openDialog('Spending comparison',`<div class="month-compare">
        <p>${difference(stats)} · ${esc(stats.ledger.currency)}</p>${bars(stats)}
        <div class="panel-header"><h3>${stats.comparable?'Change by category':'Spending by category'}</h3></div>
        ${stats.rows.map((row,i)=>{
          const delta=row.amount-row.previous;
          return `<button class="entry-row" data-compare="${i}"><span class="entry-icon" style="--tint:${row.color}">${icon(row.icon)}</span>
            <span class="entry-copy"><span class="entry-title">${esc(row.name)}</span></span>
            <b class="${stats.comparable&&delta?(delta<0?'cash-in':'cash-out'):''}">${stats.comparable?(delta>0?'+':'')+number(delta):number(row.amount)}</b>${icon('right')}</button>`
        }).join('')}
        <button class="text-link" data-compare-report>View monthly report ${icon('right')}</button></div>`,dialog=>{
        dialog.querySelector('[data-compare-report]').onclick=()=>preview(month,2);
        dialog.querySelectorAll('[data-compare]').forEach(button=>button.onclick=()=>{
          motion.dismiss(dialog,()=>openCategory(stats.rows[button.dataset.compare].id));
        });
      });
    }
    function ring(stats,selected=null,incoming=false){
      let angle=30;
      const arcs=stats.rows.filter(row=>row.amount).map(row=>{
        const span=300*row.amount/stats.spending,gap=Math.min(.8,span*.075);
        const path=band(angle+gap,angle+span-gap);
        angle+=span;
        return `<path data-segment="${esc(row.id)}" d="${path}" color="${row.color}" fill="currentColor" opacity="${selected&&selected.id!==row.id ? '.17' : '1'}"/>`;
      }).join('');
      const amount=selected?((stats.spending?100*selected.amount/stats.spending:0).toFixed(1)+'%'):number(stats.spending);
      return `<div class="dial month-ring"><svg class="ring" viewBox="0 0 300 300" aria-hidden="true">
        ${arcs||`<path d="${band(30,330)}" fill="var(--track)"/>`}</svg>
        <div class="dial-copy"><span>${selected?'Share':'Total spent'}</span>
          <strong data-figure="share" style="--digits:${Math.max(8,amount.length)}">${amount}</strong><small>${selected?(incoming?'of income':'of spending'):esc(stats.ledger.currency)}</small></div></div>`;
    }
    function categoryDetail(month,id,entries,list,filtered,incoming=false) {
      const ledger=state();
      const groups=incoming?reports.incomeGroups(ledger,reports.cashEntries(ledger,month+'-01',month+'-31')):null;
      const stats=incoming?{ledger,rows:groups,spending:groups.reduce((n,g)=>n+g.amount,0)}:data(month);
      const row=stats.rows.find(r=>r.id===id)||store.spendingCategories(ledger).find(r=>r.id===id)||
        (id===store.paymentCategory.id?store.paymentCategory:id===store.lendingCategory.id?store.lendingCategory:
          incoming?{id,name:'Income',icon:'income',color:'#119b58'}:{id,name:'Other',icon:'more'});
      const {icon:glyph,color}=incoming?row:store.categoryStyle(row);
      const limit=stats.limits?.get(id),spent=row.amount||0;
      const editable=!incoming&&ledger.budgetEnabled&&store.spendingCategories(ledger).some(c=>c.id===id);
      const canAdd=id!==store.paymentCategory.id&&id!==store.lendingCategory.id;
      const action=editable?`<button class="text-link" data-budget-id="${esc(id)}" aria-label="${limit?'Edit':'Set'} category budget">
        ${icon(limit?'edit':'plus')}${limit?'Edit budget':'Set budget'}</button>`:'';
      const matches=filtered?' · '+money(entries.reduce((sum,t)=>sum+t.amount,0)):'';
      return `<div class="category-focus" style="--tint:${color}">
        ${ring(stats,{...row,amount:spent},incoming)}
        <div class="focus-info"><div class="panel-header"><h1><span class="entry-icon">${icon(glyph)}</span>${esc(row.name)}</h1>${action}</div>
        <div class="focus-amount" data-figure="spent">${money(spent)} ${incoming?'received':'spent'}</div>
        <div class="focus-balance">${limit?`${balance(limit-spent)} · ${money(limit)} monthly budget`:`${money(stats.spending)} in total ${incoming?'income':'expenses'} this month`}</div>
        ${limit?track(spent,limit,spent>limit?'var(--outgoing)':'var(--tint)'):''}
        ${stats.comparable?`<div class="focus-change">${trend(spent-(row.previous||0))}<span>${difference(stats,{amount:spent,previous:row.previous||0})}</span></div>`:''}
        </div>
      </div><section class="focus-list"><div class="panel-header"><h2>${filtered?'Matching payments':incoming?'Money in':'Payments'}</h2>
        <span class="unit">${entries.length.toLocaleString('en-US')} ${entries.length===1?'entry':'entries'}${matches}</span>
        ${canAdd?`<button class="text-link" data-action="category-add">${icon('plus')}Add entry</button>`:''}</div><div class="entry-list">${list}</div></section>`;
    }
    function preview(month,page=1,start=month+'-01',end=store.addDays(store.addMonths(month+'-01',1),-1),scope=null){
      const {ledger,today}=data(month);
      const period=start.endsWith('-01')&&end===store.addDays(store.addMonths(start,1),-1)?title(start):
        label(start,{day:'numeric',month:'short',year:'numeric'})+' – '+label(end,{day:'numeric',month:'short',year:'numeric'});
      window.CentletViewer({
        report:{initial:page,title:scope?'Filtered report':'Full financial report',
          subtitle:scope?scope.name+' · '+period:period},
        load:({details})=>window.CentletPDF({ledger,start,end,today,details,number,band,scope})
      });
    }
    return {insight,compare,categoryDetail,preview};
  };
})();
