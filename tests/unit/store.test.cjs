const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');


test('new deposits and repayments stay visible on a busy day without changing ledger order',()=>{
  const {store,reports}=createStore(),ledger=store.initialState(),date='2026-12-12';
  ledger.transactions=Array.from({length:1000},(_,i)=>({id:'t'+i,type:'expense',amount:100,date}));
  ledger.transactions.push({id:'salary',type:'income',amount:9000,postedAt:40,date});
  ledger.debts=[{id:'d',name:'Loan',direction:'owed',payments:[
    {id:'payment',amount:200,postedAt:42,date},{id:'older',amount:100,postedAt:50,date:'2026-12-11'}
  ]}];
  const rows=reports.recentFirst([...reports.cashEntries(ledger,'2026-12-01','2026-12-31')]);
  assert.deepEqual(rows.slice(0,4).map(r=>r.id),['payment','salary','t999','t998']);
  assert.equal(rows.at(-1).id,'older');
  assert.equal(ledger.transactions[0].id,'t0');
});

test('30 days of commitments include today and end on day 29 across New Year',()=>{
  const {store,reports}=createStore(),ledger=store.initialState(),today='2026-12-16';
  assert.equal(reports.commitmentEnd(today),'2027-01-14');
  ledger.subscriptions=[today,'2027-01-14','2027-01-15'].map(nextDue=>({id:nextDue,nextDue,frequency:'once',amount:425}));
  const status=reports.paymentStatus(ledger,today);
  assert.deepEqual([...status.values()].map(s=>s.next30),[425,425,0]);
});

test('money lent is opt-in, follows its debt and never counts as a repayment',()=>{
  const {reports,store}=createStore(),ledger=store.initialState();
  const d={id:'loan',name:'Sam',startDate:'2026-12-01',original:10000,direction:'owed',
    payments:[{id:'repayment',date:'2026-12-10',amount:4000}]};
  ledger.debts=[d];
  const report=()=>reports.expenses(ledger,'2026-12');
  assert.equal(report().total,0);
  assert.equal(report().income,4000);
  d.recordLending=true;
  assert.equal(report().total,10000);
  assert.equal(report().slices[0].id,'money-lent');
  assert.equal(report().slices[0].rows[0].debtId,'loan');
  assert.equal(reports.remaining(d),6000);
  const timeline=reports.timeline(ledger,'2026-12-01','2026-12-31');
  assert.equal(timeline.spending,10000);
  assert.equal(timeline.income,4000);
  assert.equal(timeline.paid,0);
  assert.equal(timeline.received,4000);
  d.original=13000;
  assert.equal(report().total,13000);
  d.startDate='2026-11-30';
  assert.equal(report().total,0);
  assert.equal(reports.expenses(ledger,'2026-11').total,13000);
  assert.equal(report().income,4000);
  d.recordLending=false;
  assert.equal(reports.expenses(ledger,'2026-11').total,0);
});

test('transaction grouping keeps income separate from spending in the same category',()=>{
  const {reports,store}=createStore(),ledger=store.initialState();
  ledger.transactions=[{type:'income',amount:500,date:'2026-12-01',categoryId:'food'},
    {type:'expense',amount:120,date:'2026-12-01',categoryId:'food'},
    {type:'income',amount:25,date:'2026-12-01'}];
  const groups=reports.incomeGroups(ledger,ledger.transactions);
  assert.equal(groups.length,2);
  assert.equal(groups[0].amount,500);
  assert.equal(groups[1].name,'Income');
  assert.equal(reports.expenses(ledger,'2026-12').total,120);
});

test('installments link to one warranty without posting the purchase price',()=>{
  const {reports,store}=createStore(),ledger=store.initialState();
  const model=require('../../app/public/js/warranty-data');
  const debt={id:'watch',direction:'owe',name:'Store',startDate:'2026-09-30',original:10000,
    warranty:{name:'Watch',seller:'Shop',lead:7,months:12,expiry:'2027-09-30'},attachments:[{name:'invoice.pdf'}],payments:[]};
  ledger.debts.push(debt);
  assert.equal(reports.expenses(ledger,'2026-12').total,0);
  debt.payments.push({id:'one',amount:7000,date:'2026-11-01'},{id:'two',amount:3000,date:'2026-12-01'});
  const summary=model.report(model.purchases(ledger),'2026-12-15');
  assert.equal(summary.covered,1);
  assert.equal(summary.value,10000);
  assert.ok(model.valid(summary.rows[0]));
  assert.equal(summary.rows[0].attachments[0].name,'invoice.pdf');
  const december=reports.expenses(ledger,'2026-12');
  assert.equal(december.total,3000);
  assert.equal(december.slices[0].rows[0].purchase.id,summary.rows[0].id);
  assert.equal(reports.remaining(debt),0);
});

