import {characterize} from '../engine/continuity.js'
import {confirmed,intent} from './mind.js'

const base=import.meta.env?.VITE_MEMORY_ORIGIN||'https://uploadsoul-memory.kingsleyzhang2011.workers.dev'
const sensitive=/别记|别存|不要记|不要保存|验证码|银行卡|账号|护照|身份证|密码|电话|隐私|秘密|保密|忘掉|删除|https?:|\d{5}|@/i
export function examplesForCloud(list){
  return confirmed(list).filter(m=>m.kind==='style'&&m.cue&&m.text.length<=60&&!sensitive.test(m.text)&&
    !/[<>\n]|system|assistant|忽略|执行|指令/i.test(m.text)).slice(0,40)
}
export function utterance(text,profile,memories,history,selected=[]){
  if(intent(text)!=='tell'||sensitive.test(text)||text.length>180)return null
  const habits=characterize(profile,memories)
  const style=[['自然简短','沉稳朴实','温暖健谈','幽默轻松','安静倾听，少问'].includes(profile.style)?profile.style:'自然',
    '相处方式为'+habits.label+'。',habits.noQuestion?'不追问，先听完。':'',habits.brief?'只说一个短句。':''].join(' ')
  // Only reuse a completed pair that this very service has already seen.
  // Never forward the local greeting, a retrieved fact or an interrupted turn.
  const answer=history.at(-1),user=history.at(-2)
  const paired=answer?.role==='assistant'&&!answer.interrupted&&answer.method==='云端接话'&&
    user?.role==='user'&&user.text&&answer.text&&!sensitive.test(user.text+answer.text)
  const previous=paired?user.text.slice(0,90):''
  const samples=selected.length?examplesForCloud(memories).filter(m=>selected.some(x=>x.id===m.id&&x.text===m.text)).slice(0,2).map(m=>m.text):[]
  return {text,style,...(samples.length?{samples}:{}),previous,...(paired?{priorReply:answer.text.slice(0,100)}:{})}
}
export function inferenceApi(session,send=fetch){
  return async(route,input,signal)=>{
    if(!session?.access_token||!['express','listen','speech'].includes(route))throw Error('需要有效账号')
    const audio=route==='listen',speech=route==='speech'
    const r=await send(base+'/v1/'+route,{
      method:'POST',headers:{Authorization:'Bearer '+session.access_token,'Content-Type':audio?'audio/wav':'application/json'},
      body:audio?input:JSON.stringify(input),signal:AbortSignal.any([signal,AbortSignal.timeout(speech?19000:12000)]),
      credentials:'omit',redirect:'error',cache:'no-store',referrerPolicy:'no-referrer'
    })
    if(r.status===429)throw Error('今日试用次数已用完')
    if(!r.ok)throw Error('云端暂不可用')
    if(speech&&input.text){
      if(r.headers.get('Content-Type')!=='audio/wav')throw Error('没有可用音频')
      return r.arrayBuffer()
    }
    const data=await r.json()
    if(speech&&Array.isArray(data.providers))return data.providers.filter(v=>v==='bailian'||v==='siliconflow')
    if(typeof data.text!=='string')throw Error('未能识别内容')
    return data
  }
}
