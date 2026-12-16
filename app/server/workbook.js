'use strict';
// Streaming, macro-free OOXML. Inline text keeps the string table from growing
// with the ledger. Only trusted numeric fields and ISO dates become numbers.
const {Readable}=require('node:stream');
const yazl=require('yazl');
const {money}=require('../public/js/currencies');
const {fields,sheets,labels,guides,example,heading}=require('../public/js/transfer-data');
const main='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const rel='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const xml='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const mime='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const columns={id:42,record_id:42,subscription_id:42,debt_id:42,file_id:42,purchase_id:42,occurrence:26,
  name:32,title:32,item:32,original_name:42,notes:48,claim_notes:48,category:25,seller:28,path:75,
  amount:20,installment:20,original:23,reminder_days:21,claim_reference:27,record_lending:22};
const dates=new Set(['date','expiry','next_due','start_date','claim_date']);
const amounts=new Set(['amount','installment','original']);
const choices={type:'expense,income',direction:'owe,owed',paused:'false,true',automatic:'false,true',
  historical:'false,true',record_lending:'false,true',reminder_days:'0,7,30',purchase_type:'transaction,debt',
  claim_status:'Filed,In progress,Repaired,Replaced,Refunded,Declined',frequency:'weekly,monthly,quarterly,yearly'};
