import {evidence} from './memory.js'

function channel(){
  let worker,seq=0
  const pending=new Map()
  function dispose(){
    worker?.terminate();worker=null
    for(const item of pending.values())item.reject(Error('已停止本机计算'))
    pending.clear()
  }
  async function run(op,params){
    if(!worker){
      worker=new Worker(new URL('./device.worker.js',import.meta.url),{type:'module'})
      worker.onerror=dispose
      worker.onmessage=({data:{id,value,error}})=>{
        const entry=pending.get(id)
        if(!entry)return
        pending.delete(id)
        if(error)entry.reject(Error(error))
        else entry.resolve(value)
      }
    }
    const id=++seq
    const root=new URL('cpu-v1/',new URL(import.meta.env.BASE_URL,window.location.origin)).href
    return new Promise((resolve,reject)=>{
      pending.set(id,{resolve,reject})
      worker.postMessage({op,root,id,...params})
    })
  }
  return {run,dispose}
}

export function createDevice(){
  const memory=channel()
  let source,training,serial=0
  function learn(memories){
    if(source!==memories){
      source=memories
      const version=++serial
      training=memory.run('learn',{version,rows:evidence(memories)}).catch(err=>{
        if(serial===version)source=null
        throw err
      })
    }
    return training
  }
  async function search(memories,text){
    const wait=learn(memories),version=serial
    await wait
    if(version!==serial)throw Error('记忆已更新')
    const result=await memory.run('search',{text,version})
    if(version!==serial)throw Error('记忆已更新')
    return result
  }
  function forget(){serial++;memory.dispose();source=null;training=null}
  return {learn,search,forget,dispose:forget}
}
