import React,{useEffect,useRef,useState} from 'react'
import { Video, PhoneOff, Mic, MicOff, Volume2, VolumeX, Paperclip, ArrowUp, Settings2, BookOpen,
  X, Check, Plus, Trash2, Pencil, Upload, Keyboard, ShieldCheck, ArrowLeft, Expand, Shrink,
  Search, AudioLines, Image as ImageIcon, ChevronDown, Download, Pause,
  MessageCircle, NotebookPen, Captions, CheckCircle2 } from 'lucide-react'
import {casualEpisode} from '../engine/episodes.js'
import {StoryStart,StoryReview,StoryFields} from './Story.jsx'
import Portrait from './Portrait.jsx'
import mid from './middle.json'
import {inferenceApi,examplesForCloud} from './inference.js'
import Temperament from './Temperament.jsx'
import {pruneTouches} from '../engine/continuity.js'
import {timeline} from '../engine/timeline.js'
import {revise,undoRevision} from '../engine/decision.js'
import { useCall } from './useCall.js'
import {fitPortrait} from '../engine/portrait.js'
import { call,deviceVoice } from './audio.js'
import { toMedia, transcribe, readBackup } from './attachments.js'
import { readStory, download } from './storage.js'
import VoiceLibrary,{RecordClip} from './VoiceLibrary.jsx'
import ChatImport from './ChatImport'
import {review,sameMemory} from './learning'
import FramePicker from './FramePicker.jsx'
import {newId,interview,personaTypes,normalizePersona} from './personas.js'
import Logo from '../components/common/Logo.jsx'
import './reunion.css'

const older={id:'older',name:'晚年',src:import.meta.env.BASE_URL+'reunion/portrait.png'}
const middle={id:'middle',name:'中年',src:import.meta.env.BASE_URL+'reunion/middle.png',points:mid}
const scenes=[['study','窗边书房'],['coast','海边落日']]
const kinds={story:'往事',recent:'近况',style:'说话习惯'}
const labels={ready:'正在倾听',hearing:'听你说话',recognizing:'正在听写',thinking:'想一想…',loading:'准备说话',speaking:'正在说话'}
const pad=n=>String(n).padStart(2,'0')

