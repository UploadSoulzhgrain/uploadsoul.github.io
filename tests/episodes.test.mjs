import test from 'node:test'
import assert from 'node:assert/strict'
import {converse,openMeeting,noteFor} from '../src/engine/continuity.js'
import {addTurn,blankDetails,casualEpisode,lastStories,storyPrompt} from '../src/engine/episodes.js'
import {readBackup} from '../src/reunion/attachments.js'
import {createPersona} from '../src/reunion/personas.js'
import {speech} from '../cloud/speech.mjs'
import {inferenceApi} from '../src/reunion/inference.js'

const topic={text:'小时候你每天送我上学。',narrator:'我',topicKey:'河边',episode:{stage:'小时候',habit:'爱戴草帽',quote:'慢点走。',cue:'我走得太快了'},
  id:'a',confirmed:true,eventDate:'1994',kind:'story',createdAt:Date.now()}
const profile={nickname:'小宇'}
test('ordinary meetings have no assignment and no interview',()=>{
  const plan={...topic,kind:'recent',text:'下周准备面试。'}
  const first=openMeeting(profile,[plan])
  assert.match(first.text,/小宇/)
  assert.doesNotMatch(first.text,/面试|今天|任务|？/)
  assert.equal(first.sources.length,0)
  assert.match(converse('爸，我想你了',profile,[]).text,/在呢/)
})
test('casual speech proposes a quote only when clearly attributed to the addressee',()=>{
  const text='我小时候你总说“歇会儿再走。”'
  assert.equal(noteFor(text,[]).episode.quote,'歇会儿再走。')
  assert.equal(casualEpisode('我小时候别人常说“好啊”。').episode.quote,'')
  assert.equal(casualEpisode('我小时候，你总是给我剥橘子。').episode.habit,'总是给我剥橘子')
  assert.equal(converse(text,profile,[]).method,'听你说起往事')
  assert.equal(noteFor('我小时候在老家，这件事不要记。',[]),null)
  assert(!casualEpisode('要是我小时候你总说“早上好”。'))
})
test('story fragments stay pending, can be resumed, and never ingest a prompt or pause',()=>{
  const entry={...topic,text:'',episode:blankDetails('小时候'),confirmed:false}
  const a=addTurn(entry,'那天一起走过小桥。')
  const b=addTurn(a.entry,'你总爱戴草帽。')
  assert.equal(b.entry.text,'那天一起走过小桥。\n你总爱戴草帽。')
  assert(!b.entry.confirmed)
  assert(!lastStories([b.entry]).length)
  assert.match(storyPrompt(b.entry,true),/河边/)
  for(const line of ['到这里','编个故事','你还记得吗？','别存这句','密码123456'])assert(!addTurn(b.entry,line).entry)
  assert.equal(lastStories([topic,{...topic,id:'other'}]).length,1)
  assert(!lastStories([{...topic,noPrompt:true}]).length)
})
test('habit, literal quote and chosen response are revoked together with their source',()=>{
  const answer=converse('河边你有什么习惯？',profile,[topic])
  assert.match(answer.text,/戴草帽/)
  const next=converse('你那时候常说什么？',profile,[topic],[{...answer,role:'assistant'}])
  assert.match(next.text,/慢点走/)
  const correct=converse('我走得太快了',profile,[topic])
  assert.equal(correct.text,'慢点走。')
  assert(correct.personalized)
  assert(!converse('我走得太快了',profile,[{...topic,confirmed:false}]).personalized)
  assert(!converse('我走得太快了吗？',profile,[topic]).personalized)
  const other={...topic,id:'b',topicKey:'门口',episode:{...topic.episode,quote:'不能跑。'}}
  assert(!converse('我走得太快了',profile,[topic,other]).personalized)
  assert.equal(converse('小时候你常说什么？',profile,[topic,other]).method,'请核对往事')
})
test('personal backups validate episode fields',()=>{
  const data={...createPersona(),format:'UploadSoul persona v2',memories:[topic]}
  assert.deepEqual(readBackup(data).memories[0].episode,topic.episode)
  assert.throws(()=>readBackup({...data,memories:[{...topic,episode:{...topic.episode,quote:''}}]}))
})
const slot='00000000-0000-4000-8000-000000000001'
const rows=[{slot,owner:'a',provider:'bailian',approved:true,model:'cosyvoice-v3-plus',voice:'cosyvoice-v3-plus-example'},
  {slot,owner:'a',provider:'siliconflow',approved:true,voice:'speech:demo:example:sample'}]
