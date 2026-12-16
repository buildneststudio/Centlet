// Calendar dates are inclusive. Use the same rules in the browser, imports and the mail worker.
(function(){
  'use strict';
  const periods=[[3,'3 months'],[6,'6 months'],[12,'1 year'],[24,'2 years'],[36,'3 years'],[60,'5 years'],[0,'Custom date']];
  const reminders=[[0,'Off'],[7,'7 days before'],[30,'30 days before']];
  const outcomes=['Filed','In progress','Repaired','Replaced','Refunded','Declined'];
  const openClaim=w=>['Filed','In progress'].includes(w.claim?.status);
  const date=v=>typeof v==='string'&&/^[1-9]\d{3}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&iso(new Date(v))===v;
  const iso=d=>d.toISOString().split('T')[0];
  const days=(from,to)=>(Date.parse(to)-Date.parse(from))/86400000;
  function expiry(purchase,months){
    if(!date(purchase)||!months)return '';
    const d=new Date(purchase),day=d.getUTCDate();
    d.setUTCMonth(d.getUTCMonth()+months+1,0);
    d.setUTCDate(Math.min(day,d.getUTCDate()));
    return d.getUTCFullYear()>9999?'':iso(d);
  }
  const notifyOn=w=>w?.lead&&date(w.expiry)?iso(new Date(Date.parse(w.expiry)-w.lead*86400000)):'';
  function status(tx,today){
    if(tx.date>today)return 'future';
    const remaining=days(today,tx.warranty.expiry);
    return remaining<0?'expired':remaining<=30?'soon':'active';
  }
  const shape=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).every(k=>keys.includes(k));
  const text=(v,length,multi=false)=>typeof v==='string'&&v.length<=length&&
    !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069\ud800-\udfff]/u.test(v)&&
    (multi||!/[\t\r\n\u2028\u2029]/.test(v));
  function valid(tx){
    const w=tx.warranty;
    if(w===undefined)return true;
    if(tx.type!=='expense'||tx.subscriptionId||!date(tx.date)||
       !shape(w,['name','seller','expiry','months','lead','claim'])||
       !text(w.name,120)||!w.name.trim()||!text(w.seller,120)||
       !periods.some(([n])=>n===w.months)||!reminders.some(([n])=>n===w.lead)||
       !date(w.expiry)||w.expiry<tx.date||(w.months&&expiry(tx.date,w.months)!==w.expiry)||
       (w.lead&&notifyOn(w)<tx.date))return false;
    const c=w.claim;
    return c===undefined||!!(shape(c,['filed','status','reference','note'])&&
      date(c.filed)&&c.filed>=tx.date&&outcomes.includes(c.status)&&text(c.reference,100)&&text(c.note,1000,true));
  }
  // The slash keeps a purchase reference distinct from all persisted record IDs.
  const fromDebt=id=>id.startsWith('/debt/');
  function debtPurchase(d){
    return {id:'/debt/'+d.id,debtId:d.id,date:d.startDate,type:'expense',amount:d.original,
      description:d.name,categoryId:d.categoryId||'debt-payments',attachments:d.attachments,warranty:d.warranty};
  }
  function purchases(ledger){
    return ledger.transactions.filter(t=>t.warranty).concat(
      ledger.debts.filter(d=>d.direction==='owe'&&d.warranty).map(debtPurchase));
  }
  function report(transactions,today){
    const groups=[
      ['active','More than 30 days left','#19b88d'],
      ['soon','Expiring within 30 days','#ff982f'],
      ['expired','Expired','#91a2bd'],
      ['future','Starts later','#4987ef']
    ].map(([id,name,color])=>({id,name,color,amount:0,rows:[]}));
    const byId=new Map(groups.map(g=>[g.id,g]));
    let covered=0,value=0;
    for(const tx of transactions){
      if(!tx.warranty)continue;
      const key=status(tx,today),group=byId.get(key);
      group.rows.push(tx);
      group.amount++;
      if(key==='active'||key==='soon'){covered++;value+=tx.amount;}
    }
    const order=(a,b)=>a.warranty.expiry.localeCompare(b.warranty.expiry);
    for(const g of groups)g.rows.sort(g.id==='expired'?(a,b)=>order(b,a):order);
    const rows=['soon','active','future','expired'].flatMap(key=>byId.get(key).rows);
    const priority=rows.filter(t=>openClaim(t.warranty));
    const preview=priority.concat(rows.filter(t=>!openClaim(t.warranty))).slice(0,3);
    return {today,covered,value,total:rows.length,rows,preview,slices:groups.filter(g=>g.amount),groups:groups.filter(g=>g.id!=='future'||g.amount)};
  }
  // A single digest per account. Never include attachments, notes or claim details.
  function digest(items,payment=''){
    const format=new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
    const safe=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
    const title=items.length===1?'One warranty expires soon':items.length+' warranties expire soon';
    const action='Open Warranties on Home in Centlet to review coverage and find receipts.';
    const lines=items.slice(0,50).map(w=>[w.name,format.format(new Date(w.expiry))]);
    const more=items.length>lines.length?'View '+(items.length-lines.length)+' more in Centlet.':'';
    const summary=[title+'.',action,payment].filter(Boolean).join(' ');
    const text=[title,...lines.map(([name,end])=>name+' · '+end),more,action,payment].filter(Boolean).join('\n');
    const html=`<div style="margin:auto;max-width:500px;padding:24px;background:#fff;color:#101828;font:15px/1.5 -apple-system,Arial,sans-serif;overflow-wrap:anywhere">
      <strong style="color:#1261ed;font-size:19px">Centlet</strong>
      <h2 style="line-height:1.2">${title}</h2>
      <table role="presentation" style="width:100%;border-collapse:collapse">${lines.map(([name,end])=>`<tr>
        <td style="border-bottom:1px solid #dde6f3;padding:12px 0"><strong>${safe(name)}</strong></td>
        <td style="border-bottom:1px solid #dde6f3;padding:12px 0 12px 10px;text-align:right;white-space:nowrap">${end}</td></tr>`).join('')}</table>
      ${more}<p>${action}</p>${payment?'<p>'+safe(payment)+'</p>':''}
      <small style="color:#54637b">Edit the original purchase in Centlet to change your reminder.</small></div>`;
    return {subject:payment?'Centlet reminders':'Centlet warranty reminder',summary,text,html};
  }
  const api={periods,reminders,outcomes,openClaim,expiry,notifyOn,status,days,valid,debtPurchase,fromDebt,purchases,report,digest};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  else window.CentletWarranty=api;
})();
