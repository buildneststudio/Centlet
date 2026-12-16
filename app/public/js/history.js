/* Calendar navigation uses recorded dates, independent of forecasts and filters. */
window.CentletHistory = (() => {
  const store = window.CentletStore;
  const labels = {expense:'Expenses', subscription:'Subscriptions', debt:'Debts', income:'Income'};
  const names = Array.from({length:12}, (_,i)=>new Date(2000,i,1).toLocaleDateString('en-US',{month:'long'}));
  const validDate=date=>/^\d{4}-(0[1-9]|1[0-2])-\d{2}$/.test(date);
  const typeOf=tx=>tx.type==='income'?'income':tx.subscriptionId || tx.categoryId==='subscriptions'?'subscription':'expense';
  function activity(ledger) {
    const years = new Map();
    function mark(date,type) {
      if (!validDate(date)) return;
      const year = date.slice(0,4);
      if (!years.has(year)) years.set(year, Array.from({length:12},()=>new Set()));
      years.get(year)[Number(date.slice(5,7))-1].add(type);
    }
    for (const tx of ledger.transactions) mark(tx.date,typeOf(tx));
    for (const debt of ledger.debts) {
      if(debt.startDate) mark(debt.startDate,'debt');
      if(debt.direction==='owed'&&debt.recordLending)mark(debt.startDate,'expense');
      for (const payment of debt.payments) mark(payment.date,'debt');
    }
    return years;
  }

  // Empty selection means all markers. A filter never removes a month or changes its destination.
  function toggleType(selected,key) {
    const next=new Set(selected);
    if(key==='all')next.clear();
    else if(next.has(key))next.delete(key);
    else if(Object.hasOwn(labels,key))next.add(key);
    return next;
  }
  const visibleTypes=(types,selected)=>Object.keys(labels).filter(key=>types.has(key) && (!selected.size || selected.has(key)));
  const dot=type=>`<i class="month-dot ${type}" aria-hidden="true"></i>`;
  function browse({ledger,selected,openDialog,choose,close,icon}) {
    const years=activity(ledger);
    const current=store.localDate().slice(0,7);
    let filters=new Set();
    const legend=Object.entries(labels).map(([key,label])=>`<button type="button" data-kind="${key}" aria-pressed="false">
      ${dot(key)}${label}</button>`).join('');
    openDialog('Browse months', `
      <div class="month-search">${icon('search')}
        <input type="search" aria-label="Search month or year" placeholder="Search month or year" autocomplete="off">
      </div>
      <div class="month-key" role="group" aria-label="Filter activity dots">
        <button type="button" data-kind="all" aria-pressed="true">All</button>${legend}
      </div>
      <div class="year-results"></div>
      <div class="month-footer"><span role="status"></span>
        <button type="button" class="text-link" data-month="${current}">This month</button>
      </div>`, dialog=>{
      dialog.classList.add('month-browser');
      const search=dialog.querySelector('.month-search input');
      const results=dialog.querySelector('.year-results');
      const status=dialog.querySelector('.month-footer [role=status]');
      function updateMarks(){
        let count=0;
        for(const b of dialog.querySelectorAll('[data-kind]')){
          const key=b.dataset.kind;
          b.setAttribute('aria-pressed',String(key==='all'?!filters.size:filters.has(key)));
        }
        for(const b of results.querySelectorAll('[data-month]')){
          const [year,mm]=b.dataset.month.split('-'),i=Number(mm)-1;
          const types=years.get(year)[i];
          const marks=visibleTypes(types,filters);
          if(marks.length)count++;
          const description=marks.length?marks.map(type=>labels[type]).join(', ')
            :types.size?'No matching activity':'No entries';
          const label=names[i]+' '+year;
          b.setAttribute('aria-label',label+', '+description);
          b.title=label+' · '+description;
          b.querySelector('.month-marks').innerHTML=marks.map(dot).join('');
        }
        status.textContent=filters.size?`${count} matching ${count===1?'month':'months'}`:'Select types to filter the dots.';
      }
      function draw(){
        const terms=search.value.trim().toLowerCase().split(/[\s,./-]+/).filter(Boolean);
        const sections=[];
        for(const year of [...years.keys()].sort().reverse()){
          const buttons=[];
          years.get(year).forEach((_,i)=>{
            const name=names[i],mm=String(i+1).padStart(2,'0'),key=year+'-'+mm;
            if(!terms.every(t=>year.startsWith(t) || name.toLowerCase().startsWith(t) || mm===t || String(i+1)===t))return;
            buttons.push(`<button type="button" data-month="${key}" aria-pressed="${key===selected}"
              ${key===current?'aria-current="date"':''}>${name.slice(0,3)}<span class="month-marks"></span></button>`);
          });
          if(buttons.length)sections.push(`<section><h3>${year}</h3><div class="month-grid">${buttons.join('')}</div></section>`);
        }
        results.innerHTML=sections.join('')||`<p class="empty">${years.size?'No matching months. Try a month name or a year.':'Your first entry will appear here.'}</p>`;
        updateMarks();
        results.scrollTop=0;
        if(!terms.length){
          const active=results.querySelector('[aria-pressed=true]')?.closest('section');
          if(active && active.getBoundingClientRect().bottom>results.getBoundingClientRect().bottom)results.scrollTop=active.offsetTop;
        }
      }
      draw();
      search.addEventListener('input',draw);
      search.addEventListener('keydown',event=>{
        if(event.key==='Enter'){
          event.preventDefault();
          results.querySelector('button')?.click();
        } else if(event.key==='Escape' && search.value){
          event.preventDefault();search.value='';draw();
        }
      });
      dialog.addEventListener('click',event=>{
        const button=event.target.closest('button');
        if(!button || dialog.classList.contains('closing'))return;
        const {kind,month}=button.dataset;
        if(kind){
          filters=toggleType(filters,kind);
          updateMarks();
        } else if(month){
          close(dialog);
          if(month!==selected)choose(month);
        }
      });
      if(matchMedia('(pointer:fine)').matches)search.focus({preventScroll:true});
    });
  }
  return {activity,toggleType,visibleTypes,browse};
})();
