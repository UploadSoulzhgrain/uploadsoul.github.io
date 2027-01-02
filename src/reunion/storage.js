import {scopeKey,entryKey,describe,newId} from './personas.js'
let connection
function db(){
  if(!connection)connection=new Promise((resolve,reject)=>{
    const request=indexedDB.open('uploadsoul.family.local.v1',1)
    request.onupgradeneeded=()=>request.result.createObjectStore('family')
    request.onsuccess=()=>resolve(request.result)
    request.onerror=()=>reject(request.error)
  })
  return connection
}
export async function load(key){
  const store=(await db()).transaction('family').objectStore('family')
  return new Promise((resolve,reject)=>{
    const r=store.get(key)
    r.onsuccess=()=>resolve(r.result)
    r.onerror=()=>reject(r.error)
  })
}
export async function save(key,value){
  const tx=(await db()).transaction('family','readwrite')
  if(value===undefined)tx.objectStore('family').delete(key)
  else tx.objectStore('family').put(value,key)
  return new Promise((resolve,reject)=>{
    tx.oncomplete=resolve;tx.onabort=tx.onerror=()=>reject(tx.error)
  })
}
export async function listPeople(owner){
  const prefix=scopeKey(owner)+'summary/'
  const tx=(await db()).transaction('family')
  const req=tx.objectStore('family').getAll(IDBKeyRange.bound(prefix,prefix+'\uffff'))
  return new Promise((resolve,reject)=>{
    req.onsuccess=()=>resolve(req.result.sort((a,b)=>b.updated-a.updated))
    req.onerror=()=>reject(req.error)
  })
}
// A local write preserves its comparison base until the entire sync has committed.
export async function readRecord(owner,id){
  const tx=(await db()).transaction('family')
  const store=tx.objectStore('family')
  const item=store.get(entryKey(owner,id)), summary=store.get(scopeKey(owner)+'summary/'+id)
  return new Promise((resolve,reject)=>{
    tx.oncomplete=()=>resolve(item.result?{data:item.result,sync:summary.result?.sync,clock:summary.result?.clock}:null)
    tx.onabort=tx.onerror=()=>reject(tx.error)
  })
}
export async function putPerson(owner,id,data,options={}){
  const key=entryKey(owner,id),summary=scopeKey(owner)+'summary/'+id
  const tx=(await db()).transaction('family','readwrite')
  const store=tx.objectStore('family'),prior=store.get(summary)
  const clock=newId()
  let conflict=false
  prior.onsuccess=()=>{
    const current=prior.result
    if (('expected' in options && (!current || current.clock!==options.expected)) ||
        (options.createOnly && current)) {
      conflict=true
      tx.abort()
      return
    }
    if(!data){store.delete(key);store.delete(summary);return}
    const sync='sync' in options?options.sync:current?.sync?{...current.sync,dirty:true}:null
    if(options.fork){
      const copy=newId()
      store.put(options.fork,entryKey(owner,copy))
      store.put({...describe(options.fork),id:copy,clock:newId()},scopeKey(owner)+'summary/'+copy)
    }
    store.put(data,key)
    store.put({...describe(data),id,clock,sync},summary)
  }
  return new Promise((resolve,reject)=>{
    tx.oncomplete=()=>resolve(clock)
    tx.onabort=tx.onerror=()=>reject(conflict?Error('本机档案已改变，请刷新后重试。'):tx.error)
  })
}
export function download(data){
  return downloadFile(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}),'json')
}
export function downloadFile(file,extension){
  const a=document.createElement('a')
  a.download='UploadSoul-'+new Date().toISOString().slice(0,10)+'.'+extension
  a.href=URL.createObjectURL(file)
  a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),2000)
}
// LoomInk v1 uses an uncompressed ZIP. Read the small text entries only, without
// extracting archives to disk or treating generated chapters as primary sources.
export async function readStory(file){
  if(file.size>160*1024*1024)throw Error('请选择小于 160 MB 的单条资料包')
  const bytes=await file.arrayBuffer(), dv=new DataView(bytes), decoder=new TextDecoder()
  const entries=new Map()
  let pos=0
  while(pos+30<=bytes.byteLength && dv.getUint32(pos,true)===0x04034b50){
    const n=dv.getUint32(pos+18,true), len=dv.getUint16(pos+26,true)
    if(dv.getUint16(pos+8,true)!==0 || dv.getUint16(pos+6,true)&9)throw Error('只支持 LoomInk 未压缩原始资料包')
    const name=decoder.decode(new Uint8Array(bytes,pos+30,len))
    const start=pos+30+len+dv.getUint16(pos+28,true)
    if(start+n>bytes.byteLength||entries.size>500)throw Error('文件损坏')
    if(n<=1024*1024&&/\.md$|^metadata\.json$/.test(name))entries.set(name,decoder.decode(new Uint8Array(bytes,start,n)))
    pos=start+n
  }
  const meta=JSON.parse(entries.get('metadata.json')||'{}')
  if(meta.format!=='LoomInk local story archive'||meta.version!==1)throw Error('需要 LoomInk 单条记忆 ZIP v1')
  const text=entries.get(meta.files?.original)?.split(/## (?:原始文字|Original words)\s*\n/)[1]?.trim()
  const content=[text,meta.transcriptText].filter(Boolean).join('\n')
  if(!content)throw Error('这条记忆没有原文或转写')
  return content.slice(0,3000)
}
