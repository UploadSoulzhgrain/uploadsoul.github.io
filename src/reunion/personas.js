import {pruneTouches} from '../engine/continuity.js'
// Domain data stays independent from any particular speech, language or video provider.
export const personaTypes={
  immortality:{label:'我自己',tag:'个人分身',relationship:'本人',goal:'记录自己的经历，留给未来和家人。'},
  rebirth:{label:'重要的人',tag:'纪念分身',relationship:'',goal:'从家人的讲述和老照片中收集记忆。'},
  companion:{label:'陪伴',tag:'陪伴分身',relationship:'朋友'},
  lover:{label:'伴侣',tag:'伴侣分身',relationship:'伴侣'},
  historical:{label:'历史人物',tag:'人物分身',relationship:'历史人物'},
  pet:{label:'宠物',tag:'宠物档案',relationship:'宠物'}
}
export const newId=()=>crypto.randomUUID()
export function createPersona(kind='rebirth',values={}){
  const type=Object.hasOwn(personaTypes,kind)?kind:'rebirth'
  return {
    schema:2, type,
    profile:{name:'',nickname:'',relationship:personaTypes[type].relationship,style:'自然简短',description:'',speaker:124,rate:.94,motion:.6,...values},
    scene:'study',age:'none',photos:[],voices:[],reference:null,memories:[],ready:false
  }
}
export function describe(data){
  return {name:data.profile.name,type:data.type,ready:data.ready,updated:Date.now(),
    photos:data.photos.length,voices:data.voices.length,
    confirmed:data.memories.filter(m=>m.confirmed).length,
    pending:data.memories.filter(m=>!m.confirmed).length}
}

export function normalizePersona(data){
  const base=createPersona(data.type)
  const photos=data.photos||[]
  const voices=data.voices||[]
  const age=['middle','older','none'].includes(data.age)||photos.some(p=>p.id===data.age)?data.age:photos[0]?.id||'none'
  const touches=pruneTouches(data.touches,data.memories)
  return {...base,...(Object.keys(touches).length?{touches}:{}),profile:{...base.profile,...data.profile},age,photos,voices,
    scene:data.scene||base.scene,memories:data.memories||[],
    reference:voices.some(v=>v.id===data.reference)?data.reference:null,
    ready:Boolean(data.ready??true)}
}

export const scopeKey=userId=>'studio-v2/'+(userId?'user/'+encodeURIComponent(userId):'guest')+'/'
export function entryKey(owner,id){
  if(!/^[\w-]{1,96}$/.test(id))throw Error('档案编号无效')
  return scopeKey(owner)+'entry/'+id
}

export function fromLegacy(profile,fragments){
  const data=createPersona(profile.persona_type,{name:(profile.display_name||'我的分身').slice(0,16),
    relationship:profile.relationship||'',description:(profile.description||'').slice(0,180)})
  // Recheck imported historical notes rather than treating an old assistant summary as a fact.
  data.memories=fragments.filter(f=>typeof f.content_text==='string'&&f.content_text.trim()).flatMap(f=>{
    const parts=f.content_text.match(/[\s\S]{1,3000}/gu)
    return parts.map((text,i)=>({id:'import-'+f.id+'-'+i,kind:'story',text,confirmed:false,
      createdAt:Date.parse(f.created_at)||Date.now(),origin:'旧档案原文',source:{fragment:f.id,kind:f.source_kind||'unknown'},
      eventDate:typeof f.memory_date==='string'?f.memory_date.slice(0,10):''}))
  })
  return data
}

export async function readRemoteProfile(id,session){
  if(!session?.access_token)throw Error('请先登录原档案所属的账号')
  const get=async url=>{
    const r=await fetch(url,{headers:{Authorization:'Bearer '+session.access_token},cache:'no-store',signal:AbortSignal.timeout(7000)})
    if(!r.ok||!r.headers.get('content-type')?.includes('application/json'))throw Error('旧档案服务暂时不可用，原资料未改动')
    return r.json()
  }
  const {profiles}=await get('/api/profiles')
  const p=profiles?.find(row=>row.id===id&&row.user_id===session.user.id)
  if(!p)throw Error('没有找到当前账号的这份档案')
  const {fragments}=await get('/api/memory/fragments?profile_id='+encodeURIComponent(id))
  if(!Array.isArray(fragments))throw Error('记忆加载失败，请稍后再试')
  return fromLegacy(p,fragments)
}

export function interview(kind,topic){
  const self=kind==='immortality'
  return ({
    relationship:self?'家里人怎么称呼你？这个名字是怎么来的？':'你们怎么称呼对方？记得第一次这样叫是在什么时候吗？',
    life_stage:self?'想想刚工作的时候。你还记得第一天遇到了谁吗？':'你们一起经历过哪些变化？选一次搬家、毕业或重逢，讲讲那天。',
    object_photo:'挑一张照片或一件旧物。它在哪里？那天还有谁在场？',
    style:self?'你安慰家人时最常说哪句话？':'对方安慰你时，会说哪一句原话？',
    legacy:self?'有什么经验或家里的传统，想留给以后的人？':'这个人留下了哪条家训、习惯或手艺？'
  })[topic]
}
