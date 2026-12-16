// Both spreadsheet formats share the same column order and template examples.
(function(){
  'use strict';
  const fields={
    transactions:'date,type,amount,title,category,notes,id,currency,subscription_id,occurrence',
    subscriptions:'name,amount,frequency,next_due,category,paused,automatic,notes,id,currency',
    debts:'name,direction,original,start_date,category,installment,frequency,next_due,record_lending,notes,id,currency',
    payments:'debt_id,date,amount,notes,id,currency,historical',
    warranties:'purchase_type,purchase_id,item,expiry,seller,reminder_days,claim_status,claim_date,claim_reference,claim_notes'
  };
  const sheets={...fields,categories:'id,name,color,icon',budgets:'id,month,scope,category,amount,currency',
    attachments:'section,record_id,debt_id,file_id,original_name,path'};
  const labels={transactions:'Transactions',subscriptions:'Subscriptions',debts:'Debts',payments:'Debt payments',
    warranties:'Warranties',categories:'Categories',budgets:'Budgets',attachments:'Attachments'};
  const heading=key=>key==='original'?'Original Amount':key.split('_').map(s=>s==='id'?'ID':s[0].toUpperCase()+s.slice(1)).join(' ');
  function example(kind,currency){
    const values={
      transactions:['2026-01-15','expense','125','Example · Headphones','Shopping','Example purchase','',currency],
      subscriptions:['Example · Music','25','monthly','2026-02-01','Subscriptions','false','false','','',currency],
      debts:['Example · Watch','owe','600','2026-01-01','Shopping','100','monthly','2026-02-01','false','','',currency],
      payments:['example-debt-id','2026-01-15','100','Example · First installment','',currency,'true'],
      warranties:['transaction','example-purchase-id','Example · Headphones','2027-01-15','Example Store','30']
    }[kind];
    return fields[kind].split(',').map((_,i)=>values[i]??'');
  }
  const guides={
    transactions:'Date, type (expense or income) and amount are required. Use an existing category name. For a subscription payment, enter its subscription ID.',
    subscriptions:'Enter a name, amount and frequency. Use weekly, monthly, quarterly, yearly, once or lifetime. Recurring plans need a next due date. Automatic payments are off unless you enter true.',
    debts:'Enter a name, direction (owe or owed), original amount and start date. For installments, add an amount, frequency and next due date. Set Record Lending to true only for money you lent.',
    payments:'Enter a debt ID from the Debts sheet, date and amount. Payments appear in Transactions automatically. Set Historical to true if the next due date already reflects these payments.',
    warranties:'Use transaction or debt and the purchase ID from your export. Add an item and expiry date. Reminder days can be 0, 7 or 30. Existing warranties stay unchanged.'
  };
  function cell(value){
    let s=String(value??'');
    // Quote escaping alone does not stop spreadsheet formula execution.
    if(/^(?:[\t\n\r]|\s*[=+@\-＝＋－＠]|')/u.test(s))s="'"+s;
    return /[",\n\r]/.test(s)?'"'+s.replaceAll('"','""')+'"':s;
  }
  const line=values=>values.map(cell).join(',')+'\r\n';
  const header=kind=>'\ufeff'+fields[kind]+'\r\n';
  const titles=kind=>'\ufeff'+line(sheets[kind].split(',').map(heading));
  const api={fields,sheets,guides,header,line,titles,heading,example,labels};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  else window.CentletTransfer=api;
})();
