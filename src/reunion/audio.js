import {articulation} from '../engine/acoustics.js'
// Use an installed Mandarin voice only. Do not silently pass family text to a remote voice.
export function deviceVoice(){
  return window.speechSynthesis?.getVoices().find(v=>v.localService===true&&/^(zh[-_](CN|TW|Hans|Hant)|cmn)/i.test(v.lang))
}
export function playLocalVoice(voice,text,rate,signal){
  return new Promise(resolve=>{
    if(signal.aborted)return resolve()
    const phrase=new SpeechSynthesisUtterance(text)
    phrase.voice=voice;phrase.lang=voice.lang;phrase.rate=rate
    const finish=()=>{
      signal.removeEventListener('abort',cancel)
      clearTimeout(timer)
      phrase.onend=phrase.onerror=null
      resolve()
    }
    const cancel=()=>{finish();window.speechSynthesis.cancel()}
    const timer=setTimeout(cancel,Math.max(10000,text.length*700))
    signal.addEventListener('abort',cancel,{once:true})
    phrase.onend=phrase.onerror=finish
    window.speechSynthesis.speak(phrase)
  })
}
export async function call(route,body,signal){
  const binary=body instanceof Blob
  const res=await fetch('/__reunion/'+route,{
    method:'POST',headers:{'X-Reunion':'1','Content-Type':binary?body.type:'application/json'},
    body:binary?body:JSON.stringify(body),signal
  })
  if(!res.ok||res.headers.get('content-type')?.includes('text/html'))throw Error('未能连接本机服务')
  return route==='tts'?res.arrayBuffer():res.json()
}
export function wave(frames,hz,outputRate=16000) {
  const all=new Float32Array(frames.reduce((n,f)=>n+f.length,0))
  let pos=0
  for(const f of frames){all.set(f,pos);pos+=f.length}
  const count=Math.floor(pos*outputRate/hz)
  const buf=new ArrayBuffer(44+count*2), view=new DataView(buf)
  for(const [i,s] of [[0,'RIFF'],[8,'WAVEfmt '],[36,'data']])
    for(let j=0;j<s.length;j++)view.setUint8(i+j,s.charCodeAt(j))
  for(const [i,v] of [[4,36+count*2],[16,16],[24,outputRate],[28,outputRate*2],[40,count*2]])view.setUint32(i,v,true)
  for(const [i,v] of [[20,1],[22,1],[32,2],[34,16]])view.setUint16(i,v,true)
  for(let j=0;j<count;j++){
    const a=Math.floor(j*hz/outputRate),b=Math.max(a+1,Math.floor((j+1)*hz/outputRate))
    let v=0
    for(let k=a;k<b;k++)v+=all[k]
    view.setInt16(44+j*2,Math.max(-1,Math.min(1,v/(b-a)))*32767,true)
  }
  return new Blob([buf],{type:'audio/wav'})
}

// Energy-based turn detection, with a short pre-roll to keep initial consonants.
// The mic stream is never connected to an audible output.
export async function listen(ctx, callbacks){
  const stream=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true,noiseSuppression:true,autoGainControl:true}})
  let input,work,silent
  try{
    input=ctx.createMediaStreamSource(stream)
    await ctx.audioWorklet.addModule(import.meta.env.BASE_URL+'reunion/pcm.js')
    work=new AudioWorkletNode(ctx,'reunion-pcm')
    silent=ctx.createGain()
    silent.gain.value=0
    input.connect(work).connect(silent).connect(ctx.destination)
    let before=[],active=false,noisy=0,quiet=0,speech=0, floor=.003
    const dt=1024/ctx.sampleRate
    work.port.onmessage=({data})=>{
      const rms=Math.sqrt(data.reduce((s,v)=>s+v*v,0)/data.length)
      const loud=rms>Math.max(callbacks.output()?.041:.011,Math.min(.065, floor*3.1))
      if(!active&&!loud)floor=.96*floor+.04*rms
      before.push(data)
      if(!active&&before.length>Math.ceil(.33/dt))before.shift()
      noisy=loud?noisy+dt:0
      if(!active && noisy>(callbacks.output()?.21:.085)){
        active=true;quiet=0;speech=noisy;callbacks.start()
      }
      if(!active)return
      if(loud)speech+=dt
      quiet=loud?0:quiet+dt
      if(quiet>.74||before.length*dt>29){
        const frames=before
        before=[];active=false;noisy=0
        callbacks.end(speech>.18?wave(frames,ctx.sampleRate):null)
      }
    }
  }catch(e){stream.getTracks().forEach(t=>t.stop());throw e}
  return ()=>{
    stream.getTracks().forEach(t=>t.stop())
    work.port.onmessage=null;work.port.close();work.disconnect();input.disconnect();silent.disconnect()
  }
}
export function play(ctx,buffer,signal,onLevel,muted,onRound=()=>{}){
  return new Promise((resolve,reject)=>{
    if(signal.aborted){reject(signal.reason);return}
    const src=ctx.createBufferSource(),volume=ctx.createGain()
    const shape=articulation(buffer.getChannelData(0),buffer.sampleRate)
    src.buffer=buffer;src.connect(volume).connect(ctx.destination)
    const started=ctx.currentTime
    let raf
    function draw(){
      volume.gain.value=muted()?0:1
      const pose=shape(ctx.currentTime-started+.025)
      onLevel(pose.jaw);onRound(pose.round);raf=requestAnimationFrame(draw)
    }
    const stop=()=>src.stop()
    signal.addEventListener('abort',stop,{once:true})
    src.onended=()=>{
      signal.removeEventListener('abort',stop)
      cancelAnimationFrame(raf);src.disconnect();volume.disconnect();onRound(0)
      onLevel(0)
      if(signal.aborted)reject(signal.reason)
      else resolve()
    }
    src.start();draw()
  })
}
