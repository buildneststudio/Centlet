'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {isIP}=require('node:net');

// The supplied Compose file publishes the port exclusively on IPv4 loopback.
// Docker forwards the host service through the bridge gateway. Do not take the
// peer from a browser header or accept arbitrary private addresses.
function hostPeers(){
  const peers=new Set(['127.0.0.1','::1']);
  try{
    const rows=fs.readFileSync('/proc/net/route','utf8').split('\n');
    for(const row of rows){
      const [,dest,gateway,flags]=row.trim().split(/\s+/);
      if(dest==='00000000'&&/^[a-f0-9]{8}$/i.test(gateway)&&(parseInt(flags,16)&3)===3)
        peers.add(Buffer.from(gateway,'hex').reverse().join('.'));
    }
  }catch{/* No Docker route. Accept a local service only. */}
  return peers;
}

function cloudflareHost(headers){
  const host=headers.host||'';
  if(headers['x-forwarded-proto']!=='https'||!headers['cf-ray']||
     headers['x-forwarded-host']&&headers['x-forwarded-host']!==host)return null;
  if(headers['cf-visitor']){
    try{if(JSON.parse(headers['cf-visitor']).scheme!=='https')return null;}
    catch{return null;}
  }
  const [name,port,...extra]=host.split(':');
  if(extra.length||port!==undefined&&!/^[1-9]\d{0,4}$/.test(port)||Number(port)>65535||
     name.length>253||!name.includes('.')||isIP(name)||name.endsWith('.localhost')||
     !/[a-z]/.test(name.split('.').at(-1))||
     name.split('.').some(label=>!/^([a-z0-9]|[a-z0-9][a-z0-9-]{0,61}[a-z0-9])$/.test(label)))return null;
  try{
    const url=new URL('https://'+host);
    return url.host===host?url.origin:null;
  }catch{return null;}
}

function savedTunnel(directory){
  const file=path.join(directory,'tunnel-origin');
  const info=fs.lstatSync(file,{throwIfNoEntry:false});
  if(!info)return '';
  if(!info.isFile()||info.size>1024)throw Error('Invalid tunnel configuration.');
  return fs.readFileSync(file,'utf8').trim();
}

function configuredSites(env,smtpReady,directory='/keys',mailFromEnv=false){
  const site=env.SITE;
  const local=new URL(site).hostname==='localhost';
  const setting=env.CENTLET_TUNNEL_ORIGIN || (local?savedTunnel(directory):'');
  // Keep explicit restrictions and existing private-file installs unchanged.
  const automatic=local && (setting==='auto'||(!setting&&mailFromEnv));
  const tunnel=setting==='auto'||setting==='off'?'':setting;
  return origins(site,tunnel,smtpReady,automatic);
}

function origins(site, tunnel, smtpReady, automatic=false) {
  function parse(value) {
    const url=new URL(value);
    if(url.href!==url.origin+'/' || !['http:', 'https:'].includes(url.protocol) ||
       url.hostname.includes('*') || url.username || url.password)
      throw Error('Use an exact origin without a path, wildcard or credentials.');
    const local=url.hostname==='localhost';
    if(!local && (url.protocol!=='https:' || !smtpReady))
      throw Error('Public access requires HTTPS and configured SMTP.');
    const prefix=(local?'__Secure-':'__Host-')+'centlet-'+(url.port||'443')+'-';
    return {url,local,nameOf:type=>prefix+type,cookiePath:local?'/cloud-api/':'/'};
  }
  const primary=parse(site);
  const remote=tunnel?parse(tunnel):null;
  if(remote && (!primary.local || remote.local))
    throw Error('CENTLET_TUNNEL_ORIGIN needs a public HTTPS domain and a localhost primary site.');
  const auto=automatic&&primary.local&&!remote&&smtpReady;
  const peers=hostPeers();
  function fromHost(address){
    return peers.has(address?.replace(/^::ffff:/,''));
  }
  function match(headers,address) {
    if(remote && headers.host===remote.url.host)
      return headers['x-forwarded-proto']==='https'?remote:null;
    if(headers.host!==primary.url.host){
      if(!auto||!fromHost(address))return null;
      // No discovery requests, persistent registrations or redirects. Only the
      // current request's canonical Host can match its browser Origin.
      const origin=cloudflareHost(headers);
      return origin?{...parse(origin),automatic:true}:null;
    }
    // A tunnel accidentally configured to rewrite Host to localhost must not serve the local site.
    if(primary.local && (headers['cf-ray'] || headers['cf-visitor'] || headers['cf-connecting-ip'] ||
       headers['x-forwarded-proto'] || headers['x-forwarded-host'] || headers.forwarded))return null;
    return primary;
  }
  return {primary,remote,auto,match,fromHost};
}
module.exports={origins,savedTunnel,configuredSites,cloudflareHost};