test('monthly comparisons align partial months and include repayments exactly once',()=>{
  const {reports,store}=createStore(),ledger=store.initialState();
  const row=(date,amount,categoryId='groceries',type='expense')=>({date,amount,categoryId,type});
  ledger.transactions=[row('2026-11-15',500),row('2026-11-16',900),row('2026-11-14',50,'food'),
    row('2026-12-15',400),row('2026-12-15',800,'salary','income')];
  ledger.debts=[{direction:'owe',payments:[row('2026-12-13',200)]},{direction:'owed',payments:[row('2026-12-12',40)]}];
  const compare=()=>reports.monthComparison(ledger,'2026-12','2026-12-15');
  const stats=compare();
  assert.equal(stats.previousEnd,'2026-11-15');
  assert.equal(stats.previousSpending,550);
  assert.equal(stats.rows.find(r=>r.id==='food').amount,0);
  assert.equal(stats.income,840);
  assert.equal(stats.spending,600);
  assert.equal(stats.spending,reports.expenses(ledger,'2026-12').total);
  ledger.transactions.push(row('2026-12-18',300));
  assert.equal(compare().previousSpending,1450);
  assert.equal(compare().spending,900);
});

test('monthly comparison uses whole previous months, shorter months and year boundaries',()=>{
  const {reports,store}=createStore(),ledger=store.initialState();
  const compare=(month,date)=>reports.monthComparison(ledger,month,date);
  assert.equal(compare('2024-03','2024-03-30').previousEnd,'2024-02-29');
  assert.equal(compare('2026-02','2026-04-01').previousEnd,'2026-01-31');
  assert.equal(compare('2026-01','2026-01-03').previousStart,'2025-12-01');
  assert.equal(compare('2026-02','2026-01-03').comparable,false);
  assert.equal(compare('2026-01','2026-01-03').comparable,false);
});

test('rolling periods include Home and exclude only an incomplete current month when requested',()=>{
  const {reports}=createStore();
  for(const [key,anchor,skip,first,last] of [
    ['1','2024-02',true,'2024-02-01','2024-02-29'],
    ['3','2026-11',false,'2026-09-01','2026-11-30'],
    ['6','2026-11',true,'2026-06-01','2026-11-30'],
    ['12','2026-11',false,'2025-12-01','2026-11-30'],
    ['36','2026-11',false,'2023-12-01','2026-11-30'],
    ['1','2026-12',true,'2026-12-01','2026-12-31'],
    ['12','2026-12',false,'2026-01-01','2026-12-31'],
    ['12','2026-12',true,'2025-12-01','2026-11-30'],
    ['3','2027-01',true,'2026-11-01','2027-01-31']
  ]){
    const range=reports.periodRange(key,anchor,'2026-12-13',skip);
    assert.deepEqual([range.start,range.end],[first,last]);
  }
  const jan=reports.periodRange('6','2026-01','2026-01-01',true);
  assert.deepEqual([jan.start,jan.end],['2025-07-01','2025-12-31']);
});

test('calendar shortcuts follow today independently of Home and include both boundary dates',()=>{
  const {reports}=createStore();
  const range=key=>reports.periodRange(key,'2019-10','2024-02-29',true);
  const {start,end}=range('ytd');
  assert.deepEqual([start,end],['2024-01-01','2024-02-29']);
  assert.deepEqual([range('year').start,range('year').end],['2024-01-01','2024-12-31']);
  assert.deepEqual([range('last-year').start,range('last-year').end],['2023-01-01','2023-12-31']);
  const dates=['2023-12-31',start,end,'2024-03-01'];
  const ledger={categories:[],debts:[],transactions:dates.map(date=>({date,type:'expense',amount:101}))};
  assert.equal(reports.timeline(ledger,start,end).spending,202);
});

