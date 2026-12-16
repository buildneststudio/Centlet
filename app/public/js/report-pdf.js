/* The preview, download and share sheet all use the same local PDF bytes.
   Keep record names out of the file name and omit notes, files and account IDs. */
(() => {
  'use strict';
  const store=window.CentletStore,reports=window.CentletReports;
  const dateFormat=new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',year:'numeric'});
  const date=d=>dateFormat.format(store.parseDate(d));
  const range=(a,b)=>a===b?date(a):date(a)+' – '+date(b);
  const total=rows=>rows.reduce((s,r)=>s+r.amount,0);
  const spendColor='#c52c42',good='#087349',blue='#155ee7',ink='#102035',grey='#536379',rule='#dce4ee';
  const pageSize=22;
  function model(ledger,start,end,today,details){
    const month=start.slice(0,7),after=store.addDays(end,1);
    const whole=start.endsWith('-01')&&after.endsWith('-01');
    const single=whole&&after===store.addMonths(start,1);
    const amounts=reports.timeline(ledger,start,end);
    let prior,priorName,through=end;
    if(single){
      const cmp=reports.monthComparison(ledger,month,today);
      prior=cmp.comparable?{spending:cmp.previousSpending,income:cmp.previousIncome,
        categories:cmp.rows.map(c=>({...c,amount:c.previous}))}:null;
      priorName=range(cmp.previousStart,cmp.previousEnd);
      through=cmp.end;
    }else{
      const days=Math.round((Date.parse(after)-Date.parse(start))/86400000);
      const months=(Number(after.slice(0,4))-Number(start.slice(0,4)))*12+Number(after.slice(5,7))-Number(start.slice(5,7));
      const from=whole?store.addMonths(start,-months):store.addDays(start,-days);
      const to=store.addDays(start,-1);
      if(from.length===10&&from<start&&start<=today){
        prior=reports.timeline(ledger,from,to);
        if(!prior.income&&!prior.spending)prior=null;
        priorName=range(from,to);
      }
    }
    const budgets=ledger.budgetEnabled?window.CentletBudgets.period(ledger,start,end,today):null;
    const entries=[];
    let renewals=0;
    for(const tx of reports.cashEntries(ledger,start,end)){
      if(tx.subscriptionId)renewals+=tx.amount;
      if(details&&(ledger.incomeEnabled||tx.type==='expense'))entries.push(tx);
    }
    reports.recentFirst(entries);
    const due=[],horizon=reports.commitmentEnd(today);
    for(const sub of ledger.subscriptions){
      for(const when of reports.datesInRange(sub,today,horizon))due.push({name:sub.name,when,amount:sub.amount,kind:'Subscription'});
    }
    for(const d of ledger.debts){
      if(d.installment&&reports.remaining(d)&&d.nextDue&&d.nextDue>=today&&d.nextDue<=horizon)
        due.push({name:d.name,when:d.nextDue,amount:store.dueAmount(d),kind:d.direction==='owe'?'Payment':'Incoming'});
    }
    due.sort((a,b)=>a.when.localeCompare(b.when));
    return {amounts,prior,priorName,through,budgets,renewals,entries,due,horizon,single};
  }
  window.CentletPDF=async({ledger,start,end,today,details,number,band,scope=null})=>{
    const {PDFDocument,StandardFonts,rgb,PDFName,PDFString}=await import('/js/pdf-lib.js');
    const doc=await PDFDocument.create();
    doc.setTitle('Centlet financial report');doc.setCreator('Centlet');
    const font=await doc.embedFont(StandardFonts.Helvetica),bold=await doc.embedFont(StandardFonts.HelveticaBold);
    // A filtered export must never draw the full account overview, even if
    // the selection is empty or the user enables the transaction appendix.
    const selected=scope?reports.recentFirst([...scope.entries]):[];
    const {amounts,prior,priorName,through,budgets,renewals,entries,due,horizon,single}=scope?
      {amounts:{},entries:details?selected:[]}:model(ledger,start,end,today,details);
    const {income,spending,categories}=amounts;
    const incomeOn=ledger.incomeEnabled,limit=budgets?.amounts.get('')||0;
    const money=n=>ledger.currency+' '+number(n);
    const change=n=>(n>0?'+':'')+number(n);
    const names=scope?[scope.name]:['Financial overview',incomeOn?'Income and spending':'Spending comparison',
      budgets?'Category budgets':'Spending by category','Subscriptions and debts'];
    const basePages=names.length;
    if(entries.length)names.push('Transaction details');
    const contents=scope?[]:names.slice(1).map((label,i)=>({number:i+2,label,top:100*(181+i*38)/792}));
    const numPages=basePages+Math.ceil(entries.length/pageSize);
    const labels=Array.from({length:numPages},(_,i)=>names[Math.min(basePages,i)]);
    const hex=v=>/^#[0-9a-f]{6}$/i.test(v)?v:blue;
    const color=v=>rgb(...hex(v).slice(1).match(/../g).map(h=>parseInt(h,16)/255));
    let page;
    const rect=(x,y,w,h,c)=>{if(w>0)page.drawRectangle({x,y:792-y-h,width:w,height:h,color:color(c)});};
    const divider=y=>rect(42,y,528,.8,rule);
    const dot=(x,y,c)=>page.drawCircle({x,y:792-y,size:4,color:color(c)});
    const textImages=[];
    function text(value,x,y,size=11,strong=false,c=ink,max=528,align='left'){
      const str=String(value).replace(/[\u0000-\u001f\u007f-\u009f]+/g,' ').trim().slice(0,180);
      if(!str)return;
      const type=strong?bold:font;
      let label=str;
      const place=width=>align==='right'?x-width:align==='center'?x-width/2:x;
      try{
        let w=type.widthOfTextAtSize(label,size);
        if(w>max&&/^[+\d., –-]+$/.test(str)){
          size*=max/w;w=max;
        }else if(w>max){
          while(label&&type.widthOfTextAtSize(label+'…',size)>max)label=label.slice(0,-1);
          label+='…';w=type.widthOfTextAtSize(label,size);
        }
        page.drawText(label,{x:place(w),y:792-y,font:type,size,color:color(c)});
      }catch{
        // Built-in PDF fonts lack many scripts. Let the browser shape just
        // these labels, including Arabic, rather than replacing glyphs.
        const canvas=document.createElement('canvas');
        canvas.width=Math.ceil(max*3);canvas.height=Math.ceil(size*5);
        const ctx=canvas.getContext('2d');
        ctx.scale(3,3);ctx.font=(strong?'600 ':'')+size+'px sans-serif';ctx.fillStyle=c;
        const chars=Array.from(str);
        while(chars.length&&ctx.measureText(label).width>max){chars.pop();label=chars.join('')+'…';}
        ctx.fillText(label,0,size);
        const target=page;
        textImages.push(doc.embedPng(canvas.toDataURL()).then(image=>target.drawImage(image,{
          x:place(max),y:792-y+size-canvas.height/3,width:canvas.width/3,height:canvas.height/3
        })));
      }
    }
    const right=(v,x,y,w=116,size=11,strong=false,c=ink)=>text(v,x,y,size,strong,c,w,'right');
    const heading=(name,y)=>text(name,42,y,16,true);
    const note=(name,y)=>text(name,42,y,10,false,grey);
    const bar=(x,y,w,v,cap,tint=blue)=>{
      rect(x,y,w,5,'#e7edf4');rect(x,y,w*Math.min(1,v/(cap||1)),5,tint);
    };
    const summary=(label,value,x,y,c=ink)=>{
      text(label,x,y,10,false,grey,158);text(value,x,y+26,19,true,c,159);
    };
    const namesById=new Map(store.spendingCategories(ledger,true).map(c=>[c.id,c]));
    function begin(i){
      page=doc.addPage([612,792]);
      text('Centlet',42,44,15,true,blue);
      text(scope?'Filtered report':'Financial report',42,61,10,false,grey);
      right('Prepared '+date(today),570,44,196,10,false,grey);
      right(ledger.currency,570,61,120,10,true);
      divider(74);
      text(labels[i],42,109,23,true);
      text(range(start,end),42,129,11,false,grey);
      divider(746);text('Centlet',42,764,10,true);
      right('Page '+(i+1)+' of '+numPages,570,764,130,10,false,grey);
    }
    function table(head,rows,top,cols=[220,338,452,570],step=32){
      const row=(cells,y,strong,mark)=>{
        if(mark)dot(46,y-4,mark);
        text(cells[0],mark?57:42,y,10.5,strong,strong?grey:ink,cols[0]-(mark?64:49));
        for(let i=1;i<cells.length;i++)right(cells[i],cols[i],y,cols[i]-cols[i-1]-8,10.5,strong,strong?grey:ink);
      };
      row(head,top,true);divider(top+10);
      rows.forEach(({cells,tint},i)=>{const y=top+step*(i+1);row(cells,y,false,tint);divider(y+9);});
      if(!rows.length)note('No records for this period.',top+step);
    }
    function filteredSummary(){
      const days=new Map(),sum=total(selected);
      for(const tx of selected){
        const day=days.get(tx.date)||{amount:0,count:0};
        day.amount+=tx.amount;day.count++;
        days.set(tx.date,day);
      }
      summary(scope.incoming?'Money in':'Total spent',number(sum),42,179,blue);
      summary('Entries',selected.length,224,179);
      summary('Average per entry',selected.length?number(Math.round(sum/selected.length)):'—',406,179);
      divider(237);
      heading('Daily totals',279);
      table(['Date','Entries','Amount'],[...days].slice(0,12).map(([when,day])=>({
        cells:[date(when),day.count,number(day.amount)]
      })),312,[284,416,570],30);
      if(days.size>12)note('Showing the 12 most recent days of '+days.size+'. Totals above include all matching entries.',710);
    }
    function fullSummary(){
      let angle=30;
      const slices=categories.length?categories:[{amount:1,color:rule}];
      for(const cat of slices){
        const size=300*cat.amount/(spending||1),gap=Math.min(.8,size*.06);
        if(size>.001)page.drawSvgPath(band(angle+gap,angle+size-gap),{x:37,y:650,scale:.81,color:color(cat.color)});
        angle+=size;
      }
      text('Total spent',158.5,249,10,false,grey,130,'center');
      text(number(spending),158.5,275,19,true,ink,142,'center');
      text(ledger.currency,158.5,293,10,true,grey,100,'center');
      text('Contents',319,171,16,true);
      contents.forEach(({label,number},i)=>{
        const y=204+i*38;
        dot(325,y-4,[good,blue,'#9250d6',grey][i]);
        text(label,338,y,11,true,ink,195);
        right(number,566,y,24,11,true,blue);rect(319,y+12,251,.8,rule);
      });
      divider(390);
      summary('Spending',number(spending),42,420);
      if(incomeOn){
        summary('Income',number(income),224,420);
        summary('Remaining',number(income-spending),406,420,income-spending<0?spendColor:good);
      }else summary('Categories',categories.length,310,420);
      divider(476);heading('Key findings',508);
      const lead=categories[0];
      if(lead){
        dot(47,537,lead.color);
        text(lead.name,59,541,12,true,ink,218);
        right((100*lead.amount/spending).toFixed(1)+'% of spending',570,541,242,12,true);
        note(money(lead.amount)+' in the largest spending category.',560);
      }else note('No spending was recorded for this period.',544);
      const delta=spending-(prior?.spending||0);
      const comparison=!prior?'No earlier records to compare.':!delta?'Spending was unchanged.':
        money(Math.abs(delta))+(delta>0?' more':' less')+' spent than in the previous period.';
      text(comparison,42,595,12,true);
      if(prior)note('Compared with '+priorName+'.',614);
      text(limit?money(Math.abs(limit-spending))+(spending>limit?' above budget':' left in the budget'):
        'Recorded payments only',42,650,12,true);
      note('Upcoming payments are listed separately on page 4.',669);
      note(details&&entries.length?'Includes individual transactions. Share this report privately.':'Individual transactions and attachments are excluded.',721);
      begin(1);
      heading('Period comparison',167);
      note('Selected   '+range(start,through)+(prior?'      Previous   '+priorName:''),188);
      const metrics=[['Spending','spending',spendColor],...(incomeOn?[['Income','income',good]]:[])];
      for(const [i,[name,key,c]] of metrics.entries()){
        const x=42+i*274,now=amounts[key],before=prior?.[key]||0;
        text(name,x,219,12,true);
        right(number(now),x+248,219,150,12,true);bar(x,230,248,now,Math.max(now,before),c);
        text('Previous',x,255,10,false,grey);
        right(prior?number(before):'—',x+248,255,150,10,false,grey);bar(x,264,248,before,Math.max(now,before),'#9aadc4');
      }
      divider(296);heading('Spending changes',327);
      const old=new Map(prior?.categories.map(row=>[row.id,row.amount])||[]);
      const all=new Map(categories.map(c=>[c.id,c]));
      for(const c of prior?.categories||[])if(c.amount&&!all.has(c.id))all.set(c.id,{...c,amount:0});
      const compared=Array.from(all.values()).map(c=>({...c,previous:old.get(c.id)||0}));
      const list=compared.slice(0,8),rest=compared.slice(8);
      if(rest.length)list.push({name:'Other categories ('+rest.length+')',amount:total(rest),previous:rest.reduce((n,r)=>n+r.previous,0),color:grey});
      table(['Category','Previous','Selected','Change'],list.map(r=>({tint:r.color,cells:[r.name,prior?number(r.previous):'—',number(r.amount),prior?change(r.amount-r.previous):'—']})),359);
      text(comparison,42,696,11,true);
      if(single&&through!==end)note('This month is in progress. The comparison uses the same elapsed days where available.',717);
      begin(2);
      const limits=budgets?.rows.filter(row=>row.amount||row.limit)||categories;
      summary('Spending',number(spending),42,175);
      summary('Budget',limit?number(limit):'—',224,175);
      summary('Left',limit?number(limit-spending):'—',406,175,limit&&spending>limit?spendColor:ink);
      if(limit)bar(42,222,528,spending,limit,spending>limit?spendColor:blue);
      heading(budgets?'By category':'Spending share',269);
      const top=limits.slice(0,10),others=limits.slice(10);
      if(others.length)top.push({name:'Other categories ('+others.length+')',amount:total(others),color:grey});
      table(budgets?['Category','Budget','Spent','Left']:['Category','Spent','Share'],top.map(r=>({
        tint:r.color,cells:budgets?[r.name,r.limit?number(r.limit):'—',number(r.amount),r.limit?number(r.limit-r.amount):'—']:
          [r.name,number(r.amount),(100*r.amount/(spending||1)).toFixed(1)+'%']
      })),298,budgets?undefined:[285,427,570]);
      note(budgets?'Monthly and category budgets are independent. A dash means no limit or a combined row.':
        'Enable budgets in Preferences to compare spending with a monthly limit.',686);
      if(budgets)note('Includes full limits for months in this range. Negative balances are over budget.',705);
      begin(3);
      heading('Recorded in the selected period',172);
      summary('Subscription payments',number(renewals),42,205);
      summary('Debt paid back',number(amounts.paid),224,205);
      if(incomeOn)summary('Debt received',number(amounts.received),406,205);
      divider(255);
      heading('Current balances',287);
      summary('I owe',number(amounts.outstanding),42,315);
      summary('Owed to me',number(amounts.receivable),224,315);
      summary('Active subscriptions',ledger.subscriptions.filter(s=>!s.paused&&s.nextDue).length,406,315);
      divider(367);heading('Upcoming commitments',400);note(range(today,horizon)+' · As of the preparation date',420);
      table(['Name','Due','Type','Amount'],due.slice(0,7).map(r=>({cells:[r.name,date(r.when),r.kind,number(r.amount)]})),451,[220,335,456,570],29);
      if(due.length>7)note('Showing the first 7 of '+due.length+' commitments.',687);
      note('Includes scheduled renewals and each debt’s next installment in the coming 30 days.',708);
    }
    begin(0);
    if(scope)filteredSummary();
    else fullSummary();
    for(let i=0;i<entries.length;i+=pageSize){
      begin(basePages+i/pageSize);
      const batch=entries.slice(i,i+pageSize);
      table(['Date','Category','Type','Amount'],batch.map(t=>{
        const c=namesById.get(t.categoryId);
        const label=t.debtId&&t.type==='income'?'Repaid me':c?.name||(t.type==='income'?'Income':'Other');
        return {tint:c&&store.categoryStyle(c).color,cells:[date(t.date),label,t.type==='income'?'Income':'Expense',number(t.amount)]};
      }),161,[139,344,432,570],25);
      if(i%220===0)await new Promise(resolve=>setTimeout(resolve,0));
    }
    await Promise.all(textImages);
    const pdfPages=doc.getPages();
    // Internal page links also work in a downloaded copy, without scripts.
    const links=contents.map(({number,top,label})=>doc.context.register(doc.context.obj({
      Type:'Annot',Subtype:'Link',Rect:[316,792-top*7.92-38,570,792-top*7.92],
      Border:[0,0,0],Contents:PDFString.of(label),Dest:[pdfPages[number-1].ref,PDFName.of('Fit')]
    })));
    pdfPages[0].node.set(PDFName.of('Annots'),doc.context.obj(links));
    return {name:`centlet-${scope?'filtered-':''}${start}-${end}.pdf`,source:new Blob([await doc.save()],{type:'application/pdf'}),labels,contents};
  };
})();
