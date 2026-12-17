'use strict';
// Run through stdin inside tests/load/compose.yaml only.
const assert=require('node:assert/strict');
const {randomUUID,randomBytes,createHash}=require('node:crypto');
const fs=require('node:fs/promises');
const {pool,scope,transaction,testMail,mac}=require('./server/db');
const {save}=require('./server/ledger');
const {header,line,titles,fields,example}=require('./public/js/transfer-data');
const {read}=require('./server/xlsx-reader');
const {workbook}=require('./server/workbook');
const {sampleLedger}=require('/qa/transfer-ledger.cjs');
const {PDFDocument}=require('pdf-lib');
const {setTimeout:delay}=require('node:timers/promises');
const site=process.env.SITE;
if(site!=='http://localhost:4195'||process.env.CENTLET_TEST_ONLY!=='capacity'||!testMail)throw Error('Isolated QA only');
const sha=b=>createHash('sha256').update(b).digest('hex');
const wait=async fn=>{
  for(let i=0;i<600;i++){const result=await fn();if(result)return result;await delay(400);}
  throw Error('Timed out');
};
async function account(data){
  const uid=randomUUID(),token=randomBytes(32).toString('hex');
  await transaction(async q=>{
    await q("INSERT INTO users(id,email,username,pass,ready) VALUES ($1,$2,'CSV demo','disabled',true)",[uid,uid+'@example.test']);
    await scope(q,uid);
    await q('INSERT INTO preferences(user_id,messages) VALUES($1,$2)',[uid,{zone:'UTC',lead:0,browser:false,email:false}]);
    await q('INSERT INTO sessions(token,user_id) VALUES($1,$2)',[mac(token),uid]);
    await save(q,uid,{...data,rev:0});
  });
  const api=async(route,b={},expected=200)=>{
    const native=route.startsWith('zip/'),binary=route==='copy-part';
    const headers={Origin:site,'X-Centlet':'1','X-Account':uid,Cookie:'__Secure-centlet-4195-session='+token,
      'Content-Type':binary?'application/octet-stream':'application/json'};
    if(binary)Object.assign(headers,{'X-Copy':b.id,'X-Offset':String(b.offset)});
    const res=await fetch(site+'/cloud-api/'+route,{method:native?'GET':'POST',
      headers,body:native?undefined:binary?b.bytes:JSON.stringify(b)});
    if(res.status!==expected)throw Error(route.split('/')[0]+' '+res.status+' '+(await res.text()).slice(0,100));
    if(native&&expected===200)return Buffer.from(await res.arrayBuffer());
    return res.json();
  };
  return {api,uid};
}
async function unpack(bytes,fn){
  const zip=await new Promise((ok,no)=>require('yauzl').fromBuffer(bytes,{lazyEntries:true},(e,z)=>e?no(e):ok(z)));
  return new Promise((ok,no)=>{
    zip.on('error',no).on('end',ok).on('entry',e=>{
      zip.openReadStream(e,async(err,s)=>{
        if(err)return no(err);
        try{
          const parts=[];for await(const chunk of s)parts.push(chunk);
          fn(e.fileName,Buffer.concat(parts));zip.readEntry();
        }catch(e){no(e);}
      });
    });zip.readEntry();
  });
}
// A workbook saved by a spreadsheet editor can replace inline strings with
// indexes, leave gaps in the rows and use a different Excel date system.
async function editedSheet(api){
  const kind='transactions',rev=1;
  const {xlsx}=await api('import-template',{kind});
  const parts=new Map();
  await unpack(Buffer.from(xlsx,'base64'),(key,data)=>parts.set(key,data.toString()));
  const path='xl/worksheets/sheet1.xml';
  const sheet=parts.get(path).replace(/<row r="2".*?<\/row>/s,'<row r="5">'+
    '<c r="A5"><v>44560</v></c><c r="B5" t="s"><v>0</v></c><c r="C5"><v>30</v></c>'+
    '<c r="D5" t="s"><v>1</v></c></row>');
  parts.set('xl/workbook.xml',parts.get('xl/workbook.xml').replace('<bookViews>','<workbookPr date1904="1"/><bookViews>'));
  parts.set('xl/sharedStrings.xml','<sst><si><t>expense</t></si><si><r><t>Food</t></r><r><t> &amp; coffee</t></r></si></sst>');
  async function pack(content){
    const zip=new (require('yazl').ZipFile)(),chunks=[];
    for(const [name,xml] of parts)zip.addBuffer(Buffer.from(name===path?content:xml),name);
    zip.end();
    for await(const bytes of zip.outputStream)chunks.push(bytes);
    return Buffer.concat(chunks).toString('base64');
  }
  const [row]=await read(kind,await pack(sheet));
  assert.equal(row.rowNumber,5);assert.equal(row.title,'Food & coffee');
  assert.equal(row.date,new Date((44560-24107)*86400000).toISOString().slice(0,10));
  assert.equal(row.category,'');
  const formula=await pack(sheet.replace('<v>30','<f>15+15</f><v>30'));
  const error=await api('import-preview',{kind,rev,xlsx:formula},400);
  assert.match(error.error,/Row 5.*formulas/);
  await api('import-preview',{kind,rev,xlsx:await pack(sheet.replace('<v>1</v>','<v>999</v>'))},400);
}
async function spreadsheets(api,blank,expected){
  const {api:importer}=await account(blank);
  await editedSheet(importer);
  const kind='transactions';
  for(const k of Object.keys(fields)){
    const {xlsx}=await importer('import-template',{kind:k});
    const result=await importer('import-preview',{kind:k,xlsx,rev:1});
    assert.equal(result.added,0);assert.equal(result.examples,1);
    const demo=titles(k)+line(example(k,'SAR'));
    assert.equal((await importer('import-preview',{kind:k,csv:demo,rev:1})).examples,1);
    const parts=new Map();
    await unpack(Buffer.from(xlsx,'base64'),(name,b)=>parts.set(name,b.toString()));
    assert.match(parts.get('xl/styles.xml'),/<b\/>/);
    assert.match(parts.get('xl/worksheets/sheet1.xml'),/state="frozen"/);
    assert.match(parts.get('xl/worksheets/sheet2.xml'),/Replace or delete/);
  }
  await importer('import-template',{kind:'categories'},400);
  await importer('import-preview',{kind,rev:1,xlsx:'AA=='},400);
  const run=async generate=>{
    const chunks=[];
    for await(const chunk of workbook([{kind,generate}],'SAR'))chunks.push(chunk);
    return Buffer.concat(chunks).toString('base64');
  };
  const values=['2026-12-09','expense','12.50','=Text & _x000A_','Shopping','Résumé <test>','test42','SAR'];
  const xlsx=await run(()=>[example(kind,'SAR'),values]);
  const request={kind,xlsx,rev:1};
  const preview=await importer('import-preview',request);
  assert.equal(preview.added,1);assert.equal(preview.examples,1);
  await importer('import-commit',{...request,proof:'wrong'},409);
  await importer('import-commit',{...request,proof:preview.proof});
  const [txn]=(await importer('backup')).ledger.transactions;
  assert.equal(txn.date,values[0]);assert.equal(txn.title,values[3]);assert.equal(txn.amount,1250);
  assert.equal((await importer('import-preview',{...request,rev:2})).added,0);
  for(const include of [false,true]){
    const {path}=await api('export-data',{rev:1,format:'xlsx',include,year:'2024'});
    let binary=await api(path);
    if(include){
      let count=0,book;
      await unpack(binary,(name,data)=>{
        if(name.endsWith('.xlsx'))book=data;
        if(name.startsWith('Attachments/')){
          assert.equal(sha(data),expected.get(name.slice(-40,-4)));count++;
        }
      });
      assert.equal(count,38);assert.ok(book);binary=book;
    }
    const rows=await read(kind,binary.toString('base64'));
    assert.equal(rows.length,48);
    assert.ok(rows.every(r=>r.date.startsWith('2024-')));
    const status=await api('export-status',{path});
    assert.equal(status.status,'done');assert.equal(status.files,include?38:0);
  }
  const large=await run(function*(){
    for(let n=0;n<10000;n++)yield ['2026-12-15','expense','0.01','Coffee','Shopping'];
  });
  assert.equal((await importer('import-preview',{kind,xlsx:large,rev:2})).added,10000);
  console.log('Excel templates, demo exclusion, edit, preview, commit, export with and without files and 10,000-row preview passed');
}
async function main(){
  const big=process.env.QA_TRANSFERS==='large',rows=big?1000:4;
  let fixture=await sampleLedger(PDFDocument,rows,big);
  const expected=new Map(fixture.files.map(f=>[f.key,sha(Buffer.from(f.bytes,'base64'))]));
  const {api,uid}=await account(fixture);
  const blank={ledger:{...fixture.ledger,transactions:[],subscriptions:[],debts:[],budgets:[]},files:[]};
  const {api:other}=await account(blank);
  if(!big)await spreadsheets(api,blank,expected);
  fixture=null;
  for(const [year,include] of [['',false],['',true],['2024',true]]){
    const start=Date.now(),request={year,include,rev:1};
    const {path}=await api('export-data',request);
    await other(path,{},404);
    await other('export-status',{path},404);
    const bytes=await api(path);await api(path,{},404);
    const status=await api('export-status',{path});
    assert.equal(status.status,'done');
    const names=new Set();
    let files=0;
    await unpack(bytes,(name,buffer)=>{
      assert(!names.has(name));names.add(name);
      if(name==='transactions.csv')assert.equal(buffer.toString().split('\r\n').length-2,(year?12:120)*rows);
      if(name.startsWith('Attachments/')){
        const key=name.slice(-40,-4);
        assert.equal(sha(buffer),expected.get(key));files++;
      }
    });
    assert.equal(files,include?(year?38:expected.size):0);
    assert.equal(names.has('attachments.csv'),include);
    assert.equal(status.files,files);
    console.log('Export',year||'all',rows*(year?12:120),'transactions',files,'files',bytes.length,'bytes',Date.now()-start,'ms');
  }
  const start=Date.now(),copy=await api('copy-new');
  const item=await wait(async()=>{
    const item=(await api('copy-list')).items.find(i=>i.id===copy.id);
    if(item.status==='failed')throw Error('Backup failed');
    return item.verified&&item;
  });
  const {path}=await api('copy-download',{id:item.id});
  const bytes=await api(path);
  assert.equal(Number(item.bytes),bytes.length);
  const uploaded=await other('copy-start',{size:bytes.length});
  for(let offset=0;offset<bytes.length;offset+=1048576)
    await other('copy-part',{id:uploaded.id,offset,bytes:bytes.subarray(offset,offset+1048576)});
  const taskId=randomUUID();
  const restoreStart=Date.now();
  const job=await other('copy-restore',{id:uploaded.id,rev:1,confirm:true,taskId});
  assert.equal(job.status,'queued');
  assert.equal((await api('copy-progress')).restore,null);
  const finished=await wait(async()=>{
    const {restore}=await other('copy-progress');
    assert.equal(restore.taskId,taskId);
    if(restore.status==='failed')throw Error('Restore failed '+restore.reason);
    return restore.status==='done'&&restore;
  });
  assert.equal(finished.files,expected.size);
  assert.equal((await other('copy-list')).restore.taskId,taskId);
  console.log('Worker restore including queue and polling',Date.now()-restoreStart,'ms');
  await other('copy-restore',{id:uploaded.id,rev:1,confirm:true,taskId},404);
  assert.equal((await other('backup')).ledger.transactions.length,rows*120);
  for(const [key,hash] of expected){
    assert.equal(sha(Buffer.from((await other('file',{key})).bytes,'base64')),hash);
  }
  console.log('Complete backup, download, cross-account upload, restore and verify',expected.size,'files',bytes.length,'bytes',Date.now()-start,'ms');
  const marker='/storage/uploads/centlet.storage-id';
  await fs.rename(marker,marker+'.qa');
  try{await api('copy-new',{},503);await api('export-data',{rev:1,include:true,year:''},503);await api('attachment-check',{taskId:randomUUID()},503);}
  finally{await fs.rename(marker+'.qa',marker);}
  const file=await transaction(async q=>{
    await scope(q,uid);
    const [r]=await q('SELECT locator FROM files WHERE user_id=$1 LIMIT 1',[uid]);
    return require('./server/attachments').filename(uid,r.locator);
  });
  await fs.rename(file,file+'.qa');
  const checkFiles=async skipped=>{
    const taskId=randomUUID();
    await api('attachment-check',{taskId});
    const result=await wait(async()=>{
      const {check}=await api('copy-progress');
      assert.equal(check.taskId,taskId);
      assert.notEqual(check.status,'failed');
      return check.status==='done'&&check;
    });
    assert.equal(result.files,expected.size);
    assert.equal(result.skipped,skipped);
    assert.ok(!JSON.stringify(result).includes('/storage'));
    assert.equal((await other('copy-progress')).check,null);
    assert.equal((await api('backup')).rev,1);
  };
  try{
    await checkFiles(1);
    const job=await api('copy-new');
    const result=await wait(async()=>{
      const list=await api('copy-list');
      const r=list.items.find(i=>i.id===job.id);
      return r.status!=='queued'&&r;
    });
    assert.equal(result.status,'failed');assert.equal(result.verified,false);
    assert.equal(result.failure,'ATTACHMENT');assert.ok(result.requestId);
  }finally{await fs.rename(file+'.qa',file);}
  await checkFiles(0);
  const broken=await other('copy-start',{size:128});
  await other('copy-part',{id:broken.id,offset:0,bytes:Buffer.alloc(128)});
  await other('copy-restore',{id:broken.id,rev:2,confirm:true,taskId:randomUUID()});
  await wait(async()=> (await other('copy-progress')).restore.status==='failed');
  assert.equal((await other('backup')).rev,2);
  assert.equal((await other('backup')).ledger.transactions.length,rows*120);
  console.log('Scoped file checks, recovery, and rollback on invalid restore passed');
  const {api:importer}=await account(blank);
  let rev=1;
  for(const [kind,values] of [
    ['transactions',['2026-12-10','expense','25.05','Gifts','Shopping','Two "lines",\nnew','tx123','SAR']],
    ['subscriptions',['Netflix','10.99','monthly','2027-01-01','Subscriptions','false','false','','sub123']],
    ['debts',['Watch','owe','500','2026-12-02','Shopping','100','monthly','2027-01-02','','','debt123']],
    ['payments',['debt123','2026-12-09','150.73']],
    ['warranties',['transaction','tx123','Watch','2027-12-10','Shop','0']]]){
    const csv=header(kind)+line(values);
    const preview=await importer('import-preview',{kind,csv,rev});
    assert.equal(preview.added,1);
    await importer('import-commit',{kind,csv:csv+'\n',rev,proof:preview.proof},409);
    await importer('import-commit',{kind,csv,rev,proof:preview.proof});
    await importer('import-commit',{kind,csv,rev,proof:preview.proof},409);
    rev++;
    const dup=await importer('import-preview',{kind,csv,rev});
    assert.equal(dup.skipped,1);
  }
  const kind='transactions';
  await importer('import-preview',{kind,csv:header(kind)+'2026-01-01,income,500\n2026-02-31,expense,2.02',rev},400);
  const state=await importer('backup');assert.equal(state.rev,rev);
  assert.equal(state.ledger.transactions.length,1);assert.equal(state.ledger.transactions[0].amount,2505);
  assert.equal(state.ledger.transactions[0].warranty.name,'Watch');assert.equal(state.ledger.debts[0].payments[0].amount,15073);
  assert.equal(state.ledger.debts[0].nextDue,'2027-02-02');
  assert.equal(state.ledger.subscriptions.length,1);
  const csv=header(kind)+line(['2026-02-01','expense','0.01','Small purchase','Shopping']).repeat(10000);
  const checked=await importer('import-preview',{kind,csv,rev});
  assert.equal(checked.added,10000);
  const added=await importer('import-commit',{kind,csv,rev,proof:checked.proof});
  assert.equal(added.added,10000);assert.equal(added.rev,rev+1);
  assert.equal((await importer('import-preview',{kind,csv,rev:rev+1})).skipped,10000);
  console.log('10,000 row CSV import and repeat check passed');
  console.log('Passed storage guard, unavailable file, CSV preview, all five types, no duplicates, stale revision and atomicity');
}
main().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>pool.end());
