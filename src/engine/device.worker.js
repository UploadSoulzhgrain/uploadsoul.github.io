import {embedder,buildMemory} from './memory.js'

// Per-person worker. Only static model files leave this boundary as GETs.
const sessions=new Map(),vectors=new Map()
let root,ort,encode,index,version
async function bytes(name){
  const url=new URL(name,root)
  if(url.origin!==self.location.origin||!url.href.startsWith(root))throw Error('模型地址错误')
  const response=await fetch(url,{credentials:'omit',redirect:'error',cache:'force-cache'})
  if(!response.ok||response.headers.get('content-type')?.includes('text/html'))throw Error('缺少模型资源')
  return new Uint8Array(await response.arrayBuffer())
}
const textFile=async name=>new TextDecoder().decode(await bytes(name))
async function model(name){
  if(sessions.has(name))return sessions.get(name)
  const full=await bytes(name+'.onnx.0')
  const session=await ort.InferenceSession.create(full,{executionProviders:['wasm'],graphOptimizationLevel:'all'})
  sessions.set(name,session)
  return session
}
async function run(req){
  if(!ort){
    root=req.root
    if(root!==new URL('cpu-v1/',new URL(import.meta.env.BASE_URL,self.location.origin)).href)throw Error('模型路径错误')
    ort=await import(/* @vite-ignore */ root+'ort.wasm.min.mjs')
    ort.env.wasm.wasmPaths=root
    ort.env.wasm.numThreads=1
    ort.env.wasm.proxy=false
    ort.env.logLevel='error'
  }
  if(req.op==='learn'){
    if(!encode)encode=embedder(ort,await model('model_quantized'),await textFile('vocab.txt'))
    index=await buildMemory(req.rows,encode,vectors)
    version=req.version
    return index.report
  }
  if(req.op==='search'){
    if(version!==req.version||!index)throw Error('资料有变化，请重新学习')
    return index.search(req.text)
  }
  throw Error('未知操作')
}
let tail=Promise.resolve()
self.onmessage=({data})=>{
  tail=tail.then(async()=>{
    try{
      const value=await run(data)
      self.postMessage({id:data.id,value})
    }catch(err){
      const reason=err.message||''
      self.postMessage({id:data.id,error:/^[\u3400-\u9fff]/.test(reason)?reason:'本机模型运行失败，请检查网络或可用内存。'})
    }
  })
}