function escape(value){
  return String(value).replace(/_x[0-9a-f]{4}_/gi,t=>'_x005F_'+t.slice(1))
    .replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('\r','&#13;');
}
function styles(places){
  const format='#,##0'+(places?'.'+'0'.repeat(places):'');
  const fills=['E3E9F1','F4F8FD','FFF3D8'].map(c=>`<fill><patternFill patternType="solid"><fgColor rgb="FF${c}"/><bgColor indexed="64"/></patternFill></fill>`);
  const font=(rgb,bold=false)=>`<font>${bold?'<b/>':''}<sz val="11"/><color rgb="FF${rgb}"/><name val="Calibri"/></font>`;
  const xf=(fmt,fill,face)=>`<xf numFmtId="${fmt}" fontId="${face}" fillId="${fill}" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center" wrapText="${fmt===49?1:0}"/></xf>`;
  const cells=[xf(0,0,0),xf(0,2,1)];
  for(const fill of [0,3,4])for(const fmt of [49,164,165,1])cells.push(xf(fmt,fill,fill===4?2:0));
  return `<styleSheet xmlns="${main}">
    <numFmts count="2"><numFmt numFmtId="164" formatCode="${format}"/><numFmt numFmtId="165" formatCode="yyyy-mm-dd"/></numFmts>
    <fonts count="3">${font('1F3046')}${font('152D4C',true)}${font('78520C')}</fonts>
    <fills count="5"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>${fills.join('')}</fills>
    <borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
    <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
    <cellXfs count="${cells.length}">${cells.join('')}</cellXfs>
    <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
  </styleSheet>`;
}
const letter=i=>String.fromCharCode(65+i);
const style=key=>amounts.has(key)?1:dates.has(key)?2:key==='reminder_days'?3:0;
function cell(pos,key,raw,base){
  const value=String(raw??''),type=style(key);
  if(!value)return `<c r="${pos}" s="${base+type}"/>`;
  if(type===2&&/^\d{4}-\d\d-\d\d$/.test(value)&&value>='1900-03-01')
    return `<c r="${pos}" s="${base+type}"><v>${Date.parse(value)/86400000+25569}</v></c>`;
  if((type===1||type===3)&&/^\d+(\.\d+)?$/.test(value))
    return `<c r="${pos}" s="${base+type}"><v>${value}</v></c>`;
  return `<c r="${pos}" s="${base}" t="inlineStr"><is><t xml:space="preserve">${escape(value)}</t></is></c>`;
}
async function* sheetXML({kind,generate,template}){
  const guide=kind==='guide',keys=guide?['step','instructions']:sheets[kind].split(',');
  const width=(k,i)=>guide?(i?82:26):(columns[k]||18);
  const cols=keys.map((k,i)=>`<col min="${i+1}" max="${i+1}" width="${width(k,i)}" customWidth="1" style="${2+style(k)}"/>`).join('');
  const names=guide?['Centlet','How to use this template']:keys.map(heading);
  let chunk=`${xml}<worksheet xmlns="${main}"><sheetPr><tabColor rgb="FF2165ED"/></sheetPr>
    <sheetViews><sheetView workbookViewId="0" showGridLines="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>
    <sheetFormatPr defaultRowHeight="22"/><cols>${cols}</cols><sheetData>
    <row r="1" ht="30" customHeight="1">${names.map((v,i)=>cell(letter(i)+'1','',v,1)).join('')}</row>`;
  let n=1;
  for await(const values of generate()){
    if(++n>1048576)throw Object.assign(Error('Sheet too large. Export a single year or use CSV.'),{status:400});
    const base=template?10:n%2?6:2;
    const height=guide?56:template?34:Math.min(126,22*Math.max(1,...values.map((v,i)=>String(v??'').split('\n').reduce((s,t)=>s+Math.max(1,Math.ceil(t.length/(width(keys[i],i)-3))),0))));
    chunk+=`<row r="${n}" ht="${height}" customHeight="1">${keys.map((k,i)=>cell(letter(i)+n,k,values[i],base)).join('')}</row>`;
    if(chunk.length>=65536){yield Buffer.from(chunk);chunk='';}
  }
  chunk+='</sheetData>';
  if(!guide)chunk+=`<autoFilter ref="A1:${letter(keys.length-1)}${n}"/>`;
  if(template){
    const rules=[];
    keys.forEach((k,i)=>{
      if(!choices[k])return;
      const list=choices[k]+(k==='frequency'&&kind==='subscriptions'?',once,lifetime':'');
      rules.push(`<dataValidation type="list" allowBlank="1" showErrorMessage="1" sqref="${letter(i)}2:${letter(i)}10002"><formula1>"${list}"</formula1></dataValidation>`);
    });
    if(rules.length)chunk+=`<dataValidations count="${rules.length}">${rules.join('')}</dataValidations>`;
  }
  yield Buffer.from(chunk+'</worksheet>');
}
function workbook(sources,currency){
  const zip=new yazl.ZipFile();
  const output=zip.outputStream;
  let active;
  const abort=e=>output.destroy(e);
  zip.on('error',abort);
  output.on('close',()=>active?.destroy());
  const add=(name,content)=>zip.addBuffer(Buffer.from(xml+content),name);
  const parts=['workbook','styles',...sources.map((_,i)=>'worksheets/sheet'+(i+1))];
  const first=Math.max(0,sources.findIndex(s=>s.kind==='transactions'));
  const relationship=(kind,target,index)=>`<Relationship Id="rId${index+1}" Type="${rel}/${kind}" Target="${target}.xml"/>`;
  const links=rows=>`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rows}</Relationships>`;
  add('[Content_Types].xml',`<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
    <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
    <Default Extension="xml" ContentType="application/xml"/>
    ${parts.map((name,i)=>`<Override PartName="/xl/${name}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.${i===0?'sheet.main':i===1?'styles':'worksheet'}+xml"/>`).join('')}</Types>`);
  add('_rels/.rels',links(relationship('officeDocument','xl/workbook',0)));
  add('xl/workbook.xml',`<workbook xmlns="${main}" xmlns:r="${rel}"><bookViews><workbookView activeTab="${first}"/></bookViews><sheets>${sources.map(({kind},i)=>
    `<sheet name="${labels[kind]||'Instructions'}" sheetId="${i+1}" r:id="rId${i+1}"/>`).join('')}</sheets></workbook>`);
  add('xl/_rels/workbook.xml.rels',links(sources.map((_,i)=>relationship('worksheet',parts[i+2],i)).join('')+relationship('styles','styles',sources.length)));
  add('xl/styles.xml',styles(money(currency).places));
  sources.forEach((source,i)=>zip.addReadStreamLazy('xl/'+parts[i+2]+'.xml',{},cb=>{
    if(output.destroyed)return;
    active=Readable.from(sheetXML(source),{objectMode:false});
    active.on('error',abort);cb(null,active);
  }));
  zip.end();
  return output;
}
async function template(kind,currency){
  if(!Object.hasOwn(fields,kind))throw Error('Unknown template');
  const out=workbook([{kind,template:true,generate:()=>[example(kind,currency)]},
    {kind:'guide',generate:()=>[
      ['1. Start here','Keep the first row on the '+labels[kind]+' sheet. Replace or delete the gold example in row 2. Centlet skips the unchanged example.'],
      ['2. Fill in your rows',guides[kind]],
      ['3. Dates and amounts','Enter dates as YYYY-MM-DD. Use '+currency+' amounts without currency symbols. Keep IDs as text and leave new IDs blank.'],
      ['4. Preview and import','Save as .xlsx with values only. Choose the file in Settings → Import & export and review the preview before importing. Limit each batch to 10,000 rows and 5 MiB.']
    ]}],currency);
  const chunks=[];
  for await(const chunk of out)chunks.push(chunk);
  return Buffer.concat(chunks);
}
module.exports={workbook,template,mime};
