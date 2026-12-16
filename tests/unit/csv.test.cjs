'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {fields,line,header,titles,example}=require('../../app/public/js/transfer-data');
const {parse}=require('../../app/server/csv');
test('readable CSV headings and one example round trip for every import type',()=>{
  for(const kind of Object.keys(fields)){
    const demo=example(kind,'SAR'),file=titles(kind)+line(demo);
    assert.match(file,/^\ufeff[A-Z]/);
    const rows=parse(kind,file);
    assert.equal(rows.length,1);assert.deepEqual(Object.values(rows[0]),demo);
  }
});
test('spreadsheet-safe quoted cells, Unicode, multiline notes and exact headers round trip',()=>{
  for(const s of ['=SUM(A1:A5)','  +123','-5','@command','\tsecret',"'=title","'leading quote",'قياس, "coffee"\r\n第二行']){
    const file=header('transactions')+line(['2026-12-12','expense','25.90',s,'Groceries',s]);
    assert.equal(parse('transactions',file)[0].notes,s);
    assert.equal(parse('transactions',file)[0].title,s);
    assert.ok(!line([s]).match(/^["\s]*[=+\-@]/));
  }
  for(const kind in fields)assert.equal(parse(kind,header(kind)+'test').length,1);
});
test('malformed, wrong type, empty and over-limit CSVs are rejected',()=>{
  const h=header('payments');
  for(const input of [h,'',h+'x"bad',h+'"bad',h+'"x"text',h+fields.payments+',extra',h+'1\n'.repeat(10001),h+'x'.repeat(10002)])
    assert.throws(()=>parse('payments',input));
  assert.throws(()=>parse('transactions',h+'1'));
  assert.throws(()=>parse('__proto__','id\nbad'));
  assert.equal(parse('payments',h+'a\n'.repeat(10000)).length,10000);
});
