// Attachment data and the account ledger commit together on the server.
window.CentletReceipts = (() => {
  const limit = 10 * 1024 * 1024;
  const types = {'image/jpeg':'JPEG','image/png':'PNG','image/webp':'WebP','image/heic':'HEIC','image/heif':'HEIF','application/pdf':'PDF'};
  // The original name is display text, never a path or a trusted extension.
  // Apply this to older backups too, including downloads from the preview.
  function downloadName(file){
    const suffix=types[file.type].toLowerCase();
    const name=file.name.split(/[\\/]/).pop().replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069<>:"|?*]/g,'').trim();
    const split=name.lastIndexOf('.');
    const ext=split>0?name.slice(split+1).toLowerCase():'';
    if(name.length<=160&&(ext===suffix||(suffix==='jpeg'&&ext==='jpg')))return name;
    const base=(split>0?name.slice(0,split):name).replace(/^[. ]+|[. ]+$/g,'');
    return (base||'attachment').slice(0,150)+'.'+suffix;
  }
  function valid(file) {
    if(!file || typeof file.name!=='string' || !file.name || !Object.hasOwn(types,file.type) || typeof file.data!=='string') return false;
    const prefix = 'data:'+file.type+';base64,';
    if(!file.data.startsWith(prefix)) return false;
    const raw = file.data.slice(prefix.length);
    return raw.length > 0 && raw.length <= 4*Math.ceil(limit/3) && raw.length%4===0 &&
      raw.length*.75 - (raw.endsWith('==')?2:raw.endsWith('=')?1:0) <= limit && /^[A-Za-z0-9+/]+={0,2}$/.test(raw);
  }
  async function blob(file) {
    if(file.blob) return file.blob;
    if(file.data) {
      if(!valid(file)) throw Error('Invalid receipt');
      const bytes = atob(file.data.split(',')[1]);
      const array = new Uint8Array(bytes.length);
      for(let i=0;i<bytes.length;i++) array[i] = bytes.charCodeAt(i);
      return new Blob([array],{type:file.type});
    }
    return window.CentletCloud.download(file.key);
  }
  // Decode one photo at a time. An unsupported format may still be stored
  // and downloaded, even if this browser can't make a small preview of it.
  const thumbnails=new WeakMap();
  let decoding=Promise.resolve();
  function miniature(source){
    if(!source.type.startsWith('image/'))return;
    if(thumbnails.has(source))return thumbnails.get(source);
    decoding=decoding.then(async()=>{
      const image=await createImageBitmap(source);
      try{
        const canvas=document.createElement('canvas');
        const scale=Math.min(1,96/Math.max(image.width,image.height));
        canvas.width=Math.max(1,Math.round(image.width*scale));
        canvas.height=Math.max(1,Math.round(image.height*scale));
        const ctx=canvas.getContext('2d');
        ctx.fillStyle='#fff';
        ctx.fillRect(0,0,canvas.width,canvas.height);
        ctx.drawImage(image,0,0,canvas.width,canvas.height);
        const data=canvas.toDataURL('image/jpeg',0.74).split(',')[1];
        if(data.length<=16384)return data;
      }finally{image.close();}
    }).catch(()=>undefined);
    thumbnails.set(source,decoding);
    return decoding;
  }
  // Never share an original across dialogs, revisions or accounts. Reuse
  // in-flight reads and evict rejected promises so Retry really retries.
  function loader(legacy=new Set()){
    const cache=new Map();
    return file=>{
      if(!file.key||file.blob||file.data)return blob(file);
      const c=window.CentletCloud,rev=c.user.rev;
      const key=rev+':'+file.key;
      if(!cache.has(key)){
        cache.set(key,blob(file).then(source=>{
          if(legacy.delete(file.key)&&source.type.startsWith('image/')){
            miniature(source).then(thumbnail=>thumbnail&&c.api('cache-preview',{key:file.key,rev,thumbnail})).catch(()=>{});
          }
          return source;
        }).catch(e=>{cache.delete(key);throw e;}));
      }
      return cache.get(key);
    };
  }
  // All attachment owners share one traversal for backups, restore and cleanup.
  const owners = state => [...state.transactions, ...state.subscriptions, ...state.debts,
    ...state.debts.flatMap(debt=>debt.payments)];
  const all = state => owners(state).flatMap(record=>record.attachments || []);
  function validAttachments(state) {
    return owners(state).every(record=>record.attachments===undefined ||
      (Array.isArray(record.attachments) && record.attachments.length<=5 && record.attachments.every(valid)));
  }
  async function commit(files,save,progress) {
    const additions = [];
    const refs = [];
    for (const item of files) {
      if(item.key && !item.data && !item.blob) {refs.push(item);continue;}
      const source = await blob(item);
      const key = window.CentletStore.id();
      additions.push({key,source,thumbnail:await miniature(source)});
      refs.push({key,name:item.name,type:item.type,size:source.size});
    }
    return window.CentletCloud.commit(additions,()=>save(refs),progress);
  }
  async function restore(next) {
    await commit(all(next),refs=>{
      let i=0;
      for (const record of owners(next)) record.attachments = (record.attachments||[]).map(()=>refs[i++]);
      window.CentletStore.replace(next);
    });
  }

  function field(icon) {
    return `<div class="file-field"><label class="file-picker">${icon('paperclip')}
      <span><strong>Add attachments</strong><small>Images or PDF · 10 MB each · Up to 5 files</small></span>${icon('plus')}
      <input id="receipt-files" type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif,application/pdf" multiple></label>
      <div class="attachment-list"></div></div>`;
  }
  function summary(record){
    if(!record.attachments?.length) return '';
    return '<div class="attachment-summary"><strong>Attachments</strong><div class="attachment-list"></div><div class="form-error" role="alert"></div></div>';
  }
  function bind(dialog,original=[],icon,esc) {
    if(!original.length && !dialog.querySelector('.attachment-list')) return [];
    dialog.releaseFiles?.();
    const files = [...original];
    const list = dialog.querySelector('.attachment-list');
    const input = dialog.querySelector('#receipt-files');
    const drop = input?.closest('.file-picker');
    const error = message => {if(list.isConnected) dialog.querySelector('.form-error').textContent=message;};
    const urls = new Set();
    const legacy=new Set();
    const load=loader(legacy);
    const keys=files.filter(f=>f.key&&f.type.startsWith('image/')).map(f=>f.key);
    const previews=keys.length?window.CentletCloud.api('file-previews',{keys}).then(({previews})=>{
      for(const key of keys)if(previews[key]===null)legacy.add(key);
      return previews;
    }).catch(()=>null):null;
    const cleanup = () => {urls.forEach(u=>URL.revokeObjectURL(u));urls.clear();};
    const release = () => {
      cleanup();
      dialog.removeEventListener('close',release);
      delete dialog.releaseFiles;
    };
    dialog.releaseFiles=release;
    dialog.addEventListener('close',release,{once:true});
    function draw() {
      cleanup();
      if(input){
        input.disabled = files.length>=5;
        drop.querySelector('strong').textContent = input.disabled?'5 files attached':'Add attachments';
        drop.classList.toggle('full',input.disabled);
      }
      list.innerHTML = files.map((f,i)=>{
        const label=esc(types[f.type]+' '+(i+1)+', '+f.name);
        const isPDF=f.type==='application/pdf';

        return `<div class="attachment">
          <button class="receipt-open" type="button" data-view="${i}" aria-label="Open ${label}">
            <span class="thumb">${isPDF?icon('pdf','pdf-thumb'):`${icon('file')}<small>${types[f.type]}</small>`}</span>
            <span class="entry-copy"><span class="entry-title">${esc(f.name)}</span>
              <span class="entry-meta">${types[f.type]} · Preview</span></span>${icon('zoom')}
          </button>
          <div class="file-actions">
            <button class="icon-button${isPDF?' pdf-button':''}" type="button" data-get="${i}" aria-label="Download ${label}" title="${isPDF?'Download PDF':'Download'}">${icon(isPDF?'pdf':'download')}</button>
            ${input?`<button class="icon-button" type="button" data-remove-file="${i}" aria-label="Remove ${label}">${icon('close')}</button>`:''}
          </div>
        </div>`;
      }).join('');
      list.querySelectorAll('.thumb').forEach(async (node,i)=>{
        if(!files[i].type.startsWith('image/')) return;
        try {
          const file=files[i];
          const data=file.key?(await previews)?.[file.key]:await miniature(await blob(file));
          if(!data||!node.isConnected)return;
          const source=new Blob([Uint8Array.from(atob(data),c=>c.charCodeAt(0))],{type:'image/jpeg'});
          const img = new Image();
          img.alt = '';
          img.onload = () => node.replaceChildren(img);
          img.src = URL.createObjectURL(source);
          urls.add(img.src);
        } catch(e) {
          if(!node.isConnected)return;
          if(e.status===404)node.querySelector('small').textContent='Unavailable';
          else error('Could not load the preview. Check your connection.');
        }
      });
    }
    function add(batch) {
      if(dialog.hasAttribute('data-saving'))return;
      if (files.length + batch.length > 5) return error('Attach up to five files per entry.');
      const accepted = [];
      for(const f of batch) {
        const type = f.type || ({heic:'image/heic',heif:'image/heif'})[f.name.split('.').pop().toLowerCase()];
        if(!Object.hasOwn(types,type) || !f.size || f.size>limit) return error('Choose an image or PDF up to 10 MB each. Empty files cannot be saved.');
        accepted.push({name:f.name,type,blob:f.slice(0,f.size,type)});
      }
      files.push(...accepted);
      error('');
      draw();
    }
    if(input){
      input.onchange = () => {add([...input.files]);input.value='';};
      drop.ondragover = e => {e.preventDefault();drop.classList.add('dragging');};
      drop.ondragleave = () => drop.classList.remove('dragging');
      drop.ondrop = e => {e.preventDefault();drop.classList.remove('dragging');add([...e.dataTransfer.files]);};
    }
    list.onclick = async e => {
      const b=e.target.closest('button');
      if(!b) return;
      if('removeFile' in b.dataset) {
        const index=Number(b.dataset.removeFile);
        const keyboard=b.matches(':focus-visible');
        files.splice(index,1);
        error('');
        draw();
        if(keyboard) (list.querySelectorAll('[data-view]')[Math.min(index,files.length-1)] || input).focus();
        return;
      }
      error('');
      const file=files[Number(b.dataset.view ?? b.dataset.get)];
      try {
        if('view' in b.dataset)return preview(files,Number(b.dataset.view),load);
        const url=URL.createObjectURL(await load(file));
        const a=document.createElement('a');
        a.href=url;
        a.download=downloadName(file);
        a.click();
        setTimeout(()=>URL.revokeObjectURL(url),60000);
      } catch(e) {error(e.status===404?'File unavailable. Check attachments in Backup & restore.':'Could not open this file. Check your connection.');}
    };
    draw();
    return files;
  }
  function preview(files,index,load=loader()){
    const names=files.map(downloadName);
    return window.CentletViewer({index,names,load:async ({index:i})=>({name:names[i],source:await load(files[i])})});
  }
  return {field,summary,bind,commit,restore,validAttachments,preview};
})();