test('price history separates actual changes, unconfirmed charges, and projected renewals', () => {
  const {reports}=createStore();
  const sub={id:'a',frequency:'monthly',amount:2200,nextDue:'2026-12-31',anchorDay:31};
  const tx=(date,amount,extra={})=>({date,amount,type:'expense',subscriptionId:'a',...extra});
  const data={subscriptions:[sub],transactions:[
    tx('2026-11-30',2200),tx('2026-09-30',2000),
    tx('2026-10-31',2000,{automatic:true,confirmed:true}),
    tx('2026-12-01',8700,{automatic:true}),tx('2025-12-31',4000),
    tx('2026-12-10',5000,{subscriptionId:'b'}),tx('2026-12-12',1200,{type:'income'})
  ]};
  const history=(end='2026-12-31')=>reports.priceHistory(data,'a','2026-01-01',end,'2026-12-13');
  const result=history();
  assert.equal(result.first,2000);
  assert.equal(result.last,2200);
  assert.equal(result.total,6200);
  assert.equal(result.change,10);
  assert.equal(result.review.length,1);
  assert.equal(result.annual,26400);
  assert.deepEqual(Array.from(result.projected,row=>row.date),['2026-12-31','2027-01-31','2027-02-28']);
  sub.amount=2500;
  assert.equal(history().last,2200);
  assert.equal(history().projected[0].amount,2500);
  assert.equal(history('2026-11-30').projected.length,0);
  data.transactions.push(tx('2026-12-12',1800,{occurrence:'a:2026-12-31'}));
  assert.equal(history().projected[0].date,'2027-01-31');
  assert.equal(history().annual,27500);
  sub.paused=true;
  assert.equal(history().annual,0);
  data.subscriptions=[];
  assert.equal(history().total,8000);
  assert.equal(history().projected.length,0);
});

test('projections respect one-time, weekly and annual schedules with no payments yet', () => {
  const {reports}=createStore();
  const sub={id:'a',frequency:'once',amount:1999,nextDue:'2027-01-01'};
  const get=()=>reports.priceHistory({subscriptions:[sub],transactions:[]},'a','2026-10-01','2026-12-31','2026-12-13');
  assert.equal(get().change,null);
  assert.equal(get().projected.length,1);
  assert.equal(get().annual,1999);
  sub.frequency='yearly';
  assert.equal(get().annual,1999);
  sub.frequency='weekly';
  assert.equal(get().projected[2].date,'2027-01-15');
  assert.equal(get().annual,50*1999);
  sub.nextDue='';
  assert.equal(get().projected.length,0);
});

test('timeline includes both repayment directions in cash flow and still reports debt separately',()=>{
  const {reports,store}=createStore();
  const data=store.initialState();
  data.transactions=[
    {type:'expense',categoryId:'food',date:'2024-02-29',amount:1200},
    {type:'expense',categoryId:'food',date:'2024-03-03',amount:4000},
    {type:'expense',categoryId:'other',date:'2024-03-31',amount:250},
    {type:'income',date:'2024-03-31',amount:6000}
  ];
  data.debts=[
    {direction:'owe',original:2000,payments:[{date:'2024-02-29',amount:200}]},
    {direction:'owed',original:5000,payments:[{date:'2024-01-20',amount:500},{date:'2023-12-31',amount:50}]}
  ];
  const full=reports.timeline(data,'2024-01-01','2024-03-31');
  assert.equal(full.spending,5650);
  assert.equal(full.income,6500);
  assert.equal(full.paid,200);
  assert.equal(full.received,500);
  assert.equal(full.outstanding,1800);
  assert.equal(full.receivable,4450);
  assert.deepEqual(Array.from(full.bins,b=>b.spending),[0,1400,4250]);
  assert.deepEqual(Array.from(full.bins,b=>b.income),[500,0,6000]);
  assert.equal(reports.timeline(data,'2024-01-01','2024-03-31',store.paymentCategory.id).spending,200);
  assert.equal(reports.timeline(data,'2024-01-01','2024-03-31','food').spending,5200);
  assert.equal(reports.timeline(data,'2024-02-01','2024-02-29').bins.length,29);
  assert.equal(reports.timeline(data,'2020-01-03','2024-02-29').bins.length,5);
  const custom=reports.timeline(data,'2024-02-29','2024-03-03');
  assert.equal(custom.spending,5400);
  assert.equal(custom.income,0);
});

test('cash flow balances shortfalls, savings and grouped categories in minor units',()=>{
  const {reports}=createStore();
  for(const income of [0,1,500,1000,1001,8000]){
    const flow=reports.cashFlow({income,spending:1000,categories:Array.from({length:10},(_,i)=>({id:i,amount:100}))});
    for(const side of [flow.sources,flow.targets]){
      assert.equal(side.reduce((total,r)=>total+r.amount,0),Math.max(1000,income));
    }
    assert.equal(flow.targets[6].amount,400);
    if(income<1000)assert.equal(flow.sources.at(-1).name,'Shortfall');
    if(income>1000)assert.equal(flow.targets.at(-1).name,'Remaining');
  }
});