function Button({label,children,active,...props}){
  return <button type="button" title={label} aria-label={label} data-on={active} {...props}>{children}</button>
}
function MediaPreview({asset}){
  if(!asset)return null
  const tag=asset.url.startsWith('data:audio')?'audio':asset.url.startsWith('data:video')?'video':'img'
  return React.createElement(tag,{className:'us-preview',src:asset.url,
    ...(tag==='img'?{alt:asset.name}:{controls:true,preload:'metadata'})})
}
export function MemoryPanel({list,change,toast,health,personType,connected}){
  const [details,setDetails]=useState(null)
  const [topicKey,setTopicKey]=useState('')
  const [when,setWhen]=useState(''),[narrator,setNarrator]=useState('')
  const [topic,setTopic]=useState(''),[drafts,setDrafts]=useState(false)
  const [kind,setKind]=useState('story'),[txt,setTxt]=useState(''),[find,setFind]=useState('')
  const [id,setId]=useState(null), [origin,setOrigin]=useState('手动记录')
  const [deleting,setDeleting]=useState(null)
  const box=useRef(), task=useRef()
  const [asset,setAsset]=useState(null),[working,setWorking]=useState(false)
  useEffect(()=>()=>task.current?.abort(),[])
  function clear(){setDetails(null);setTopicKey('');setWhen('');setNarrator('');setTopic('');setTxt('');setId(null);setOrigin('手动记录');setAsset(null)}
  async function attach(f){
    if(!f)return
    setWorking(true)
    const ac=new AbortController();task.current=ac
    try{
      const item=await toMedia(f)
      if(ac.signal.aborted)return
      setAsset(item)
      setOrigin(f.type.startsWith('image')?'照片说明':f.type.startsWith('audio')?'录音':'视频')
      if(!f.type.startsWith('image')&&health.asr){
        const words=await transcribe(f,ac.signal)
        if(ac.signal.aborted)return
        if(words)setTxt(t=>((t?t+'\n':'')+words).slice(0,3000))
        toast(words?'已生成听写草稿，保存前请核对说话人和内容':'没听清人声，可以手动添加说明')
      }
    }catch(err){if(!ac.signal.aborted)toast(err.message||'请手动添加说明')}
    finally{setWorking(false)}
  }
  function add(e){
    e.preventDefault()
    if(!txt.trim())return
    const was=list.find(m=>m.id===id)
    const variant=kind==='style'?{cue:was?.cue,opening:was?.opening,situation:was?.situation}:{}
    const now=Date.now()
    const value={...variant,...(details&&kind==='story'?{episode:details}:{}),id:id||newId(),text:txt.trim(),kind,createdAt:was?.createdAt||now,confirmed:true,
      origin,asset,...(kind!=='style'&&topicKey.trim()?{topicKey:topicKey.trim()}:{}),...(was?.noPrompt?{noPrompt:true}:{}),...(kind!=='style'&&when?{eventDate:when}:{}),
      ...(narrator.trim()?{narrator:narrator.trim()}:{}),...(was?.source?{source:was.source}:{}),
      reviewedAt:now,revision:(was?.revision||0)+1}
    if(list.some(m=>sameMemory(m,value)&&m.id!==id)){toast('已经有这条记忆了');return}
    change([value,...list.filter(m=>m.id!==id)])
    clear();setFind('');toast('已经记下，下次见面也可以聊起')
  }
  const moments=React.useMemo(()=>timeline(list),[list])
  const pending=list.filter(m=>!m.confirmed).length
  const shown=list.filter(m=>(!drafts||!m.confirmed)&&(m.text.includes(find)||m.cue?.includes(find)||m.topicKey?.includes(find)||m.episode?.quote.includes(find)||m.episode?.habit.includes(find))).sort((a,b)=>Number(a.confirmed)-Number(b.confirmed))
  return <>
    <p className="us-hint">往事与近况暂存为草稿，确认后才成为记忆。挂断时清空对话，只保留草稿、纠正及聊过的记忆编号和时间。</p>
    {!connected&&<ChatImport list={list} change={change} toast={toast}/>}
    <form className="us-notes" onSubmit={add} data-unsaved={Boolean(txt.trim()||working||asset)}>
      <div className="us-segments">{Object.entries(kinds).map(([key,name])=><button key={key} type="button" aria-pressed={kind===key} onClick={()=>setKind(key)}>{name}</button>)}</div>
      {!id&&<div className="us-prompts">
        {[['relationship','人物关系'],['life_stage','人生阶段'],['object_photo','照片与物件'],['style','说话习惯'],['legacy','家风传承']].map(([key,label])=>
          <button key={key} type="button" aria-pressed={topic===key} onClick={()=>{setTopic(key);setKind(key==='style'?'style':'story');setOrigin(label);box.current.focus()}}>{label}</button>)}
      </div>}
      {topic&&<p className="us-prompt">{interview(personType,topic)}</p>}
      <textarea ref={box} rows={4} value={txt} maxLength={3000} onChange={e=>setTxt(e.target.value)} placeholder={{story:'记下一件小事，或粘贴一段聊天、日记…',recent:'这周发生了什么？',style:'习惯怎么称呼对方？常说哪句话？'}[kind]} aria-label="记忆内容"/>
      <div className="us-fieldpair">
        {kind!=='style'&&<label>发生时间（可空）<input aria-label="发生时间" value={when} placeholder="年、年-月或年-月-日" maxLength={10}
          pattern="[12][0-9]{3}(-(0[1-9]|1[0-2])(-(0[1-9]|[12][0-9]|3[01]))?)?" onChange={e=>setWhen(e.target.value)}/></label>}
        <label>讲述者（可空）<input aria-label="讲述者" value={narrator} placeholder="本人、家人或朋友" maxLength={24} onChange={e=>setNarrator(e.target.value)}/></label>
      </div>
      {details&&kind==='story'&&<StoryFields value={details} onChange={setDetails}/>}
    <MediaPreview asset={asset}/>
      {kind!=='style'&&<label>串成同一个话题（可空）<input aria-label="话题名称" maxLength={18} value={topicKey} onChange={e=>setTopicKey(e.target.value)} placeholder="例如 老街的裁缝铺，每段往事用同一名称"/></label>}
      {asset?<button type="button" disabled={working} onClick={()=>{setAsset(null);setOrigin('手动记录')}}><X size={15}/>移除附件</button>:<label className="us-file"><Paperclip size={15}/>照片、录音或短视频<input disabled={working} type="file" accept="image/png,image/jpeg,image/webp,audio/*,video/*" onChange={e=>{attach(e.target.files[0]);e.target.value=''}}/></label>}
      {!connected&&!asset&&<RecordClip toast={toast} limit={120} disabled={working} onFile={attach}/>}
      {working&&<small>正在本机读取或听写，请稍候…</small>}
      <div className="us-row">
        {id?<button type="button" onClick={clear}>取消编辑</button>:<label className="us-file"><Upload size={15}/> 导入文字<input type="file" accept=".txt,.md,.zip" onChange={async e=>{
          const f=e.target.files[0];e.target.value='';if(!f)return
          try{
            const zip=f.name.toLowerCase().endsWith('.zip')
            const text=zip?await readStory(f):await f.slice(0,16000).text()
            setTxt(text.slice(0,3000));setOrigin(zip?'LoomInk 原文或转写':'导入文字');box.current.focus()
            toast('已填入草稿，限 3000 字，请核对后再保存')
          }catch(err){toast(err.message)}
        }}/></label>}
        <button className="us-primary" disabled={working||!txt.trim()}><Check size={16}/>{id?'确认修改':'记下来'}</button>
      </div>
      {!id&&<small>支持 TXT、Markdown 和 LoomInk 单条记忆 ZIP</small>}
    </form>
    {!!list.length&&<details className="cut-box"><summary>记忆时间线 · 只看已确认的事件</summary>
      {moments.map(m=><article key={m.id} className="us-memo">
        <small>{m.when?m.when+(m.exact?'':' 年 · 从原文提取'):'时间未注明'}　{m.kind==='recent'?'近况':'往事'} · {m.origin}</small>
        <p>{m.text}</p>
      </article>)}
      {!moments.length&&<small>还没有已确认的往事或近况。</small>}
    </details>}
    {!!list.length&&<div className="us-prompts us-review">
      <button aria-pressed={!drafts} onClick={()=>setDrafts(false)}>全部 {list.length}</button>
      <button aria-pressed={drafts} onClick={()=>setDrafts(true)}>待确认 {pending}</button>
      <small>已确认 {list.length-pending} 条 · 含 {list.filter(m=>m.kind==='style'&&m.confirmed).length} 条说话习惯</small>
    </div>}
    <div className="us-search"><Search size={16}/><input placeholder="查找一段记忆" value={find} onChange={e=>setFind(e.target.value)}/></div>
    {shown.length===0&&<p className="us-empty">{drafts&&!pending?'待确认资料已处理完':list.length?'没有找到相关记忆':'还没有记忆。可以从一件小事开始。'}</p>}
    {shown.map(m=><article key={m.id} className="us-memo">
      <small>{!m.confirmed&&<strong>待确认 · </strong>}{kinds[m.kind]}{m.topicKey?' · '+m.topicKey:''} · {m.origin} · {new Date(m.createdAt).toLocaleDateString('zh-CN')}</small>
      {(m.eventDate||m.narrator)&&<small>{m.eventDate&&'发生于 '+m.eventDate}　{m.narrator&&'讲述者 '+m.narrator}</small>}
      {m.cue&&<small>当我说「{m.cue}」</small>}{m.opening&&<small>见面第一句</small>}
      {m.episode&&<small>{m.episode.stage}{m.episode.habit&&' · 习惯「'+m.episode.habit+'」'}{m.episode.quote&&' · 原话「'+m.episode.quote+'」'}{m.episode.cue&&' · 当我说「'+m.episode.cue+'」'}</small>}
      <p>{m.text}</p><MediaPreview asset={m.asset}/>
      {m.confirmed&&m.kind!=='style'&&<button className="us-clearlook" disabled={connected} onClick={()=>change(list.map(x=>x===m?{...x,noPrompt:!m.noPrompt}:x))}>{m.noPrompt?'已设为不主动提 · 恢复':'不主动提'}</button>}
      {m.confirmed&&m.kind==='style'&&m.previous&&<button onClick={()=>change(undoRevision(list,m.id))}>撤销上次纠正</button>}
      <div className="us-row">
        {!m.confirmed?<button onClick={()=>change(review(list,m.id,true))}><Check size={14}/>确认记住</button>:
          <button onClick={()=>{change(review(list,m.id,false));toast('已移回待确认。重新开始通话后不再使用。')}}>暂停使用</button>}
        <button disabled={working} onClick={()=>{setId(m.id);setDetails(m.episode||null);setTopicKey(m.topicKey||'');setWhen(m.eventDate||'');setNarrator(m.narrator||'');setAsset(m.asset);setKind(m.kind);setTxt(m.text);setOrigin(m.origin);box.current.focus();box.current.scrollIntoView({block:'center'})}}><Pencil size={14}/>编辑</button>
        {deleting===m.id?<><button className="us-red" onClick={()=>{change(list.filter(a=>a.id!==m.id));if(m.id===id)clear();setDeleting(null)}}>确定删除</button><button onClick={()=>setDeleting(null)}>取消</button></>:<Button label="删除这条记忆" onClick={()=>setDeleting(m.id)}><Trash2 size={15}/></Button>}
      </div>
    </article>)}
  </>
}
export function Settings({data,update,health,toast,connected,section='all',demo=false}){
  const selected=data.age
  const all=section==='all'
  const p=data.profile
  const modify=changes=>update({profile:{...p,...changes}})
  const [busy,setBusy]=useState(false),[title,setTitle]=useState('')
  const [remove,setRemove]=useState(null)
  const [restore,setRestore]=useState(null)
  const [animate,setAnimate]=useState(false)
  const currentPhoto=data.photos.find(p=>p.id===selected)
  const pending=useRef(0)
  const latest=useRef(data.photos)
  latest.current=data.photos
  useEffect(()=>()=>{pending.current++},[])
  async function convert(){
    const task=++pending.current
    setBusy(true)
    try{
      const next=await fitPortrait(currentPhoto.src,null,()=>pending.current===task)
      if(pending.current!==task)return
      update({photos:latest.current.map(x=>x.id===selected?{...x,...next}:x)})
      toast('已生成动态形象，保留原照背景')
    }catch{if(task===pending.current)toast('识别失败，已保留照片。请检查网络或换张单人正面照')}
    finally{if(task===pending.current)setBusy(false)}
  }
  const upload=async (f,fromClip=false,movement=null)=>{
    if(!f)return
    if(f.size>13000000)return toast('请选择 13 MB 以内的单人照片')
    const task=++pending.current
    setBusy(true)
    try{
      if(!['image/png','image/jpeg','image/webp'].includes(f.type))return toast('请选择 JPG、PNG 或 WebP 照片')
      const {url}=await toMedia(f)
      const photo=animate?await fitPortrait(url,movement,()=>task===pending.current):
        health.portrait?{...await call('portrait',f),original:url,showOriginal:fromClip}:{src:url,static:true}
      if(task!==pending.current)return
      const id=newId()
      update({photos:[...latest.current,{...photo,id,name:title.trim()||'形象 '+(latest.current.length+1)}],age:id})
      toast(photo.static?'已保存照片，暂用静态形象':movement&&!photo.track?'已生成形象，连续单人画面不足，使用默认动作':'已生成动态形象');setTitle('')
      return true
    }catch{if(task===pending.current)toast('请检查网络和正脸清晰度，或关闭动态形象后先保存照片')}
    finally{if(task===pending.current)setBusy(false)}
  }
  return <>
    {all&&<><div className="us-fieldpair"><label>分身称呼<input maxLength={16} value={p.name} onChange={e=>modify({name:e.target.value})}/></label>
      <label>对你的称呼<input placeholder="小名或昵称" value={p.nickname} maxLength={16} onChange={e=>modify({nickname:e.target.value})}/></label></div>
    <label className="us-rel">与我的关系<input maxLength={24} value={p.relationship} onChange={e=>modify({relationship:e.target.value})}/></label>
    </>}
    {(all||section==='looks')&&<>
    <h3>年龄与形象</h3>
    <div className="us-looks">{[...data.photos,{...older,name:"示范 · 晚年"},{...middle,name:"示范 · 中年"}].map(img=><button key={img.id} onClick={()=>update({age:img.id})} aria-pressed={img.id===selected}>
      <img src={img.src} alt=""/><span>{img.name}</span>{img.id===selected&&<CheckCircle2 size={17}/>}</button>)}</div>
    {selected!=='none'&&<button className="us-clearlook" onClick={()=>update({age:'none'})}>仅显示名字</button>}
    {data.photos.find(x=>x.id===data.age)?.original&&<button className="us-clearlook" onClick={()=>{
      update({photos:data.photos.map(x=>x.id===selected?{...x,showOriginal:!x.showOriginal}:x)})
    }}>{data.photos.find(x=>x.id===selected).showOriginal?'切换场景背景':'保留原照背景'}</button>}
    {data.photos.some(x=>x.id===data.age)&&<button className="us-red" onClick={()=>{
      if(remove===data.age){update({age:'none',photos:data.photos.filter(x=>x.id!==data.age)});setRemove(null)}
      else setRemove(data.age)
    }}>{remove===data.age?'确定移除此形象':'移除当前照片'}</button>}
    {currentPhoto?.static&&<button className="us-outline" disabled={busy} onClick={convert}>用这张照片生成动态形象</button>}
    {currentPhoto?.points&&<small>已定位 478 个面部点 · {currentPhoto.track?.length?'已采样 '+currentPhoto.track.length+' 帧点头和转头动作':'默认微动作'}</small>}
    <label className="us-learn"><input type="checkbox" disabled={busy} checked={animate} onChange={e=>setAnimate(e.target.checked)}/>在浏览器生成动态形象，保留原背景</label>
    <small>首次生成下载约 14 MB。请选择获授权的单人正面照。照片和面部点仅在本机处理，手动同步时随档案加密保存。</small>
    <div className="us-row us-load">
      <input placeholder="形象名称，如 50 岁" value={title} onChange={e=>setTitle(e.target.value)} maxLength={15}/>
      <label className="us-file"><Plus size={16}/>{busy?'处理中…':'添加照片'}<input type="file" disabled={busy} accept="image/png,image/jpeg,image/webp" onChange={e=>{upload(e.target.files[0]);e.target.value=''}}/></label>
    </div>
    <FramePicker animate={animate} disabled={busy} onPick={upload} toast={toast}/>
    {busy&&<small role="status">正在处理，请保持当前页面打开…</small>}
    </>}
    {(all||section==='voice')&&<>
    <VoiceLibrary canTranscribe={health.asr} data={data} update={update} toast={toast} connected={connected}/>
    <Temperament data={data} modify={modify} update={update} connected={connected}/>
    <h3>说话和动作</h3>
    <div className="us-fieldpair"><label>示范音色<select value={p.speaker} onChange={e=>modify({speaker:+e.target.value})}>
      {[[124,'沉稳男声'],[25,'温和男声'],[72,'舒缓男声'],[6,'明亮女声'],[0,'轻柔女声']].map(([n,v])=><option key={n} value={n}>{v}</option>)}</select></label>
      <label>表达方式<select value={p.style} onChange={e=>modify({style:e.target.value})}>
        {['自然简短','沉稳朴实','温暖健谈','幽默轻松','安静倾听，少问'].map(v=><option key={v}>{v}</option>)}</select></label></div>
    <label className="us-range">语速 <input type="range" min=".75" max="1.25" step=".05" value={p.rate} onChange={e=>modify({rate:+e.target.value})}/>{p.rate.toFixed(2)}×</label>
    <label className="us-range">动作幅度<input type="range" min="0" max="1" step=".05" value={p.motion} onChange={e=>modify({motion:+e.target.value})}/>{Math.round(p.motion*100)}%</label>
    <textarea value={p.description} onChange={e=>modify({description:e.target.value})} placeholder="描述个性、习惯和说话方式…" aria-label="个性" rows="3" maxLength={180}/>
    </>}
    {all&&<>
    <p className="us-hint">{demo?'虚构体验的修改在离开见面时清空，不会写入你的档案。':'添加的形象、记忆和设置保存在当前浏览器，未加密。换设备或清理浏览器数据前，请先备份。'}</p>
    <div className="us-row">
      <button className="us-outline" onClick={()=>download({...data,format:'UploadSoul persona v2'})}><Download size={16}/>导出未加密 JSON</button>
      <label className="us-file"><Upload size={15}/>恢复备份<input type="file" accept=".json" disabled={connected} onChange={async e=>{
        const file=e.target.files[0];e.target.value='';if(!file)return
        try{setRestore(readBackup(JSON.parse(await file.text())))}catch{toast('无法导入，请选择 UploadSoul 导出的备份')}
      }}/></label>
    </div>
    {restore&&<><p className="us-hint">将用备份中的 {restore.memories.length} 条记忆及形象覆盖此浏览器的现有资料。</p><div className="us-row">
      <button type="button" onClick={()=>setRestore(null)}>取消</button>
      <button className="us-red" onClick={()=>{update(normalizePersona(restore));setRestore(null);toast('已恢复本机备份')}}>确认覆盖并恢复</button>
    </div></>}
    </>}
  </>
}

