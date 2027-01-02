import React,{useState,useRef,useEffect} from 'react'
import {Mic,Square,Upload,Check,Trash2} from 'lucide-react'
import {toMedia,transcribe} from './attachments'
import VoiceCutter,{Opening} from './VoiceCutter.jsx'
import {newId} from './personas'

export function RecordClip({onFile,toast,disabled,limit=30}){
  const recorder=useRef(null)
  const [time,setTime]=useState(0),[waiting,setWaiting]=useState(false)
  const mounted=useRef(false)
  useEffect(()=>{
    mounted.current=true
    return ()=>{
      mounted.current=false
      const item=recorder.current
      if(!item)return
      item.rec.onstop=null
      if(item.rec.state==='recording')item.rec.stop()
      clearInterval(item.timer)
      item.stream.getTracks().forEach(t=>t.stop())
    }
  },[])
  async function start(){
    if(recorder.current){if(recorder.current.rec.state==='recording')recorder.current.rec.stop();return}
    setWaiting(true)
    let stream
    try{
      stream=await navigator.mediaDevices.getUserMedia({audio:true})
      if(!mounted.current){stream.getTracks().forEach(t=>t.stop());return}
      const rec=new MediaRecorder(stream)
      const chunks=[]
      rec.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)}
      const item={rec,stream}
      rec.onstop=()=>{
        clearInterval(item.timer)
        stream.getTracks().forEach(t=>t.stop())
        recorder.current=null
        if(!mounted.current)return
        setTime(0)
        if(!chunks.length)return toast('没有录到声音，请再试一次')
        const type=rec.mimeType.split(';')[0]
        const ext=type==='audio/mp4'?'m4a':type.split('/')[1]
        onFile(new File(chunks,'口述-'+new Date().toLocaleTimeString('zh-CN')+'.'+ext,{type}))
      }
      rec.start()
      recorder.current=item
      setTime(1)
      const started=Date.now()
      item.timer=setInterval(()=>{
        const seconds=Math.floor((Date.now()-started)/1000)
        if(seconds>=limit&&rec.state==='recording')rec.stop()
        else setTime(seconds+1)
      },1000)
    }catch{
      stream?.getTracks().forEach(t=>t.stop())
      toast('录音未开启，请允许麦克风权限或选择已有文件')
    }finally{if(mounted.current)setWaiting(false)}
  }
  return <button type="button" className="us-outline" disabled={waiting||(disabled&&!time)} onClick={start}>
    {time?<><Square size={15}/>停止录音 {time}s</>:<><Mic size={16}/>{waiting?'等待麦克风':'现场录音'}</>}
  </button>
}

export default function VoiceLibrary({data,update,toast,connected,canTranscribe}){
  const [removing,setRemoving]=useState(null)
  const [busy,setBusy]=useState(false)
  const {voices,reference}=data
  const [analyzing,setAnalyzing]=useState(false)
  const task=useRef()
  useEffect(()=>()=>task.current?.abort(),[])
  async function analyze(v){
    setAnalyzing(true)
    const ctl=new AbortController()
    task.current=ctl
    const ctx=new AudioContext()
    try{
      const sample=await (await fetch(v.url,{signal:ctl.signal})).blob()
      const {duration}=await ctx.decodeAudioData(await sample.arrayBuffer())
      if(duration<1||duration>60)throw Error('请选择 1 到 60 秒的单人普通话录音')
      const transcript=await transcribe(sample,ctl.signal)
      const count=transcript.match(/[\u3400-\u9FFF]/g)?.length||0
      if(count<4)throw Error('没听清完整的普通话短句，请换一段录音')
      if(!ctl.signal.aborted){
        const speed=Math.round(count/duration*60)
        update({voices:voices.map(item=>item.id===v.id?{...item,transcript,speed}:item)})
      }
    }catch(e){if(!ctl.signal.aborted)toast(e.message||'请检查本机听写服务是否已开启')}
    finally{await ctx.close();setAnalyzing(false)}
  }
  async function append(file){
    if(!file)return
    if(!file.type.startsWith('audio/'))return toast('请选择一段语音录音')
    setBusy(true)
    try{
      const asset=await toMedia(file)
      const id=newId()
      update({voices:[{id,...asset},...voices],reference:reference||id})
      toast('已加入声音资料')
    }catch(err){toast(err.message)}finally{setBusy(false)}
  }
  return <div className="us-voice-bank">
    <h3>声音素材</h3>
    <p className="us-hint">保存一段本人独说的清晰录音。可录 30 秒，或上传 24 MB 以内的文件。可选择一段原声在见面时播放。原声参考不会自动克隆。</p>
    <div className="us-row">
      <label className="us-file"><Upload size={16}/>上传录音<input type="file" accept="audio/*" disabled={busy} onChange={e=>{append(e.target.files[0]);e.target.value=''}}/></label>
      {!connected&&<RecordClip disabled={busy} onFile={append} toast={toast}/>}
    </div>
    {!connected&&<VoiceCutter toast={toast} add={clip=>update({voices:[clip,...voices],reference:reference||clip.id})}/>}
    {voices.map(v=><article className="us-memo" key={v.id}>
      <small>{v.name}</small>
      <audio controls preload="metadata" src={v.url}/>
      <Opening clip={v} connected={connected} set={words=>{
        update({voices:voices.map(item=>words&&item.id===v.id?{...item,playOnOpening:true,verifiedLine:words}:
          item.playOnOpening?{...item,playOnOpening:false}:item)})
        toast(words?'将播放这段开场原声':'已停用原声开场')
      }}/>
      {v.verifiedLine&&<label className="us-learn"><input type="checkbox" checked={v.replayExact===true} disabled={connected}
        onChange={e=>update({voices:voices.map(x=>x.id===v.id?{...x,replayExact:e.target.checked}:x)})}/>学过的回答逐字命中「{v.verifiedLine}」时播放这句原声</label>}
      {v.transcript&&<><p>{v.transcript}</p><small>估计每分钟 {v.speed} 个汉字，含停顿。核对听写后再参考语速。</small></>}
      {!connected&&(canTranscribe||v.transcript)&&<div className="us-row">{!v.transcript?
        <button disabled={analyzing} onClick={()=>analyze(v)}>{analyzing?'正在听写…':'听写并估算语速'}</button>:
        <button onClick={()=>{
          const rate=Math.min(1.25,Math.max(.75,Math.round(v.speed/240*20)/20))
          update({profile:{...data.profile,rate}})
          toast('已调整合成语速，可用下方滑块修正')
        }}>参考此语速</button>}</div>}
      <div className="us-row"><button type="button" onClick={()=>update({reference:v.id})}>{reference===v.id?<><Check size={15}/>原声参考</>:'设为参考'}</button>
        {removing===v.id?<><button className="us-red" onClick={()=>{update({voices:voices.filter(a=>a.id!==v.id),reference:v.id===reference?null:reference});setRemoving(null)}}>确认移除</button><button onClick={()=>setRemoving(null)}>取消</button></>:
          <button type="button" aria-label="删除录音" onClick={()=>setRemoving(v.id)}><Trash2 size={15}/></button>}</div>
    </article>)}
  </div>
}
