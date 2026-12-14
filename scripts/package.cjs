'use strict';
// Build a clean installer from an image or the local application sources.
const fs=require('node:fs');
const path=require('node:path');
const [image,out]=process.argv.slice(2);
const root=path.join(__dirname,'..');
const fromSource=image==='source';
if(!out||!image||!fromSource&&! /^(?:ghcr\.io\/[a-z0-9._-]+\/[a-z0-9._-]+@sha256:[0-9a-f]{64}|centlet:local-[0-9a-f]{12})$/.test(image)){
  throw Error('Specify source, a Centlet image digest or a local image tag and a new output directory.');
}
const source=fs.readFileSync(path.join(root,'compose.yaml'),'utf8');
const registry='    image: ghcr.io/buildneststudio/centlet:${CENTLET_VERSION:-latest}';
if(source.split(registry).length!==2||/^\s*build:/m.test(source))throw Error('Unexpected Compose template');
const compose=source.replace(registry,fromSource?'    build: ./app':'    image: '+image);
// Never package the operator's .env. Refuse customized templates containing credentials.
const template=fs.readFileSync(path.join(root,'.env.example'),'utf8');
for(const line of template.split(/\r?\n/)){
  const setting=line.replace(/^\s*#\s*(?=(?:SMTP_|TELEGRAM_)\w+\s*=)/,'');
  if(setting.trim()&&!setting.trim().startsWith('#')&&!/^(SMTP_PORT=465|(?:SMTP_(?:HOST|USER|PASSWORD|FROM)|TELEGRAM_(?:ACCOUNT_EMAIL|BOT_TOKEN|CHAT_ID))=(?:'')?)$/.test(setting))
    throw Error('Restore the blank .env.example template before packaging.');
}
fs.mkdirSync(out);
fs.mkdirSync(path.join(out,'scripts'));
fs.mkdirSync(path.join(out,'docs'));
fs.writeFileSync(path.join(out,'compose.yaml'),compose);
if(fromSource){
  fs.writeFileSync(path.join(out,'.env'),template,{mode:0o600});
  // Visit only shipped folders. Never walk node_modules, uploads or local backups.
  const folders={
    '':/^(?:Dockerfile|\.dockerignore|package(?:-lock)?\.json)$/,
    server:/^(?:[\w-]+\.js|audit\.sql)$/,
    public:/^(?:[\w-]+\.(?:html|js)|manifest\.webmanifest)$/,
    'public/js':/^[\w-]+\.js$/,
    'public/css':/^[\w-]+\.css$/,
    'public/assets':/^(?:centlet-[\w-]+\.(?:svg|png|webp)|apple-touch-icon\.png|favicon\.svg|currency-flags\.webp|flag-icons\.LICENSE\.txt|Inter-OFL\.txt|AGPL-3\.0\.txt)$/
  };
  for(const [folder,allowed] of Object.entries(folders)){
    const src=path.join(root,'app',folder),dest=path.join(out,'app',folder);
    if(!fs.lstatSync(src).isDirectory())throw Error('Unexpected application directory.');
    fs.mkdirSync(dest,{recursive:true});
    for(const file of fs.readdirSync(src,{withFileTypes:true})){
      if(!allowed.test(file.name))continue;
      if(!file.isFile())throw Error('Unexpected application file.');
      fs.copyFileSync(path.join(src,file.name),path.join(dest,file.name));
    }
  }
}
for(const name of ['LICENSE','.env.example','scripts/Start Centlet.bat','scripts/Stop Centlet.bat','scripts/Centlet Test Inbox.bat',
  'scripts/Backup Centlet.bat','scripts/backup.sh','scripts/Configure Centlet.bat',
  'docs/self-hosting.md','docs/diagnostics.md','docs/using-centlet.md']){
  fs.copyFileSync(path.join(root,name),path.join(out,name));
}
const guide=fs.readFileSync(path.join(root,'README.md'),'utf8');
const intro=guide.split('## Project layout')[0];
if(intro===guide)throw Error('Missing installer boundary in README');
fs.writeFileSync(path.join(out,'README.md'),intro.replace(/<!-- local-image -->/g,
  image.startsWith('centlet:')?'This package includes the Linux x86-64 image. On Windows the launcher loads it for you. In a terminal, run `docker image load -i centlet.tar` once before starting.':''));
const manual=path.join(out,'docs/self-hosting.md');
fs.writeFileSync(manual,fs.readFileSync(manual,'utf8').replace(' · [Run isolated tests](testing.md)',''));