function Transcript({messages,name,remember,memories}){
  const last=useRef()
  const [paired,setPaired]=useState(true)
  const [editing,setEditing]=useState(-1),[habit,setHabit]=useState('')
  useEffect(()=>{last.current?.scrollIntoView({block:'nearest'})},[messages.length])
  return <><p className="us-hint">挂断后清空对话。手动保存的说法会留在这个分身的记忆库，可以随时改掉或删除。</p>
    {messages.map((msg,i)=><article className="us-memo" key={i}><small>{msg.role==='assistant'?name+' · AI':'我'}{msg.interrupted?' · 已打断':''}{msg.method?' · '+msg.method:msg.sources?.length?' · 参考了已确认记忆':''}</small><p>{msg.text}</p>
      {msg.sources?.map(id=>{const m=memories.find(item=>item.id===id&&item.confirmed)
        return m?<details key={id}><summary>记忆依据 · {m.origin}</summary>{m.eventDate&&<small>{m.eventDate}</small>}{m.narrator&&<small>　讲述者 {m.narrator}</small>}<p>{m.text}</p>{m.episode&&<small>{[m.episode.habit,m.episode.quote].filter(Boolean).join(' · ')}</small>}</details>:null})}
      {msg.role==='assistant'&&(editing===i?<form onSubmit={e=>{
        e.preventDefault()
        if(!habit.trim())return
        remember({text:habit.trim(),cue:paired&&messages[i-1]?.role==='user'?messages[i-1].text:'',opening:paired&&i===0})
        setEditing(-1);setHabit('')
      }}><label className="us-learn"><input type="checkbox" checked={paired} onChange={e=>setPaired(e.target.checked)}/>
        {i===0?'用作下次见面的第一句':'记住我上一句和这条回答，用于相似对话'}</label>
        <textarea placeholder="平常会怎么说？" maxLength={100} value={habit} onChange={e=>setHabit(e.target.value)} rows={2}/>
        <div className="us-row"><button type="button" onClick={()=>setEditing(-1)}>取消</button><button disabled={!habit.trim()}><Check size={14}/>记住说话习惯</button></div>
      </form>:<div className="us-row"><button onClick={()=>{setEditing(i);setHabit('');setPaired(true)}}><Pencil size={14}/>纠正口吻</button></div>)}
    </article>)}<div ref={last}/></>
}

