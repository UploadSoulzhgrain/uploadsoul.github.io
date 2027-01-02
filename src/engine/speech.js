// Common CPU acoustic pipeline for ONNX Runtime Web, no inference network calls.
// VITS supplies Mandarin timing. OpenVoice conditions a new waveform on an
// independently extracted speaker vector, never a pasted piece of the prompt.
const n=1024, hop=256, hz=22050
const windowFn=Float64Array.from({length:n},(_,i)=>.5-.5*Math.cos(i*2*Math.PI/n))
const bitReversal=Array.from({length:n},(_,i)=>parseInt(i.toString(2).padStart(10,'0').split('').reverse().join(''),2))
const cosine=windowFn.map((_,i)=>Math.cos(-i*2*Math.PI/n))
const sine=windowFn.map((_,i)=>Math.sin(-i*2*Math.PI/n))
export function spectrum(pcm,transposed=false){
  if(pcm.length<n)throw Error('语音片段过短')
  const frames=Math.floor(pcm.length/hop)
  const out=new Float32Array(frames*513)
  const re=new Float64Array(n),im=new Float64Array(n)
  for(let t=0;t<frames;t++){
    im.fill(0)
    for(let j=0;j<n;j++){
      const ix=Math.abs(t*hop+j-384)
      re[bitReversal[j]]=pcm[ix<pcm.length?ix:2*pcm.length-2-ix]*windowFn[j]
    }
    for(let width=2;width<=n;width*=2){
      const half=width/2
      for(let offset=0;offset<n;offset+=width){
        for(let j=0;j<half;j++){
          const a=offset+j,b=a+half,k=j*n/width
          const x=cosine[k]*re[b]-sine[k]*im[b],y=cosine[k]*im[b]+sine[k]*re[b]
          re[b]=re[a]-x;im[b]=im[a]-y
          re[a]+=x;im[a]+=y
        }
      }
    }
    for(let j=0;j<513;j++)out[transposed?t*513+j:j*frames+t]=Math.sqrt(re[j]*re[j]+im[j]*im[j]+1e-6)
  }
  return {out,frames}
}

export function resample(pcm,rate){
  if(rate===hz)return pcm
  // A short windowed sinc filter avoids duplicate high frequencies on upsampling.
  const ratio=rate/hz,bw=Math.min(1,1/ratio)
  const result=new Float32Array(Math.floor(pcm.length/ratio))
  const filters=Array.from({length:128},(_,k)=>Float32Array.from({length:32},(_,j)=>{
    const d=j-15-k/128,x=d*Math.PI*bw
    return bw*(x===0?1:Math.sin(x)/x)*(.5+.5*Math.cos(d*Math.PI/16))
  }))
  for(let i=0;i<result.length;i++){
    const at=i*ratio,left=Math.floor(at),filter=filters[Math.floor((at-left)*128)]
    let value=0
    for(let j=0;j<32;j++)value+=filter[j]*(pcm[left-15+j]||0)
    result[i]=value
  }
  return result
}
export function sampleWindow(pcm){
  if(pcm.length<hz*2)throw Error('请提供至少 2 秒清晰人声')
  let active=0,saturated=0,peak=0
  const energies=[]
  for(let start=0;start+441<=pcm.length;start+=441){
    let power=0
    for(let k=start;k<start+441;k++){
      const v=Math.abs(pcm[k])
      peak=Math.max(peak,v);power+=v*v
      if(v>.992)saturated++
    }
    energies.push(Math.sqrt(power/441))
  }
  if(!Number.isFinite(peak)||peak<.018)throw Error('音量过低，无法提取音色')
  const gate=Math.max(.008,peak*.045)
  active=energies.filter(x=>x>gate).length
  if(active<55)throw Error('有效声音不足，请换一段连续说话的录音')
  if(saturated/pcm.length>.04)throw Error('录音失真较重，请换一条原声')
  const begin=Math.max(0,energies.findIndex(x=>x>gate)-6)
  const end=Math.min(energies.length,energies.findLastIndex(x=>x>gate)+7,begin+500)
  const selected=pcm.slice(begin*441,end*441)
  return {samples:selected.map(v=>v*(.82/peak)),duration:selected.length/hz}
}

function language(tokens,lexicon){
  const symbols=new Map(tokens.trim().split(/\r?\n/).map(line=>line.split(' ')))
  const dict=new Map()
  for(const line of lexicon.split(/\r?\n/)){
    const [word,...sounds]=line.trim().split(/\s+/)
    if(word&&sounds.length&&!dict.has(word)&&sounds.every(s=>symbols.has(s)))
      dict.set(word,sounds.map(s=>Number(symbols.get(s))))
  }
  return text=>{
    const value=text.normalize('NFKC').replace(/AI/gi,'诶爱').replace(/\d/g,d=>'零一二三四五六七八九'[d])
    const seq=[0]
    for(let i=0;i<value.length;){
      if(/[，,。.!！?？、:：；;]/.test(value[i])){
        if(seq.length>1&&seq.at(-1)!==2)seq.push(2)
        i++;continue
      }
      let width=Math.min(6,value.length-i)
      while(width&&!dict.has(value.slice(i,i+width)))width--
      if(width)seq.push(...dict.get(value.slice(i,i+width)))
      i+=width||1
    }
    if(seq.length<3)throw Error('请用中文短句试听')
    if(seq.at(-1)===2)seq.pop()
    return [...seq,0,1]
  }
}
function normalize(pcm){
  let peak=0
  for(const v of pcm)peak=Math.max(peak,Math.abs(v))
  if(!Number.isFinite(peak)||peak<.005)throw Error('未能合成语音，请缩短句子')
  return pcm.map(v=>v*Math.min(4,.88/peak))
}
export function voiceEngine(ort,model,textFile){
  const float=(v,dims=[1])=>new ort.Tensor('float32',typeof v==='number'?Float32Array.of(v):v,dims)
  const ints=(v,dims)=>new ort.Tensor('int64',BigInt64Array.from(v,BigInt),dims)
  let front
  async function render(text,speaker=124,rate=1){
    const session=await model('vits')
    if(!front)front=language(await textFile('tokens.txt'),await textFile('lexicon.txt'))
    const ids=front(text)
    const output=await session.run({x:ints(ids,[1,ids.length]),x_length:ints([ids.length],[1]),
      sid:ints([Math.max(0,Math.min(173,speaker|0))],[1]),noise_scale:float(.55),
      noise_scale_w:float(.55),length_scale:float(1/Math.max(.72,Math.min(1.28,rate)))})
    return normalize(resample(output.y.data,8000))
  }
  async function speaker(pcm){
    const session=await model('ref_encoder')
    const {out,frames}=spectrum(pcm,true)
    const result=await session.run({spec:float(out,[1,frames,513])})
    return result.se.data
  }
  async function convert(pcm,target){
    const converter=await model('converter')
    const source=await speaker(pcm)
    const {out,frames}=spectrum(pcm)
    const noise=Float32Array.from({length:192*frames},()=>Math.sqrt(-2*Math.log(1-Math.random()))*Math.cos(2*Math.PI*Math.random()))
    const result=await converter.run({spec:float(out,[1,513,frames]),noise:float(noise,[1,192,frames]),
      src_se:float(source,[1,256,1]),tgt_se:float(target,[1,256,1])})
    return normalize(result.wav.data)
  }
  return {speaker,render,convert}
}
