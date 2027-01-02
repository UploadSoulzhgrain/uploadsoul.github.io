import React,{useMemo,useState} from 'react'
import {chatRows,collectChat} from './learning'

export default function ChatImport({list,change,toast}){
  const [text,setText]=useState(''),[who,setWho]=useState(''),[mode,setMode]=useState('style')
  const rows=useMemo(()=>chatRows(text),[text])
  const names=[...new Set(rows.map(r=>r.name))]
  const candidates=useMemo(()=>who?collectChat(rows,who,mode,list):[],[rows,who,mode,list])
  return <details className="us-import-chat" data-unsaved={Boolean(text.trim())}>
    <summary>从聊天记录学习</summary>
    <p>每行用“名字：内容”。只粘贴获准使用的片段，去掉隐私信息和 AI 回答。选中本人后，逐条确认才会用于对话。</p>
    <textarea aria-label="聊天片段" rows={4} maxLength={24000} value={text} onChange={e=>{setText(e.target.value);setWho('')}}
      placeholder={'小林：到家了吗？\n阿兰：到啦，你早点歇着。'}/>
    {text&&<><label>哪位是本人？<select value={who} onChange={e=>setWho(e.target.value)}>
      <option value="">选择说话人</option>
      {names.map(n=><option key={n} value={n}>{n}</option>)}
    </select></label>
      <div className="us-prompts">
        <button aria-pressed={mode==='style'} onClick={()=>setMode('style')}>学原话</button>
        <button aria-pressed={mode==='story'} onClick={()=>setMode('story')}>收录往事</button>
      </div>
      <p>{mode==='style'?'保存紧邻的上一句和本人回应。相似提问可以沿用原话，每条回应限 100 字。':'只收录本人说的话，每条限 3000 字。'}每次最多 80 条，重复内容自动跳过。</p>
      {who&&candidates.length>0&&<blockquote>{candidates.at(-1).cue&&<div>当我说「{candidates.at(-1).cue}」</div>}{candidates.at(-1).text}</blockquote>}
      <div className="us-row"><button onClick={()=>{setText('');setWho('')}}>清空</button>
        <button className="us-primary" disabled={!candidates.length} onClick={e=>{
          change([...candidates,...list]);setText('');setWho('');e.currentTarget.closest('details').open=false
          toast('已加入 '+candidates.length+' 条待确认资料')
        }}>加入待确认（{candidates.length}）</button></div>
    </>}
  </details>
}