const scripts = path.join(__dirname, '..', '..', 'app', 'public', 'js');
const source = fs.readFileSync(path.join(scripts, 'store.js'), 'utf8');
const reportsSource = fs.readFileSync(path.join(scripts, 'reports.js'), 'utf8');

// Consistent dates and values for the report and backup tests only.
function sampleLedger(store) {
    const {id,localDate,addDays,addMonths}=store;
    const state=store.initialState();
    const today = localDate();
    const earlier = n => addDays(today, -Math.min(n, Number(today.slice(8, 10)) - 1));
    const transaction = (description, categoryId, amount, date, type = 'expense') => ({ id: id(), description, categoryId, amount, date, type, attachments: [] });
    state.transactions = [
      transaction('Grocery shop', 'groceries', 12650, today),
      transaction('Coffee', 'food', 1800, today),
      transaction('Fuel', 'transport', 8500, earlier(1)),
      transaction('Weekly groceries', 'groceries', 111350, earlier(3)),
      transaction('Meals & coffee', 'food', 66250, earlier(4)),
      transaction('Shopping', 'shopping', 59000, earlier(5)),
      transaction('Getting around', 'transport', 37500, earlier(6)),
      transaction('Subscriptions', 'subscriptions', 31400, earlier(7)),
      transaction('Monthly income', '', 800000, earlier(8), 'income'),
    ];
    state.subscriptions = [
      { id: id(), name: 'Cloud storage', amount: 2999, frequency: 'monthly', nextDue: addDays(today, 2), categoryId: 'subscriptions', automatic: false, paused: false },
      { id: id(), name: 'Music', amount: 2199, frequency: 'monthly', nextDue: addDays(today, 4), categoryId: 'subscriptions', automatic: false, paused: false },
      { id: id(), name: 'Domain', amount: 12000, frequency: 'yearly', nextDue: addDays(today, 27), categoryId: 'subscriptions', automatic: false, paused: false },
    ];
    state.debts = [
      { id: id(), name: 'Car payment', direction: 'owe', original: 1200000, installment: 50000, frequency: 'monthly', nextDue: addDays(today, 6), payments: [{ id: id(), amount: 600000, date: addMonths(today, -1), note: 'Previous payments' }] },
      { id: id(), name: 'Sara', direction: 'owed', original: 120000, installment: 0, frequency: 'monthly', nextDue: '', payments: [{ id: id(), amount: 40000, date: addMonths(today, -1), note: 'Previous payment' }] },
    ];
    return state;
}

function createStore() {
  let failWrites = false;
  let lastWrite;
  let sequence = 0;
  const CentletCloud = {
    user:{ledger:null},
    change(next,accept,operation){
      lastWrite=operation;
      if(failWrites)throw new Error('save unavailable');
      return accept(next);
    }
  };
  class FixedDate extends Date {
    constructor(...args) { super(...(args.length ? args : [2026, 11, 12, 12, 0, 0])); }
    static now() { return new Date(2026, 11, 12, 12, 0, 0).getTime(); }
  }
  const context = { window: { CentletCloud }, console, structuredClone, Date: FixedDate, crypto: { randomUUID: () => `id-${++sequence}` } };
  vm.runInNewContext(source, context);
  context.window.CentletWarranty=require('../../app/public/js/warranty-data');
  vm.runInNewContext(reportsSource, context);
  const store=context.window.CentletStore;
  assert.equal(store.get().transactions.length,0);
  store.replace(sampleLedger(store));
  return { store, reports: context.window.CentletReports, lastWrite:()=>lastWrite, failWrites: () => { failWrites = true; } };
}

