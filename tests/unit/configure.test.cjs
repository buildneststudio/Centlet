'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {tmpdir}=require('node:os');

const {configuredSites}=require('../../app/server/origins');
const {smtpConfigured,deliveryConfig,telegramFor}=require('../../app/server/smtp');
const local='http://localhost:4175';
const remote='https://finance.example.test';

function fixture(t){
  const dir=fs.mkdtempSync(path.join(tmpdir(),'centlet-setup-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const mail=path.join(dir,'mail.json'),tunnel=path.join(dir,'tunnel-origin');
  fs.writeFileSync(mail,JSON.stringify({mode:'test'}));
  return {dir,mail,tunnel,env:{SITE:local}};
}

test('one approved tunnel works alongside localhost and explicit overrides take precedence',t=>{
  const {dir,tunnel,env}=fixture(t);
  assert.equal(configuredSites(env,false,dir).remote,null);
  fs.writeFileSync(tunnel,remote+'\n');
  assert.throws(()=>configuredSites(env,false,dir),/SMTP/);
  const sites=configuredSites(env,true,dir);
  assert.equal(sites.remote.url.origin,remote);
  assert.equal(sites.primary.url.origin,local);
  const other='https://alternate.example.test';
  assert.equal(configuredSites({...env,CENTLET_TUNNEL_ORIGIN:other},true,dir).remote.url.origin,other);
  assert.equal(configuredSites({SITE:other},true,dir).remote,null);
  fs.writeFileSync(tunnel,'\n');
  assert.equal(configuredSites(env,true,dir).remote,null);
});

test('automatic host routing requires the local connector, HTTPS and a canonical host',t=>{
  const {dir,env,tunnel}=fixture(t);
  const direct={host:'localhost:4175'};
  const headers={host:'finance.example.test','cf-ray':'cf-test','x-forwarded-proto':'https','cf-visitor':'{"scheme":"https"}'};
  const host='::ffff:127.0.0.1';
  const sites=configuredSites(env,true,dir,true);
  assert.ok(sites.auto);
  assert.equal(sites.match(direct,host),sites.primary);
  assert.equal(sites.match(headers,host).url.origin,remote);
  assert.equal(sites.match({...headers,host:'new.example.test'},host).url.origin,'https://new.example.test');
  assert.equal(sites.match(headers,'203.0.113.5'),null);
  assert.equal(sites.match(headers,'10.0.0.99'),null);
  for(const change of [{'cf-ray':''},{'cf-visitor':'{"scheme":"http"}'},{'cf-visitor':'invalid'},
    {'x-forwarded-host':'other.test'},{'x-forwarded-proto':'http'},{'x-forwarded-proto':'https,http'}])
    assert.equal(sites.match({...headers,...change},host),null);
  for(const name of ['localhost:4175','127.0.0.1','bad.localhost','a..test','*.test','[::1]',
    'user@finance.example.test','finance.example.test?b','finance.example.test:99999','other.test/path'])
    assert.equal(sites.match({...headers,host:name},host),null);
  assert.equal(configuredSites(env,false,dir,true).match(headers,host),null);
  assert.equal(configuredSites(env,true,dir,false).match(headers,host),null);
  assert.equal(configuredSites({...env,CENTLET_TUNNEL_ORIGIN:'off'},true,dir,true).match(headers,host),null);
  fs.writeFileSync(tunnel,'https://allowed.example.test');
  assert.equal(configuredSites(env,true,dir,true).match(headers,host),null);
  assert.equal(configuredSites({SITE:remote},true,dir,true).match(direct,host),null);
});

test('empty settings preserve test mode and SMTP accepts a sender override',()=>{
  assert.deepEqual(deliveryConfig({SMTP_PORT:'465'}),{mail:null,telegram:null});
  const fields={SMTP_HOST:'smtp.example.test',SMTP_USER:'qa@example.test',SMTP_PASSWORD:'dummy$#=123'};
  const {mail}=deliveryConfig(fields);
  assert.equal(mail.from,fields.SMTP_USER);
  assert.equal(mail.password,fields.SMTP_PASSWORD);
  assert.equal(mail.port,465);
  const custom=deliveryConfig({...fields,SMTP_PORT:'587',SMTP_USER:'key',SMTP_FROM:'sender@example.test'});
  assert.equal(custom.mail.from,'sender@example.test');
  assert.equal(custom.mail.port,587);
  for(const change of [{SMTP_HOST:''},{SMTP_PORT:25},{SMTP_USER:'no-sender'},{SMTP_PASSWORD:''},{SMTP_USER:'a\nb'}]){
    assert.throws(()=>deliveryConfig({...fields,...change}),err=>err.message.includes('SMTP_HOST')&&!err.message.includes(fields.SMTP_PASSWORD));
  }
});

test('server Telegram settings are restricted to the named account',()=>{
  const fields={SMTP_HOST:'smtp.example.test',SMTP_USER:'qa@example.test',SMTP_PASSWORD:'dummy',
    TELEGRAM_ACCOUNT_EMAIL:'Owner@example.test',TELEGRAM_BOT_TOKEN:'123456:'+ 'x'.repeat(36),TELEGRAM_CHAT_ID:'12345'};
  const delivery=deliveryConfig(fields);
  assert.equal(telegramFor(delivery,'owner@example.test').chat,'12345');
  assert.equal(telegramFor(delivery,'other@example.test'),null);
  assert.equal(telegramFor({...delivery,mail:null},'owner@example.test'),null);
  for(const key of ['TELEGRAM_ACCOUNT_EMAIL','TELEGRAM_BOT_TOKEN','TELEGRAM_CHAT_ID'])
    assert.throws(()=>deliveryConfig({...fields,[key]:''}),/Telegram/);
});

test('SMTP readiness requires all credentials and a supported TLS port',()=>{
  const mail={mode:'smtp',user:'demo',password:'dummy',from:'user@example.test',host:'smtp.example.test',port:465};
  assert.equal(smtpConfigured(mail),true);
  assert.equal(smtpConfigured({...mail,port:587}),true);
  for(const change of [{mode:'test'},{port:25},{password:' '},{user:''},{from:null},{host:undefined}]){
    assert.equal(smtpConfigured({...mail,...change}),false);
  }
});
