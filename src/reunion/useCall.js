import {useEffect,useRef,useState} from 'react'
import {call,listen,play,deviceVoice,playLocalVoice} from './audio.js'
import {contextFor,greeting,reply,suggestMemory,preferLocalReply} from './mind.js'

export function useCall({profile,memories,suggest,health,toast}){
  const [connected,setConnected]=useState(false), [mic,setMic]=useState(false)
  const [phase,setPhase]=useState('idle'),[messages,setMessages]=useState([])
  const [muted,setMuted]=useState(false),[level,setLevel]=useState(0)
  const [emotion,setEmotion]=useState('warm'),[seconds,setSeconds]=useState(0)
  const [caption,setCaption]=useState(''),[keyboard,setKeyboard]=useState(false)
  const engine=useRef({turn:null,ctx:null,muted:false,open:false,token:0,phase:'idle',history:[]}).current
  Object.assign(engine,{profile,memories,suggest,health,toast})
  useEffect(()=>{
    if(!health.llm||engine.open)return
    const preload=new AbortController()
    const timer=setTimeout(()=>{
      call('prepare',{profile,memories:contextFor('',memories),
        messages:[{role:'assistant',text:greeting(profile,memories).text}],text:'你好'},preload.signal).catch(()=>{})
    },180)
    return ()=>{clearTimeout(timer);preload.abort()}
  },[profile,memories,health.llm])
  function state(next) {engine.phase=next;setPhase(next)}
  function record(msg){
    engine.history=[...engine.history.slice(-79),msg]
    setMessages(engine.history)
  }
  function stop(){
    engine.turn?.abort()
    engine.turn=null
    if(engine.phase==='speaking'){
      const last=engine.history.at(-1)
      if(last?.role==='assistant') {
        engine.history=[...engine.history.slice(0,-1),{...last,interrupted:true}]
        setMessages(engine.history)
      }
    }
    setLevel(0)
    state(engine.open?'ready':'idle')
  }
  function prepare(){
    stop()
    engine.turn=new AbortController()
    return engine.turn.signal
  }
  async function speak(answer,signal){
    if(signal.aborted||!engine.open)return
    const {text,emotion}=answer
    setEmotion(emotion)
    setCaption(text)
    state('loading')
    let buffer
    if(engine.health.tts && engine.ctx){
      try{
        const raw=await call('tts',{text,speaker:engine.profile.speaker,rate:engine.profile.rate,emotion},signal)
        if(!signal.aborted)buffer=await engine.ctx.decodeAudioData(raw)
      }catch{if(!signal.aborted)engine.toast('语音合成暂不可用，已显示字幕')}
    }
    if(signal.aborted)return
    record({...answer,role:'assistant'})
    if(!buffer){
      setKeyboard(true)
      const voice=deviceVoice()
      if(voice&&!engine.muted){
        state('speaking')
        engine.systemVoice=true
        await playLocalVoice(voice,text,engine.profile.rate,signal)
        engine.systemVoice=false
      }
      if(!signal.aborted)state('ready')
      return
    }
    state('speaking')
    try{await play(engine.ctx,buffer,signal,setLevel,()=>engine.muted)}
    catch{if(!signal.aborted)engine.toast('播放失败，可以继续打字')}
    if(!signal.aborted)state('ready')
  }
  function init(){
    engine.open=true;engine.history=[]
    setMessages([]);setConnected(true);setSeconds(0)
    if(window.AudioContext){
      engine.ctx=new AudioContext()
      engine.ctx.resume().catch(()=>engine.toast('声音未能开启，请检查浏览器设置'))
    }
    engine.started=Date.now()
    engine.timer=setInterval(()=>setSeconds(Math.floor((Date.now()-engine.started)/1000)),1000)
    if(!engine.health.tts)setKeyboard(true)
  }
  async function send(value){
    const text=value.trim().slice(0,400)
    if(!text)return
    if(!engine.open)init()
    const signal=prepare()
    const {profile,memories,history}=engine
    record({role:'user',text})
    const idea=suggestMemory(text)
    if(idea)engine.suggest(idea)
    state('thinking');setCaption(text);setEmotion('thoughtful')
    const fallback=reply(text,profile,memories,history)
    let answer=fallback
    // Exact quotes, missing biography, requests for silence and identity are guarded locally.
    if(engine.health.llm&&!preferLocalReply(text,fallback)){
      try{
        const result=await call('chat',{profile,memories:contextFor(text,memories),messages:history.slice(-6),text},
          AbortSignal.any([signal,AbortSignal.timeout(11500)]))
        const deflectsNews=/记不清|不记得|记不得|不太记得/.test(result.text)&&suggestMemory(text)?.kind==='recent'
        if(result.text && !signal.aborted && !deflectsNews)answer={...fallback,text:result.text,sources:result.sources}
      }catch{if(!signal.aborted)engine.toast('本地模型未及时返回，已改用简短回应')}
    }
    if(!signal.aborted)await speak(answer,signal)
  }
  function disableMic(){
    engine.token++
    engine.stopMic?.();engine.stopMic=null
    setMic(false)
    if(['hearing','recognizing'].includes(engine.phase))stop()
  }
  async function enableMic(){
    const token=++engine.token
    if(!engine.health.asr||!engine.ctx){setKeyboard(true);engine.toast('本地听写未启动，请用文字交流');return}
    try{
      const cleanup=await listen(engine.ctx,{
        output:()=>engine.phase==='speaking'&&!engine.muted,
        start:()=>{
          if(token!==engine.token)return
          stop();state('hearing');setCaption('')
        },
        end:async data=>{
          if(token!==engine.token||engine.phase!=='hearing')return
          if(!data){state('ready');return}
          const signal=prepare()
          state('recognizing')
          try{
            const result=await call('asr',data,signal)
            if(signal.aborted||token!==engine.token)return
            if(result.text?.trim())send(result.text)
            else state('ready')
          }catch{
            if(!signal.aborted){engine.toast('没听清，可以再说一次或打字');state('ready')}
          }
        }
      })
      if(token!==engine.token || !engine.open){cleanup();return}
      engine.stopMic=cleanup;setMic(true)
    }catch{
      if(token===engine.token){engine.toast('麦克风没有开启，仍可打字交谈');setKeyboard(true)}
    }
  }
  function begin(useMic=true){
    if(engine.open)return
    init()
    if(useMic)enableMic()
    else setKeyboard(true)
    speak(greeting(engine.profile,engine.memories),prepare())
  }
  function end(){
    engine.open=false;disableMic();stop();clearInterval(engine.timer)
    engine.ctx?.close().catch(()=>{});engine.ctx=null
    setCaption('');setKeyboard(false);setConnected(false);setEmotion('warm')
    engine.history=[];setMessages([])
  }
  useEffect(()=>{
    window.addEventListener('pagehide',end)
    return ()=>{window.removeEventListener('pagehide',end);end()}
  },[])
  return {connected,phase,messages,emotion,seconds,level,caption,mic,keyboard,muted,
    toggleKeyboard:()=>setKeyboard(x=>!x),toggleMute:()=>{engine.muted=!engine.muted;if(engine.muted&&engine.systemVoice)stop();setMuted(engine.muted)},
    toggleMic:()=>mic?disableMic():enableMic(),stop,send,begin,end}
}
