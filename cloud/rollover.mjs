import {mkdir,readFile,readdir,writeFile} from 'node:fs/promises'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'

// Preserve exactly the public, fingerprinted assets of the last verified build.
// Keep the index, environment files, source maps and any other local content out.
const bundle=/^(?:index|device\.worker)-[\w-]{8,32}\.(?:js|css)$/
const location=site=>resolve('dist/verified-'+(site?'site':'preview')+'.json')
export async function saveVerified(root,file){
  const index=await readFile(resolve(root,'index.html'),'utf8')
  const files=await readdir(resolve(root,'assets'),{withFileTypes:true})
  const items=[]
  for(const entry of files){
    if(!entry.isFile()||!bundle.test(entry.name)||!index.includes('/assets/'+entry.name))continue
    const data=await readFile(resolve(root,'assets',entry.name),'utf8')
    if(!data.trim()||data.trim().startsWith('<'))throw Error('Bad application bundle')
    items.push([entry.name,data])
  }
  if(!items.some(([name])=>name.endsWith('.js')))throw Error('No verified entry module')
  const body=items.map(([,data])=>data).join('\n')
  for(const entry of files)if(entry.isFile()&&entry.name.startsWith('device.worker-')&&bundle.test(entry.name)&&body.includes(entry.name))
    items.push([entry.name,await readFile(resolve(root,'assets',entry.name),'utf8')])
  await writeFile(file,JSON.stringify(items))
  return items.length
}
export async function retainVerified(root,site,file=location(site)){
  let items
  try{items=JSON.parse(await readFile(file,'utf8'))}catch(e){if(e.code==='ENOENT')return 0;throw e}
  if(!Array.isArray(items)||items.length>10)throw Error('Invalid bundle manifest')
  await mkdir(resolve(root,'assets'),{recursive:true})
  let count=0
  for(const [name,data] of items){
    if(typeof name!=='string'||!bundle.test(name)||typeof data!=='string'||data.length>3000000)
      throw Error('Invalid asset')
    try{await writeFile(resolve(root,'assets',name),data,{flag:'wx'});count++}
    catch(e){if(e.code!=='EEXIST')throw e}
  }
  return count
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const site=process.argv.includes('--site')
  const root=resolve(site?'dist/memory-site/studio':'dist/memory-preview')
  console.log('Pinned public scripts and styles:',await saveVerified(root,location(site)))
}
