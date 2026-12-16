'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const matches=require('../../app/server/receipt-format');
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');

test('the receipt format must match the declared type',()=>{
  assert.ok(matches(png,'image/png'));
  for(const type of ['image/jpeg','image/heic','image/webp','application/pdf','text/html']){
    assert.equal(matches(png,type),false);
  }
  assert.equal(matches(png.subarray(0,42),'image/png'),false);
  assert.equal(matches(Buffer.from('%PDF-1.7\n'),'application/pdf'),false);
});

test('short or incomplete image headers are rejected without parser errors',()=>{
  for(const type of ['image/jpeg','image/heic','image/heif','image/webp','image/png','application/pdf']){
    for(let n=0;n<24;n++)assert.equal(matches(Buffer.alloc(n),type),false);
  }
});
