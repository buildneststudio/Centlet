const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function setup() {
  let n=0;
  const context=vm.createContext({
    window:{CentletCloud:{user:{ledger:null}}},
    crypto:{randomUUID:()=>String(++n)}
  });
  for(const file of ['store.js','history.js']){
    vm.runInContext(fs.readFileSync(path.join(__dirname,'..','..','app','public','js',file),'utf8'),context);
  }
  return {ledger:context.window.CentletStore.initialState(), history:context.window.CentletHistory};
}

test('month activity is based on payment dates, excluding future schedules and gap years',()=>{
  const {ledger,history}=setup();
  assert.equal(history.activity(ledger).size,0);
  ledger.transactions.push(
    {date:'2010-05-01',type:'expense'},
    {date:'2010-05-02',type:'expense'},
    {date:'2010-05-03',type:'expense',subscriptionId:'p'},
    {date:'2010-05-06',type:'income'}
  );
  ledger.debts.push({nextDue:'2027-09-02',payments:[{date:'2010-05-10'},{date:'2019-01-01'}]});
  ledger.subscriptions.push({id:'p',nextDue:'2028-03-01'});
  const years=history.activity(ledger);
  assert.deepEqual([...years.keys()],['2010','2019']);
  assert.deepEqual([...years.get('2010')[4]],['expense','subscription','income','debt']);
  assert.equal(years.get('2010')[3].size,0);
  assert.deepEqual([...years.get('2019')[0]],['debt']);
});

test('a debt marks its start and actual payment months without inventing dates for older loans',()=>{
  const {ledger,history}=setup();
  ledger.debts=[
    {startDate:'2025-12-05',nextDue:'2026-04-05',payments:[{date:'2026-02-05'}]},
    {nextDue:'2024-05-01',payments:[]}
  ];
  const years=history.activity(ledger);
  assert.deepEqual([...years.keys()],['2025','2026']);
  assert.deepEqual([...years.get('2025')[11]],['debt']);
  assert.deepEqual([...years.get('2026')[1]],['debt']);
  assert.equal(years.get('2026')[3].size,0);
});

test('month filters combine dots, leave empty months in place, and reset to all',()=>{
  const {ledger,history}=setup();
  ledger.transactions=[
    {date:'2026-11-01',type:'expense'},
    {date:'2026-11-04',type:'income'},
    {date:'2026-12-01',type:'expense',categoryId:'subscriptions'},
    {date:'2026-12-02',type:'expense',subscriptionId:'p'}
  ];
  ledger.debts=[{payments:[{date:'2026-11-04'}]}];
  const months=history.activity(ledger).get('2026');
  let selected=new Set();
  const click=type=>{selected=history.toggleType(selected,type);};
  const dots=i=>[...history.visibleTypes(months[i],selected)];
  assert.deepEqual(dots(10),['expense','debt','income']);
  assert.deepEqual(dots(11),['subscription']);
  click('expense');
  assert.deepEqual(dots(10),['expense']);
  assert.deepEqual(dots(11),[]);
  click('subscription');
  assert.deepEqual(dots(10),['expense']);
  assert.deepEqual(dots(11),['subscription']);
  click('income');
  click('subscription');
  assert.deepEqual(dots(10),['expense','income']);
  assert.deepEqual(dots(11),[]);
  click('expense');
  assert.deepEqual(dots(10),['income']);
  click('income');
  assert.deepEqual(dots(10),['expense','debt','income']);
  click('debt');
  assert.deepEqual(dots(10),['debt']);
  click('all');
  assert.deepEqual(dots(10),['expense','debt','income']);
  assert.deepEqual(dots(11),['subscription']);
  assert.deepEqual(dots(0),[]);
  assert.equal(months.length,12);
});

test('a new account starts with categories but no private records',()=>{
  const {ledger}=setup();
  assert.ok(ledger.categories.length);
  for(const key of ['transactions','subscriptions','debts'])assert.equal(ledger[key].length,0);
});