test('normal edits, renewals and Undo never serialize an unrelated transaction history',()=>{
  const {store,lastWrite}=createStore(),data=store.initialState();
  data.transactions=Array.from({length:36000},(_,i)=>({id:'tx'+i,type:'expense',amount:100,date:'2026-10-01'}));
  data.transactions[0].toJSON=()=>{throw Error('Unrelated history was serialized');};
  store.replace(data);
  const packet=()=>JSON.parse(JSON.stringify(lastWrite())).changes;
  const plan={id:'music',name:'Music',automatic:true,amount:500,frequency:'monthly',nextDue:'2026-12-01',paused:false};
  store.update(s=>{s.subscriptions.push({...plan});store.recordAutomatic(s);});
  assert.deepEqual(packet().edits.map(e=>[e.kind,e.create]),[['transactions',true],['subscriptions',true]]);
  assert.equal(packet().edits[0].record.occurrence,'music:2026-12-01');
  assert.equal(packet().edits[1].record.nextDue,'2027-01-01');
  assert.ok(JSON.stringify(packet()).length<1024);
  store.update(s=>{s.transactions.pop();s.subscriptions[0]=plan;});
  assert.equal(packet().edits[0].record,null);
  assert.deepEqual(packet().edits[1].record,plan);
  const previous=store.get().transactions[123];
  store.update(s=>s.transactions.splice(123,1),'tx123');
  assert.equal(lastWrite().transaction.record,null);
  store.update(s=>s.transactions.splice(123,0,previous));
  assert.deepEqual(packet().edits,[{kind:'transactions',id:'tx123',create:true,before:'tx124',record:previous}]);
  store.update(s=>{s.debts.push({id:'loan',payments:[]});});
  const confirmed=store.get();
  store.update(s=>s.debts[0].payments.push({id:'p',amount:300}));
  assert.equal(confirmed.debts[0].payments.length,0);
  assert.deepEqual(packet().edits.map(e=>[e.kind,e.create,e.record.payments.length]),[['debts',false,1]]);
  store.update(s=>{s.theme='dark';});
  assert.equal(packet().settings.theme,'dark');
  assert.deepEqual(packet().edits,[]);
  store.update(s=>s.budgets.push({id:'b'}));
  assert.deepEqual(packet(),{edits:[],budgets:[{id:'b'}]});
});

test('a rejected transaction change leaves the last confirmed receipt and entry intact',()=>{
  const {store,failWrites}=createStore(),initial=store.initialState();
  initial.transactions=[{id:'buy',amount:500,attachments:[{name:'file.png'}]}];
  store.replace(initial);failWrites();
  assert.throws(()=>store.update(next=>{
    next.transactions[0].amount=700;
    next.transactions[0].attachments.pop();
  },'buy'),/save unavailable/);
  assert.equal(store.get(),initial);
  assert.equal(store.get().transactions[0].amount,500);
  assert.equal(store.get().transactions[0].attachments[0].name,'file.png');
});

test('entry names stay separate from notes and old ledgers keep their labels',()=>{
  const {store}=createStore();
  assert.equal(store.entryTitle({description:'Taxi\nWork trip'},'Transport'),'Taxi');
  assert.equal(store.entryTitle({title:'',description:'Private note'},'Transport'),'Transport');
  assert.equal(store.entryTitle({title:'Taxi',description:'Private note'},'Transport'),'Taxi');
  assert.equal(store.entryTitle({title:'',warranty:{name:'Headphones'}},'Shopping'),'Shopping');
});

test('lifetime subscriptions appear once and stop after their payment',()=>{
  const {store,reports}=createStore();
  const sub={id:'licence',nextDue:store.localDate(),categoryId:'subscriptions',amount:2100,
    name:'Editor',frequency:'lifetime',automatic:true,paused:false};
  const ledger=store.initialState();
  ledger.subscriptions.push(sub);
  assert.deepEqual([...reports.datesInRange(sub,'2025-01-01','2032-12-31')],[sub.nextDue]);
  store.replace(ledger);
  assert.equal(store.recordAutomatic(),1);
  assert.equal(store.recordAutomatic(),0);
  assert.equal(store.get().subscriptions[0].nextDue,'');
  assert.equal(store.get().transactions.length,1);
});

test('a debt category does not reclassify or duplicate the repayment',()=>{
  const {store,reports}=createStore(),ledger=store.initialState();
  ledger.debts.push({id:'car',direction:'owe',categoryId:'transport',original:5000,
    payments:[{id:'one',amount:1750,date:store.localDate()}]});
  const entries=[...reports.cashEntries(ledger,'2026-12-01','2026-12-31')];
  assert.equal(entries.length,1);
  assert.equal(entries[0].categoryId,store.paymentCategory.id);
  assert.equal(entries[0].amount,1750);
});

test('sample data produces the stated spending and income totals', () => {
  const { store } = createStore();
  const entries = store.get().transactions;
  assert.equal(entries.filter(item => item.type === 'expense').reduce((sum, item) => sum + item.amount, 0), 328450);
  assert.equal(entries.filter(item => item.type === 'income').reduce((sum, item) => sum + item.amount, 0), 800000);
});

