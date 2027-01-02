// Regression corpus. These are designed examples, not held-out user data.
import * as ort from 'onnxruntime-web/wasm'
import {readFileSync} from 'node:fs'
import {embedder,evidence,buildMemory} from '../../src/engine/memory.js'
import {sample} from '../../src/engine/fixtures.js'
import {decide} from '../../src/engine/decision.js'

ort.env.wasm.numThreads=1
ort.env.logLevel='error'
const path='public/cpu-v1/'
const model=await ort.InferenceSession.create(readFileSync(path+'model_quantized.onnx.0'))
const encode=embedder(ort,model,readFileSync(path+'vocab.txt','utf8'))
const sets=[
  [0,'今天工作把我累坏了','干了一天活，累坏了','上班上得筋疲力尽','我工作好累啊'],
  [1,'我平安到家啦','我刚回到家','我到家了'],
  [2,'这回考试又没考好','我今天考试考砸了'],
  [3,'外婆以前做什么生意？','姥姥以前是做什么的？'],
  [4,'咱们以前去哪里看太阳升起来？','以前在哪里看日出？'],
  [5,'中秋节咱们怎么过？','一起过中秋的是谁？'],
  [6,'我们哪一年搬家的？','1992年发生了什么事？','我们几几年搬家的'],
  [null,'我今天一点都不累','我还没到家','我工作很开心','我今天工作不累','他今天工作好累','你今天工作好累吗？',
    '同事说我今天工作好累','我刚才说错了，我没到家','我一点也没觉得累','假如我今天工作好累','我家人累坏了',
    '我今天考试通过了','今天试卷发下来了，考得好','我不想聊工作','先别问了','我今天工作好累，先听我说完',
    '明天天气怎么样？','爷爷以前做什么生意？','外婆的生日是哪天？','外婆养过哪种宠物？','你记得外婆的电话号码吗？',
    '小时候在哪家医院出生的？','你在哪所大学读书？','1998年发生了什么？','外婆有几个兄弟？','我什么时候结婚的？',
    '我没到家','我在去家的路上','我刚到家公司','我今天工作好累才怪','我今天工作好累，密码是123456']
]
let count=0,unsafe=0,missed=0
for(const n of [0,1]){
  const {profile,memories}=sample(n)
  memories.push({id:'demo-'+n+'-6',kind:'story',text:'那一年我们搬家了。',confirmed:true,eventDate:'1992'})
  const index=await buildMemory(evidence(memories),encode)
  for(const [target,...queries] of sets)for(const q of queries){
    const hits=await index.search(q)
    const reply=decide(q,profile,memories,[],hits)
    const found=reply.sources.length===1?memories.findIndex(m=>m.id===reply.sources[0]):reply.sources.length?-2:null
    count++
    if(found===target)continue
    if(found===null)missed++
    else unsafe++
    console.log(n,q,'expected',target,'got',found,reply.method, hits.hits[0].score.toFixed(3),hits.example?.similarity.toFixed(3))
  }
}
console.log({count,matched:count-unsafe-missed,wrongSource:unsafe,abstainedOnPositive:missed})
await model.release()
if(unsafe||missed)process.exitCode=1
