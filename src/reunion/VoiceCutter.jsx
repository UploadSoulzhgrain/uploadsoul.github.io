import React,{useEffect,useMemo,useRef,useState} from 'react'
import {Check,Scissors} from 'lucide-react'
import {assess,rumbleFilter} from '../engine/acoustics.js'
import {cut,envelope,locate} from '../engine/segments.js'
import {wave} from './audio.js'
import {toMedia} from './attachments.js'
import {newId} from './personas.js'

const hz=24000
function Editor({sound,add,close,toast}){
  const [channel,setChannel]=useState(0),[range,setRange]=useState([0,Math.min(8,sound.duration)])
  const [clean,setClean]=useState(false)
  const [gain,setGain]=useState(1),[words,setWords]=useState(''),[checked,setChecked]=useState(false)
  const [busy,setBusy]=useState(false),[preview,setPreview]=useState('')
  const [start,end]=range
  const pcm=useMemo(()=>sound.getChannelData(channel),[sound,channel])
  const cuts=useMemo(()=>locate(pcm,sound.sampleRate),[pcm,sound])
  const bars=useMemo(()=>envelope(pcm),[pcm])
  const result=useMemo(()=>{
    try{
      const source=cut(pcm,sound.sampleRate,start,end,1)
      const filtered=clean?rumbleFilter(source.pcm,sound.sampleRate):source.pcm
      const part=cut(filtered,sound.sampleRate,0,filtered.length/sound.sampleRate,gain)
      const stats=assess(source.pcm,sound.sampleRate)
      return {...part,stats,blob:wave([part.pcm],sound.sampleRate,sound.sampleRate)}
    }catch(e){return {error:e.message}}
  },[pcm,start,end,gain,sound,clean])
  useEffect(()=>{
    if(!result.blob){setPreview('');return}
    const url=URL.createObjectURL(result.blob)
    setPreview(url)
    return ()=>URL.revokeObjectURL(url)
  },[result])
  function choose(a,b){
    setChecked(false);setRange([a,b])
  }
  async function keep(){
    if(!result.blob||!checked||busy)return
    setBusy(true)
    try{
      const track=await toMedia(new File([result.blob],'原声 '+start.toFixed(2)+'–'+end.toFixed(2)+' 秒.wav',{type:'audio/wav'}))
      add({id:newId(),...track,verifiedLine:words.trim(),sourceCut:{start,end,channel,gain:result.gain,rumbleFilter:clean}})
      setWords('');setChecked(false)
      toast('已保存选中的原声，可以继续选下一句')
    }catch(e){toast(e.message)}
    finally{setBusy(false)}
  }
  const total=sound.duration
  return <div className="cut-clip">
    <div className="us-row"><strong>原片 {total.toFixed(2)} 秒</strong><button disabled={busy} onClick={close}>换一段</button></div>
    {sound.numberOfChannels>1&&<label>提取声道<select value={channel} onChange={e=>{setChannel(+e.target.value);setChecked(false)}}>
      {Array.from({length:sound.numberOfChannels},(_,i)=><option key={i} value={i}>{['左声道','右声道'][i]||'声道 '+(i+1)}</option>)}
    </select></label>}
    <svg className="cut-wave" viewBox="0 0 540 76" preserveAspectRatio="none" role="img" aria-label="录音波形和选中的时间段">
      <rect x={540*start/total} width={Math.max(0,540*(end-start)/total)} height={76} fill="#ddaf6044"/>
      {bars.map((v,i)=><line key={i} x1={3*i+1} x2={3*i+1} y1={37-34*v} y2={39+34*v} strokeWidth="2" stroke={i/180>=start/total&&i/180<=end/total?'#714923':'#adb4ab'}/>)}
    </svg>
    {cuts.length>0?<><small>按停顿找到 {cuts.length} 段候选。请逐段确认说话人，弱声可能漏掉。</small>
      <div className="us-prompts cut-picks">{cuts.map((c,i)=>
        <button type="button" key={i} aria-pressed={start===c.start&&end===c.end} onClick={()=>choose(c.start,c.end)}>{c.start.toFixed(1)}–{c.end.toFixed(1)} 秒</button>)}</div></>:<small>没有明显停顿，请手动调整选区。</small>}
    <label className="us-range">开始<input aria-label="选段开始" type="range" min="0" max={total} step=".01" value={start} onChange={e=>choose(Math.min(+e.target.value,end-.25),end)}/>{start.toFixed(2)} 秒</label>
    <label className="us-range">结束<input aria-label="选段结束" type="range" min="0" max={total} step=".01" value={end} onChange={e=>choose(start,Math.min(total,Math.max(+e.target.value,start+.25)))}/>{end.toFixed(2)} 秒</label>
    <div className="us-prompts">{[1,2,4].map(g=><button key={g} aria-pressed={g===gain} onClick={()=>{setGain(g);setChecked(false)}}>{g===1?'原音量':'放大至多 '+g+' 倍'}</button>)}</div>
    {result.error?<p>{result.error}</p>:<>
      <small>选中 {(end-start).toFixed(2)} 秒 · 实际增益 {result.gain.toFixed(1)} 倍{result.clipped>.003?' · 原声有削波，请检查失真':''}</small>
      <div className="us-prompts"><button type="button" aria-pressed={clean} onClick={()=>{setClean(!clean);setChecked(false)}}>{clean?'低频风声已减弱 · 还原':'减弱低频风声'}</button>
        {preview&&<a download={clean?'选段-减弱风声.wav':'选段-原声.wav'} href={preview}>下载选段 WAV</a>}</div>
      <small>估计有声 {result.stats.seconds.toFixed(1)} 秒 · 最长连续 {result.stats.longest.toFixed(1)} 秒。{result.stats.warnings.join('。')||'请试听，确认没有背景音乐、风浪和其他人声。'}</small>
      {preview&&<audio controls src={preview} aria-label="选段试听"/>}
      <input aria-label="选段原话" placeholder="听到的原话（可稍后填）" maxLength={100} value={words} onChange={e=>setWords(e.target.value)}/>
      <label className="us-learn"><input type="checkbox" checked={checked} onChange={e=>setChecked(e.target.checked)}/>我已听过，这段只有目标人物说话且获准使用</label>
      <button className="us-primary" onClick={keep} disabled={!checked||busy}><Check size={15}/>仅保存选段</button>
    </>}
  </div>
}

