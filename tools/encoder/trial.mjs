import * as ort from 'onnxruntime-web/wasm'
import {readFileSync,writeFileSync,mkdirSync,existsSync} from 'node:fs'
import {voiceEngine} from '../../src/engine/speech.js'
import {wave} from '../../src/reunion/audio.js'
ort.env.wasm.numThreads=1
ort.env.logLevel='error'
const paths=new Map()
const root=(process.env.SOUL_MODELS||'../tmp/us-engine')+'/',out='../outputs/cpu-trial/'
const lexicon=(process.env.SOUL_LEXICON||'../tmp/voice-runtime/vits-icefall-zh-aishell3')+'/'
mkdirSync(out,{recursive:true})
const model=async name=>{
  if(!paths.has(name))paths.set(name,await ort.InferenceSession.create(readFileSync(root+name+'.onnx'),{executionProviders:['wasm']}))
  return paths.get(name)
}
const voice=voiceEngine(ort,model,name=>readFileSync((existsSync(lexicon+name)?lexicon:root)+name,'utf8'))
const save=async(name,pcm)=>writeFileSync(out+name+'.wav',new Uint8Array(await wave([pcm],22050).arrayBuffer()))
const duration=pcm=>Number((pcm.length/22050).toFixed(2))
const phrase='今天外头风大，你出门的时候，记着多穿一件衣服。'
const line='来，坐这儿。茶还热着呢，咱俩慢慢聊。'
const target=await voice.render(phrase,124,.91)
const vector=await voice.speaker(target)
await save('reference',target)
for(let run=1;run<=2;run++){
  const start=performance.now()
  const pcm=await voice.render(line,46,.93)
  const voc=performance.now()
  const speech=await voice.convert(pcm,vector)
  const end=performance.now()
  await save('base-'+run,pcm)
  await save('transfer-'+run,speech)
  console.log({run,prompt:duration(target),duration:duration(speech),tts:Math.round(voc-start),transfer:Math.round(end-voc),total:Math.round(end-start)})
}
