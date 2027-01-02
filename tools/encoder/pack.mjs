import {readFileSync,existsSync,mkdirSync,writeFileSync,copyFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {resolve} from 'node:path'

const source=resolve(process.env.SOUL_MODELS||'../tmp/us-engine')
const lexicon=resolve(process.env.SOUL_LEXICON||'../tmp/voice-runtime/vits-icefall-zh-aishell3')
const dir=resolve('public/cpu-v1')
mkdirSync(source,{recursive:true})
mkdirSync(dir,{recursive:true})
const hf='https://huggingface.co/'
const ov=hf+'moonbox-dev/OpenVoiceV2-ONNX/resolve/1be2e319a10a88ff2d268eb1ec2977740df729f2/int8/'
const bge=hf+'Xenova/bge-small-zh-v1.5/resolve/75c43b069aac4d136ba6bc1122f995fedcfd2781/'
const tts=hf+'csukuangfj/vits-zh-aishell3/resolve/ae95e353daa4b3fa413d5ec298532a1ae37300cc/'
const gh='https://raw.githubusercontent.com/'
const files=[
 ['face.task','https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task','64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff'],
 ['vits.onnx',tts+'vits-aishell3.int8.onnx','5ef667dbbe0795688da93d779828cf38e6ad8ef8e82aa7dc5804873a50556057'],
 ['converter.onnx',ov+'converter.onnx','17c254cb33ca437f192d80e3bdc9cfdde39620aeb995a472345352e393955b64'],
 ['ref_encoder.onnx',ov+'ref_encoder.onnx','2e8b8b34c880b6f5759b31e7a8ee4ac0a5eeeca2362ec5d1270c10793703ad02'],
 ['model_quantized.onnx',bge+'onnx/model_quantized.onnx','15b717c382bcb518ba457b93ea6850ede7f4f1cd8937454aa06972366cd19bcc'],
 ['vocab.txt',bge+'vocab.txt','45bbac6b341c319adc98a532532882e91a9cefc0329aa57bac9ae761c27b291c'],
 ['lexicon.txt',tts+'lexicon.txt','ab2e61d357551e7b24ddd965d924aca784c20165ff58c150794e539c6b5e9e35'],
 ['tokens.txt',tts+'tokens.txt','50b45a7b7de1752fd3c7b4755661c285f1547f59186eca2281089a81307ad953'],
 ['openvoice-license.txt',gh+'myshell-ai/OpenVoice/main/LICENSE','bb3541f421e6273d3a3e3dd5bdba2bd3b79a3c2eadca65cde9c62c2467903ac0'],
 ['bge-license.txt',gh+'FlagOpen/FlagEmbedding/master/LICENSE','587a673933425dbc36ec61268d3b954051b2d3ef3c9b322ede357976055ffdd5'],
 ['apache-license.txt','https://www.apache.org/licenses/LICENSE-2.0.txt','cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30'],
 ['ort-license.txt',gh+'microsoft/onnxruntime/v1.24.3/LICENSE','2f07c72751aed99790b8a4869cf2311df85a860b22ded05fa22803587a48922c'],
 ['ort-notices.txt',gh+'microsoft/onnxruntime/v1.24.3/ThirdPartyNotices.txt','0e07b95f3a8d6230037707c5c4a2b554d12c4cb67369669ac255635528ffcee2']
]
const licenses=['BAAI BGE Small Chinese v1.5 (Xenova ONNX) — MIT',
  'ONNX Runtime Web 1.24.3 by Microsoft — MIT',
  'Google MediaPipe Tasks Vision 0.10.21 — Apache-2.0. Face Landmarker float16 v1, Google AI Edge.',
  'Weights are split into chunks for transport and reconstructed without modification.']
for(const [name,url,checksum] of files){
  if(!process.argv.includes('--voice')&&!/^(model_quantized\.onnx|vocab\.txt|face\.task|(?:apache|bge|ort)-license\.txt|ort-notices\.txt)$/.test(name))continue
  const runtime=resolve(process.env.REUNION_VOICE||'../tmp/voice-runtime')
  const path=resolve(name==='face.task'&&existsSync(resolve(runtime,name))?runtime:(['tokens.txt','lexicon.txt'].includes(name)&&existsSync(resolve(lexicon,name)))?lexicon:source,name)
  if(!existsSync(path)){
    if(!process.argv.includes('--fetch'))throw Error('Missing '+name+'; prepare the model files with --fetch')
    const r=await fetch(url)
    if(!r.ok)throw Error(name+' '+r.status)
    writeFileSync(path,Buffer.from(await r.arrayBuffer()))
  }
  const data=readFileSync(path)
  if(createHash('sha256').update(data).digest('hex')!==checksum)throw Error('Asset mismatch: '+name)
  if(name==='face.task'){writeFileSync(resolve(dir,name),data);continue}
  if(!['model_quantized.onnx','vocab.txt','apache-license.txt','bge-license.txt','ort-license.txt','ort-notices.txt'].includes(name))continue
  if(name.endsWith('.onnx')){
    const pieces=data.length>24500000?2:1
    const part=Math.ceil(data.length/pieces)
    for(let i=0;i<pieces;i++)writeFileSync(resolve(dir,name+'.'+i),data.subarray(i*part,(i+1)*part))
  }else if(name.includes('license')||name.includes('notices'))licenses.push(name+'\n'+data.toString())
  else writeFileSync(resolve(dir,name),data)
}
for(const name of ['ort.wasm.min.mjs','ort-wasm-simd-threaded.mjs','ort-wasm-simd-threaded.wasm'])
  copyFileSync('tools/encoder/node_modules/onnxruntime-web/dist/'+name,resolve(dir,name))
const vision='tools/encoder/node_modules/@mediapipe/tasks-vision/'
copyFileSync(vision+'vision_bundle.mjs',resolve(dir,'vision_bundle.mjs'))
for(const variant of ['','_nosimd'])for(const ext of ['.js','.wasm']){
  const name='vision_wasm'+variant+'_internal'+ext
  copyFileSync(vision+'wasm/'+name,resolve(dir,name))
}
writeFileSync(resolve(dir,'NOTICE.txt'),licenses.join('\n\n'))