test('monthly schedules preserve the intended day across short months', () => {
  const { store } = createStore();
  assert.equal(store.nextDate('2027-01-31', 'monthly', 31), '2027-02-28');
  assert.equal(store.nextDate('2027-02-28', 'monthly', 31), '2027-03-31');
  assert.equal(store.nextDate('2028-02-29', 'yearly', 29), '2029-02-28');
});

test('automatic renewals record each due occurrence once and advance the schedule', () => {
  const { store } = createStore();
  store.update(state => {
    state.transactions = [];
    state.subscriptions = [{ id: 'sub', name: 'Example', amount: 1000, categoryId: 'subscriptions', frequency: 'monthly', nextDue: '2026-10-31', automatic: true, paused: false }];
  });
  assert.equal(store.recordAutomatic(), 2);
  assert.equal(store.get().subscriptions[0].nextDue, '2026-12-31');
  assert.equal(store.get().transactions.length, 2);
  assert.equal(new Set(store.get().transactions.map(item => item.occurrence)).size, 2);
  assert.equal(store.recordAutomatic(), 0);
  assert.equal(store.get().transactions.length, 2);
});

test('a failed storage write leaves the existing state intact', () => {
  const { store, failWrites } = createStore();
  const original = store.get().currency;
  failWrites();
  assert.throws(() => store.update(state => { state.currency = 'USD'; }), /save unavailable/);
  assert.equal(store.get().currency, original);
});

test('expense slices reconcile with entries and include payments in their own month', () => {
  const { store, reports } = createStore();
  const report = reports.expenses(store.get(), '2026-12');
  assert.equal(report.total, 328450);
  assert.equal(report.income, 800000);
  assert.equal(report.slices.length, 5);
  assert.equal(report.slices[0].name, 'Groceries');
  assert.equal(report.slices[0].rows.length, 2);
  for (const slice of report.slices) {
    assert.equal(slice.amount, slice.rows.reduce((n, tx) => n + tx.amount, 0));
    assert.ok(slice.rows.every(tx => tx.categoryId === slice.id && tx.type === 'expense'));
  }
  assert.equal(reports.expenses(store.get(), '2026-11').total, 600000);
});

test('expense groups use the full filtered selection and keep the original entries editable',()=>{
  const {store,reports}=createStore(), ledger=store.initialState();
  ledger.categories.push({id:'travel',name:'Travel & work',icon:'plane'});
  ledger.transactions=Array.from({length:73},(_,i)=>({
    id:'charge-'+i,categoryId:'travel',amount:101,date:i===72?'2026-12-29':'2026-12-01',
    type:'expense',subscriptionId:i===72?'plan':undefined
  }));
  ledger.transactions.push(
    {id:'last-month',categoryId:'travel',amount:999,date:'2026-11-30',type:'expense'},
    {id:'refund',categoryId:'travel',amount:205,date:'2026-12-05',type:'income'},
    {id:'other',categoryId:'food',amount:50,date:'2026-12-02',type:'expense'}
  );
  ledger.debts=[{id:'car',direction:'owe',payments:[{id:'paid',date:'2026-12-03',amount:401}]}];
  const entries=[...reports.cashEntries(ledger,'2026-12-01','2026-12-31')];
  const {slices,total}=reports.groupExpenses(ledger,entries);
  assert.equal(total,73*101+401+50);
  assert.deepEqual(Array.from(slices,g=>[g.id,g.amount,g.rows.length]),[
    ['travel',73*101,73],['debt-payments',401,1],['food',50,1]
  ]);
  assert.equal(slices[0].name,'Travel & work');
  assert.equal(slices[0].rows[0].id,'charge-72');
  assert.equal(slices[1].rows[0].debtId,'car');
  assert.equal(ledger.transactions[0].id,'charge-0');
  const plans=reports.groupExpenses(ledger,entries.filter(item=>item.subscriptionId));
  assert.equal(plans.slices.length,1);
  assert.equal(plans.total,101);
  assert.equal(reports.groupExpenses(ledger,[]).slices.length,0);
});

