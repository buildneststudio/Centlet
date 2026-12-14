'use strict';
const {isIP,isIPv4}=require('node:net');
const {fail}=require('./db');

function canonical(address){
  if(typeof address!=='string'||address.includes('%')||!isIP(address))return null;
  if(isIPv4(address))return address;
  const ip=new URL('http://['+address+']/').hostname.slice(1,-1);
  const mapped=/^::ffff:([a-f0-9]+):([a-f0-9]+)$/.exec(ip);
  if(!mapped)return ip;
  const bytes=mapped.slice(1).flatMap(value=>[parseInt(value,16)>>8,parseInt(value,16)&255]);
  return bytes.join('.');
}
// The configured proxy must supply one client IP. Ignore forwarded IPs on direct connections.
function sourceFor(trusted, header='x-real-ip'){
  const peer=trusted&&canonical(trusted);
  if(trusted&&!peer)throw Error('CENTLET_TRUSTED_PROXY must be one IP address.');
  return req=>{
    const remote=canonical(req.socket.remoteAddress);
    if(!remote)fail('Invalid source.',403);
    if(!peer)return remote;
    const client=canonical(req.headers[header]);
    if(remote!==peer||!client)fail('Invalid proxy configuration.',403);
    return client;
  };
}
module.exports={sourceFor};
