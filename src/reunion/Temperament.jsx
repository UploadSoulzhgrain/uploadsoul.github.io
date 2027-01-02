import React,{useMemo,useState} from 'react'
import {characterize,approaches,agenda,threads,converse} from '../engine/continuity.js'

import {situations} from '../engine/values.js'
import {newId} from './personas.js'
function Situations({memories,update}){
  const [kind,setKind]=useState(situations[0].id),[draft,setDraft]=useState('')
  const previous=memories.find(m=>m.kind==='style'&&m.situation===kind)
  const selected=situations.find(s=>s.id===kind)
  function submit(){
    if(!draft.trim())return
    const now=Date.now()
    const replacement={kind:'style',id:previous?.id||newId(),situation:kind,origin:'相处情境 · '+selected.title,
      text:draft.trim(),confirmed:true,createdAt:previous?.createdAt||now,reviewedAt:now,revision:(previous?.revision||0)+1}
    if(previous?.confirmed)replacement.previous={text:previous.text,origin:previous.origin,revision:previous.revision}
    update({memories:[replacement,...memories.filter(m=>m.id!==replacement.id)]})
    setDraft('')
  }
  return <details className="cut-box">
    <summary>遇到这些事，这个人会怎么说？</summary>
    <small>从记得的生活小事里，留下这个人的处事方式。确认后用于相似情境，可在记忆中暂停或删除。</small>
    <select aria-label="相处情境" value={kind} onChange={e=>{setKind(e.target.value);setDraft('')}}>
      {situations.map(s=><option key={s.id} value={s.id}>{s.title}</option>)}
    </select>
    <p>我说「{selected.example}」</p>
    {previous&&<small>{previous.confirmed?'已记住':'已暂停'} · {previous.text}</small>}
    <textarea maxLength={100} rows={2} aria-label="这个人的原话" placeholder="用你熟悉的口吻，写一句真实的回答" value={draft} onChange={e=>setDraft(e.target.value)}/>
    <button type="button" disabled={!draft.trim()} className="us-outline" onClick={submit}>{previous?'确认更新这句':'确认这句说法'}</button>
  </details>
}

const scenes=['手头的事弄得我心烦。','我今天有个好消息。','我有点累了。']
export default function Temperament({data,modify,update,connected}){
  const {profile,memories,touches}=data
  const [scene,setScene]=useState(0)
  const person=useMemo(()=>characterize(profile,memories),[profile,memories])
  const next=agenda(profile,memories,touches)[0]
  const paths=threads(memories).filter(t=>!t.who&&t.latest).slice(0,5)
  return <div className="soul-temper">
    <h3>相处方式</h3>
    <div className="us-fieldpair">
      <label>遇到烦心事<select aria-label="遇到烦心事" value={profile.responseMode||'auto'} onChange={e=>modify({responseMode:e.target.value})}>
        <option value="auto">从平常的对话学</option>
        {approaches.map(row=><option key={row.value} value={row.value}>{row.label}</option>)}
      </select></label>
      <label>什么时候开口<select aria-label="什么时候开口" value={profile.initiative||'normal'} onChange={e=>modify({initiative:e.target.value})}>
        <option value="quiet">先听我说</option><option value="normal">见面时问候</option><option value="active">也会主动找话题</option>
      </select></label>
    </div>
    <div className="temper-reading">
      <small>{person.empirical?'从已确认的回答中观察到':'当前倾向'} · {person.count} 组应答</small>
      <strong>{person.label}{person.brief?'，偏好短句':''}{person.noQuestion?'，少追问':''}</strong>
      {person.tag&&<p>常用开头「{person.tag}」，在 {person.tagIds.length} 种回答里出现。</p>}
      <div className="us-prompts">{['烦心事','好消息','累了'].map((label,i)=><button type="button" key={label} aria-pressed={i===scene} onClick={()=>setScene(i)}>{label}</button>)}</div>
      <p>{converse(scenes[scene],profile,memories).text}</p>
      <small>上面这句是对「{scenes[scene]}」的本机试答。示例不会写入记忆。</small>
    </div>
    {profile.initiative==='active'&&<small>仅限见面中。对话停顿 18 秒后，最多主动接一次。正在打字、要求暂停或话题敏感时不打扰。</small>}
    {!connected&&<Situations memories={memories} update={update}/>}
    <details className="cut-box">
      <summary>还惦记什么</summary>
      <p>{next?.text||'目前没有适合主动聊起的事。'}</p>
      {paths.map(t=><small key={t.subject}>{t.subject} · {t.records.length} 条　{t.active?'等你讲后续':'已有近况或暂不追问'}</small>)}
      <small>可在记忆里对单条资料设为「不主动提」。主动聊过的事，三天内不会再次主动提起。</small>
    </details>
  </div>
}
