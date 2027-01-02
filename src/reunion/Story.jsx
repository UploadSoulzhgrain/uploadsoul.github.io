import React,{useState} from 'react'
import {blankDetails,chapters,lastStories} from '../engine/episodes.js'
import {newId} from './personas.js'
import './story.css'

export function StoryFields({value,onChange}){
  const edit=key=>e=>onChange({...value,[key]:e.target.value})
  return <div className="story-fields">
    <label>哪段日子<select value={value.stage} onChange={edit('stage')}>{chapters.map(k=><option key={k}>{k}</option>)}</select></label>
    <label>记得的小习惯<textarea maxLength={160} rows={2} placeholder="如 每次过马路，都把我牵到靠里的一侧" value={value.habit} onChange={edit('habit')}/></label>
    <label>这个人当时的原话<input maxLength={100} placeholder="记不准可以留空" value={value.quote} onChange={e=>onChange({...value,quote:e.target.value,cue:e.target.value.trim()?value.cue:''})}/></label>
    {value.quote.trim()&&<label>以后我说哪句话时，用这句原话回答？<input maxLength={100} placeholder="可选，留空仅用于回忆" value={value.cue} onChange={edit('cue')}/></label>}
  </div>
}

export function StoryStart({list,begin,voice,demo}){
  const [stage,setStage]=useState(chapters[0]),[topic,setTopic]=useState('')
  const topics=lastStories(list)
  const start=previous=>begin({kind:'story',id:newId(),origin:'见面时讲述',narrator:'我',text:'',createdAt:Date.now(),
    confirmed:false,episode:blankDetails(previous?.episode.stage||stage),topicKey:previous?.topicKey||topic.trim()},!!previous)
  return <div className="story-start">
    {topics.length>0&&<div className="story-last"><small>上回讲到</small>
      {topics.map(m=><button key={m.id} type="button" onClick={()=>start(m)}><span>接着讲「{m.topicKey}」</span><span aria-hidden="true">→</span></button>)}</div>}
    <p>一回讲一件小事。可以从一条路、一顿饭、一个熟悉的小动作开始。</p>
    <div className="story-period">{chapters.map(k=><button type="button" key={k} aria-pressed={stage===k} onClick={()=>setStage(k)}>{k}</button>)}</div>
    <label>给这段往事起个名字<input maxLength={18} value={topic} onChange={e=>setTopic(e.target.value)} placeholder="例如 放学回家的路"/></label>
    <button className="us-primary" onClick={()=>start()}>开始讲述</button>
    <small>{voice?'可用麦克风讲，也可以打字。':'可打字讲述。启用听写后也能说给分身听。'}{demo?'这次是试聊，返回后清空。':'讲述先存成待确认草稿，挂断后可在记忆库整理。'}分身说的话不会写进往事。</small>
  </div>
}

export function StoryReview({entry,end,demo}){
  const [draft,set]=useState(entry)
  const patch=values=>set(prev=>({...prev,...values}))
  const [remove,confirm]=useState(false)
  const {episode}=draft
  return <form className="story-start" onSubmit={e=>{
    e.preventDefault()
    if(!draft.text.trim())return
    const details=Object.fromEntries(Object.entries(episode).map(([k,v])=>[k,v.trim()]))
    end({...draft,text:draft.text.trim(),episode:details,topicKey:draft.topicKey.trim(),confirmed:true,reviewedAt:Date.now()})
  }}>
    <small>{demo?'仅供体验，离开试聊后会清空。':'只保留你核对过的内容。'}讲述者是你，可以随时在记忆库修改或暂停。</small>
    <div className="us-fieldpair">
      <label>话题名称<input maxLength={18} value={draft.topicKey} placeholder="下次接着讲" onChange={e=>patch({topicKey:e.target.value})}/></label>
      <label>发生年份<input inputMode="numeric" maxLength={4} pattern="[12][0-9]{3}" value={draft.eventDate||''} placeholder="可留空" onChange={e=>patch({eventDate:e.target.value})}/></label>
    </div>
    <label>我讲的往事<textarea rows={4} required maxLength={3000} value={draft.text} onChange={e=>patch({text:e.target.value})}/></label>
    <StoryFields value={episode} onChange={v=>patch({episode:v})}/>
    <label className="us-learn"><input type="checkbox" checked={!!draft.noPrompt} onChange={e=>patch({noPrompt:e.target.checked})}/>以后不主动提起</label>
    <button type="submit" className="us-primary" disabled={!draft.text.trim()}>确认记住这段往事</button>
    <div className="us-row"><button type="button" onClick={()=>end({...draft,text:draft.text.trim()||entry.text,confirmed:false})}>先留作草稿</button>
      {remove?<button type="button" className="us-red" onClick={()=>end(null)}>确认丢弃讲述</button>:<button type="button" onClick={()=>confirm(true)}>丢弃这段</button>}</div>
  </form>
}
