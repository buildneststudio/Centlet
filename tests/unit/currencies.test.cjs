'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {codes,options,money,conversion}=require('../../app/public/js/currencies');

test('all 165 ISO codes with minor units have a searchable label and round-trip',()=>{
  assert.equal(codes.length,165);
  assert.equal(options.length,codes.length);
  assert.ok(!codes.includes('XXX'));
  for(const [code,label] of options){
    assert.ok(label.startsWith(code+' · '));
    const unit=money(code);
    for(const value of [1,1257,100000000000])assert.equal(unit.parse(unit.input(value)),value);
  }
  assert.equal(money('JPY').format(9876),'9,876');
  assert.equal(money('KWD').format(9876),'9.876');
  assert.equal(money('CLF').format(9876),'0.9876');
  assert.equal(money('USD').parse('2.340'),234);
  assert.ok(Number.isNaN(money('USD').parse('2.345')));
  assert.ok(Number.isNaN(money('JPY').parse('2.3')));
});
test('keep nominal amounts and convert at exact decimal rates with one rounding',()=>{
  assert.ok(conversion('USD','SAR','1').unchanged);
  assert.equal(conversion('USD','KWD','1').convert(1234),12340);
  assert.equal(conversion('USD','JPY','1').convert(1250),13);
  assert.equal(conversion('USD','SAR','3.75').convert(10000),37500);
  assert.equal(conversion('USD','SAR','1.005').convert(100),101);
  assert.equal(conversion('JPY','KWD','0.001875').convert(100),188);
  assert.equal(conversion('USD','SAR','0.999999999995').convert(100000000000),100000000000);
  for(const invalid of ['','0','0.0','-3','3e2',1,null,'1.1234567890123'])assert.throws(()=>conversion('SAR','USD',invalid));
  assert.throws(()=>conversion('USD','JPY','1').convert(49),/zero/);
  assert.throws(()=>conversion('USD','KWD','1').convert(100000000000),/limit/);
});
test('installments retain a settled balance even when individual payments round up',()=>{
  const change=conversion('USD','SAR','3.75');
  const debt={original:50000,installment:50,schedule:{paid:1000},payments:Array.from({length:1000},()=>({amount:50}))};
  change.record('debts',debt);
  assert.equal(debt.original,187500);
  assert.equal(debt.installment,188);
  assert.equal(debt.schedule.paid,3750);
  assert.equal(debt.payments.reduce((s,p)=>s+p.amount,0),debt.original);
  assert.throws(()=>conversion('USD','JPY','1').record('debts',{original:100,installment:0,payments:[{amount:99}]}),/settle/);
});
