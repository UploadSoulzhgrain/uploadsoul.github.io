import {useEffect,useRef,useState} from 'react'
import {call,listen,play,deviceVoice,playLocalVoice} from './audio.js'
import {chooseClip} from '../engine/values.js'
import {addTurn,storyPrompt} from '../engine/episodes.js'
import {utterance} from './inference.js'
import {converse,agenda,mayVolunteer,noteFor,openMeeting} from '../engine/continuity.js'
import {contextFor,suggestMemory,preferLocalReply} from './mind.js'

export function useCall({profile,memories,suggest,health,toast,device,voices,assist,voiceHints,transcribeCloud,narration,touches,onRecall,paused,draft,onStory,reviewStory,cloudVoice}){
  const [connected,setConnected]=useState(false), [mic,setMic]=useState(false)
  const [phase,setPhase]=useState('idle'),[messages,setMessages]=useState([])
  const [muted,setMuted]=useState(false),[level,setLevel]=useState(0)
  const [round,setRound]=useState(0)
  const [story,setStory]=useState(null)
  const [emotion,setEmotion]=useState('warm'),[seconds,setSeconds]=useState(0)
  const [caption,setCaption]=useState(''),[keyboard,setKeyboard]=useState(false)
  const engine=useRef({turn:null,ctx:null,muted:false,open:false,token:0,phase:'idle',history:[]}).current
  Object.assign(engine,{profile,memories,suggest,health,toast,device,voices,assist,voiceHints,transcribeCloud,narration,touches,onRecall,paused,draft,onStory,reviewStory,cloudVoice})
  useEffect(()=>{
    if(!health.llm||engine.open)return
    const preload=new AbortController()
    const timer=setTimeout(()=>{
      call('prepare',{profile,memories:contextFor('',memories),
        messages:[{role:'assistant',text:openMeeting(profile,memories,touches).text}],text:'你好'},preload.signal).catch(()=>{})
    },180)
    return ()=>{clearTimeout(timer);preload.abort()}
  },[profile,memories,health.llm])
  // One local initiative per user turn. Back off while the user is typing,
  // listening privately, in a dialog, or speaking to the microphone.
  useEffect(()=>{
    if(!connected||phase!=='ready'||paused||draft||muted||profile.initiative!=='active')return
    const timer=setTimeout(()=>{
      const {profile,memories:list,history,phase,draft,paused:panel,muted,spoken}=engine
      if(!engine.open||engine.story||!mayVolunteer({profile,list,history,phase,draft,panel,hidden:document.hidden,muted,spoken}))return
      const next=agenda(profile,list,engine.touches,history)[0]
      if(next){engine.spoken=true;speak(next,prepare())}
    },18000)
    return ()=>clearTimeout(timer)
  },[phase,messages,connected,paused,draft,profile.initiative,muted])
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
    setLevel(0);setRound(0)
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
    const clip=chooseClip(engine.voices,answer)
    if(clip&&engine.ctx){
      try{
        const raw=Uint8Array.from(atob(clip.url.split(',')[1]),ch=>ch.charCodeAt(0))
        buffer=await engine.ctx.decodeAudioData(raw.buffer)
        answer={...answer,method:answer.method?answer.method+' · 原声回放':'本人原声回放'}
        setCaption('原声 · '+text)
      }catch{if(!signal.aborted)engine.toast('这段录音无法播放，已显示字幕')}
    }else if(engine.cloudVoice&&engine.ctx&&!engine.muted){
      try{
        const raw=await engine.cloudVoice(text,signal)
        if(!signal.aborted){
          buffer=await engine.ctx.decodeAudioData(raw)
          if(!signal.aborted)setCaption('合成音色 · '+text)
        }
      }catch(e){if(!signal.aborted)engine.toast((e?.message==='今日试用次数已用完'?e.message:'合成音色暂不可用')+'，请看字幕')}
    }else if(!engine.cloudVoice&&engine.health.tts && engine.ctx){
      try{
        const raw=await call('tts',{text,speaker:engine.profile.speaker,rate:engine.profile.rate,emotion},signal)
        if(!signal.aborted)buffer=await engine.ctx.decodeAudioData(raw)
      }catch{if(!signal.aborted)engine.toast('语音合成暂不可用，已显示字幕')}
    }
    if(signal.aborted)return
    if(answer.sources?.length)engine.onRecall?.(answer.sources)
    record({...answer,role:'assistant'})
    if(!buffer){
      setKeyboard(true)
      const voice=deviceVoice()
      if(!clip&&!engine.cloudVoice&&engine.narration&&voice&&!engine.muted){
        state('speaking')
        engine.systemVoice=true
        await playLocalVoice(voice,text,engine.profile.rate,signal)
        engine.systemVoice=false
      }
      if(!signal.aborted)state('ready')
      return
    }
    state('speaking')
    try{await play(engine.ctx,buffer,signal,setLevel,()=>engine.muted,setRound)}
    catch{if(!signal.aborted)engine.toast('播放失败，可以继续打字')}
    if(!signal.aborted)state('ready')
  }
  function init(){
    engine.open=true;engine.history=[];engine.spoken=false;engine.before=engine.touches||{}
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
    engine.spoken=false
    if(engine.story){
      const result=addTurn(engine.story,text)
      if(result.entry){
        engine.story=result.entry
        setStory(result.entry)
        engine.onStory(result.entry)
      }
      if(result.done){
        disableMic()
        if(engine.story.text)engine.reviewStory()
        else{engine.story=null;setStory(null)}
        if(result.full)engine.toast(result.reply)
        return
      }
      await speak({text:result.reply,emotion:'warm',method:'听你讲述',sources:[],locked:true},signal)
      return
    }
    const idea=noteFor(text,history)
    if(idea)engine.suggest(idea)
    state('thinking');setCaption(text);setEmotion('thoughtful')
    let recall
    if(engine.device&&profile.learnOnDevice===true){
      try{recall=await engine.device.search(memories,text)}
      catch{if(!signal.aborted)engine.toast('本机语义检索暂不可用，已切回原文匹配')}
    }
    if(signal.aborted)return
    const fallback=converse(text,profile,memories,history,recall,engine.before)
    let answer=fallback
    // Exact quotes, missing biography, requests for silence and identity are guarded locally.
    const eligible=!fallback.sources.length&&!preferLocalReply(text,fallback)
    const expressive=fallback.method==='按相处习惯接话'&&!fallback.locked&&!fallback.personalized
    const brief=engine.assist&&(eligible||expressive)?utterance(text,profile,memories,history,engine.voiceHints):null
    if(brief){
      try{
        const result=await engine.assist('express',brief,signal)
        if(!signal.aborted&&result.text&&result.text!==history.at(-1)?.text&&!/我记得|我以前|那年我|小时候我|我们曾经|我曾经|我家里|我当年|我刚刚|我刚才/.test(result.text)&&
          !(/不追问|少问/.test(brief.style)&&/[?？]/.test(result.text))){
          answer={text:result.text,emotion:fallback.emotion,method:'云端接话',sources:brief.samples?engine.voiceHints.filter(v=>brief.samples.includes(v.text)).map(v=>v.id):[]}
        }
      }catch(e){if(!signal.aborted)engine.toast(e.message+'，已切回本机')}
    }else if(engine.health.llm&&eligible){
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
    if((!engine.health.asr&&!engine.transcribeCloud)||!engine.ctx){setKeyboard(true);engine.toast('本地听写未启动，请用文字交流');return}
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
            const result=engine.transcribeCloud?await engine.transcribeCloud('listen',data,signal):await call('asr',data,signal)
            if(signal.aborted||token!==engine.token)return
            if(result.text?.trim())send(result.text)
            else state('ready')
          }catch(e){
            if(!signal.aborted){engine.toast(engine.transcribeCloud?e.message+'，请用文字继续':'没听清，可以再说一次或打字');state('ready')}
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
    const opening=engine.voices?.find(v=>v.playOnOpening===true&&v.verifiedLine)
    speak(opening?{opening:true,text:opening.verifiedLine,emotion:'warm',sources:[]}:openMeeting(engine.profile,engine.memories,engine.touches),prepare())
  }
  function beginStory(item,previous){
    if(!engine.open)init()
    engine.story=item;setStory(item);engine.spoken=true
    if(!engine.mic&&!engine.stopMic&&(engine.health.asr||engine.transcribeCloud))enableMic()
    else setKeyboard(true)
    speak({text:storyPrompt(item,previous),method:'听你讲述',emotion:'warm',sources:[],locked:true},prepare())
  }
  function endStory(item){
    const id=engine.story?.id
    if(!id)return
    engine.story=null;setStory(null);engine.spoken=true
    engine.onStory(item,id)
    const text=item?.confirmed?'好，这一段记下了。':item?.text?'先留着，等你核对。':'好，咱们随便聊聊。'
    speak({text,method:'结束讲述',emotion:'warm',sources:[],locked:true},prepare())
  }
  function end(){
    engine.story=null;setStory(null)
    engine.open=false;disableMic();stop();clearInterval(engine.timer)
    engine.ctx?.close().catch(()=>{});engine.ctx=null
    setCaption('');setKeyboard(false);setConnected(false);setEmotion('warm')
    engine.history=[];setMessages([])
  }
  useEffect(()=>{
    window.addEventListener('pagehide',end)
    return ()=>{window.removeEventListener('pagehide',end);end()}
  },[])
  return {connected,story,beginStory,endStory,disableMic,phase,messages,emotion,seconds,level,round,caption,mic,keyboard,muted,
    toggleKeyboard:()=>setKeyboard(x=>!x),toggleMute:()=>{engine.muted=!engine.muted;if(engine.muted&&engine.systemVoice)stop();setMuted(engine.muted)},
    toggleMic:()=>mic?disableMic():enableMic(),stop:()=>{engine.spoken=true;stop()},send,begin,end,
    startTopic:()=>{if(engine.phase==='ready'){engine.spoken=true;speak(converse('你起个话题',engine.profile,engine.memories,engine.history,null,engine.touches),prepare())}}}
}