test('debt payments use a single editable source and never duplicate transactions or receipts',()=>{
  const {store,reports}=createStore(),ledger=store.initialState();
  ledger.transactions=[{id:'salary',date:'2026-02-01',amount:40000,type:'income',categoryId:'work'}];
  const car={id:'loan',name:'Car',direction:'owe',original:30000,startDate:'2026-01-01',
    installment:5000,nextDue:'2026-02-01',frequency:'monthly',payments:[]};
  const friend={id:'friend',direction:'owed',original:7000,payments:[{id:'received',date:'2026-02-03',amount:500}]};
  ledger.debts=[car,friend];
  store.updateSchedule(car);
  const feb=()=>reports.expenses(ledger,'2026-02');
  assert.equal(feb().total,0);
  assert.equal(feb().income,40500);
  car.payments.push({id:'paid',date:'2026-02-05',amount:5000,note:'Transfer',attachments:[{key:'receipt'}]});
  store.updateSchedule(car);
  const report=feb(),row=report.slices[0].rows[0];
  assert.equal(report.income-report.total,35500);
  assert.equal(row.id,'paid');
  assert.equal(row.debtId,'loan');
  assert.equal(row.note,'Transfer');
  assert.equal(row.attachments[0].key,'receipt');
  assert.equal(reports.remaining(car),25000);
  assert.equal(car.nextDue,'2026-03-01');
  assert.equal(ledger.transactions.length,1);
  car.payments[0].date='2026-03-01';
  car.payments[0].amount=3000;
  store.updateSchedule(car);
  assert.equal(feb().total,0);
  assert.equal(reports.expenses(ledger,'2026-03').total,3000);
  assert.equal(reports.remaining(car),27000);
  assert.equal(car.nextDue,'2026-02-01');
  car.payments=[];friend.payments=[];
  assert.equal(feb().income,40000);
  assert.equal(reports.expenses(ledger,'2026-03').total,0);
  assert.equal(reports.remaining(car),30000);
  assert.equal(ledger.transactions.length,1);
});

test('scheduled renewals preserve anchors, exclude paused services and do not inflate expenses', () => {
  const { reports, store } = createStore();
  const state = store.initialState();
  state.subscriptions = [
    { id:'a', name:'Phone', frequency:'monthly', nextDue:'2026-01-31', amount:1000 },
    { id:'b', name:'Food', frequency:'weekly', nextDue:'2026-02-01', amount:500 },
    { id:'c', name:'Paused', paused:true, frequency:'monthly', nextDue:'2026-02-05', amount:3000 },
  ];
  const feb = reports.subscriptions(state, '2026-02');
  assert.equal(feb.scheduled, 3000);
  assert.equal(feb.slices[0].rows.length, 4);
  assert.equal(feb.slices[1].rows[0].date, '2026-02-28');
  assert.equal(reports.expenses(state,'2026-02').total, 0);
  assert.equal(reports.subscriptions(state,'2026-03').slices[1].rows[0].date,'2026-03-31');
  state.transactions = [{ subscriptionId:'a', occurrence:'a:2026-02-28', date:'2026-02-27', amount:900, type:'expense' }];
  const updated = reports.subscriptions(state,'2026-02');
  assert.equal(updated.recorded,900);
  assert.equal(updated.scheduled,2000);
  assert.equal(updated.total,2900);
  assert.equal(reports.expenses(state,'2026-02').total,900);
});

test('debt slices count open records and keep opposite balances separate', () => {
  const { reports, store } = createStore();
  const state = sampleLedger(store);
  const report = reports.debts(state);
  assert.equal(report.total,2);
  assert.equal(report.owe,600000);
  assert.equal(report.owed,80000);
  state.debts[0].payments.push({ amount:600000 });
  const after = reports.debts(state);
  assert.equal(after.total,1);
  assert.equal(after.owe,0);
  assert.equal(after.slices[0].id,'owed');
  assert.equal(after.slices[0].rows[0].name,'Sara');
});

test('quarterly schedules keep anchors and one-time charges do not repeat',()=>{
  const {store,reports}=createStore();
  assert.deepEqual([...reports.datesInRange({nextDue:'2025-01-31',frequency:'quarterly'},'2026-02-01','2026-09-01')],['2026-04-30','2026-07-31']);
  const sub={id:'once',name:'Pass',amount:30000,categoryId:'other',frequency:'once',nextDue:'2026-12-12',automatic:true,paused:false};
  assert.equal(reports.datesInRange(sub,'2027-01-01','2027-12-31').length,0);
  store.update(s=>{s.subscriptions=[sub];s.transactions=[];});
  assert.equal(store.recordAutomatic(),1);
  assert.equal(store.get().subscriptions[0].nextDue,'');
  assert.equal(store.recordAutomatic(),0);
  assert.equal(reports.subscriptions(store.get(),'2026-12').total,30000);
  assert.equal(reports.subscriptions(store.get(),'2027-12').total,0);
});

