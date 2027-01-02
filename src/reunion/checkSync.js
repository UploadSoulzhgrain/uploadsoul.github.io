import {synchronize} from './cloud.js'
import {createPersona,newId} from './personas.js'

// Exercise normal vault operations with a fresh random slot and disposable
// encryption key. Do not read local profiles or download any other slot.
export async function checkSync(client,progress=()=>{}){
  const a=client(),b=client(),pass=newId()+newId(),slot=newId()
  const note=text=>({id:newId(),text,kind:'story',confirmed:true,createdAt:Date.now(),origin:'同步自检'})
  const seed=createPersona('rebirth',{name:'虚构同步样本'})
  seed.memories=[{...note('虚构花园里有两棵树。'),eventDate:'1992',narrator:'讲述者'}]
  const check=(yes,msg)=>{if(!yes)throw Error(msg)}
  const find=async api=>(await api.list()).find(h=>h.slot===slot)
  const last=async api=>{
    const head=await find(api)
    check(head,'没有找到测试副本')
    return head
  }
  const start=Date.now()
  let attempted=false,stage
  const show=value=>{stage=value;progress(value)}
  try{
    show('上传临时密文')
    attempted=true
    const head=await a.put({slot},seed,pass)
    check(head.slot===slot&&head.revision===1,'上传版本异常')
    show('从空白端解密恢复')
    const left=await synchronize(a,null,head,pass)
    const right=await synchronize(b,null,await last(b),pass)
    check(right.data.memories[0]?.id===seed.memories[0].id&&right.data.memories[0].eventDate==='1992','恢复内容不符')
    show('合并两端各自新增的记忆')
    left.data.memories.push(note('第一端新增的虚构故事。'))
    right.data.memories.push(note('第二端新增的虚构故事。'))
    await synchronize(a,left,head,pass)
    const both=await synchronize(b,right,await last(b),pass)
    check(both.sync?.revision===3,'合并版本异常')
    const saved=await a.get(await last(a),pass)
    const ids=new Set(saved.memories.map(m=>m.id))
    check(ids.size===3&&[...left.data.memories,...right.data.memories].every(m=>ids.has(m.id)),'合并结果有遗漏')
    show('核对旧版本保护')
    let stale=false
    try{await b.get(head,pass)}catch(e){stale=e.status===409}
    check(stale,'未能确认版本保护')
  }catch(e){throw Error(stage+'未完成。'+e.message)}
  finally{
    if(attempted){
      progress('核对并清理临时副本')
      try{
        const h=await find(a)
        if(h){
          const own=await a.get(h,pass)
          check(own.memories.some(m=>m.id===seed.memories[0].id),'非测试档案')
          await a.remove(h)
          check(!await find(a),'仍有临时副本')
        }
      }catch{throw Error('未能确认测试副本已清理，请刷新列表核对编号 '+slot.slice(0,8)+'。已有档案未改动。')}
    }
  }
  return '同步自检通过 · 两个独立客户端已恢复并合并 3 条虚构记忆，核对至第 3 版。旧版保护生效，临时副本已清理。用时 '+((Date.now()-start)/1000).toFixed(1)+' 秒。'
}
