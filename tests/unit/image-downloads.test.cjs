'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {totalDownloads,badge}=require('../../scripts/image-downloads.cjs');

test('the image badge uses the GitHub package total, including thousands separators',()=>{
  const page='<span>Last 30 days</span><h3 title="41">41</h3><span class="d-block">Total downloads</span>\n<h3 title="1,234">1.2k</h3>';
  assert.equal(totalDownloads(page),1234);
  assert.equal(totalDownloads(page.replace('1,234','197')),197);
  assert.match(badge(1234),/image downloads: 1,234/);
});

test('an unavailable package or unexpected format cannot replace the badge',()=>{
  for(const input of ['', 'inaccessible','<span>Last 30 days</span><h3 title="55">','<span>Total downloads</span><h3 title="0">','<span>Total downloads</span><h3 title="1,2">']){
    assert.throws(()=>totalDownloads(input));
  }
});
