/* On-demand reports. One dialog, no separate navigation or cached account data. */
'use strict';
(() => {
  const labels = {spend:'Spending', budget:'Budget', income:'Income', prices:'Subscriptions', debt:'Debt', flow:'Cash flow',warranties:'Warranties'};
  const symbols = {spend:'wallet',budget:'target',income:'income',prices:'calendar',debt:'layers',flow:'trendUp',warranties:'shield'};
  const periodGroups = [
    ['Month',[
      ['current','This month','This month'],['1','Home month','1M']
    ]],
    ['Rolling periods',[
      ['3','Last 3 months','3M'],['6','Last 6 months','6M'],
      ['12','Last 12 months','12M'],['36','Last 3 years','3Y']
    ]],
    ['Calendar periods',[
      ['year','This year','This year'],['ytd','Year to date','YTD'],['last-year','Last year','Last year']
    ]],
    ['Other',[['all','All time','All'],['custom','Custom range','Custom']]]
  ];
  const periods = new Map(periodGroups.flatMap(([,rows])=>rows.map(([key,label,short])=>[key,{label,short}])));
  const multiMonth=key=>['3','6','12','36'].includes(key);
  const dayMonth = new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short'});
  const green='#12b678', blue='#287bff', red='#fa6070', purple='#9170fa';
  const monthYear=new Intl.DateTimeFormat('en',{month:'short',year:'numeric'});
  const shortMonth=new Intl.DateTimeFormat('en',{month:'short'});
  const compact=new Intl.NumberFormat('en',{notation:'compact',maximumFractionDigits:1});
  const sum=(rows,key)=>rows.reduce((n,r)=>n+r[key],0);
  const empty=message=>`<p class="ins-empty">${message}</p>`;

  // The ribbon width at both ends is proportional to its value. A shortfall
  // balances an overspent period without inventing an income transaction.
  function flowDiagram(flow, number, esc) {
    if(!flow.total) return empty('No income or spending in this period.');
    const rows=Math.max(flow.sources.length,flow.targets.length,4);
    const height=rows*63;
    let volume=Math.min(154,height*.47);
    const needed=()=>flow.targets.reduce((n,item)=>n+Math.max(54,volume*item.amount/flow.total)+6,0);
    while(volume>54 && needed()>height) volume-=2;
    const top=(height-volume)/2;
    const percent=value=>100*value/height+'%';
    function side(items,left){
      let cursor=top;
      const layout=items.map(item=>{
        const size=volume*item.amount/flow.total;
        const y=cursor;
        cursor+=size;
        return {...item,y,size,box:Math.max(size,54)};
      });
      const gap=(height-sum(layout,'box'))/layout.length;
      let offset=gap/2;
      return layout.map(({name,amount,color,y,size,box},index)=>{
        const center=offset+box/2-(left&&items.length===1?13:0);
        const target=center-size/2;
        offset+=box+gap;
        const a=left?target:y,b=left?y:target;
        const delay=left?0:index*22;
        return `<svg style="--stagger:${delay}ms" viewBox="0 0 100 ${height}" preserveAspectRatio="none" aria-hidden="true">
          <path fill="${color}" ${size<1.4?'stroke="'+color+'" stroke-width="1" vector-effect="non-scaling-stroke"':''} d="M0 ${a} C48 ${a} 52 ${b} 100 ${b} v${size} C52 ${b+size} 48 ${a+size} 0 ${a+size}Z"/>
          </svg><div class="ins-node" style="--c:${color};--stagger:${delay}ms;--thick:${percent(size)};top:${percent(center)}"><span title="${esc(name)}">${esc(name)}</span><strong>${number(amount)}</strong></div>`;
      }).join('');
    }
    return `<div class="ins-flow" style="--flow-rows:${rows}">
      <div class="ins-source">${side(flow.sources,true)}</div>
      <i style="top:${percent(top-5)};height:${percent(volume+10)};background:${flow.sources[0].color}"></i>
      <div class="ins-target">${side(flow.targets,false)}</div></div>`;
  }

  // Each chart has a tabular equivalent below it. Thin dense points for the
  // plot only, preserving extrema in each pixel column and the original rows.
  function thin(rows,x) {
    const out=[];
    let first=0;
    while(first<rows.length){
      const pixel=Math.round(x(rows[first]));
      let next=first+1,lo=first,hi=first;
      while(next<rows.length && Math.round(x(rows[next]))===pixel){
        if(rows[next].amount<rows[lo].amount)lo=next;
        if(rows[next].amount>rows[hi].amount)hi=next;
        next++;
      }
      for(const i of [...new Set([first,lo,hi,next-1])].sort((a,b)=>a-b))out.push(rows[i]);
      first=next;
    }
    return out;
  }

  function plot(host, spec, number, scale, animate, esc) {
    const {series,bins,prices,axisDate}=spec;
    const w=host.clientWidth,h=host.clientHeight;
    if(!w || !h) return;
    const small=w<520,bottom=h-28;
    let min=Infinity,max=0;
    for(const s of series) for(const row of s.rows){
      min=Math.min(min,row[s.key]);
      max=Math.max(max,row[s.key]);
    }
    const padding=prices?Math.max(1,Math.round((max-min)*.25),Math.round(max*.02)):0;
    const low=prices?Math.max(0,min-padding):0;
    const rough=Math.max(1,(max+padding-low)/(spec.budget?5:4));
    const unit=10**Math.floor(Math.log10(rough));
    const stride=Math.ceil(unit*[1,2,2.5,5,10].find(n=>n*unit>=rough));
    min=Math.floor(low/stride)*stride;
    const count=Math.max(2,Math.ceil((max+padding-min)/stride));
    max=min+count*stride;
    const ticks=Array.from({length:count+1},(_,i)=>min+i*stride);
    const values=ticks.map(n=>n/scale>=10000 && stride/scale>=1000?compact.format(n/scale):n%scale?number(n):(n/scale).toLocaleString('en-US'));
    const left=Math.max(...values.map(v=>v.length))*7+14,width=w-left-16;
    const y=n=>bottom-(n-min)/(max-min)*(bottom-14);
    const start=prices?Date.parse(bins[0].date):0;
    const span=prices?Date.parse(bins.at(-1).date)-start:0;
    const x=row=>spec.budget&&bins.length>1?left+width*row.i/(bins.length-1):prices
      ?left+width*(span?(Date.parse(row.date)-start)/span:.5)
      :left+width*(row.i+.5)/bins.length;
    const grid=ticks.map((n,i)=>`<path d="M${left} ${y(n)}h${width}"/><text x="${left-9}" y="${y(n)+4}" text-anchor="end">${values[i]}</text>`).join('');
    const marks=[];
    const labelCount=Math.max(2,Math.floor(width/(small?70:prices?83:55)));
    let last=-Infinity;
    for(let i=0;i<bins.length;i++){
      const row=bins[i],pos=x(row),end=i===bins.length-1;
      if(i && (pos-last<width/labelCount-1 || (!end && x(bins.at(-1))-pos<58))) continue;
      const label=axisDate(row.date,small);
      const center=Math.max(29,Math.min(pos,w-30));
      if(center-last<(prices?54:40))continue;
      marks.push(`<text x="${center}" y="${h-5}" text-anchor="middle">${label}</text>`);
      last=center;
    }
    const layers=series.map(s=>{
      const rows=prices && s.rows.length>width?thin(s.rows,x):s.rows;
      if(!rows.length)return '';
      let path='',points='';
      if(s.from)path='M'+x(s.from)+' '+y(s.from.amount);
      for(const row of rows){
        const cx=x(row),cy=y(row[s.key]);
        const tip=spec.tip(row,s);
        const attrs=`aria-label="${esc(tip)}"`;
        if(s.bars){
          if(!row[s.key]) continue;
          const bw=Math.min(64,width/bins.length*.62);
          const delay=Math.round(190*row.i/bins.length);
          points+=`<rect style="--stagger:${delay}ms" x="${cx-bw/2}" y="${cy}" width="${bw}" height="${bottom-cy}" rx="${Math.min(7,bw*.25,(bottom-cy)/2)}" fill="url(#spendInk)" ${attrs} data-ins-mark tabindex="${bins.length<50?0:-1}"/>`;
        } else {
          path+=!path?`M${cx} ${cy}`:prices?`H${cx}V${cy}`:`L${cx} ${cy}`;
          const r=spec.budget&&bins.length>1?(s.guide||row!==rows.at(-1)?0:4):rows.length>width/7?1.6:3.8;
          const target=spec.budget?'tabindex="'+(row===rows.at(-1)?0:-1)+'"':prices&&!s.projected?`data-payment="${row.i}" role="button" tabindex="${rows.length<50?0:-1}"`:'';
          points+=`<g data-ins-mark ${target} ${attrs}><circle cx="${cx}" cy="${cy}" r="${r}" fill="${s.projected?'var(--surface)':s.color}" stroke="${s.color}" stroke-width="1.5"/>
            <circle cx="${cx}" cy="${cy}" r="10" fill="transparent"/></g>`;
        }
      }
      const lastRow=rows.at(-1);
      const area=s.area?`<path d="${path}V${bottom}H${x(rows[0])}Z" fill="url(#budgetInk)"/>`:'';
      let caption='';
      if(s.area&&lastRow.spending){
        const text=number(lastRow.spending),half=text.length*4+3;
        const cx=Math.min(w-half,Math.max(left+half,x(lastRow)));
        const cy=y(lastRow.spending);
        caption=`<text class="budget-value" x="${cx}" y="${cy<32?cy+21:cy-12}" text-anchor="middle">${text}</text>`;
      }
      return `<g class="ins-layer">${area}<path d="${path}" stroke="${s.color}" fill="none" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" ${s.guide?'stroke-dasharray="6 5"':s.projected?'stroke-dasharray="1 6"':''}/>${points}${caption}</g>`;
    }).join('');
    const motion=animate?(series[0].bars && bins.length<=50?'ins-rise':'ins-draw'):'';
    host.innerHTML=`<svg width="100%" height="${h}" role="group" aria-label="${esc(spec.label)}">
      <defs><linearGradient id="budgetInk" x1="0" x2="0" y1="0" y2="1"><stop stop-color="#287bff" stop-opacity=".25"/><stop offset="1" stop-color="#287bff" stop-opacity=".025"/></linearGradient>
      <linearGradient id="spendInk" x1="0" x2="0" y1="0" y2="1"><stop stop-color="#5aa5ff"/><stop offset="1" stop-color="#0961ed"/></linearGradient></defs>
      <g class="ins-grid">${grid}${marks.join('')}</g><g class="${motion}">${layers}</g></svg><output hidden class="ins-tip" aria-hidden="true"></output>`;
    const hint=host.querySelector('.ins-tip');
    function show(event){
      const mark=event.target.closest('[data-ins-mark]');
      hint.hidden=!mark;
      if(!mark)return;
      hint.textContent=mark.getAttribute('aria-label');
      const rect=mark.getBoundingClientRect(),parent=host.getBoundingClientRect();
      const center=rect.left+rect.width/2-parent.left;
      hint.style.left=Math.max(0,Math.min(w-hint.offsetWidth,center-hint.offsetWidth/2))+'px';
      hint.style.top=(rect.top-parent.top-hint.offsetHeight-7)+'px';
    }
    host.onpointerover=host.onfocusin=show;
    host.onpointerleave=host.onfocusout=()=>{hint.hidden=true;};
  }

  window.CentletInsights=({state,month,chart,sliceId,budgets,monthly,warranties,budgetView,icon,esc,number,money,formatDate,openDialog,pickers,entryForm})=>{
    const store=window.CentletStore,reports=window.CentletReports;
    const today=store.localDate();
    const endOfMonth=store.addDays(store.addMonths(month+'-01',1),-1);
    let tab=budgetView?'budget':['spend','prices','debt','warranties'][chart],period='current',page=0,pageSize=10;
    const coverage=warranties.newFilter(chart===3&&sliceId?sliceId:'all');
    let start,end,excludeCurrent=false;
    let category=chart===0?sliceId||'':'',plan=chart===1?sliceId||'':'';
    let activeRows=[],renderRow,spec,history,ledger,scale;
    const select=(id,label,options,selected)=>`<select id="ins-${id}" aria-label="${label}">${options.map(([id,text])=>`<option value="${esc(id)}" ${id===selected?'selected':''}>${esc(text)}</option>`).join('')}</select>`;
    const metric=(name,value,cl='')=>`<div><span>${name}</span><strong class="${cl}" title="${number(value)}">${number(value)}</strong></div>`;
    const title=label=>`<h3>${label} <small>${esc(ledger.currency)}</small></h3>`;
    function layout(overview,entries=[],columns='',rowTemplate=null){
      activeRows=entries;
      renderRow=rowTemplate;
      const table=entries.length?`<div class="ins-list${tab==='budget'?' budget-table':''}" data-head="${esc(columns)}"></div>`:'';
      return `<div class="ins-overview">${overview}</div>${table}`;
    }
    const chartShell=()=>`<div class="ins-plot"></div><div class="ins-key">${spec.series.filter(s=>s.rows.length).map(s=>`<span class="${s.projected?'forecast':s.guide?'guide':''}" style="--c:${s.color}">${esc(s.name)}</span>`).join('')}</div>`;
    const monthText=day=>monthYear.format(store.parseDate(day));
    const binLabel=date=>date.length===4?date:date.length===7?monthText(date+'-01'):formatDate(date);
    function periodLabel(key,{start:first,end:last}){
      if(key==='custom'||key==='all') return formatDate(first)+' – '+formatDate(last);
      if(key==='current'||key==='1')return monthText(first);
      if(key==='ytd')return '1 Jan – '+dayMonth.format(store.parseDate(last))+' '+last.slice(0,4);
      const from=first.slice(0,4)===last.slice(0,4)?shortMonth.format(store.parseDate(first)):monthText(first);
      return from+' – '+monthText(last);
    }
    const preset=key=>key==='current'?reports.periodRange('1',today.slice(0,7),today):reports.periodRange(key,month,today,excludeCurrent);
    function range(){
      if(period==='custom')return;
      if(period!=='all'){({start,end}=preset(period));return;}
      start=month+'-01'; end=endOfMonth;
      const include=date=>{if(date<start)start=date;if(date>end)end=date;};
      for(const tx of ledger.transactions)include(tx.date);
      for(const debt of ledger.debts){
        if(debt.direction==='owed'&&debt.recordLending)include(debt.startDate);
        for(const p of debt.payments)include(p.date);
      }
      if(tab==='budget')for(const rule of ledger.budgets||[]){
        include(rule.month+'-01');
        include(store.addDays(store.addMonths(rule.month+'-01',1),-1));
      }
      include(today);
    }

    function showPeriods(trigger,apply){
      const anchor=store.parseDate(month+'-01');
      const current=today.slice(0,7);
      const canExclude=month===current && multiMonth(period);
      const prior=monthText(store.addMonths(today,-1));
      const note=()=>month<current ? anchor.toLocaleString('en',{month:'long'})+' is already complete.'
        :month>current ? 'Home is set to a future month.'
        :!canExclude ? 'Choose a rolling period of 3 months or more.'
        :excludeCurrent ? 'Showing complete months through '+prior+'.'
        :'Turn on to end the period in '+prior+'.';
      const preview=key=>key==='all'?'All records':key==='custom'?'':periodLabel(key,preset(key));
      const groups=periodGroups.map(([group,rows])=>`<section><h3>${group}</h3>
        ${rows.filter(([key])=>key!=='1'||month!==current).map(([key,label])=>`<button type="button" data-value="${key}" aria-pressed="${key===period}">
          <span>${label}</span><span class="period-dates">${preview(key)}</span>
          ${key===period?icon('check'):key==='custom'?icon('right'):''}</button>`).join('')}</section>`).join('');
      const toggle=window.CentletCloud.switchButton('Exclude current month',canExclude && excludeCurrent,
        'aria-describedby="period-note"'+(canExclude?'':' disabled'));
      const picker=pickers.panel('Report period',`
        <p class="period-anchor">Home month · ${anchor.toLocaleString('en',{month:'long',year:'numeric'})}</p>
        <div class="period-options">${groups}</div>
        <div class="period-exclude"><div>Exclude current month<small id="period-note" aria-live="polite">${note()}</small></div>${toggle}</div>`,
        'option-sheet period-sheet',trigger);
      const buttons=[...picker.querySelectorAll('[data-value]')];
      for(const b of buttons)b.onclick=()=>{
        pickers.dismiss(picker);
        const key=b.dataset.value;
        if(!multiMonth(key))excludeCurrent=false;
        apply(key);
      };
      const control=picker.querySelector('.switch');
      control.onclick=()=>{
        excludeCurrent=!excludeCurrent;
        control.setAttribute('aria-checked',String(excludeCurrent));
        picker.querySelector('#period-note').textContent=note();
        for(const b of buttons)b.querySelector('.period-dates').textContent=preview(b.dataset.value);
        apply(period);
      };
      pickers.navigate(picker,buttons);
    }

    function prices(){
      const names=new Map(ledger.subscriptions.map(s=>[s.id,s.name]));
      for(const tx of ledger.transactions){
        if(tx.subscriptionId && !names.has(tx.subscriptionId))names.set(tx.subscriptionId,(tx.description||'Subscription')+' (former)');
      }
      if(!names.size) return title('Subscriptions')+empty('Your price history will appear here when you add a subscription.');
      if(!names.has(plan))plan=names.keys().next().value;
      history=reports.priceHistory(ledger,plan,start,end,today);
      const {paid,review,change,annual,total,first,last}=history;
      // The longer price-history views include a look-ahead beyond the chart period.
      const oneMonth=start.slice(0,7)===end.slice(0,7);
      const projected=oneMonth?history.projected.filter(row=>row.date<=end):history.projected;
      const sub=history.plan;
      const options=select('plan','Subscription',[...names],plan);
      const comparison=change===null?'':`<span class="ins-delta" title="Change from the first payment in this period">${change>0?'+':''}${Number(change.toFixed(1))}%</span>`;
      const price=last??sub?.amount;
      const header=`<h3 class="ins-price-title">Subscriptions</h3>
        <div class="ins-price"><div>${options}<small>${last?'Last payment':sub?'Plan amount':'Former subscription'} · ${esc(ledger.currency)}</small></div>
        <div><strong>${price==null?'—':number(price)}</strong>${comparison}</div></div>`;
      const actual=paid.map((tx,i)=>({date:tx.date,amount:tx.amount,i}));
      const bins=[...actual,...projected].sort((a,b)=>a.date.localeCompare(b.date));
      const years=bins.length && bins[0].date.slice(0,4)!==bins.at(-1).date.slice(0,4);
      const short=bins.length && Date.parse(bins.at(-1).date)-Date.parse(bins[0].date)<100*86400000;
      spec={label:'Subscription price history',prices:true,bins,
        axisDate:date=>short?date.slice(8)+' '+shortMonth.format(store.parseDate(date)):years?monthText(date):shortMonth.format(store.parseDate(date)),
        tip:(row,s)=>s.name+' · '+formatDate(row.date)+' · '+money(row.amount),
        series:[{name:'Recorded payments',key:'amount',color:green,rows:actual},
          {name:'Projected renewals',key:'amount',color:green,rows:projected,projected:true,
           from:actual.at(-1)?.date<=projected[0]?.date?actual.at(-1):null}]};
      const summary=paid.length>1?`<div class="ins-stats">${metric('First payment',first)}${metric('Lowest',paid.reduce((n,t)=>Math.min(n,t.amount),first))}${metric('Highest',paid.reduce((n,t)=>Math.max(n,t.amount),first))}</div>`:'';
      const forecast=oneMonth
        ?(projected.length?`<span>Upcoming <b>${money(projected.reduce((n,t)=>n+t.amount,0))}</b></span>`:'')
        :sub&&!sub.paused&&sub.nextDue?`<span>Next 12 months from today <b>${money(annual)}</b></span>`:'';
      const rows=[...paid,...review].sort((a,b)=>a.date.localeCompare(b.date)).reverse();
      const records=rows.map(tx=>({cells:[formatDate(tx.date),tx.automatic&&!tx.confirmed?'Review':'Paid',number(tx.amount)],tx}));
      const projections=projected.length===1?`<p class="ins-note">Next renewal · ${formatDate(projected[0].date)}</p>`:
        projected.length?`<p class="ins-note">Dotted renewals use the current plan amount of ${money(sub.amount)} through ${formatDate(projected.at(-1).date)}.</p>`:'';
      const chart=bins.length>1?chartShell():bins.length?'':empty('No confirmed payments or upcoming renewals in this period.');
      const overview=header+chart+projections+summary+
        `<div class="ins-total"><span>Total paid <b>${money(total)}</b></span>${forecast}</div>`;
      return layout(overview,records,'Payment date|Status|Amount');
    }

    function budgetReport(){
      const data=window.CentletBudgets.period(ledger,start,end,today);
      const {unit,bins,through}=data;
      spec={label:'Budget and spending by '+unit,budget:true,bins,
        axisDate:date=>unit==='day'?dayMonth.format(store.parseDate(date)):unit==='month' && bins.length<=12?shortMonth.format(store.parseDate(date+'-01')):binLabel(date),
        tip:(row,s)=>binLabel(row.date)+' · '+s.name+' · '+money(row[s.key]),
        series:[
          {name:'Budget',key:'limit',color:'var(--muted)',rows:data.amounts.get('')?bins:[],guide:true},
          {name:unit==='day'?'Spent to date':'Spent',key:'spending',color:blue,rows:bins.slice(0,through+1),area:true}
        ]};
      const {overview,row}=budgets.report(data,start,end,chartShell);
      return layout(overview,data.rows,'Category|Budget|Used|Spent',row);
    }

    function totals(){
      const spending=tab==='spend',debt=tab==='debt';
      const data=reports.timeline(ledger,start,end,spending?category:'');
      const {income,spending:spent,paid,received,outstanding,receivable,unit}=data;
      const balance=income-spent;
      const cashStats=`<div class="ins-stats">${metric('Income',income,'positive')}${metric('Spending',spent,'negative')}${metric('Remaining',balance,balance<0?'negative':'')}</div>`;
      if(tab==='flow')return layout(title('Cash flow')+cashStats+flowDiagram(reports.cashFlow(data),number,esc)+
        '<p class="ins-note">Repayments you make count as spending. Repayments you receive count as income.</p>');
      const bins=data.bins.map((row,i)=>({...row,i}));
      const periodName={day:'Day',month:'Month',year:'Year'}[unit];
      const column=(name,key,color,bars=false)=>({name,key,color,rows:bins,bars});
      spec={label:labels[tab]+' by '+unit,bins,
        axisDate:date=>unit==='day'?date.slice(8):unit==='month' && bins.length<=12?shortMonth.format(store.parseDate(date+'-01')):binLabel(date),
        tip:(row,s)=>binLabel(row.date)+' · '+s.name+' · '+money(row[s.key])};
      let header='',cols='';
      if(spending){
        const choice=select('category','Spending category',[['','All categories'],...store.spendingCategories(ledger).map(c=>[c.id,c.name])],category);
        const peak=bins.reduce((a,b)=>a.spending>b.spending?a:b);
        header=`<div class="ins-heading">${title('Spending')}${choice}</div>
          <div class="ins-stats">${metric('Total',spent)}${metric('Per '+unit,Math.round(spent/bins.length))}${metric('Peak '+unit,peak.spending)}</div>`;
        const selectedColor=category&&data.categories.find(c=>c.id===category)?.color;
        spec.series=[column('Spending','spending',selectedColor||blue,!category)];
        cols='|Entries|Spending';
      } else if(debt){
        header=title('Debt payments')+`<div class="ins-stats two">${metric('Paid back',paid,'negative')}${metric('Received',received,'positive')}</div>`;
        spec.series=[column('Paid back','paid',purple),column('Received','received',green)];
        cols='|Paid back|Received';
      } else {
        header=title('Income & spending')+cashStats;
        spec.series=[column('Income','income',green),column('Spending','spending',red)];
        cols='|Income|Spending';
      }
      const hasData=spending?spent:debt?paid+received:income+spent;
      // Keep the full calendar axis, but lead the daily list with actual activity.
      const rows=bins.filter(row=>unit!=='day'||spec.series.some(s=>row[s.key]))
        .reverse().map(row=>({cells:[binLabel(row.date),...(spending?[row.count,number(row.spending)]:spec.series.map(s=>number(row[s.key])))]}));
      const balances=debt?`<div class="ins-total"><span>Currently owed <b>${money(outstanding)}</b></span><span>Owed to me now <b>${money(receivable)}</b></span></div>`:'';
      const categoryNote=spending&&category?'<p class="ins-note">Each point is total spending in this category for the '+unit+'.</p>':'';
      return layout(header+(hasData?chartShell()+categoryNote:empty('No entries in this period.'))+balances,hasData?rows:[],periodName+cols);
    }

    function open(){
      ledger=state();
      scale=10**window.CentletCurrencies.money(ledger.currency).places;
      range();
      const options=Object.entries(labels).filter(([id])=>id!=='budget'||ledger.budgetEnabled);
      const tabs=options.map(([id,label])=>`<button type="button" data-report-tab="${id}">${label}</button>`).join('');
      const date=(id,name,value)=>`<div><label for="ins-${id}">${name}</label><input type="date" id="ins-${id}" value="${value}" required></div>`;
      openDialog('Reports',`<div class="insights">
        <div class="ins-period">${icon('calendar')}<button type="button" class="choice-field select-trigger"
          id="ins-period-trigger" aria-haspopup="dialog" aria-expanded="false"><span></span>${icon('down')}</button></div>
        <div class="ins-dates" hidden>${date('start','From',start)}${date('end','To',end)}</div>
        <div class="ins-tabs" role="group" aria-label="Report">${tabs}</div>
        <div class="ins-body"></div></div>`,dialog=>{
        const panel=dialog.querySelector('.insights').closest('.dialog-content');
        const find=s=>panel.querySelector(s);
        const heading=find('.dialog-head h2');
        heading.innerHTML=`<span class="ins-title">Reports</span>
          <button type="button" class="ins-switch" aria-haspopup="dialog" aria-expanded="false">Reports${icon('down')}</button>
          <small aria-live="polite"></small>`;
        const switcher=find('.ins-switch');
        function selectReport(key){
          if(tab===key)return;
          tab=key;
          range();page=0;draw();
        }
        switcher.onclick=()=>{
          const choices=options.map(([id,label])=>`<button type="button" data-value="${id}" aria-pressed="${tab===id}">
            <span class="entry-icon" style="--tint:var(--blue)">${icon(symbols[id])}</span>
            <span>${label}</span>${tab===id?icon('check'):''}</button>`).join('');
          const picker=pickers.panel('Choose report',`<div class="choice-list">${choices}</div>`,'option-sheet report-sheet',switcher);
          const buttons=[...picker.querySelectorAll('[data-value]')];
          for(const button of buttons)button.onclick=()=>{
            pickers.dismiss(picker);
            selectReport(button.dataset.value);
          };
          pickers.navigate(picker,buttons);
        };
        const pdf=document.createElement('button');
        pdf.type='button';
        pdf.className='icon-button pdf-button report-pdf';
        pdf.title='View PDF for this period';
        pdf.setAttribute('aria-label','View PDF');
        pdf.innerHTML=icon('pdf');
        pdf.onclick=()=>{
          let scope=null;
          if(tab==='spend'&&category){
            const entries=Array.from(reports.cashEntries(ledger,start,end))
              .filter(t=>t.type==='expense'&&t.categoryId===category);
            scope={name:find('#ins-category').selectedOptions[0].textContent,entries};
          }else if(tab==='prices'&&plan){
            scope={name:find('#ins-plan')?.selectedOptions[0]?.textContent||'Subscription',entries:history?.paid||[]};
          }
          monthly.preview(start.slice(0,7),1,start,end,scope);
        };
        heading.after(find('.ins-dates'),pdf,find('.ins-period'));
        const body=find('.ins-body'),bar=find('.ins-tabs');
        let observer;
        function paintList(){
          const el=find('.ins-list');
          if(!el)return;
          const columns=el.dataset.head.split('|');
          const label=tab==='prices'?'Payments':tab==='budget'?'Budget by category':'By '+columns[0].toLowerCase();
          const count=Math.ceil(activeRows.length/pageSize);
          page=Math.max(0,Math.min(page,count-1));
          const cells=items=>items.map(item=>`<span>${esc(item)}</span>`).join('');
          const startIndex=page*pageSize;
          const pager=count>1?`<div class="ins-pages"><button class="icon-button" data-turn="-1" aria-label="Previous page" ${!page?'disabled':''}>${icon('left')}</button>
            <span aria-live="polite">${page+1} / ${count}</span><button class="icon-button" data-turn="1" aria-label="Next page" ${page===count-1?'disabled':''}>${icon('right')}</button></div>`:'';
          const standardRow=({tx,cells:values},i)=>tx
            ?`<button class="ins-row" data-record="${startIndex+i}">${cells(values)}${icon('right')}</button>`
            :`<div class="ins-row">${cells(values)}</div>`;
          el.innerHTML=`<h4>${esc(label)}</h4><div class="ins-row ins-columns">${cells(columns)}</div>`+
            activeRows.slice(startIndex,startIndex+pageSize).map(renderRow||standardRow).join('')+pager;
        }
        function fitList(el,initial){
          // The wide table has its own measured space beside the chart.
          const beside=getComputedStyle(el).display==='grid';
          const available=el.clientHeight-72;
          const minRow=tab==='budget'?52:34;
          const size=beside?Math.max(tab==='budget'?3:5,Math.min(12,Math.floor(available/minRow))):10;
          if(beside)el.style.setProperty('--row-size',Math.max(minRow,Math.min(54,Math.floor(available/size)))+'px');
          if(initial || size!==pageSize){
            page=Math.floor(page*pageSize/size);
            pageSize=size;
            paintList();
          }
        }
        function alignSelection(){
          if(!bar.clientWidth)return;
          const selected=bar.querySelector('[aria-pressed=true]');
          bar.style.setProperty('--tab-x',selected.offsetLeft+'px');
          bar.style.setProperty('--tab-width',selected.offsetWidth+'px');
          bar.scrollLeft=selected.offsetLeft-(bar.clientWidth-selected.clientWidth)/2;
        }
        const tabResize=new ResizeObserver(()=>{
          if(!bar.isConnected){tabResize.disconnect();return;}
          alignSelection();
        });
        tabResize.observe(bar);
        function draw(){
          observer?.disconnect();
          spec=null;
          const current=tab==='warranties';
          heading.querySelector('small').textContent=current?'Today · All purchase dates':periodLabel(period,{start,end});
          const {short,label}=periods.get(period);
          switcher.setAttribute('aria-label','Choose report, '+labels[tab]);
          trigger.querySelector('span').textContent=short;
          trigger.setAttribute('aria-label','Report period, '+label);
          find('.ins-period').hidden=current;
          find('.ins-dates').hidden=current||period!=='custom';
          for(const b of bar.children)b.setAttribute('aria-pressed',String(b.dataset.reportTab===tab));
          alignSelection();
          const valid=start && end && start<=end;
          pdf.hidden=current||!valid;
          if(current){
            body.innerHTML=warranties.reportView(coverage);
            body.scrollTop=0;
            warranties.bindBrowser(body,coverage);
            return;
          }
          body.innerHTML=`<section>${!valid?empty('Choose a start date on or before the end date.'):tab==='prices'?prices():tab==='budget'?budgetReport():totals()}</section>`;
          pdf.title=tab==='spend'&&category||tab==='prices'&&plan?'View filtered PDF':'View full financial PDF';
          pdf.setAttribute('aria-label',pdf.title);
          body.scrollTop=0;
          pickers.bindSelects(body);
          const table=find('.ins-list'),host=find('.ins-plot');
          if(host || table){
            const model=spec;
            let lastWidth=0,lastHeight=0,initial=true;
            const redraw=()=>{
              if(!panel.isConnected){observer.disconnect();return;}
              if(table)fitList(table,initial);
              if(host && (host.clientWidth!==lastWidth || host.clientHeight!==lastHeight)){
                // Play on entry, never restart the animation while resizing.
                plot(host,model,number,scale,initial,esc);
                lastWidth=host.clientWidth;
                lastHeight=host.clientHeight;
              }
              initial=false;
            };
            observer=new ResizeObserver(redraw);
            if(host)observer.observe(host);
            if(table)observer.observe(table);
            redraw();
          }
        }
        find('.insights').addEventListener('payment-return',()=>{
          if(ledger===state())return;
          const scroll=body.scrollTop,list=find('.warranty-results')?.scrollTop;
          ledger=state();draw();
          body.scrollTop=scroll;
          if(list)find('.warranty-results').scrollTop=list;
        });
        function details(tx){
          if(tx)entryForm(tx.id,true);
        }
        const trigger=find('#ins-period-trigger');
        trigger.onclick=()=>showPeriods(trigger,key=>{
          period=key;
          if(period==='custom'){
            for(const key of ['start','end']){
              const field=find('#ins-'+key);
              field.value=key==='start'?start:end;
              field.onchange();
            }
          } else range();
          page=0;
          draw();
        });
        panel.addEventListener('change',e=>{
          switch(e.target.id){
            case 'ins-category':category=e.target.value;break;
            case 'ins-plan':plan=e.target.value;break;
            case 'ins-start':start=e.target.value;break;
            case 'ins-end':end=e.target.value;break;
            default:return;
          }
          page=0;
          draw();
          find('#'+e.target.id+'-trigger')?.focus({preventScroll:true});
        });
        panel.addEventListener('click',event=>{
          const warranty=event.target.closest('[data-action="warranty-detail"]');
          if(warranty)return warranties.detail(warranty.dataset.id);
          if(event.target.closest('[data-warranty-mail]'))return warranties.previewMail();
          const edit=event.target.closest('[data-budget-id]');
          if(edit&&tab==='budget'){
            const scroll=body.scrollTop;
            budgets.edit(edit,start.slice(0,7),()=>{
              if(!panel.isConnected)return;
              ledger=state();draw();body.scrollTop=scroll;
              const twin=[...body.querySelectorAll('[data-budget-id]')].find(b=>b.dataset.budgetId===edit.dataset.budgetId);
              twin?.focus({preventScroll:true});
            });
            return;
          }
          const b=event.target.closest('[data-report-tab],[data-turn],[data-payment],[data-record]');
          if(!b)return;
          const d=b.dataset;
          if(d.reportTab){
            selectReport(d.reportTab);
          } else if(d.turn){
            page+=Number(d.turn);paintList();
            find('.ins-list').scrollIntoView({block:'nearest'});
            (find(`[data-turn="${d.turn}"]:enabled`)||find('.ins-pages button:enabled'))?.focus({preventScroll:true});
          } else details(d.payment!=null?history.paid[d.payment]:activeRows[d.record]?.tx);
        });
        panel.addEventListener('keydown',e=>{
          if(e.target.matches('[data-payment]') && (e.key==='Enter'||e.key===' ')){
            e.preventDefault();details(history.paid[e.target.dataset.payment]);
          }
        });
        draw();
      });
    }
    open();
  };
})();
