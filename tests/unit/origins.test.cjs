'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {origins}=require('../../app/server/origins');
const local='http://localhost:4175';
const domain='https://finance.example.test';
const direct={host:'localhost:4175'};
const tunnel={host:'finance.example.test','x-forwarded-proto':'https'};

test('a default install is localhost-only, even with proxy headers',()=>{
  const sites=origins(local,'',false);
  assert.equal(sites.match(direct),sites.primary);
  assert.equal(sites.match(tunnel),null);
  assert.equal(sites.match({...tunnel,...direct}),null);
  assert.equal(sites.match({...direct,'cf-ray':'test'}),null);
  assert.equal(sites.match({...direct,'x-forwarded-host':tunnel.host}),null);
});
test('tunnel requests use a separate exact HTTPS origin and host-only cookie scope',()=>{
  const sites=origins(local,domain,true);
  const a=sites.match(direct),b=sites.match(tunnel);
  assert.equal(a.url.origin,local);
  assert.equal(b.url.origin,domain);
  assert.equal(a.nameOf('session'),'__Secure-centlet-4175-session');
  assert.equal(a.cookiePath,'/cloud-api/');
  assert.equal(b.nameOf('session'),'__Host-centlet-443-session');
  assert.equal(b.cookiePath,'/');
  for(const proto of [undefined,'http','https,http','https, https']){
    assert.equal(sites.match({...tunnel,'x-forwarded-proto':proto}),null);
  }
  for(const host of ['other.example.test','finance.example.test.invalid','finance.example.test:80']){
    assert.equal(sites.match({...tunnel,host,'x-forwarded-host':tunnel.host}),null);
  }
});
test('public access requires SMTP and one configured HTTPS domain',()=>{
  assert.throws(()=>origins(local,domain,false),/SMTP/);
  assert.throws(()=>origins(domain,'',false),/SMTP/);
  for(const value of ['http://finance.example.test','https://localhost',domain+'/app',domain+'?query',
    'https://user:pass@finance.example.test','https://*.example.test']){
    assert.throws(()=>origins(local,value,true));
  }
  assert.throws(()=>origins(domain,domain,true));
});
test('existing public-only deployments stay public-only',()=>{
  const sites=origins(domain,'',true);
  assert.equal(sites.match(direct),null);
  assert.equal(sites.match({host:tunnel.host}),sites.primary);
});