const env={DB:{prepare:()=>({bind:(who,k)=>({first:()=>who==='a'&&k===slot})})},
  VOICE_BINDINGS:JSON.stringify(rows),VOICE_DAILY_CALLS:'25',SILICONFLOW_API_KEY:'test-only',DASHSCOPE_API_KEY:'test-only',DASHSCOPE_WORKSPACE:'test-space'}
const body={slot,text:'慢慢来，别着急。',provider:'bailian'}
const wave=()=>{const raw=new Uint8Array(2048);raw.set([82,73,70,70]);raw.set([87,65,86,69],8);return new Response(raw)}
function call(input=body,{account='a',config=env,permit=()=>true,send=()=>assert.fail('unexpected external call')}={}){
  const req=new Request('https://example.invalid/v1/speech',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(input)})
  return speech(req,config,()=>account,permit,send)
}
test('account, slot, positive quota and operator approval are required before voice synthesis',async()=>{
  assert.equal((await call(body,{account:null})).status,401)
  assert.equal((await call(body,{account:'b'})).status,403)
  for(const patch of [{VOICE_DAILY_CALLS:0},{VOICE_DAILY_CALLS:181},{VOICE_BINDINGS:'[]'},{DASHSCOPE_API_KEY:''}])
    assert.equal((await call(body,{config:{...env,...patch}})).status,403)
  for(const patch of [{voice:'custom'},{text:'<speak>hi</speak>'},{text:'借钱'},{text:'a'.repeat(121)}])
    assert.equal((await call({...body,...patch})).status,400)
  assert.equal((await call(body,{permit:()=>false})).status,429)
  assert.deepEqual(await (await call({slot})).json(),{providers:['bailian','siliconflow']})
  assert.deepEqual(await (await call({slot},{account:'b'})).json(),{providers:[]})
})
test('Bailian accepts only provider storage downloads, without forwarding authentication',async()=>{
  const calls=[]
  const send=async(url,opts)=>{
    calls.push([url,opts])
    return calls.length===1?Response.json({output:{audio:{url:'https://example.oss-cn-beijing.aliyuncs.com/a.wav'}}}):wave()
  }
  const response=await call(body,{send})
  assert.equal(response.status,200)
  assert.equal(calls.length,2)
  assert.equal(JSON.parse(calls[0][1].body).input.voice,rows[0].voice)
  assert(!calls[1][1].headers)
  assert.equal(calls[1][1].redirect,'error')
  assert.equal((await call(body,{send:()=>Response.json({output:{audio:{url:'https://example.invalid/track'}}})})).status,502)
})
test('SiliconFlow uses the selected registered voice, a single call and PCM WAV playback',async()=>{
  let count=0
  const reply=await call({...body,provider:'siliconflow'},{send:(url,opts)=>{
    assert.equal(url,'https://api.siliconflow.cn/v1/audio/speech')
    const msg=JSON.parse(opts.body)
    assert.equal(msg.voice,rows[1].voice)
    assert.equal(msg.input,body.text)
    count++
    return wave()
  }})
  const remote=inferenceApi({access_token:'fake'},async()=>reply)
  const wav=await remote('speech',body,new AbortController().signal)
  assert.equal(wav.byteLength,2048)
  assert.equal(count,1)
})