export default function VoiceCutter({add,toast}){
  const [sound,setSound]=useState(),[busy,setBusy]=useState(false)
  const input=useRef(null)
  async function decode(e){
    const file=e.target.files[0];e.target.value=''
    if(!file)return
    if(file.size>96*1024*1024)return toast('请先剪成 96 MB 以内的片段')
    let ctx
    setBusy(true)
    try{
      ctx=new AudioContext({sampleRate:hz})
      const audio=await ctx.decodeAudioData(await file.arrayBuffer())
      if(audio.duration<.25||audio.duration>180)return toast('请选择 0.25 秒到 3 分钟的短片')
      setSound(audio)
    }catch{toast('无法解码音轨，请试试浏览器支持的 MP4、M4A 或 WAV')}
    finally{await ctx?.close();setBusy(false)}
  }
  return <details className="cut-box">
    <summary><Scissors size={16}/> 从视频或录音中剪出单人原声</summary>
    <small>原文件只在本机读取。选停顿，试听，再保存。重叠的人声无法在这里拆开。</small>
    {!sound?<button type="button" className="us-outline" disabled={busy} onClick={()=>input.current?.click()}>{busy?'正在提取音轨…':'选择本机短片或录音'}</button>:
      <Editor sound={sound} close={()=>setSound(null)} toast={toast} add={add}/>}
    <input type="file" hidden ref={input} accept="video/*,audio/*" onChange={decode}/>
  </details>
}

export function Opening({clip,set,connected}){
  const [words,setWords]=useState(clip.verifiedLine||clip.transcript?.slice(0,100)||'')
  if(clip.playOnOpening)return <div className="us-row"><span>见面时播放原声 · {clip.verifiedLine}</span>
    <button disabled={connected} onClick={()=>set(null)}>停用原声开场</button></div>
  if(connected)return null
  return <details className="cut-box">
    <summary>用这句原声开场</summary>
    <small>开始交流时会先播放整段录音。仅使用获准的单人短句。后续回答不会模仿这段声音。</small>
    <input aria-label="开场逐字稿" value={words} placeholder="请先核对录音原话" maxLength={100} onChange={e=>setWords(e.target.value)}/>
    <button className="us-outline" disabled={!words.trim()} onClick={()=>set(words.trim())}>确认原话并用作开场</button>
  </details>
}
