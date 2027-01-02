import React,{useEffect,useRef,useState} from 'react'
import {bestFrame} from '../engine/portrait.js'
import {Film,Check} from 'lucide-react'

// Keep only the selected frame and optional relative rotations. Never upload the clip.
export default function FramePicker({onPick,disabled,toast,animate}){
  const [url,setUrl]=useState('')
  const [duration,setDuration]=useState(0),[time,setTime]=useState(0)
  const [zoom,setZoom]=useState(1),[left,setLeft]=useState(50),[top,setTop]=useState(50)
  const [seeking,setSeeking]=useState(false)
  const [motion,setMotion]=useState(false)
  const ref=useRef()
  const [scanning,scan]=useState(''),[proposal,propose]=useState('')
  const batch=useRef(0)
  useEffect(()=>()=>{batch.current++},[])
  async function pickBest(){
    const video=ref.current
    if(video.readyState<2||video.seeking||scanning)return
    const id=++batch.current
    const current=()=>id===batch.current&&ref.current===video
    scan('正在加载本机模型…');propose('')
    try{
      const chosen=await bestFrame({video,zoom,left,top},current,(n,total)=>scan('比较画面 '+n+' / '+total))
      if(!current())return
      if(chosen===null)propose('这段没有清楚的单人正脸，可以放大或手动选帧。')
      else{setTime(chosen);propose('建议第 '+chosen.toFixed(2)+' 秒。请确认人物和表情，再使用这一帧。')}
    }catch{if(current())toast('暂时不能自动比较画面，可以手动选帧')}
    finally{if(current())scan('')}
  }
  useEffect(()=>()=>{if(url)URL.revokeObjectURL(url)},[url])
  function close(){batch.current++;scan('');propose('');setMotion(false);setUrl('');setDuration(0);setTime(0);setZoom(1);setTop(50);setLeft(50);setSeeking(false)}
  async function capture(){
    const video=ref.current
    if(video.readyState<2||video.seeking)return toast('请等待画面定位完成')
    const w=video.videoWidth/zoom,h=video.videoHeight/zoom
    const scale=Math.min(1,1400/Math.max(w,h))
    const canvas=document.createElement('canvas')
    canvas.width=Math.round(w*scale);canvas.height=Math.round(h*scale)
    canvas.getContext('2d').drawImage(video,(video.videoWidth-w)*left/100,(video.videoHeight-h)*top/100,
      w,h,0,0,canvas.width,canvas.height)
    const frame=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.96))
    if(frame&&await onPick(new File([frame],'视频选帧.jpg',{type:'image/jpeg'}),true,animate&&motion?{video,zoom,left,top}:null))close()
  }
  const slider=(label,max,step,value,action,unit,min=0)=><label className="us-range">
    {label}<input type="range" disabled={disabled||!!scanning} min={min} max={max} step={step} value={value} onChange={e=>{propose('');action(+e.target.value)}}/>
    {Number(value.toFixed(2))}{unit}</label>
  return <div className="us-framepicker">
    {!url?<label className="us-file"><Film size={16}/>从视频选择一帧<input type="file" accept="video/*" disabled={disabled} onChange={e=>{
      const file=e.target.files[0];e.target.value=''
      if(file)setUrl(URL.createObjectURL(file))
    }}/></label>:<>
      <div className="us-filmclip">
        <video ref={ref} muted playsInline preload="auto" src={url} style={{transform:'scale('+zoom+')',transformOrigin:left+'% '+top+'%'}}
          onLoadedMetadata={e=>{const v=e.currentTarget;if(Number.isFinite(v.duration))setDuration(v.duration)}}
          onSeeking={()=>setSeeking(true)} onSeeked={()=>setSeeking(false)}
          onError={()=>{close();toast('无法读取此视频，请换用 MP4 文件')}}/>
      </div>
      {duration>0&&slider('时间',Math.max(0,duration-.04),.04,time,v=>{setTime(v);ref.current.currentTime=v},' 秒')}
      {slider('放大',6,.1,zoom,setZoom,'×',1)}
      {zoom>1&&<>{slider('水平',100,1,left,setLeft,'%')}{slider('垂直',100,1,top,setTop,'%')}</>}
      {animate&&duration>0&&<>
        <button type="button" className="us-outline" disabled={disabled||seeking||!!scanning} onClick={pickBest}>{scanning||'帮我找清晰正脸'}</button>
        <small role="status">{proposal||'在本机比较接下来 12 秒内的画面，优先选正脸、睁眼、清晰的时刻。'}</small>
      </>}
      {animate&&<label className="us-learn"><input type="checkbox" checked={motion} disabled={disabled} onChange={e=>setMotion(e.target.checked)}/>采样这一帧之后最多 3 秒的头部动作</label>}
      <div className="us-row"><button onClick={close} disabled={disabled}>取消</button>
        <button className="us-primary" disabled={seeking||disabled||!!scanning} onClick={capture}><Check size={15}/>使用这一帧</button></div>
      <small>选一帧面向镜头、表情自然的画面。只保留选中的画面和自选动作数据。原视频与声音不会保存。</small>
    </>}
  </div>
}