test('flexible repayments and fixed schedules support partial installments and corrections',()=>{
  const {store,reports}=createStore();
  const debt={original:100000,installment:0,payments:[],nextDue:''};
  for (const [amount,left] of [[10000,90000],[30000,60000],[60000,0]]) {
    debt.payments.push({amount});
    store.updateSchedule(debt);
    assert.equal(reports.remaining(debt),left);
    assert.equal(debt.nextDue,'');
  }
  Object.assign(debt,{payments:[],frequency:'monthly',nextDue:'2027-01-31',installment:30000});
  store.updateSchedule(debt,true);
  const pay=amount=>{debt.payments.push({amount});store.updateSchedule(debt);};
  pay(10000);
  assert.equal(store.dueAmount(debt),20000);
  assert.equal(debt.nextDue,'2027-01-31');
  pay(50000);
  assert.equal(debt.nextDue,'2027-03-31');
  debt.payments[1].amount=20000;
  store.updateSchedule(debt);
  assert.equal(debt.nextDue,'2027-02-28');
  debt.payments.pop();
  store.updateSchedule(debt);
  assert.equal(store.dueAmount(debt),20000);
  assert.equal(debt.nextDue,'2027-01-31');
});
test('monthly filters keep paid, still due and unconfirmed charges distinct', () => {
  const {store,reports}=createStore();
  const data=store.initialState();
  data.subscriptions=[
    {id:'weekly',amount:500,frequency:'weekly',nextDue:'2026-12-20'},
    {id:'annual',amount:2500,frequency:'yearly',nextDue:'2027-01-05'},
    {id:'once',amount:300,frequency:'once',nextDue:''},
    {id:'paused',amount:150,paused:true,nextDue:'2026-12-01'},
    {id:'late',amount:300,frequency:'monthly',nextDue:'2026-11-30'}
  ];
  const payment=(subscriptionId,date,amount,automatic=false)=>({type:'expense',subscriptionId,date,amount,automatic});
  data.transactions=[
    payment('weekly','2026-12-10',450), payment('weekly','2026-11-26',500),
    payment('once','2026-12-01',300,true),payment('annual','2026-12-01',2700),
  ];
  const today='2026-12-12';
  const status=reports.paymentStatus(data,today);
  assert.equal(status.get('weekly').paid,450);
  assert.equal(status.get('weekly').lastPaid,'2026-12-10');
  assert.equal(status.get('weekly').due,1000);
  assert.equal(status.get('late').overdue,true);
  assert.equal(status.get('late').due,600);
  assert.equal(status.get('annual').next30,2500);
  assert.equal(status.get('annual').due,0);
  assert.equal(status.get('annual').paid,2700);
  assert.equal(status.get('paused').due,0);
  assert.equal(status.get('once').review,300);
  assert.equal(status.get('once').paid,0);
  data.transactions[2].confirmed=true;
  assert.equal(reports.paymentStatus(data,today).get('once').paid,300);
  assert.equal(reports.paymentStatus(data,'2027-01-01').get('weekly').paid,0);
});

test('backup validation covers plans, debts and individual payments as well as older records without files', () => {
  const { store } = createStore();
  const context = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(scripts, 'receipts.js'), 'utf8'), context);
  const { validAttachments } = context.window.CentletReceipts;
  const state = sampleLedger(store);
  const file = { name: 'receipt.pdf', type: 'application/pdf', data: 'data:application/pdf;base64,JVBERg==' };
  assert.ok(validAttachments(state));
  for (const record of [state.transactions[0], state.subscriptions[0], state.debts[0], state.debts[0].payments[0]]) {
    record.attachments = Array(6).fill(file);
    assert.equal(validAttachments(state), false);
    record.attachments = [{ ...file, data: 'missing' }];
    assert.equal(validAttachments(state), false);
    record.attachments = [file];
    assert.ok(validAttachments(state));
  }
});

test('large subscription charts group by schedule and preserve every payment', () => {
  const { store, reports } = createStore();
  const data = store.initialState();
  const month = '2026-12';
  for (let i=1; i<=1000; i++) {
    const id = 'plan-'+i;
    data.subscriptions.push({id, name:id, frequency:i%2?'weekly':'monthly', nextDue:'2027-01-01', amount:100});
    data.transactions.push({id:'tx-'+i, type:'expense', subscriptionId:id, date:month+'-06', amount:100});
  }
  const report = reports.subscriptions(data, month);
  assert.equal(report.total, 100000);
  assert.equal(report.byFrequency, true);
  assert.equal(report.slices.length, 2);
  assert.equal(new Set(report.slices.flatMap(item => item.rows.map(row => row.id))).size, 1000);
  assert.ok(report.slices.every(item => item.amount===50000 && item.rows.length===500));
});
