'use strict';
const {crc32}=require('node:zlib');
const yauzl=require('yauzl');
const {SaxesParser}=require('saxes');
const {fields,labels,line}=require('../public/js/transfer-data');
const {MAX_BYTES,MAX_ROWS,parse}=require('./csv');

const invalid=()=>{throw Error('Invalid workbook');};
const problem=message=>{throw Object.assign(Error(message),{dataError:true});};
const string=value=>value.replace(/_x([a-f0-9]{4})_/gi,(_,n)=>String.fromCharCode(parseInt(n,16)));
const dates=new Set(['date','start_date','next_due','expiry','claim_date']);

// Read only the local XML parts required for the selected sheet. Never extract
// paths, follow remote relationships or evaluate a saved formula result.
async function parts(buffer){
  const zip=await new Promise((resolve,reject)=>yauzl.fromBuffer(buffer,
    {lazyEntries:true,autoClose:false,strictFileNames:true},(e,z)=>e?reject(e):resolve(z)));
  const entries=new Map();
  if(zip.entryCount>128)invalid();
  await new Promise((resolve,reject)=>{
    zip.on('error',reject).once('end',resolve).on('entry',entry=>{
      const name=entry.fileName;
      if(entries.has(name)||entry.isEncrypted()||/vbaProject|externalLinks\/|embeddings\//i.test(name))
        return reject(Error('Unsupported workbook'));
      entries.set(name,entry);zip.readEntry();
    });
    zip.readEntry();
  });
  return async (name,limit,optional=false)=>{
    const entry=entries.get(name);
    if(!entry&&optional)return;
    if(!entry)invalid();
    if(entry.uncompressedSize>limit)problem('Workbook is too large. Copy fewer rows into a new template.');
    const file=await new Promise((resolve,reject)=>zip.openReadStream(entry,(e,f)=>e?reject(e):resolve(f)));
    const chunks=[];
    let size=0;
    for await(const chunk of file){
      if((size+=chunk.length)>limit)invalid();
      chunks.push(chunk);
    }
    const bytes=Buffer.concat(chunks);
    if(size!==entry.uncompressedSize||crc32(bytes)!==entry.crc32)invalid();
    return new TextDecoder('utf-8',{fatal:true}).decode(bytes);
  };
}
function scan(xml,open,close=()=>{},text=()=>{}){
  let depth=0;
  const sax=new SaxesParser();
  sax.on('doctype',invalid);
  sax.on('opentag',node=>{
    if(++depth>32)invalid();
    open(node.name.split(':').pop(),node.attributes);
  });
  sax.on('closetag',node=>{depth--;close(node.name.split(':').pop());});
  sax.on('text',text);sax.on('cdata',text);
  sax.write(xml).close();
}
function strings(xml){
  const shared=[];
  if(!xml)return shared;
  let value='',collect=false;
  scan(xml,name=>{
    if(name==='si')value='';
    if(name==='t')collect=true;
  },name=>{
    if(name==='t')collect=false;
    if(name==='si'){
      if(shared.length>150000)invalid();
      shared.push(string(value));
    }
  },s=>{if(collect&&(value+=s).length>10000)invalid();});
  return shared;
}
function readCells(xml,kind,shared,epoch){
  const keys=fields[kind].split(','),lines=[],numbers=[];
  let row,index,number=0,collect=false,type,value,size=0;
  function decoded(){
    if(!value)return '';
    if(type==='s')return shared[Number(value)]??invalid();
    if(type==='inlineStr'||type==='str')return string(value);
    if(type==='b')return value==='1'?'true':value==='0'?'false':invalid();
    if(type==='d')return value.split('T')[0];
    if(type!=='n')problem('Row '+number+' · Replace spreadsheet errors with values.');
    if(dates.has(keys[index])&&/^\d+(\.0+)?$/.test(value))
      return new Date((Number(value)-epoch)*86400000).toISOString().slice(0,10);
    return value;
  }
  scan(xml,(name,attrs)=>{
    if(name==='row'){
      const next=Number(attrs.r??number+1);
      if(row||!Number.isInteger(next)||next<=number||next>1048576)invalid();
      number=next;row=Array(keys.length).fill('');index=-1;
    }
    if(!row)return;
    if(name==='c'){
      const pos=attrs.r?.match(/^([A-Z]{1,3})\d+$/);
      if(attrs.r&&!pos)invalid();
      const col=pos?[...pos[1]].reduce((n,c)=>n*26+c.charCodeAt(0)-64,0)-1:index+1;
      if(col<=index)invalid();
      index=col;type=attrs.t||'n';value='';
    }
    if(name==='f')problem('Row '+number+' · Paste values instead of formulas.');
    if(name==='v'||name==='t')collect=true;
  },name=>{
    if(!row)return;
    if(name==='v'||name==='t')collect=false;
    if(name==='c'){
      if(index>=keys.length&&value)problem('Row '+number+' · Remove extra columns.');
      if(index<keys.length)row[index]=decoded();
    }
    if(name==='row'){
      if(row.some(s=>s.trim())){
        const data=line(row);
        if((size+=Buffer.byteLength(data))>MAX_BYTES||lines.length>MAX_ROWS)
          problem('Split the sheet into batches of up to 10,000 rows and 5 MB of data.');
        lines.push(data);numbers.push(number);
      }
      row=null;
    }
  },s=>{if(collect&&(value+=s).length>10000)invalid();});
  return {data:lines.join(''),numbers};
}
async function read(kind,encoded){
  let sheet;
  try{
    if(!Object.hasOwn(fields,kind)||typeof encoded!=='string'||encoded.length>4*Math.ceil(MAX_BYTES/3))invalid();
    const bytes=Buffer.from(encoded,'base64');
    if(bytes.length>MAX_BYTES||bytes.toString('base64')!==encoded)invalid();
    const get=await parts(bytes);
    let id,path,epoch=25569;
    scan(await get('xl/workbook.xml',524288),(name,attrs)=>{
      if(name==='workbookPr'&&['1','true'].includes(attrs.date1904))epoch=24107;
      if(name==='sheet'&&attrs.name===labels[kind]){
        if(id)invalid();
        id=attrs['r:id']||Object.entries(attrs).find(([k])=>k.endsWith(':id'))?.[1];
      }
    });
    if(!id)problem('Choose a workbook with a '+labels[kind]+' sheet. Keep the original tab name.');
    scan(await get('xl/_rels/workbook.xml.rels',524288),(name,attrs)=>{
      if(name!=='Relationship'||attrs.Id!==id)return;
      if(path||attrs.TargetMode==='External'||!/^\/?(?:xl\/)?worksheets\/[a-zA-Z0-9_-]+\.xml$/.test(attrs.Target))invalid();
      path='xl/'+attrs.Target.replace(/^\/?(xl\/)?/,'');
    });
    if(!path)invalid();
    const shared=strings(await get('xl/sharedStrings.xml',12*1024*1024,true));
    sheet=readCells(await get(path,24*1024*1024),kind,shared,epoch);
  }catch(e){
    throw Error(e.dataError?e.message:'Choose a valid .xlsx template without macros or password protection.');
  }
  const rows=parse(kind,sheet.data);
  rows.forEach((r,i)=>Object.defineProperty(r,'rowNumber',{value:sheet.numbers[i+1]}));
  return rows;
}
module.exports={read};
