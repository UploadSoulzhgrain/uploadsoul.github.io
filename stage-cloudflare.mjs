import { cp, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { createHash } from 'node:crypto';

const source=resolve(process.argv[2] || 'dist');
const out=resolve('.cf-site');
await mkdir(out,{recursive:true});
const files=(await readdir(source,{recursive:true,withFileTypes:true})).filter(f=>f.isFile()&&!f.name.endsWith('.map')&&f.name!=='_redirects');
const expected=new Set();
for(const f of files){
  const path=join(f.parentPath,f.name).slice(source.length+1).replaceAll('\\','/');
  if(!/^(index\.html|404\.html|humans\.txt|robots\.txt|sitemap\.xml|sitemap\.xsl|assets\/[\w./-]+)$/.test(path))throw Error('Unexpected file '+path);
  expected.add(path);
  await cp(join(source,path),join(out,path));
}
const html=await readFile(join(out,'index.html'),'utf8');
for(const m of html.matchAll(/(?:href|src)="\/(assets\/[^"]+)"/g))if(!expected.has(m[1]))throw Error('Missing asset '+m[1]);
if(!html.includes('UploadSoul'))throw Error('Wrong project');
for(const f of await readdir(out,{recursive:true,withFileTypes:true})){
 if(!f.isFile())continue;
 const path=join(f.parentPath,f.name).slice(out.length+1).replaceAll('\\','/');
 if(!expected.has(path)&&path!=='_headers')throw Error('Unexpected stale asset '+path);
}
await writeFile(join(out,'_headers'),'/sitemap.xml\n  Content-Type: application/xml; charset=utf-8\n/sitemap.xsl\n  Content-Type: text/xsl; charset=utf-8\n');
console.log('Staged',expected.size,'files. Index SHA256',createHash('sha256').update(html).digest('hex'));
