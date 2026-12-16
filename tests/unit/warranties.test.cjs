'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const model=require('../../app/public/js/warranty-data');
const purchase=(expiry='2027-01-14',options={})=>({
  type:'expense',amount:1250,date:'2025-01-14',
  warranty:{expiry,name:'Coffee machine',seller:'Store',lead:30,months:0,...options}
});
test('preset warranties clamp month ends and validate the matching expiry',()=>{
  assert.equal(model.expiry('2024-02-29',12),'2025-02-28');
  assert.equal(model.expiry('2026-11-30',3),'2027-02-28');
  assert.equal(model.expiry('2026-12-31',60),'2031-12-31');
  assert.equal(model.valid(purchase(undefined,{months:24})),true);
  assert.equal(model.valid(purchase(undefined,{months:12})),false);
  assert.equal(model.notifyOn(purchase().warranty),'2026-12-15');
  assert.equal(model.notifyOn({expiry:'2026-12-20',lead:0}),'');
});
test('coverage includes the last day and the full 30-day window, with independent claims',()=>{
  const claim={status:'Filed',filed:'2026-11-27',reference:'RE-7',note:'Check the switch.'};
  const expired=purchase('2026-12-14',{claim});
  const future={...purchase('2027-12-16'),date:'2026-12-16'};
  const data=model.report([purchase(),purchase('2026-12-15'),expired,purchase('2027-01-15'),future,{amount:45}],'2026-12-15');
  assert.equal(data.total,5);
  assert.equal(data.covered,3);
  assert.equal(data.value,3750);
  assert.deepEqual(data.slices.map(g=>[g.id,g.amount]),[['active',1],['soon',2],['expired',1],['future',1]]);
  assert.equal(data.preview[0],expired);
  assert.equal(model.openClaim({claim:{...claim,status:'Repaired'}}),false);
  assert.equal(model.report([],'2026-12-15').slices.length,0);
});
test('only direct expenses can carry well-formed coverage and a simple claim',()=>{
  const base=purchase();
  assert.ok(model.valid({type:'income'}));
  for(const overrides of [{type:'income'},{subscriptionId:'s1'},{warranty:null},{warranty:[]}]){
    assert.ok(!model.valid({...base,...overrides}));
  }
  for(const overrides of [{lead:1},{lead:'30'},{months:-1},{expiry:'2026-02-30'},
    {expiry:'2025-01-21'},{extra:true},{name:'\u202eTest'},{seller:'\ud800'},{seller:'a'.repeat(121)}]){
    assert.ok(!model.valid(purchase(undefined,overrides)));
  }
  const claim={filed:'2026-02-01',reference:'A & B',status:'Filed',note:'Repair\npending'};
  assert.ok(model.valid(purchase(undefined,{claim})));
  for(const bad of [{filed:'2025-01-01'},{status:'Invalid'},{note:4},{reference:'line\nbreak'},{attachment:'fake'}]){
    assert.ok(!model.valid(purchase(undefined,{claim:{...claim,...bad}})));
  }
});
test('one escaped warranty digest includes payment reminders but no private claim or receipt content',()=>{
  const item=purchase(undefined,{name:'Desk <silver> & chair',seller:'Private seller',claim:{note:'Sensitive'}});
  const {subject,text,html,summary}=model.digest([item.warranty,purchase().warranty],'1 payment due.');
  assert.equal(subject,'Centlet reminders');
  assert.match(html,/Desk &lt;silver&gt; &amp; chair/);
  assert.match(text,/Coffee machine · 14 Jan 2027/);
  for(const content of [text,html,summary]){
    assert.match(content,/1 payment due/);
    assert.doesNotMatch(content,/Private seller|Sensitive/);
  }
  assert.doesNotMatch(summary,/Desk|Coffee/);
});
