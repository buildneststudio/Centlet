'use strict';
(()=>{
  const c=window.CentletCloud,{api,esc}=c;
  const {fields,guides,labels,example,titles,line}=window.CentletTransfer;
  const excel='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  let dialog,icon;
  c.transferSettings=(open,glyph)=>{
    dialog=open;icon=glyph;
    return `<p class="section-description">Add records from a spreadsheet or download a readable copy of your data.</p>
      <div class="settings-actions transfer-actions">
        <button type="button" class="btn" data-transfer="import">${icon('upload')}Import data</button>
        <button type="button" class="btn btn-primary" data-transfer="export">${icon('download')}Export data</button>
      </div>`;
  };
  document.addEventListener('click',event=>{
    const target=event.target.closest('#settings-transfers [data-transfer]');
    if(!target)return;
    if(target.dataset.transfer==='import')importDialog();
    else exportDialog();
  });
  function download(url,name){
    const a=document.createElement('a');
    a.href=url;a.download=name;
    document.body.append(a);a.click();a.remove();
  }
  function status(el,text,error=false){
    const out=el.querySelector('[data-transfer-status]');
    out.classList.toggle('form-error',error);out.textContent=text;
  }
  const feedback='<div class="settings-row-note" data-transfer-status role="status" aria-live="polite"></div>';
  const actions=label=>`<div class="form-actions">
    <button class="btn" type="button" data-close>Cancel</button>
    <button class="btn btn-primary" type="submit">${label}</button></div>`;
  function importDialog(){
    const currency=window.CentletStore.get().currency;
    dialog('Import data',`<form class="form-stack transfer-form">
      <label class="field"><span class="field-label">Records</span>
      <select id="transfer-kind">${Object.keys(fields).map(k=>'<option value="'+k+'">'+labels[k]+'</option>').join('')}</select></label>
      <div class="transfer-guide">
        <div class="transfer-templates">
          <button type="button" class="text-link" data-template>${icon('download')}Download Excel template</button>
          <button type="button" class="text-link" data-csv aria-label="Download CSV template">CSV</button>
        </div>
        <p class="settings-row-note"><strong>Replace or delete the example in row 2.</strong> We skip it if you leave it unchanged.</p>
        <p class="settings-row-note" data-guide></p>
        <p class="settings-row-note">Use YYYY-MM-DD dates and ${esc(currency)} amounts. Leave new IDs blank. Existing IDs are skipped.</p>
      </div>
      <div class="transfer-picker">
        <button type="button" class="btn" data-choose>${icon('upload')}Choose file</button>
        <span class="settings-row-note" data-filename>Excel (.xlsx) or CSV · Up to 10,000 rows and 5 MB</span>
        <input type="file" accept=".xlsx,${excel},.csv,text/csv" hidden>
      </div>
      <div data-sample hidden></div>${feedback}${actions('Preview')}
    </form>`,el=>{
      const find=s=>el.querySelector(s),kind=find('#transfer-kind'),file=find('[type=file]'),sample=find('[data-sample]'),
        submit=find('[type=submit]'),label=find('[data-filename]'),empty=label.textContent;
      let review;
      function reset(){
        review=null;sample.hidden=true;sample.replaceChildren();status(el,'');
        label.textContent=file.files[0]?.name||empty;
        submit.disabled=!file.files[0];submit.textContent='Preview';
        find('[data-guide]').textContent=guides[kind.value];
      }
      kind.onchange=()=>{file.value='';reset();};
      function template(data,type,name){
        const url=URL.createObjectURL(new Blob([data],{type}));
        download(url,'Centlet-'+name);
        setTimeout(()=>URL.revokeObjectURL(url),30000);
      }
      find('[data-csv]').onclick=()=>template(titles(kind.value)+line(example(kind.value,currency)),
        'text/csv;charset=utf-8',kind.value+'-template.csv');
      find('[data-template]').onclick=async e=>{
        const selected=kind.value;
        try{
          const {xlsx}=await c.withSaveButton(e.currentTarget,()=>api('import-template',{kind:selected}),{pending:'Preparing…',success:''});
          if(el.open&&!c.locked)template(Uint8Array.from(atob(xlsx),s=>s.charCodeAt(0)),excel,selected+'-template.xlsx');
        }catch(error){status(el,error.message,true);}
      };
      find('[data-choose]').onclick=()=>file.click();
      file.onchange=reset;reset();
      find('form').onsubmit=async event=>{
        event.preventDefault();
        const selected=file.files[0];
        if(!selected||submit.disabled)return;
        if(!/\.(xlsx|csv)$/i.test(selected.name))return status(el,'Choose an .xlsx or .csv file.',true);
        if(selected.size>5*1024*1024)return status(el,'Choose a file of 5 MB or less.',true);
        status(el,'');
        try{
          if(review){
            await c.withSaveButton(submit,()=>c.backupAction(()=>api('import-commit',review)),{pending:'Importing…',success:'Imported'});
            c.reload(true);return;
          }
          const {request,result}=await c.withSaveButton(submit,()=>c.backupAction(async rev=>{
            const request={kind:kind.value,rev,...(/\.xlsx$/i.test(selected.name)?
              {xlsx:await c.toData(selected)}:{csv:await selected.text()})};
            return {request,result:await api('import-preview',request)};
          }),{pending:'Checking file…',success:''});
          review={...request,proof:result.proof};
          const {added,skipped,automatic,reminders,examples}=result;
          sample.innerHTML=`<div class="settings-row-title">${added.toLocaleString()} new · ${skipped.toLocaleString()} skipped</div>
            ${examples?'<p class="settings-row-note">Unchanged example skipped.</p>':''}
            ${result.sample.map(([name,value])=>'<div class="transfer-entry"><span>'+esc(name)+'</span><strong>'+esc(value)+'</strong></div>').join('')}
            ${automatic?'<p class="settings-row-note">'+automatic+' plans will record due payments automatically.</p>':''}
            ${reminders?'<p class="settings-row-note">'+reminders+' warranties have reminders enabled.</p>':''}`;
          sample.hidden=false;
          submit.textContent=added?'Import '+added.toLocaleString():'No new rows';submit.disabled=!added;
          status(el,added?'Review the first few entries. Only new records will be added.':examples===skipped?
            'Add your data to the template and choose the saved file.':'These records are already in your account.');
          submit.scrollIntoView({block:'nearest'});
        }catch(e){status(el,e.message||'Check the file and try again.',true);}
      };
    });
  }
  function exportDialog(){
    const ledger=window.CentletStore.get(),years=new Set();
    function year(value){if(value)years.add(value.slice(0,4));}
    for(const r of ledger.transactions)year(r.date);
    for(const s of ledger.subscriptions)year(s.nextDue);
    for(const d of ledger.debts){year(d.startDate);year(d.nextDue);for(const p of d.payments)year(p.date);}
    for(const b of ledger.budgets||[])year(b.month);
    dialog('Export data',`<form class="form-stack transfer-form">
      <label class="field"><span class="field-label">Format</span><select id="transfer-format">
      <option value="xlsx">Excel workbook (.xlsx)</option><option value="csv">CSV files (.zip)</option></select></label>
      <label class="field"><span class="field-label">Period</span><select id="transfer-year">
      <option value="">All years</option>${[...years].sort().reverse().map(y=>'<option>'+esc(y)+'</option>').join('')}</select></label>
      <p class="settings-row-note" data-scope></p>
      <div class="settings-row"><div><div class="settings-row-title">Include attachments</div>
        <div class="settings-row-note">Original images and PDFs, organized by year and month</div></div>
        ${c.switchButton('Include attachments',false,'data-files')}</div>
      <div class="transfer-guide"><strong>Private download</strong>
        <p class="settings-row-note">Anyone with this file can read it. For a full restore, use Backup &amp; restore.</p></div>
      ${feedback}${actions('Download Excel')}
    </form>`,el=>{
      const toggle=el.querySelector('[data-files]'),period=el.querySelector('#transfer-year'),submit=el.querySelector('[type=submit]');
      const included=()=>toggle.getAttribute('aria-checked')==='true';
      const format=el.querySelector('#transfer-format');
      const zipped=()=>included()||format.value==='csv';
      function scope(){
        submit.textContent=zipped()?'Download ZIP':'Download Excel';
        el.querySelector('[data-scope]').textContent=period.value?
          'Includes activity, budget rules and purchases from this year, plus plans and debts started, due or paid that year.':
          (format.value==='xlsx'?'One sheet':'One CSV')+' for each section, including payments, warranties, categories and budgets.';
      }
      toggle.onclick=()=>{toggle.setAttribute('aria-checked',String(!included()));scope();};
      format.onchange=period.onchange=scope;scope();
      let timer,previous;
      el.addEventListener('centlet-dismiss',()=>clearTimeout(timer),{once:true});
      el.querySelector('form').onsubmit=async event=>{
        event.preventDefault();if(submit.disabled)return;
        clearTimeout(timer);status(el,'Preparing your download…');
        try{
          const {path}=await c.withSaveButton(submit,()=>c.backupAction(rev=>api('export-data',{rev,include:included(),year:period.value,format:format.value})),
            {pending:'Preparing…',success:''});
          previous=path;
          download('/cloud-api/'+path,'Centlet-export.'+(zipped()?'zip':'xlsx'));
          submit.disabled=true;
          async function poll(){
            if(!el.open||path!==previous)return;
            try{
              const result=await api('export-status',{path});
              if(result.status==='failed')throw Error(result.error);
              if(result.status==='done'){
                status(el,'Export sent to your browser · '+result.rows.toLocaleString()+' rows · '+result.files.toLocaleString()+' files');
                submit.disabled=false;return;
              }
              status(el,result.rows?'Exporting · '+result.rows.toLocaleString()+' rows'+(result.total?' · '+result.files+' of '+result.total+' files':''):'Preparing your download…');
              timer=setTimeout(poll,1100);
            }catch(e){submit.disabled=false;status(el,e.message,true);}
          }
          timer=setTimeout(poll,600);
        }catch(e){status(el,e.message,true);}
      };
    });
  }
})();
