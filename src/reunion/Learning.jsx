import React,{useEffect,useMemo,useRef,useState} from 'react'
import {ArrowLeft,ArrowRight,BookOpen,Check,ChevronRight,Pause,RotateCcw,Send,Undo2} from 'lucide-react'
import {Link} from 'react-router-dom'
import Reunion from './Reunion.jsx'
import {useAuth} from '../contexts/AuthContext'
import Logo from '../components/common/Logo'
import {useDevice} from './useDevice.js'
import {converse} from '../engine/continuity.js'
import {revise,undoRevision,tendencies} from '../engine/decision.js'
import {prompts,sample} from '../engine/fixtures.js'
import {newId} from './personas.js'
import {reply} from './mind.js'
import {review} from './learning.js'
import './learning.css'


export function Learning({data,update,device,demo=false,startQuery,onAsk}){
  const {profile,memories}=data
  const enabled=profile.learnOnDevice===true
  const [input,setInput]=useState(demo?startQuery:'')
  const [asked,setAsked]=useState(demo?startQuery:'')
  const [busy,setBusy]=useState(false),[error,setError]=useState('')
  const [snapshot,setSnapshot]=useState(null)
  const [cue,setCue]=useState(''),[phrase,setPhrase]=useState(''),[editing,setEditing]=useState(false)
  const [lastChange,setLast]=useState(null),[notice,setNotice]=useState('')
  const field=useRef(),body=useRef()
  const stats=useMemo(()=>tendencies(memories),[memories])
  const current=snapshot?.rows===memories&&snapshot?.query===asked?snapshot:null
  const ticket=useRef(0)
  useEffect(()=>{
    if(!enabled)return
    let live=true
    const key=++ticket.current
    setBusy(true);setError('')
    const search=asked?device.search(memories,asked):device.learn(memories).then(report=>({report}))
    search.then(result=>{
      if(live&&ticket.current===key)setSnapshot({...result,query:asked,rows:memories})
    }).catch(err=>{if(live)setError(err.message)}).finally(()=>{if(live)setBusy(false)})
    return ()=>{live=false}
  },[enabled,device,asked,memories])
  function toggle(on){
    setError('');setBusy(false);setSnapshot(null)
    if(!on)device.forget()
    update({profile:{...profile,learnOnDevice:on}})
  }
  function ask(value){
    const query=value.trim()
    if(!query)return
    onAsk?.(query);setAsked(query);setInput(query);setNotice('');setEditing(false)
  }
  const before=asked&&reply(asked,profile,memories)
  const answer=asked&&converse(asked,profile,memories,[],current,data.touches)
  const refs=answer?answer.sources.map(id=>memories.find(m=>m.id===id&&m.confirmed)).filter(Boolean):[]
  const example=refs.find(m=>m.kind==='style'&&m.cue)
  const last=memories.find(m=>m.id===lastChange)
  const start=()=>{
    setCue(example?.cue||asked||input);setPhrase('');setEditing(true)
    requestAnimationFrame(()=>{body.current?.scrollIntoView({block:'nearest'});if(!body.current?.contains(document.activeElement))field.current?.focus()})
  }
  function amend(e){
    e.preventDefault()
    if(!phrase.trim()||!cue.trim())return
    const next=revise(memories,{cue:cue.trim(),text:phrase.trim(),id:newId()})
    setLast(next[0].id);setEditing(false);setNotice('已记住新说法')
    update({memories:next})
    if(!asked){setAsked(cue.trim());setInput(cue.trim())}
  }
  function pause(m,active){
    setLast(m.id);setNotice(active?'已恢复这条资料':'已暂停这条资料，重新计算回答')
    update({memories:review(memories,m.id,active)})
  }
  const waiting=enabled&&(!current||busy)&&!error
  const recent=last||example
  const teaching=(editing?<form className="learn-teach" ref={body} onSubmit={amend}>
      <label>当我说<input aria-label="当我说" maxLength={400} required value={cue} onChange={e=>setCue(e.target.value)}/></label>
      <label>这个人平时会怎么回答？<textarea rows={2} ref={field} aria-label="熟悉的回答" required value={phrase} maxLength={100} placeholder="用你记得的原话或你确认的说法" onChange={e=>setPhrase(e.target.value)}/></label>
      <small>相同开头的应答会被替换。可在记忆里暂停或删除。</small>
      <div className="us-row"><button type="button" onClick={()=>setEditing(false)}>取消</button>
        <button className="us-primary" disabled={!phrase.trim()||!cue.trim()}><Check size={15}/>记住并重试</button></div>
    </form>:<button className="us-outline learn-change" disabled={waiting} onClick={start}>{example?'改成更像本人的说法':'教一句熟悉的回答'} <ChevronRight size={16}/></button>)
  return <div className="soul-learn">
    <div className="learn-bar">
      <span>{current&&enabled?current.report.examples+' 组应答 · '+current.report.facts+' 段记忆':enabled?'本机学习':'原文匹配'}</span>
      {enabled&&<button disabled={busy} onClick={()=>toggle(false)}>关闭语义学习</button>}
    </div>
    {!enabled&&<div className="learn-intro">
      <p>让分身认出不同问法，学会在相似情境下用熟悉的口吻回答。</p>
      <button className="us-primary" onClick={()=>toggle(true)}>开启本机学习 <ArrowRight size={16}/></button>
      <small>首次下载约 37 MB。学习在浏览器完成，无需显卡。资料不会发给模型服务商。</small>
    </div>}
    {waiting&&<p className="learn-wait" role="status">正在本机整理已确认的记忆，首次运行需加载模型…</p>}
    {error&&<div className="learn-warn" role="alert">{error} 现在按原文匹配。<button onClick={()=>toggle(false)}>返回基础模式</button></div>}
    <form className="learn-ask" onSubmit={e=>{e.preventDefault();ask(input)}}>
      <input aria-label="试聊内容" maxLength={400} value={input} placeholder="试试平常会说的一句话" onChange={e=>setInput(e.target.value)}/>
      <button aria-label="试着问一句" className="us-primary" disabled={!input.trim()||waiting}><Send size={16}/></button>
    </form>
    {demo&&<div className="learn-presets">{prompts.map(q=><button key={q} onClick={()=>ask(q)} aria-pressed={q===asked}>{q}</button>)}</div>}
    {notice&&<small role="status">{notice}</small>}
    {!waiting&&answer&&<div className="learn-results" aria-live="polite">
      <small>我说　{asked}</small>
      {enabled&&current&&<div className="learn-before"><small>原文匹配</small><p>{before.text}</p></div>}
      <div className="learn-now"><small>{profile.name} · {answer.method||'简短回应'}</small><p data-answer>{answer.text}</p></div>
      {teaching}
      {refs.slice(0,3).map(m=><div className="learn-proof" key={m.id}>
        <small><BookOpen size={13}/> {m.origin} · 第 {m.revision||1} 版</small>
        {m.cue&&<p>当我说「{m.cue}」</p>}
        <p>{m.text}</p>
        <div className="learn-links">
          <button onClick={()=>pause(m,false)}><Pause size={13}/>暂停这条</button>
          {m.previous&&m.kind==='style'&&<button onClick={()=>{
            update({memories:undoRevision(memories,m.id)});setNotice('已恢复上一个说法')
          }}><Undo2 size={14}/>撤销上次纠正</button>}
        </div>
      </div>)}
      {refs.length===0&&<small>没有引用个人资料</small>}
    </div>}
    {recent&&!recent.confirmed&&<button className="learn-restore" onClick={()=>pause(recent,true)}><RotateCcw size={13}/>恢复刚暂停的资料</button>}
    {!answer&&teaching}
    {stats.count>0&&<small>已确认的应答中，{stats.asks} 句会追问，典型长度为 {stats.median} 字。{stats.listen?'倾向先听对方说。':''}{stats.short?'偏好短句。':''}</small>}
    {demo&&<details className="learn-corpus"><summary>查看本例全部资料</summary>{memories.map(m=><div key={m.id}>
      <p>{m.cue&&'我说「'+m.cue+'」　'}{m.text}</p>
      <button onClick={()=>pause(m,!m.confirmed)}>{m.confirmed?'暂停':'恢复'}</button>
    </div>)}</details>}
  </div>
}

