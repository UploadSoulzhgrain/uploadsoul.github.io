import {build,loadEnv} from 'vite'
import react from '@vitejs/plugin-react'
import {resolve} from 'node:path'
import {copyFile,mkdir,writeFile} from 'node:fs/promises'

const env=loadEnv('production',process.cwd(),'VITE_SUPABASE_')
if(!env.VITE_SUPABASE_URL?.startsWith('https://') || !env.VITE_SUPABASE_ANON_KEY?.startsWith('sb_publishable_')){
  throw Error('Configure the Supabase URL and a publishable browser key')
}
const outDir=resolve('dist/memory-preview')
await build({
  configFile:false,root:resolve('cloud/preview'),envDir:process.cwd(),
  envPrefix:'VITE_SUPABASE_',publicDir:false,plugins:[react()],
  css:{postcss:process.cwd()},
  define:{'import.meta.env.VITE_STUDIO_STANDALONE':'"1"','import.meta.env.VITE_MEMORY_ORIGIN':"window.location.origin"},
  build:{outDir,emptyOutDir:true,sourcemap:false}
})
await mkdir(outDir+'/reunion',{recursive:true})
await mkdir(outDir+'/film',{recursive:true})
for(const name of ['meeting-540.mp4','meeting-900.mp4','meeting-cover.webp']){
  await copyFile('dist/home-film/'+name,outDir+'/film/'+name)
}
await copyFile('public/assets/cloud_snowy_estate.png',outDir+'/assets/cloud_snowy_estate.png')
for(const file of ['coast.png','study.png','portrait.png','middle.png','pcm.js']){
  await copyFile('public/reunion/'+file,outDir+'/reunion/'+file)
}
await writeFile(outDir+'/_headers',`/*
  X-Robots-Tag: noindex, nofollow
  X-Frame-Options: DENY
  X-Content-Type-Options: nosniff
  Referrer-Policy: no-referrer
  Permissions-Policy: camera=(), geolocation=(), microphone=(self)
  Content-Security-Policy: default-src 'self'; base-uri 'none'; frame-ancestors 'none'; object-src 'none'; form-action 'self'; style-src 'self' 'unsafe-inline'; media-src 'self' data: blob:; img-src 'self' data: blob: https://images.unsplash.com; connect-src 'self' ${new URL(env.VITE_SUPABASE_URL).origin}
/film/*
  Cache-Control: public, max-age=86400
`)
