import {tendencies} from '../engine/decision.js'
import {intent} from './mind.js'

const base=import.meta.env?.VITE_MEMORY_ORIGIN||'https://uploadsoul-memory.kingsleyzhang2011.workers.dev'
const sensitive=/别记|别存|不要记|不要保存|验证码|银行卡|账号|护照|身份证|密码|电话|隐私|秘密|保密|忘掉|删除|https?:|\d{5}|@/i
export function utterance(text,profile,memories,history){
  if(intent(text)!=='tell'||sensitive.test(text)||text.length>180)return null
  const habits=tendencies(memories)
  const style=[['自然简短','沉稳朴实','温暖健谈','幽默轻松','安静倾听，少问'].includes(profile.style)?profile.style:'自然',
    habits.listen?'不追问，先听完。':'',habits.short?'只说一个短句。':''].join(' ')
  const previous=history.at(-1)?.role==='assistant'&&!history.at(-1)?.interrupted&&history.at(-1)?.method==='云端接话'?
    history.at(-2)?.text||'':''
  return {text,style,previous:sensitive.test(previous)?'':previous.slice(0,90)}
}
export function inferenceApi(session,send=fetch){
  return async(route,input,signal)=>{
    if(!session?.access_token||!['express','listen'].includes(route))throw Error('需要有效账号')
    const audio=route==='listen'
    const r=await send(base+'/v1/'+route,{
      method:'POST',headers:{Authorization:'Bearer '+session.access_token,'Content-Type':audio?'audio/wav':'application/json'},
      body:audio?input:JSON.stringify(input),signal:AbortSignal.any([signal,AbortSignal.timeout(12000)]),
      credentials:'omit',redirect:'error',cache:'no-store',referrerPolicy:'no-referrer'
    })
    if(r.status===429)throw Error('今日试用次数已用完')
    if(!r.ok)throw Error('云端暂不可用')
    const data=await r.json()
    if(typeof data.text!=='string')throw Error('未能识别内容')
    return data
  }
}
