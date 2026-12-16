'use strict';
// Deterministic dates and amounts. Receipts are generated from scratch.
const {randomUUID}=require('node:crypto');
async function sampleLedger(PDFDocument,perMonth=300,maxAttachments=false){
  const categories=[
    ['groceries','Groceries','cart','#2176ff'],['food','Food & coffee','coffee','#10c6ad'],
    ['shopping','Shopping','bag','#ff913a'],['health','Health','heart','#ff506e'],
    ['subscriptions','Subscriptions','calendar','#38a9f5'],['transport','Transport','car','#9379ff'],
    ['other','Other','more','#8c99ab']
  ].map(([id,name,icon,color])=>({id,name,icon,color}));
  const ledger={categories,currency:'SAR',theme:'light',incomeEnabled:true,budgetEnabled:true,
    transactions:[],debts:[],subscriptions:[],budgets:[]};
  const files=[];
  const pdf=await PDFDocument.create();
  pdf.addPage([360,200]).drawText('Centlet  /  Sample purchase receipt',{x:22,y:130,size:16});
  const receipt=Buffer.from(await pdf.save());
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
  function attach(record,date,body=receipt){
    const key=randomUUID(),image=body===png;
    const name=(image?'Image ':'Receipt ')+date+(image?'.png':'.pdf');
    (record.attachments??=[]).push({key,type:image?'image/png':'application/pdf',name,size:body.length});
    files.push({key,bytes:body.toString('base64')});
  }
  for(let m=0;m<120;m++){
    const month=new Date(Date.UTC(2017,m,1)).toISOString().slice(0,7);
    const date=month+'-01';
    ledger.budgets.push({id:'budget-'+month,month,scope:'once',amount:1800000,categoryId:''});
    const sub={id:'plan-'+month,name:'Language course · '+month,amount:3500+m,categoryId:'subscriptions',
      nextDue:'',frequency:'once',paused:false,automatic:false,attachments:[]};
    const debt={id:'finance-'+month,name:'Equipment · '+month,startDate:date,categoryId:'shopping',direction:'owe',original:26000,
      frequency:'monthly',installment:0,nextDue:'',payments:[{id:'payment-'+month,date:month+'-15',amount:26000,note:'Settled',attachments:[]}],attachments:[]};
    ledger.debts.push(debt);ledger.subscriptions.push(sub);
    attach(debt.payments[0],month+'-15',png);
    if(m%12===0){attach(sub,date);attach(debt,date);}
    for(let i=0;i<perMonth;i++){
      const t={id:'sample-'+month+'-'+i,date:month+'-'+String(1+i%((m===119)?16:28)).padStart(2,'0'),type:'expense',
        amount:125+(m*17+i*71)%4500,categoryId:['food','transport','health','groceries'][i%4],
        title:['Breakfast','Train ticket','Pharmacy','Produce'][i%4],description:'',attachments:[]};
      if(i===0)Object.assign(t,{type:'income',title:'Salary',amount:2300000,categoryId:'other'});
      if(i===1){
        Object.assign(t,{title:'Headphones',amount:24900,categoryId:'shopping',
          warranty:{name:'Headphones · '+month,months:0,expiry:String(+month.slice(0,4)+2)+month.slice(4)+'-02',lead:0,seller:'Demo Electronics'}});
        attach(t,t.date);
      }
      if(i===2)Object.assign(t,{subscriptionId:sub.id,title:sub.name,description:sub.name,categoryId:sub.categoryId,amount:sub.amount});
      if(i===3)attach(t,t.date,receipt);
      ledger.transactions.push(t);
    }
  }
  if(maxAttachments){
    const large=Buffer.alloc(10485760,32);
    const trailer=receipt.lastIndexOf('startxref');
    receipt.copy(large,0,0,trailer);
    receipt.copy(large,large.length-(receipt.length-trailer),trailer);
    for(let i=0;i<5;i++)attach(ledger.transactions[4],ledger.transactions[4].date,large);
  }
  return {ledger,files};
}
module.exports={sampleLedger};
