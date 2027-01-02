import { call,wave } from './audio.js'
const media=/^(image\/(jpeg|png|webp)|video\/(mp4|webm|quicktime)|audio\/(ogg|webm|aac|mp4|mpeg|wav|x-wav|flac|x-m4a))$/i
export function mediaSource(value){
  return typeof value==='string'&&media.test(value.split(';',1)[0].slice(5))&&value.startsWith('data:')&&value.includes(';base64,')
}
export function toMedia(file){
  if(file.size>24*1024*1024)throw Error('单个文件请控制在 24 MB 内')
  if(!media.test(file.type))throw Error('请选择 JPG、PNG、WebP、短视频或录音')
  return new Promise((resolve,reject)=>{
    const reader=new FileReader()
    reader.onload=()=>resolve({name:file.name,url:reader.result})
    reader.onerror=()=>reject(Error('读取失败'))
    reader.readAsDataURL(file)
  })
}
export async function transcribe(file,signal){
  const ctx=new AudioContext()
  let audio
  try{audio=await ctx.decodeAudioData(await file.arrayBuffer())}finally{await ctx.close()}
  if(audio.duration>180)throw Error('超过 3 分钟，请先截取要听写的片段')
  const pcm=new Float32Array(audio.length)
  for(let k=0;k<audio.numberOfChannels;k++){
    const c=audio.getChannelData(k)
    for(let i=0;i<audio.length;i++)pcm[i]+=c[i]/audio.numberOfChannels
  }
  const lines=[]
  const chunk=audio.sampleRate*22
  for(let i=0;i<pcm.length;i+=chunk){
    const {text}=await call('asr',wave([pcm.subarray(i,i+chunk)],audio.sampleRate),signal)
    if(text)lines.push(text)
  }
  return lines.join('\n')
}
import {validDetails} from '../engine/episodes.js'
export function readBackup(data){
  const kinds=['story','style','recent']
  if(!data||!['UploadSoul family v1','UploadSoul persona v2'].includes(data.format)||!Array.isArray(data.photos)||!data.profile||
    !Array.isArray(data.memories)||!data.memories.every(m=>m&&typeof m.text==='string'&&typeof m.id==='string'&&
      typeof (m.origin??'')==='string'&&m.text.length<=3000&&typeof m.confirmed==='boolean'&&kinds.includes(m.kind)&&
      (m.cue===undefined||typeof m.cue==='string'&&m.cue.length<=400)&&
      (m.narrator===undefined||typeof m.narrator==='string'&&m.narrator.length<=24)&&
      (m.episode===undefined||m.kind==='story'&&validDetails(m.episode))&&
      (m.situation===undefined||typeof m.situation==='string'&&m.situation.length<=20)&&
      (m.topicKey===undefined||typeof m.topicKey==='string'&&m.topicKey.length<=18)&&
      (m.noPrompt===undefined||typeof m.noPrompt==='boolean')&&
      (m.eventDate===undefined||typeof m.eventDate==='string'&&m.eventDate.length<=10)&&
      (!m.previous||(typeof m.previous.text==='string'&&m.previous.text.length<=100))&&
      (!m.asset||mediaSource(m.asset.url)))||
    !data.photos.every(m=>typeof m?.src==='string'&&/^data:image\/(jpeg|png|webp);base64,/.test(m.src)&&typeof m.name==='string'&&
      (!m.original||(mediaSource(m.original)&&m.original.startsWith('data:image/')))&&
      (m.track===undefined||(Array.isArray(m.track)&&m.track.length<=120&&m.track.every(x=>Array.isArray(x)&&x.length===3&&x.every(Number.isFinite))))&&
      typeof m.id==='string'&&(m.static===true||Array.isArray(m.points)&&m.points.length===478&&
      m.points.every(p=>Array.isArray(p)&&p.length===3&&p.every(Number.isFinite)))))throw Error('无效的备份')
  if(data.voices!==undefined&&(!Array.isArray(data.voices)||!data.voices.every(v=>typeof v?.id==='string'&&
    typeof v.name==='string'&&mediaSource(v.url)&&v.url.startsWith('data:audio/')&&
    (v.verifiedLine===undefined||typeof v.verifiedLine==='string'&&v.verifiedLine.length<=100)&&
    (v.replayExact===undefined||typeof v.replayExact==='boolean')&&
    (v.playOnOpening===undefined||typeof v.playOnOpening==='boolean')&&
    (v.transcript===undefined||typeof v.transcript==='string'&&Number.isFinite(v.speed)))))throw Error('无效的声音资料')
  if(typeof (data.profile.relationship??'')!=='string'||(data.type!==undefined&&typeof data.type!=='string'))throw Error('无效的关系')
  const p=data.profile
  if(!['name','nickname','style','description'].every(k=>typeof p[k]==='string')||
    !(p.rate>=.7&&p.rate<=1.35&&typeof p.rate==='number')||!Number.isFinite(p.motion)||
    !Number.isInteger(p.speaker)||!['study','coast'].includes(data.scene))throw Error('无效的人物信息')
  return {...data,memories:data.memories.map(m=>({...m,origin:String(m.origin||'备份恢复'),createdAt:Number(m.createdAt)||0}))}
}