export default function Reunion({data,setData,health,back,home,device,account,slot,demo=false}){
  const [panel,setPanel]=useState(''),[note,setNote]=useState(''),[input,setInput]=useState('')
  const [cc,setCC]=useState(true),[full,setFull]=useState(false),[flat,setFlat]=useState(false)
  const hide=useRef(),inputRef=useRef(),modal=useRef()
  const {profile,memories,photos,scene,age}=data
  const name=profile.name.trim()||'分身'
  const picked=photos.find(p=>p.id===age)||(age==='middle'?middle:age==='older'?older:null)
  const origin=photos.includes(picked)?'自选形象':'示范形象'
  function toast(message){clearTimeout(hide.current);setNote(message);hide.current=setTimeout(()=>setNote(''),4400)}
  function update(patch){setData(prev=>({...prev,...patch}))}
  function suggest(idea){
    setData(prev=>prev.memories.some(m=>sameMemory(m,idea))?prev:{...prev,memories:[{...idea,id:newId(),origin:'通话中提及',confirmed:false,createdAt:Date.now()},...prev.memories]})
  }
  const [narration,setNarration]=useState(false)
  const [assist,setAssist]=useState(false),[speech,setSpeech]=useState(false)
  const [moment,setMoment]=useState(null)
  const [voiceHints,setHints]=useState([])
  const [voices,setVoices]=useState(null),[vendor,setVendor]=useState(''),[checking,setChecking]=useState(false)
  const providerName={bailian:'百炼 CosyVoice',siliconflow:'硅基流动 CosyVoice2'}
  const approved=examplesForCloud(memories)
  const remote=account?.access_token?inferenceApi(account):null
  const session=useCall({profile,memories,suggest,health,toast,device,voices:data.voices,
    assist:assist&&remote,voiceHints,transcribeCloud:speech&&remote,narration,paused:!!panel,draft:!!input.trim(),touches:data.touches,
    cloudVoice:remote&&vendor&&slot&&!demo?async(text,signal)=>remote('speech',{slot,provider:vendor,text},signal):null,
    reviewStory:()=>setPanel('review'),
    onStory:(entry,id=entry?.id)=>setData(prev=>{
      const rest=prev.memories.filter(m=>m.id!==id)
      return {...prev,memories:entry?[entry,...rest]:rest}
    }),
    onRecall:ids=>setData(prev=>{
      const active=prev.memories.filter(m=>m.confirmed&&m.kind!=='style'&&ids.includes(m.id))
      if(!active.length)return prev
      const touches={...prev.touches}
      for(const row of active)touches[row.id]=Date.now()
      return {...prev,touches:pruneTouches(touches,prev.memories)}
    })})
  const {connected,phase,seconds}=session
  const recent=session.messages.slice().reverse().find(m=>m.role==='user')
  const possible=recent&&!session.story&&casualEpisode(recent.text)
  const recentDraft=possible&&memories.find(m=>!m.confirmed&&m.episode&&sameMemory(m,possible))
  function editMoment(entry){
    session.disableMic()
    session.stop()
    setMoment(entry);setPanel('moment')
  }
  function finishMoment(value){
    setData(prev=>({...prev,memories:[...(value?[value]:[]),...prev.memories.filter(m=>m.id!==moment.id)]}))
    setMoment(null);setPanel('')
    toast(value?.confirmed?'记住了，咱们接着聊。':value?'先留在草稿里。':'已丢弃这条草稿。')
  }
  useEffect(()=>{if(!connected){setHints([]);setVendor('')}},[connected])
  const previous=useRef(memories)
  useEffect(()=>{
    const invalid=previous.current.some(m=>m.confirmed&&!memories.includes(m))
    previous.current=memories
    if(invalid){
      device?.forget()
      if(connected){session.end();toast('已结束通话，避免沿用修改前的内容。请重新开始。')}
    }
  },[memories])
  const pending=memories.filter(m=>!m.confirmed).length
  const names={moment:'留下这句话',story:'今天想讲哪段往事？',review:'一起记住这件事',memory:'记忆库',settings:'分身设置',scene:'见面环境',history:'本次对话',about:'本机服务'}
  const toggle=id=>{
    if(session.story&&id==='memory'){toast('请先核对或结束这段讲述');return}
    if(session.story||id==='story')session.disableMic()
    setPanel(p=>p===id?'':id)
  }
  useEffect(()=>()=>clearTimeout(hide.current),[])
  useEffect(()=>{setFlat(false)},[age])
  useEffect(()=>{
    if(panel){modal.current?.showModal();modal.current?.scrollTo(0,0)}
    else modal.current?.close()
    const key=e=>{if(e.key==='Escape'){if(panel)setPanel('');else setFull(false)}}
    document.addEventListener('keydown',key)
    return ()=>document.removeEventListener('keydown',key)
  },[panel])
  useEffect(()=>{if(session.keyboard)inputRef.current?.focus()},[session.keyboard])
  const working=health.llm&&health.tts&&health.asr
  const routeName=[speech&&assist?'云端听写和接话':speech?'云端听写':assist?'云端接话':'',providerName[vendor]].filter(Boolean).join(' · ')
  const stageName=scenes.find(([key])=>key===scene)[1]
  const submit=e=>{e.preventDefault();if(input.trim()){session.send(input);setInput('')}}
  const finish=()=>{session.end();setInput('');setFull(false);toast('本次通话已结束')}
  const options=<div className="cut-box">
    <strong>对话方式</strong>
    {!health.tts&&deviceVoice()&&<label className="us-learn"><input type="checkbox" checked={narration} disabled={connected||!!vendor} onChange={e=>setNarration(e.target.checked)}/>设备朗读 · 系统音色，非本人原声</label>}
    {remote?<><small>自选 Cloudflare Workers AI。仅本次进入见面有效。开启后相关内容由云端处理，退出见面后关闭。切换前请先挂断。</small>
      {!demo&&<details className="cut-box"><summary>授权合成音色</summary>
        <small>仅使用为当前账号和这份档案单独开通的音色。开启后，本次通话中需要合成的回复文字（含往事）会发给所选服务，可能按量计费。录音和照片不会随请求发送，挂断自动关闭。</small>
        {!slot?<small>先手动同步这份档案，再检查音色。</small>:<>
          <button type="button" disabled={checking||connected} className="us-outline" onClick={async()=>{
            setChecking(true);setVendor('')
            try{setVoices(await remote('speech',{slot},new AbortController().signal))}
            catch{setVoices(null);toast('无法查询音色，请稍后重试')}finally{setChecking(false)}
          }}>{checking?'正在查询…':'检查已开通的音色'}</button>
          {voices?.length===0&&<small>这份档案尚未开通音色，仍可用原声片段和字幕。</small>}
          {voices?.length>0&&<label>本次允许发送回复并合成语音<select disabled={connected} value={vendor} onChange={e=>{setNarration(false);setVendor(e.target.value)}}>
            <option value="">关闭</option>{voices.map(v=><option key={v} value={v}>{providerName[v]}</option>)}
          </select></label>}
        </>}
      </details>}
      <label className="us-learn"><input type="checkbox" checked={assist} disabled={connected} onChange={e=>{setAssist(e.target.checked);setHints([])}}/>云端接话 · Gemma</label>
      <small>发送当前闲聊、上轮云端对话（最多一问一答）、表达偏好和本次勾选的说法。个人往事检索仍在本机处理。</small>
      {assist&&approved.length>0&&<details className="cut-box"><summary>让云端参考说话口吻（可选）</summary>
        <small>最多勾选两句。仅下方你勾选的原文会随接话请求发给 Cloudflare，请避开私人信息。挂断后清空选择。</small>
        {approved.map(m=>{
          const chosen=voiceHints.some(v=>v.id===m.id&&v.text===m.text)
          return <label className="us-learn" key={m.id}><input type="checkbox" checked={chosen}
            disabled={connected||(!chosen&&voiceHints.length>=2)}
            onChange={()=>setHints(old=>chosen?old.filter(x=>x.id!==m.id):[...old,{id:m.id,text:m.text}])}/>{m.text}</label>
        })}
      </details>}
      <label className="us-learn"><input type="checkbox" checked={speech} disabled={connected} onChange={e=>setSpeech(e.target.checked)}/>云端听写 · Whisper</label>
      <small>开启麦克风后按停顿发送每段语音，最长 30 秒。请确认在场人员知情。每日试用上限为每账号 45 次接话、30 段听写，受全站额度限制。</small>
    </>:<small>当前只在本机处理。登录后可选择云端接话和麦克风听写。</small>}
  </div>
  const alert=note&&<div className="us-alert" role="status">{note}</div>
  return <div className={'us-app'+(full?' immersive':'')}>
    <header className="us-header">
      <a href={home} className="us-logo" aria-label="UploadSoul"><Logo size="sm" variant="dark"/></a>
      <nav>
        <button className="us-current" onClick={()=>setPanel('')}><Video/> 见面</button>
        <button onClick={()=>toggle('memory')}><BookOpen/> 记忆库{pending>0&&<b>{pending}</b>}</button>
        <button onClick={()=>toggle('settings')}><Settings2/> 分身设置</button>
      </nav>
      <div className="us-meta"><button onClick={()=>toggle('about')}><i className={working?'online':''}/>{routeName||(working?'本机运行':'服务状态')}<ChevronDown size={14}/></button></div>
    </header>
    <section className="us-stage">
      <img className="us-back" key={scene} alt="" src={import.meta.env.BASE_URL+'reunion/'+scene+'.png'}/>
      {picked?.static?<img className="us-frame" src={picked.original||picked.src} alt={name}/>:
       picked?<Portrait image={picked} track={picked.track} motion={profile.motion} speaking={phase==='speaking'} level={session.level} round={session.round} emotion={session.emotion} listening={phase==='hearing'} onUnavailable={()=>setFlat(true)}/>:
        <button type="button" className="us-monogram" onClick={()=>toggle('settings')}>
          <span style={{'--level':session.level}}>{Array.from(name)[0]}</span>{!connected&&<small>添加形象</small>}
        </button>}
      <div className="us-shadow"/>
      <div className="us-top">
        <div><div className="us-identity"><h1>{name}</h1><span>AI {demo?'虚构体验':personaTypes[data.type].tag}</span></div>
          <div className="us-status">{connected?<><AudioLines size={16}/>{labels[phase]==='正在倾听'&&!session.mic?'文字交流':labels[phase]} · {pad(Math.floor(seconds/60))}:{pad(seconds%60)}</>:<>{picked?picked.name+' · '+origin:'语音模式'}{health.tts||narration?' · 合成音色':''}</>}{flat||picked?.static?' · 静态预览':''}</div>
        </div>
        <div className="us-topbtn">
          <button className="us-glass us-scene" onClick={()=>toggle('scene')}><ImageIcon/>{stageName}<ChevronDown size={14}/></button>
          <Button className="us-glass" label={full?'退出沉浸模式':'沉浸模式'} onClick={()=>setFull(!full)}>{full?<Shrink/>:<Expand/>}</Button>
        </div>
      </div>
      <div className="us-controls">
        {demo&&!connected&&<div className="us-caption">这次见面不会写入个人档案。试着问「海棠书社是什么时候开的？」再问「后来呢？」</div>}
        {session.story&&<div className="story-live">{session.story.topicKey||session.story.episode.stage} · {session.story.text?'已记入待确认草稿':'正在听你讲'}{speech?' · 云端听写':''}{vendor?' · '+providerName[vendor]:''}</div>}
        {connected&&!session.story&&routeName&&<small className="us-cloud-mode">{routeName}</small>}
        {connected&&cc&&session.caption&&<div className="us-caption" aria-live="polite">{phase==='thinking'?'我 · ':''}{session.caption}</div>}
        {session.keyboard&&<form className="us-chat" onSubmit={submit}><input ref={inputRef} maxLength={400} placeholder={'跟'+name+'说句话…'} value={input} onChange={e=>setInput(e.target.value)} aria-label="文字消息"/><button aria-label="发送" disabled={!input.trim()}><ArrowUp size={21}/></button></form>}
        <div className="us-dock">
          {!connected?<><Button className="us-glass" label="选择形象" onClick={()=>toggle('settings')}><Settings2/></Button>
            <button className="us-start" onClick={()=>session.begin(Boolean(health.asr||speech))}><Video size={23} fill="currentColor"/>{health.asr||speech?'开始通话':'开始交流'}</button>
            <Button className="us-glass" label="文字交流" onClick={()=>session.begin(false)}><Keyboard/></Button></>:<>
            <Button label={session.mic?'关闭麦克风':'开启麦克风'} className="us-glass" active={!session.mic} onClick={session.toggleMic}>{session.mic?<Mic/>:<MicOff/>}</Button>
            <Button label={session.muted?'恢复声音':'静音'} className="us-glass" active={session.muted} onClick={session.toggleMute}>{session.muted?<VolumeX/>:<Volume2/>}</Button>
            <Button label="挂断" className="us-end" onClick={finish}><PhoneOff fill="currentColor"/></Button>
            <Button label="文字交流" className="us-glass" active={session.keyboard} onClick={session.toggleKeyboard}><Keyboard/></Button>
            <Button label="本次对话" className="us-glass" onClick={()=>toggle('history')}><MessageCircle/></Button>
            </>}
        </div>
        {connected?<div className="us-inline">
          <button onClick={()=>setCC(!cc)}><Captions size={16}/>{cc?'关闭字幕':'显示字幕'}</button>
          {['thinking','speaking','loading'].includes(phase)&&<button onClick={session.stop}><Pause size={14}/>打断</button>}
          {!session.story&&phase==='ready'&&!input.trim()&&<button onClick={session.startTopic}>你起个话题</button>}
          {session.story?<button className="story-open" onClick={()=>{session.disableMic();session.stop();if(session.story.text)toggle('review');else session.endStory(null)}}>{session.story.text?'核对这段':'结束讲述'}</button>:
            recentDraft&&!input.trim()&&phase==='ready'&&<button className="story-open" onClick={()=>editMoment(recentDraft)}>留住这句</button>}
          {!session.story&&<button onClick={()=>toggle('memory')}><NotebookPen size={14}/>记忆{pending?' · '+pending:''}</button>}
        </div>:<><div className="us-inline"><ShieldCheck size={14}/>{routeName||(health.tts?'本机处理 · 手动同步':narration?'设备本地朗读 · 文字输入':'文字交流 · 可在分身设置中选择云端服务')}</div></>}
      </div>
      {!panel&&alert}
    </section>
    <footer className="us-footer"><button onClick={()=>{if(connected)session.end();back()}}><ArrowLeft size={16}/>{demo?'返回试聊':connected?'挂断并返回档案':'我的分身'}</button>
      <span>UploadSoul · 传灵</span><button onClick={()=>toggle('about')}><i/>{working?'服务状态':'检查服务'}</button></footer>
    <dialog ref={modal} className="us-panel" aria-label={names[panel]} onCancel={()=>setPanel('')} onClick={e=>{if(e.target===modal.current)setPanel('')}}>
      <div className="us-inner">
        <div className="us-heading"><h2>{names[panel]}</h2><Button label="关闭" onClick={()=>setPanel('')}><X/></Button></div>
        {panel==='moment'&&moment&&<StoryReview demo={demo} entry={moment} end={finishMoment}/>}
        {panel==='memory'&&<div className="us-row"><button className="us-outline" disabled={!!input.trim()} onClick={()=>toggle('story')}>讲一段往事</button><small>可选，想起什么再说</small></div>}
        {panel==='story'&&<StoryStart demo={demo} list={memories} voice={Boolean(health.asr||speech)} begin={(entry,previous)=>{setPanel('');session.beginStory(entry,previous)}}/>}
        {panel==='review'&&session.story&&<StoryReview demo={demo} entry={session.story} end={value=>{setPanel('');session.endStory(value)}}/>}
        {panel==='memory'&&<MemoryPanel personType={data.type} connected={connected} health={health} list={memories} change={list=>update({memories:list})} toast={toast}/>}
        {panel==='settings'&&<>{options}<Settings demo={demo} data={data} connected={connected} health={health} toast={toast} update={update}/></>}
        {panel==='scene'&&<><p className="us-hint">换个地方坐坐。形象与记忆都会保留。</p>{scenes.map(([k,t])=><button key={k} className="us-location" aria-pressed={k===scene} onClick={()=>{update({scene:k});setPanel('')}}><img src={import.meta.env.BASE_URL+'reunion/'+k+'.png'} alt=""/><span>{t}{k===scene&&<Check size={18}/>}</span></button>)}</>}
        {panel==='history'&&<Transcript memories={memories} messages={session.messages} name={name} remember={replacement=>{
          update({memories:revise(memories,{...replacement,id:newId()})})
          toast('已记入说话习惯，可在记忆库修改')
        }}/>}
        {panel==='about'&&<>{options}<p className="us-hint">面部以照片构建三维网格，口型跟随播放声音。示范人物为虚构形象，合成音色并非本人原声。</p>
          <div className="us-row us-rowline">本机语义学习<small>{profile.learnOnDevice?'已开启':'可在整理资料的试聊中开启'}</small></div>
          {[['llm','中文对话 · Qwen3'],['asr','语音识别 · SenseVoice'],['tts','语音合成 · VITS'],['portrait','照片定位 · MediaPipe']].map(([k,v])=><div className="us-row us-rowline" key={k}>{v}<small>{health[k]?'已连接':'未连接'}</small></div>)}
          <p className="us-hint">没有连接本机服务时，可使用文字和已保存的记忆进行基础交流。未开启可选云服务时，通话仅在本机处理。</p></>}
        {panel&&alert}
      </div>
    </dialog>
  </div>
}
