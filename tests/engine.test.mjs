import {test} from 'node:test'
import assert from 'node:assert/strict'
import {compatible,decide,revise,undoRevision,tendencies} from '../src/engine/decision.js'
import {sample} from '../src/engine/fixtures.js'
import {evidence,buildMemory} from '../src/engine/memory.js'
import {timeline} from '../src/engine/timeline.js'
import {motionTrack} from '../src/engine/portrait.js'
import {cut,locate} from '../src/engine/segments.js'
import {wave} from '../src/reunion/audio.js'
import {utterance} from '../src/reunion/inference.js'
import {legacy} from '../src/reunion/legacy.js'
import {review} from '../src/reunion/learning.js'
import {inference,validWave} from '../cloud/inference.mjs'

const {profile,memories}=sample()
const note=(id,text,extra)=>({id,kind:'story',confirmed:true,text,...extra})
const match={example:{id:memories[0].id,similarity:.82,score:.36,margin:.3}}
const answer=(query,rows=memories)=>decide(query,profile,rows,[],match)
for(const [name,query] of [
  ['negation','我今天一点都不累'],['different speaker','他今天工作好累'],['contrast','其实我今天工作好累'],
  ['joy','我工作很开心'],['distance','我还没到家'],['question','我今天工作好累吗？'],
  ['illness','我今天生病了，工作好累'],['do not ask','今天工作很累，先别问我'],
  ['privacy','我的密码是53007，工作好累'],['person','妈妈今天工作好累'],['future','明天工作好累'],
  ['hypothetical','如果今天工作好累'],['identity','你是本人吗？']
])test('reject false example · '+name,()=>assert.ok(!answer(query).personalized))

test('paraphrase, correction, undo, pause, no stale evidence',()=>{
  const q='今天工作把我累坏了'
  assert(compatible(q,memories[0].cue))
  assert.equal(answer(q).text,memories[0].text)
  const changed=revise(memories,{cue:memories[0].cue,text:'早点睡吧。',id:'x'})
  assert.equal(answer(q,changed).text,'早点睡吧。')
  assert.equal(changed[0].revision,2)
  assert.equal(answer(q,undoRevision(changed,changed[0].id)).text,memories[0].text)
  assert(!answer(q,review(changed,changed[0].id,false)).personalized)
  assert(!answer(q,sample(1).memories).personalized)
  assert(!decide(q,profile,memories,[],{example:{...match.example,margin:0}}).personalized)
})

test('vector index prunes revoked material, reuses unchanged embeddings and refits new labels',async()=>{
  const cache=new Map()
  const encode=async text=>Float32Array.from(text.includes('累')?[1,0]:[0,1])
  const rows=evidence([memories[0],memories[1],note('s','助手：假的'),note('x','私密',{confirmed:false}),note('a','不是本人',{role:'assistant'})])
  assert.equal(rows.length,2)
  const one=await buildMemory(rows,encode,cache)
  assert.equal((await one.search('太累')).example.id,memories[0].id)
  assert.equal((await buildMemory(rows,encode,cache)).report.computed,0)
  await buildMemory(rows.slice(1),encode,cache)
  assert.equal(cache.size,1)
  await buildMemory([],encode,cache)
  assert.equal(cache.size,0)
})

test('late paragraph can be searched and attributed with no attached bytes',()=>{
  const record=note('t','曾有一棵树。'.repeat(70)+'外婆开了一间裁缝铺。',{asset:{url:'private'}})
  const row=evidence([record]).at(-1)
  assert.match(row.text,/裁缝铺/)
  assert(!row.asset)
  const result={hits:[{...row,score:.72}]}
  assert.deepEqual(decide('外婆以前做什么生意？',{},[record],[],result).sources,['t'])
  assert.deepEqual(decide('爷爷以前做什么生意？',{},[record],[],result).sources,[])
  assert.deepEqual(decide('外婆以前做什么生意？',{},[],[],result).sources,[])
})

test('distinct human responses can establish a preference and be removed',()=>{
  const pairs=Array.from({length:6},(_,i)=>note('p'+i,'好。',{kind:'style',cue:'事情'+i}))
  assert.equal(tendencies(pairs).listen,true)
  assert.equal(tendencies(pairs.slice(0,4)).listen,false)
  assert.equal(tendencies([...pairs,...pairs]).count,6)
  assert.equal(tendencies([...pairs,note('v','喜欢追问',{kind:'style'})]).listen,false)
  assert.doesNotMatch(answer('我这两天有点难过',pairs).text,/？/)
})

test('timeline uses event year, not ingestion year, and abstains on conflict',()=>{
  const list=[note('a','我们搬家了。',{eventDate:'1992',createdAt:500}),note('b','1977年回了老家。',{createdAt:600}),note('c','日期未知。',{createdAt:9})]
  assert.deepEqual(timeline(list).map(m=>m.when),['1977','1992',''])
  assert.match(answer('我们哪一年搬家的？',list).text,/1992/)
  assert.deepEqual(answer('1998年发生了什么事？',list).sources,[])
  assert.match(answer('我们哪一年搬家的？',[...list,note('d','第二次搬家',{eventDate:'2020'})]).text,/不确定/)
})

