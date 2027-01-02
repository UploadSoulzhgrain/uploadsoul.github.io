import {build,loadEnv} from 'vite'
import {retainVerified} from './rollover.mjs'
import react from '@vitejs/plugin-react'
import {resolve} from 'node:path'
import {copyFile,mkdir,readFile,writeFile} from 'node:fs/promises'

const env=loadEnv('production',process.cwd(),'VITE_SUPABASE_')
if(!env.VITE_SUPABASE_URL?.startsWith('https://') || !env.VITE_SUPABASE_ANON_KEY?.startsWith('sb_publishable_')){
  throw Error('Configure the Supabase URL and a publishable browser key')
}
const site=process.argv.includes('--site')
const outDir=resolve(site?'dist/memory-site/studio':'dist/memory-preview')
const apiOrigin=site?JSON.stringify('https://uploadsoul-memory.kingsleyzhang2011.workers.dev'):'window.location.origin'
await build({
  base:site?'/studio/':'/',
  configFile:false,root:resolve('cloud/preview'),envDir:process.cwd(),
  envPrefix:'VITE_SUPABASE_',publicDir:false,plugins:[react(),{
    name:'studio-local-fonts',enforce:'pre',
    transform(code,id){
      if(id.endsWith('/src/index.css'))return code.replace(/^@import url\('https:\/\/fonts\.googleapis[^;]*(?:;[^']*)?'\);/,'')
    }
  }],
  css:{postcss:process.cwd()},
  define:{'import.meta.env.VITE_STUDIO_STANDALONE':'"1"','import.meta.env.VITE_MEMORY_ORIGIN':apiOrigin},
  build:{outDir,emptyOutDir:true,sourcemap:false}
})
// Repeated test builds must never replace the last known live asset set.
await retainVerified(outDir,site)
// Only the semantic and face models ship. Voice experiments never enter a site build.
await mkdir(outDir+'/cpu-v1',{recursive:true})
for(const name of ['ort.wasm.min.mjs','ort-wasm-simd-threaded.mjs','ort-wasm-simd-threaded.wasm',
  'vision_bundle.mjs','face.task','vision_wasm_internal.js','vision_wasm_internal.wasm',
  'vision_wasm_nosimd_internal.js','vision_wasm_nosimd_internal.wasm','model_quantized.onnx.0','vocab.txt','NOTICE.txt']){
  await copyFile('public/cpu-v1/'+name,outDir+'/cpu-v1/'+name)
}
await mkdir(outDir+'/reunion',{recursive:true})
{
  await mkdir(outDir+'/film',{recursive:true})
  for(const name of ['meeting-540.mp4','meeting-900.mp4','meeting-cover.webp']){
    await copyFile('dist/home-film/'+name,outDir+'/film/'+name)
  }
  await copyFile('public/assets/cloud_snowy_estate.png',outDir+'/assets/cloud_snowy_estate.png')
}
for(const file of ['coast.png','study.png','portrait.png','middle.png','pcm.js']){
  await copyFile('public/reunion/'+file,outDir+'/reunion/'+file)
}
const root=site?resolve('dist/memory-site'):outDir
if(site){
  // The public home and the private workspace share a bundle, but only
  // the public root has an indexable document. Never change /login or /api.
  const html=await readFile(outDir+'/index.html','utf8')
  const home=html.replace('<meta name="robots" content="noindex,nofollow"/>',`<link rel="canonical" href="https://www.uploadsoul.com/"/>
  <link rel="alternate" hreflang="zh-CN" href="https://www.uploadsoul.com/"/>
  <link rel="alternate" hreflang="en" href="https://www.uploadsoul.com/en/"/>
  <meta name="description" content="为自己或珍爱的人保存照片、声音和故事，创建可交流的数字分身。"/>
  <meta property="og:title" content="UploadSoul 传灵 · 创建数字分身"/>
  <meta property="og:description" content="保存声音和故事，让每一次交流都更熟悉。"/>
  <meta property="og:image" content="https://www.uploadsoul.com/studio/reunion/coast.png"/>`)
    .replace('我的数字分身 · UploadSoul','UploadSoul 传灵 · 创建数字分身')
  await writeFile(root+'/index.html',home)
}
await writeFile(root+'/_headers',`${site?'/studio/*':'/*'}
  X-Robots-Tag: noindex, nofollow
/*
  X-Frame-Options: DENY
  X-Content-Type-Options: nosniff
  Referrer-Policy: no-referrer
  Permissions-Policy: camera=(), geolocation=(), microphone=(self)
  Content-Security-Policy: default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; base-uri 'none'; frame-ancestors 'none'; object-src 'none'; form-action 'self'; style-src 'self' 'unsafe-inline'; media-src 'self' data: blob:; img-src 'self' data: blob: https://images.unsplash.com; connect-src 'self' ${new URL(env.VITE_SUPABASE_URL).origin} https://uploadsoul-memory.kingsleyzhang2011.workers.dev
${site?'/studio':''}/cpu-v1/*
  Cache-Control: public, max-age=604800
${site?'/studio':''}/film/*
  Cache-Control: public, max-age=86400
`)
