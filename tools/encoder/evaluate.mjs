import * as ort from 'onnxruntime-web/wasm'
import {readFileSync} from 'node:fs'
import {embedder,buildMemory} from '../../src/engine/memory.js'
ort.env.wasm.numThreads=1
const root=(process.env.SOUL_MODELS||'../tmp/us-engine')+'/'
const model=await ort.InferenceSession.create(readFileSync(root+'model_quantized.onnx'))
const encode=embedder(ort,model,readFileSync(root+'vocab.txt','utf8'))
const cases=[
  ['我今天工作好累。','先歇一歇，锅里还有热汤。'],
  ['我刚到家。','到家就好，早点睡。'],
  ['今天试卷发下来了，考得不好。','错一道就会一道，下回别急。'],
  ['','小时候，外婆在老街开了一间小小的裁缝铺。'],
  ['','上学那年，我骑着红色自行车去海边看日出。'],
  ['','每到中秋，我都和舅舅坐在院子里分月饼。']
].map(([cue,text],id)=>({id,text,cue}))
const memory=await buildMemory(cases,encode)
for(const q of ['加班到现在，一点力气也没有了。','干了一天活，累坏了','上班上得筋疲力尽','今天工作把我累坏了','我平安到家啦','这回考试又没考好','考试不及格','咱们以前去哪里看太阳升起来？','外婆以前做什么生意？','姥姥以前是做什么的？','中秋节咱们怎么过？','一起过中秋的是谁？','我想去旅行','你今天吃饭了么？','明天会不会下雨','我现在有力气了','我工作很开心','我今天一点都不累','我还没到家']){
 const {example:e,hits:h}=await memory.search(q)
 console.log(q,e.id,...[e.similarity,e.score,e.margin].map(x=>+x.toFixed(2)),h[0].id,+h[0].score.toFixed(2),+(h[0].score-h[1].score).toFixed(2))
}
