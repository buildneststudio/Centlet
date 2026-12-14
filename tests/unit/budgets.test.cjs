'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const {conversion}=require('../../app/public/js/currencies');

function setup(){
  let id=0;
  const ctx=vm.createContext({window:{CentletCloud:{user:{ledger:null}}},crypto:{randomUUID:()=>String(++id)}});
  for(const file of ['store','reports','budgets']){
    vm.runInContext(fs.readFileSync(path.join(__dirname,'../../app/public/js',file+'.js'),'utf8'),ctx);
  }
  const {CentletStore:store,CentletBudgets:model}=ctx.window;
  return {s:store.initialState(),store,reports:ctx.window.CentletReports,...model};
}
test('category icons and colors stay consistent in spending and budgets after editing or reordering',()=>{
  const {s,store,reports,period}=setup();
  const plane={id:'flights',name:'Plane',color:'#94a9c6',icon:'more'};
  s.categories.push(plane);
  s.transactions=[{date:'2026-12-01',type:'expense',categoryId:plane.id,amount:45600}];
  const first=reports.expenses(s,'2026-12').slices[0];
  assert.equal(first.icon,'plane');
  assert.equal(first.color,store.categoryIcons.find(c=>c.icon==='plane').color);
  assert.equal(plane.icon,'more');
  plane.icon='fuel';
  s.categories.reverse();
  const fuel=store.categoryIcons.find(c=>c.icon==='fuel');
  const timeline=reports.timeline(s,'2026-12-01','2026-12-31');
  const budget=period(s,'2026-12-01','2026-12-31','2026-12-13');
  for(const row of [timeline.categories[0],budget.rows[0]]){
    assert.equal(row.icon,'fuel');
    assert.equal(row.color,fuel.color);
    assert.equal(row.amount,45600);
  }
});
test('setting, editing and clearing a budget does not reorder equal-spend categories',()=>{
  const {s,setLimit,period}=setup();
  const order=()=>period(s,'2026-12-01','2026-12-31','2026-12-13').rows.map(row=>row.id);
  const initial=order();
  for(const amount of [10000,25000,0]){
    setLimit(s,initial.at(-1),'2026-12','monthly',amount);
    assert.deepEqual(order(),initial);
  }
});
test('an empty or older account has no implicit budget',()=>{
  const {s,limits,period}=setup();
  assert.equal(s.budgetEnabled,false);
  delete s.budgets;
  assert.equal(limits(s,'2026-01').size,0);
  assert.equal(period(s,'2026-01-01','2026-01-31','2026-01-12').amounts.size,0);
});
test('one month overrides, skips, and future changes preserve the previous plan',()=>{
  const {s,setLimit,limits}=setup();
  const get=m=>limits(s,m).get('')||0;
  setLimit(s,'','2026-11','monthly',500000);
  setLimit(s,'','2026-12','once',700000);
  setLimit(s,'','2027-02','once',0);
  setLimit(s,'','2027-03','monthly',900000);
  assert.equal(get('2026-10'),0);
  assert.equal(get('2026-11'),500000);
  assert.equal(get('2026-12'),700000);
  assert.equal(get('2027-01'),500000);
  assert.equal(get('2027-02'),0);
  assert.equal(get('2027-03'),900000);
  setLimit(s,'','2027-01','monthly',0);
  assert.equal(get('2027-01'),0);
  assert.equal(get('2026-12'),700000);
  assert.equal(get('2027-03'),900000);
});
test('independent categories count paid debts and subscriptions once, excluding money received',()=>{
  const {s,period,setLimit}=setup();
  setLimit(s,'food','2026-12','monthly',60000);
  s.transactions=[
    {date:'2026-12-01',amount:68050,type:'expense',categoryId:'food'},
    {date:'2026-12-02',amount:10000,type:'expense',categoryId:'subscriptions',subscriptionId:'plan'},
    {date:'2026-12-02',amount:300000,type:'income'},
    {date:'2027-01-02',amount:15000,type:'expense',categoryId:'subscriptions'}
  ];
  s.subscriptions=[{id:'plan',amount:10000,nextDue:'2026-12-19'}];
  s.debts=[{original:140000,direction:'owe',payments:[{amount:7000,date:'2026-12-03'}]}];
  s.debts.push({original:30000,direction:'owed',payments:[{amount:1000,date:'2026-12-03'}]});
  setLimit(s,'debt-payments','2026-12','once',10000);
  const view=()=>period(s,'2026-12-01','2026-12-31','2026-12-13');
  assert.equal(view().amounts.has(''),false);
  setLimit(s,'','2026-12','once',50000);
  const data=view();
  assert.equal(data.spent,85050);
  assert.equal(data.rows[2].id,'debt-payments');
  assert.equal(data.rows[2].amount,7000);
  assert.equal(data.rows[2].limit,10000);
  assert.equal(data.amounts.get(''),50000);
  assert.equal(data.rows[0].limit,60000);
  assert.equal(data.rows[0].amount,68050);
  assert.equal(data.rows[1].limit,0);
  assert.equal(data.bins[0].spending,68050);
  assert.equal(data.bins[1].spending,78050);
  assert.equal(data.bins[2].spending,85050);
  assert.equal(data.through,12);
  s.transactions[0].amount=450;
  assert.equal(view().spent,17450);
  s.transactions.shift();
  assert.equal(view().spent,17000);
});
test('multi-month reports use the same effective amounts as Home, including mixed overrides',()=>{
  const {s,period,setLimit,limits}=setup();
  const months=Array.from({length:57},(_,i)=>new Date(Date.UTC(2023,9+i,1)).toISOString().slice(0,7));
  for(const id of ['','health']){
    months.forEach((m,i)=>{
      if(i%6===0)setLimit(s,id,m,'monthly',500+i);
      if(i%5===0)setLimit(s,id,m,'once',700+i);
      if(i%7===0)setLimit(s,id,m,'once',0);
    });
  }
  s.budgets.reverse();
  for(const span of [1,3,6,12,36,41]){
    for(let i=0;i+span<=months.length;i++){
      const range=months.slice(i,i+span);
      const p=period(s,range[0]+'-02',range.at(-1)+'-20','2026-12-13');
      const total=range.reduce((v,m)=>v+(limits(s,m).get('')||0),0);
      assert.equal(p.amounts.get(''),total);
      assert.equal(p.amounts.get('health'),total);
      assert.equal(span===1?p.bins[0].limit:p.bins.reduce((v,b)=>v+b.limit,0),total);
    }
  }
});
test('currency conversion includes monthly and one-off budgets, retaining skipped months',()=>{
  const {s,limits,setLimit}=setup();
  setLimit(s,'','2026-01','monthly',10000);
  setLimit(s,'','2026-02','once',0);
  setLimit(s,'food','2026-01','once',600);
  const change=conversion('USD','SAR','3.75');
  for(const r of s.budgets)change.record('budgets',r);
  assert.equal(limits(s,'2026-01').get(''),37500);
  assert.equal(limits(s,'2026-02').get(''),0);
  assert.equal(limits(s,'2026-01').get('food'),2250);
});
