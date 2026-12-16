'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {execFileSync}=require('node:child_process');

const root=path.resolve(__dirname,'../..');
const read=(dir,file)=>fs.readFileSync(path.join(dir,file),'utf8');
function temporary(t){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'centlet-package-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  return dir;
}
function pack(t,mode){
  const out=path.join(temporary(t),'Centlet');
  execFileSync(process.execPath,[path.join(root,'scripts/package.cjs'),mode,out]);
  assert.equal(read(out,'.env.example'),read(root,'.env.example'));
  assert.equal(read(out,'LICENSE'),read(root,'LICENSE'));
  assert.match(read(out,'README.md'),/AGPL-3\.0-only/);
  assert.doesNotMatch(read(out,'README.md'),/start-command|screenshots\/|demo\.centlet\.pro/);
  for(const file of ['storage','backups','tests','.github','.git','node_modules']){
    assert.equal(fs.existsSync(path.join(out,file)),false,file);
  }
  // Local documentation links must also work for the smaller installer.
  for(const file of ['README.md','docs/self-hosting.md','docs/using-centlet.md','docs/diagnostics.md']){
    for(const [,href] of read(out,file).matchAll(/\]\(([^)]+)\)/g)){
      if(href.startsWith('#')||/^https?:/.test(href))continue;
      assert.ok(fs.existsSync(path.join(out,path.dirname(file),href.split('#')[0])),file+' links to '+href);
    }
  }
  return out;
}

test('AGPL v3 notices agree across the app, container and Node metadata',()=>{
  const id='AGPL-3.0-only',license=read(root,'LICENSE').replaceAll('\r\n','\n');
  const notice=read(root,'app/public/assets/AGPL-3.0.txt').replaceAll('\r\n','\n');
  assert.match(license,/^\s*GNU AFFERO GENERAL PUBLIC LICENSE\s+Version 3, 19 November 2007/);
  assert.match(license,/END OF TERMS AND CONDITIONS/);
  assert.ok(notice.endsWith(license));
  assert.ok(notice.includes('SPDX-License-Identifier: '+id));
  assert.equal(JSON.parse(read(root,'app/package.json')).license,id);
  assert.equal(JSON.parse(read(root,'app/package-lock.json')).packages[''].license,id);
  assert.ok(read(root,'app/Dockerfile').includes('org.opencontainers.image.licenses="'+id+'"'));
  assert.ok(read(root,'app/public/index.html').includes('© 2026 Centlet contributors'));
});

test('two-file installation follows the registry while keeping existing volumes and keys',()=>{
  const compose=read(root,'compose.yaml');
  assert.ok(compose.includes('image: ghcr.io/buildneststudio/centlet:${CENTLET_VERSION:-latest}'));
  assert.ok(compose.includes('CENTLET_ALLOW_SIGNUPS: "${CENTLET_ALLOW_SIGNUPS-true}"'));
  assert.match(read(root,'.env.example'),/^CENTLET_ALLOW_SIGNUPS=true$/m);
  assert.doesNotMatch(compose,/^\s*(?:build|include|extends|env_file):/m);
  assert.match(compose,/^name: centlet-cloud$/m);
  assert.ok(compose.includes('dbdata:/var/lib/postgresql/data'));
  assert.ok(compose.includes('${CENTLET_KEYS:-~/.centlet/${COMPOSE_PROJECT_NAME}}/app:/keys:ro'));
  assert.ok(compose.includes('${CENTLET_STORAGE:-./storage}:/storage'));
  assert.doesNotMatch(read(root,'.env.example'),/^CENTLET_VERSION=/m);
});

test('source installer has the server, schema, web manifest and mobile icons',t=>{
  const out=pack(t,'source');
  assert.match(read(out,'README.md'),/docker compose up -d --build --wait/);
  assert.equal(read(out,'.env'),read(root,'.env.example'));
  assert.match(read(out,'compose.yaml'),/build: \.\/app/);
  assert.doesNotMatch(read(out,'compose.yaml'),/ghcr\.io|CENTLET_VERSION/);
  const manifest=JSON.parse(read(out,'app/public/manifest.webmanifest'));
  const files=['server/start.js','server/postgres.js','server/audit.sql','package-lock.json','Dockerfile','.dockerignore',
    'server/receipt-format.js','public/js/viewer.js','public/js/report-reader.js','public/js/warranty-data.js',
    'public/js/warranties.js','public/css/warranties.css',
    'public/index.html','public/js/welcome.js','public/css/welcome.css',
    ...['calendar','wallet','receipt','donut'].map(name=>'public/assets/centlet-'+name+'.webp'),
    'public/assets/AGPL-3.0.txt','public/assets/apple-touch-icon.png',...manifest.icons.map(icon=>'public'+icon.src)];
  for(const name of new Set(files)){
    assert.deepEqual(fs.readFileSync(path.join(out,'app',name)),fs.readFileSync(path.join(root,'app',name)),name);
  }
});

test('image installer pins the digest and excludes local settings and sources',t=>{
  const image='ghcr.io/example/centlet@sha256:'+'a'.repeat(64);
  const out=pack(t,image);
  assert.match(read(out,'README.md'),/docker compose up -d --wait/);
  assert.doesNotMatch(read(out,'README.md'),/centlet\.tar|--build/);
  assert.ok(read(out,'compose.yaml').includes('image: '+image));
  assert.doesNotMatch(read(out,'compose.yaml'),/^\s*build:/m);
  assert.doesNotMatch(read(out,'compose.yaml'),/CENTLET_VERSION/);
  for(const file of ['app','.env'])assert.equal(fs.existsSync(path.join(out,file)),false);
});

test('bundled installer loads its local image before starting',t=>{
  const out=pack(t,'centlet:local-0123456789ab');
  assert.match(read(out,'README.md'),/docker image load -i centlet\.tar\r?\ndocker compose up -d --wait/);
});

test('packaging rejects private settings in the shared template before copying',t=>{
  const dir=temporary(t),script=path.join(dir,'scripts/package.cjs'),out=path.join(dir,'Centlet');
  fs.mkdirSync(path.dirname(script));
  fs.copyFileSync(path.join(root,'scripts/package.cjs'),script);
  fs.copyFileSync(path.join(root,'compose.yaml'),path.join(dir,'compose.yaml'));
  for(const setting of ['SMTP_PASSWORD=sample','# TELEGRAM_BOT_TOKEN=sample',
    'CENTLET_DB_PASSWORD=sample','# CENTLET_DB_OWNER_PASSWORD=sample', "# CENTLET_DB_PASSWORD='sample'"]){
    fs.writeFileSync(path.join(dir,'.env.example'),setting);
    assert.throws(()=>execFileSync(process.execPath,[script,'source',out],{stdio:'pipe'}),/blank .env.example/);
    assert.equal(fs.existsSync(out),false);
  }
});
