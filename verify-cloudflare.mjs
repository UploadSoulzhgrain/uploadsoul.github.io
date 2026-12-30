import fs from 'node:fs';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
const base=process.argv[2]||'http://127.0.0.1:8796';
const preview='https://uploadsoul-main-preview.kingsleyzhang2011.workers.dev';
const live='https://www.uploadsoul.com';
assert([preview,live,'http://127.0.0.1:8796'].includes(base));
const headers=base===preview?{'x-upload-preview':process.env.PREVIEW_KEY}:{};
if(base===preview)assert.equal((await fetch(base,{redirect:'manual'})).status,404);
let count=0;
async function check(path,status=200,method='GET'){
 const r=await fetch(base+path,{method,headers,redirect:'manual',signal:AbortSignal.timeout(25000)});
 assert.equal(r.status,status,path+' status '+r.status);
 if(path.startsWith('/api/'))assert.match(r.headers.get('cache-control')||'',/no-store/);
 count++;
 return r;
}
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const home=hash(fs.readFileSync('.cf-site/index.html'));
for(const file of fs.readdirSync('.cf-site',{recursive:true}).filter(f=>f!=='_headers'&&fs.statSync('.cf-site/'+f).isFile())){
 const path=file==='index.html'?'/':'/'+file.replaceAll('\\','/');
 if(path==='/404.html')continue;
 const r=await check(path);
 assert.equal(hash(Buffer.from(await r.arrayBuffer())),hash(fs.readFileSync('.cf-site/'+file)),path);
}
const links=Array.from(fs.readFileSync('.cf-site/sitemap.xml','utf8').matchAll(/<loc>([^<]+)<\/loc>/g),match=>new URL(match[1]));
const paths=new Set(['/en','/ja','/about?from=verify','/login','/immortality','/companion','/rebirth','/virtual-lover','/pet']);
for(const link of links){
 assert(['uploadsoul.com','www.uploadsoul.com'].includes(link.hostname));
 paths.add(link.pathname+link.search);
}
for(const path of paths){
 const response=await check(path);
 assert.equal(hash(Buffer.from(await response.arrayBuffer())),home,path);
}
await check('/assets/nonexistent.js',404);
await check('/api/virtual-lover/prewarm');
await check('/api/not-a-route',404);
for(const p of ['profiles','profile-assets','memory/upload','memory/search','voice/clone','speech/transcribe','test-chat-stream','cloudinary/signature'])await check('/api/'+p,401,'POST');
for(const body of [new FormData(),JSON.stringify({})]){
 const postHeaders={...headers};
 if(typeof body==='string')postHeaders['content-type']='application/json';
 else body.set('message','');
 const r=await fetch(base+'/api/companion/chat',{headers:postHeaders,body,method:'POST',redirect:'manual',signal:AbortSignal.timeout(10000)});
 assert.equal(r.status,400);
 assert.equal((await r.json()).error,'Input empty');
 count++;
}
for (const path of ['/api/speech-token','/api/ice-servers']) {
 const r=await fetch(base+path,{headers,redirect:'manual',signal:AbortSignal.timeout(20000)});
 assert.match(r.headers.get('cache-control')||'',/no-store/);
 const data=await r.json();
 if(r.status===503) {
   assert.deepEqual(Object.keys(data),['error']);
   console.log(path,'unavailable, fallback required');
 } else {
   assert.equal(r.status,200);
   if(path.endsWith('token'))assert.ok(data.token && !data.token.startsWith('{'));
   else assert.ok(data.urls?.length && data.username && data.credential);
 }
 count++;
}
if(base===preview){
 const env=(await (await check('/api/diagnose')).json()).env;
 const production=(await (await fetch(live+'/api/diagnose')).json()).env;
 assert.deepEqual(env,production);
}
console.log(count+' checks passed');