test('wave cut keeps distant speech and preserves a loud channel without introducing clipping',async()=>{
  const a=new Float32Array(48000)
  for(let i=4000;i<16000;i++)a[i]=.007*Math.sin(i*.25)
  for(let i=30000;i<43000;i++)a[i]=.75*Math.sin(i*.25)
  const runs=locate(a,16000)
  assert.equal(runs.length,2)
  const first=cut(a,16000,runs[0].start,runs[0].end,4)
  assert.equal(first.gain,4)
  const second=cut(a,16000,runs[1].start,runs[1].end,4)
  assert(second.gain<1.4)
  assert.throws(()=>cut(a,16000,0,.01))
  assert(validWave(new Uint8Array(await wave([a],16000).arrayBuffer())))
  assert(!validWave(new Uint8Array(await wave([a],16000,24000).arrayBuffer())))
})

test('legacy import is read-only, scoped to the signed-in account, and never trusts wrong owner responses',async()=>{
  const id=crypto.randomUUID(),owner=crypto.randomUUID(),session={user:{id:owner},access_token:'test'}
  const client=(wrong=false)=>legacy(session,async(url,options)=>{
    assert(!options.method||options.method==='GET')
    const u=new URL(url)
    assert.equal(u.searchParams.get('user_id'),'eq.'+owner)
    if(url.includes('/profiles?'))return Response.json([{id,user_id:owner,display_name:'老李'}])
    assert.equal(u.searchParams.get('profile_id'),'eq.'+id)
    return Response.json([{id:crypto.randomUUID(),user_id:wrong?crypto.randomUUID():owner,profile_id:id,content_text:'海边',memory_date:'1991-01-02'}])
  },'https://test.invalid','test')
  const data=await client().importProfile(id)
  assert.equal(data.memories[0].eventDate,'1991-01-02')
  assert.equal(data.memories[0].confirmed,false)
  await assert.rejects(client(true).importProfile(id),/归属/)
})

test('cloud payload excludes archives, generated words and arbitrary fields',()=>{
  const line=utterance('今天天气很热',profile,memories,[{role:'assistant',text:'secret'}])
  assert.deepEqual(Object.keys(line),['text','style','previous'])
  assert.doesNotMatch(JSON.stringify(line),/阿兰|secret|裁缝铺/)
  assert.equal(utterance('我的验证码',profile,[],[]),null)
  assert.equal(utterance('以前你住在哪儿？',profile,[],[]),null)
})

test('cloud guard rejects extra sample text, missing account, invalid WAV and exhausted budget',async()=>{
  let calls=0
  const env={DB:{},AI:{run:async()=>{calls++;return {response:'慢点儿，咱不急。'}}}}
  async function run(input,path='/v1/sample',who=null,cap=true){
    const body=JSON.stringify(input)
    return inference(new Request('https://test.invalid'+path,{method:'POST',body,headers:{'content-type':'application/json','content-length':Buffer.byteLength(body)}}),env,path,async()=>who,async()=>cap)
  }
  assert.equal((await run({person:0,line:0,text:'secret'})).status,400)
  assert.equal((await run({},'/v1/express')).status,401)
  assert.equal((await run({},'/v1/listen','a')).status,413)
  assert.equal((await run({person:0,line:0},'/v1/sample',null,false)).status,429)
  assert.equal(calls,0)
  assert.equal((await run({person:0,line:0})).status,200)
  assert.equal(calls,1)
})

test('arrival, continued listening and private memory take precedence over strong similarity',()=>{
  const arrival={example:{id:memories[1].id,similarity:.98,score:.88,margin:.85}}
  for(const q of ['我在去家的路上','我刚到家公司','我还没到家'])
    assert(!decide(q,profile,memories,[],arrival).personalized)
  assert.match(answer('我今天工作好累，先听我说完').text,/听着/)
  assert.deepEqual(answer('1998年发生了什么事？',[note('secret','密码是 45678',{eventDate:'1998'})]).sources,[])
})

test('continue a narrated timeline without unrelated, unconfirmed or repeated events',()=>{
  const h=[{role:'assistant',sources:['a']}]
  const records=[note('a','外婆读书',{eventDate:'1970'}),note('b','叔叔上班',{eventDate:'1971'}),
    note('c','姥姥唱歌',{eventDate:'1973',narrator:'大姨'}),note('d','外婆买房',{eventDate:'1972',confirmed:false})]
  const next=decide('后来呢？',profile,records,h)
  assert.match(next.text,/1973.*大姨.*唱歌/)
  assert.deepEqual(next.sources,['c'])
  assert.deepEqual(decide('后来呢？',profile,records,[...h,{role:'assistant',...next}]).sources,[])
})

test('pose measurements are centered, smoothed and bounded',()=>{
  assert.deepEqual(motionTrack([[0,0,0]]),[])
  assert.deepEqual(motionTrack(Array(12).fill([1,1,1]))[0],[0,0,0])
  const track=motionTrack(Array.from({length:16},(_,i)=>[i,i*.03,i*.01]))
  assert.equal(track.length,16)
  assert(track.every(([x,y,z])=>Math.abs(x)<=.15&&Math.abs(y)<=.085&&Math.abs(z)<=.05))
  assert(track[0][0]<0&&track.at(-1)[0]>0)
})
