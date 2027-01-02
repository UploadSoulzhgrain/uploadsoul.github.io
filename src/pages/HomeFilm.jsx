import React,{useEffect,useRef,useState} from 'react'
import {Maximize2,Pause,Play,X} from 'lucide-react'

const root=import.meta.env.VITE_STUDIO_STANDALONE==='1'?import.meta.env.BASE_URL+'film':
  import.meta.env.DEV&&window.location.port==='5814'?'/dist/home-film':'https://uploadsoul-memory.kingsleyzhang2011.workers.dev/film'
const cover=root+'/meeting-cover.webp'
const compact=root+'/meeting-540.mp4'
const large=root+'/meeting-900.mp4'

export default function HomeFilm({zh,dialog:controls}){
  const dialog=useRef(null)
  const inline=useRef(null),player=useRef(null),auto=useRef(false)
  const [playing,setPlaying]=useState(false)
  const [failed,setFailed]=useState(false)
  const [error,setError]=useState(false)
  useEffect(()=>{
    const video=inline.current
    const reduce=matchMedia('(prefers-reduced-motion: reduce)')
    let visible=false
    auto.current=!reduce.matches&&!navigator.connection?.saveData
    function update(){
      if(!visible||document.hidden||dialog.current?.open)video.pause()
      else if(auto.current)video.play().catch(()=>{})
    }
    const observer=new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;update()},{threshold:.25})
    observer.observe(video)
    document.addEventListener('visibilitychange',update)
    return ()=>{observer.disconnect();document.removeEventListener('visibilitychange',update)}
  },[dialog])
  function toggle(){
    const video=inline.current
    auto.current=video.paused
    if(auto.current)video.play().catch(()=>{})
    else video.pause()
  }
  function playFull(){
    inline.current.pause()
    setError(false)
    const video=player.current
    if(video.error)video.load()
    video.currentTime=0
    video.play().catch(()=>{})
  }
  function showModal(){
    dialog.current.showModal()
    playFull()
  }
  React.useImperativeHandle(controls,()=>({showModal}))
  const watch=zh?'放大观看':'Enlarge film'
  return <>
    <figure className="soul-preview">
      <div className="soul-screen">
        <video ref={inline} poster={cover} src={compact} muted loop playsInline preload="none"
          width="540" height="864" aria-label={zh?'客厅里，家人与海边的数字分身见面':'A family meets a digital likeness by the sea'}
          onPlaying={()=>setPlaying(true)} onPause={()=>setPlaying(false)} onError={()=>setFailed(true)}/>
        <button type="button" className="soul-enlarge" aria-label={watch} onClick={showModal}>
          <span><Maximize2 size={17}/></span>
        </button>
        {!failed&&<button type="button" className="soul-pause" aria-label={playing?(zh?'暂停短片':'Pause film'):(zh?'播放短片':'Play film')} onClick={toggle}>
          {playing?<Pause size={16} fill="currentColor"/>:<Play size={15} fill="currentColor"/>}
        </button>}
      </div>
      <figcaption>{zh?'数字分身见面演示':'Digital reunion preview'}<span>{zh?'无声短片':'Silent film'} · 0:05</span></figcaption>
    </figure>
    <dialog ref={dialog} className="soul-film" aria-label={zh?'数字分身见面演示':'Digital reunion preview'}
      onClose={()=>{player.current.pause();if(auto.current)inline.current.play().catch(()=>{})}}
      onClick={e=>{if(e.target===dialog.current)dialog.current.close()}}>
      <button autoFocus type="button" aria-label={zh?'关闭':'Close'} onClick={()=>dialog.current.close()}><X size={20}/></button>
      <video ref={player} muted loop playsInline controls preload="none" poster={cover} width="900" height="1440"
        onError={()=>setError(true)}>
        <source src={compact} type="video/mp4" media="(max-width: 600px)"/>
        <source src={large} type="video/mp4"/>
      </video>
      {error&&<a href={large} target="_blank" rel="noreferrer">{zh?'在新窗口播放':'Open the video'}</a>}
    </dialog>
  </>
}