export function LearningDemo(){
  const {session}=useAuth()
  const [room,setRoom]=useState(null)
  const [model,setModel]=useState({}),[loading,setLoading]=useState(false),[cloudError,cloudNote]=useState('')
  async function showSample(i){
    if(model[i]||loading)return
    setLoading(true);cloudNote('')
    try{
      const base=import.meta.env.VITE_MEMORY_ORIGIN||'https://uploadsoul-memory.kingsleyzhang2011.workers.dev'
      const r=await fetch(base+'/v1/sample',{method:'POST',body:JSON.stringify({person:i,line:0}),
        headers:{'Content-Type':'application/json'},credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(15000)})
      if(r.status===429)throw Error('今天的示例额度已用完，可以继续在本机试聊。')
      if(!r.ok)throw Error('云端暂不可用，本机试聊不受影响。')
      const result=await r.json()
      setModel(prev=>({...prev,[i]:result.text}))
    }catch(e){cloudNote(e.name==='Error'?e.message:'稍后再试，本机学习仍然可用。')}
    finally{setLoading(false)}
  }
  const [people,setPeople]=useState(()=>[sample(0),sample(1)])
  const [idx,setIdx]=useState(0)
  const data=people[idx],device=useDevice(idx)
  const [enabled,setEnabled]=useState(false)
  const [query,setQuery]=useState(prompts[0])
  function update(patch){
    if(patch.profile)setEnabled(patch.profile.learnOnDevice===true)
    setPeople(prev=>prev.map((person,i)=>i===idx?{...person,...patch}:person))
  }
  if(room)return <Reunion key={'demo'+idx} data={room} setData={setRoom} health={{}} home="/" device={device}
    account={session} back={()=>setRoom(null)} demo/>
  function meet(){
    const story=(text,eventDate)=>({id:newId(),text,eventDate,topicKey:'海棠书社',origin:'虚构故事',kind:'story',confirmed:true,createdAt:Date.now()})
    setRoom({...data,age:idx?'older':'none',profile:{...data.profile,learnOnDevice:enabled,initiative:'active',
      style:idx?'温暖健谈':'自然简短',responseMode:idx?'solve':'listen'},memories:[
        ...data.memories,story('街角的小屋挂上了书社的牌子。','1989'),story('书社搬到了南边的大院里。','1997'),
        {id:newId(),kind:'recent',text:'我准备去面试。',origin:'虚构近况',createdAt:Date.now()-86400000*4,confirmed:true}
      ]})
  }
  return <div className="us-app studio learn-demo">
    <div className="studio-top"><Link to="/studio/"><Logo size="sm"/></Link><Link to="/studio/"><ArrowLeft size={16}/>我的分身</Link></div>
    <div className="studio-grid">
      <aside style={{backgroundImage:"url('"+import.meta.env.BASE_URL+"reunion/"+data.scene+".png')"}}>
        <div className="studio-heading"><h2>同一句话，<br/>两种牵挂</h2><p>换个人聊，改一句回答，再换个问法。</p></div>
      </aside>
      <div className="us-panel studio-sheet">
        <div className="studio-scroll">
          <div className="studio-row"><h1>试聊</h1><small>虚构人物 · 刷新后重置</small></div>
          <div className="learn-switch">{people.map(({profile},i)=><button key={i} aria-pressed={idx===i}
            onClick={()=>setIdx(i)}>{profile.name}</button>)}</div>
          <details className="learn-cloud">
            <summary>看看两个人怎么接话 · 云端文字示例</summary>
            <p>我今天累坏了，晚饭还没顾上吃。</p>
            <small>向 Cloudflare 发送示例编号，比较两种表达偏好。不发送自定义内容。</small>
            {people.map(({profile},i)=><div key={i} className="learn-cloud-line">
              <strong>{profile.name} · {i?'爽朗健谈':'朴实简短'}</strong>
              {model[i]?<p>{model[i]}</p>:<button className="us-outline" disabled={loading} onClick={()=>showSample(i)}>生成回答</button>}
            </div>)}
            {cloudError&&<small role="alert">{cloudError}</small>}
          </details>
          <Learning key={idx} startQuery={query} onAsk={setQuery} data={{...data,profile:{...data.profile,learnOnDevice:enabled}}} demo update={update} device={device}/>
        </div>
        <div className="studio-finish"><div className="studio-row"><button type="button" className="us-outline" onClick={meet}>和{data.profile.name}见面</button><Link className="us-primary" to="/studio/">创建自己的分身 <ArrowRight size={16}/></Link></div></div>
      </div>
    </div>
  </div>
}
