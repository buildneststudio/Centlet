'use strict';
const {fields,heading}=require('../public/js/transfer-data');
const MAX_ROWS=10000,MAX_BYTES=5*1024*1024;
// Bound each field and the number of columns as well as the request size.
// Only fixed, known field names become object keys.
function parse(kind,source){
  if(!Object.hasOwn(fields,kind)||typeof source!=='string'||!source.isWellFormed()||source.includes('\ufffd'))
    throw Error('Choose a UTF-8 CSV from the selected template.');
  if(Buffer.byteLength(source)>MAX_BYTES)throw Error('Split this CSV into files of 5 MB or less.');
  const columns=fields[kind].split(','),records=[];
  let quoted=false,closed=false,header=false,row=[],value='';
  function field(){
    if(row.length>=columns.length)throw Error('Too many columns. Use the selected template.');
    row.push(value.replace(/^'(?='|[\t\n\r]|\s*[=+@\-＝＋－＠])/u,''));
    value='';closed=false;
  }
  function finish(){
    field();
    if(row.some(s=>s.trim())){
      if(!header){
        if(row.length!==columns.length||columns.some((key,i)=>row[i].trim()!==key&&row[i].trim()!==heading(key)))
          throw Error('Columns do not match. Download the '+kind+' template and keep the first row.');
        header=true;
      }else{
        if(records.length>=MAX_ROWS)throw Error('Split the CSV into batches of up to 10,000 rows.');
        records.push(Object.fromEntries(columns.map((k,i)=>[k,row[i]??''])));
      }
    }
    row=[];
  }
  for(let i=source.charCodeAt(0)===0xfeff?1:0;i<source.length;i++){
    const c=source[i];
    if(quoted){
      if(c!=='"')value+=c;
      else if(source[i+1]==='"'){value+='"';i++;}
      else{quoted=false;closed=true;}
    }else if(c===',')field();
    else if(c==='\r'||c==='\n'){
      if(c==='\r'&&source[i+1]==='\n')i++;
      finish();
    }else if(closed||c==='"'&&value)throw Error('Check quotation marks in CSV row '+(records.length+2)+'.');
    else if(c==='"')quoted=true;
    else value+=c;
    if(value.length>10001)throw Error('A CSV field is too long.');
  }
  if(quoted)throw Error('Close the last quoted field.');
  finish();
  if(!records.length)throw Error('Add at least one row below the template headings.');
  return records;
}
module.exports={parse,MAX_BYTES,MAX_ROWS};
