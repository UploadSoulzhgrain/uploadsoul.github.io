import { test } from 'node:test'
import assert from 'node:assert/strict'
import { contextFor, greeting, reply, retrieve, suggestMemory, preferLocalReply } from '../src/reunion/mind.js'
import { readBackup } from '../src/reunion/attachments.js'
import { wave } from '../src/reunion/audio.js'
import { readStory } from '../src/reunion/storage.js'
import { buildPrompt } from '../tools/reunion-local.mjs'

const profile={name:'爸爸',nickname:'小树',style:'温暖',description:'',rate:1,motion:.5,speaker:124}
const saved={text:'我们那年去海边散步。',confirmed:true,id:'s',kind:'story',createdAt:8}
const recent={text:'我计划下周去学游泳。',confirmed:true,id:'n',kind:'recent',createdAt:12}
const other=[{...saved,confirmed:false,id:'p'}, {...saved,role:'assistant',id:'a'},
  {...saved,id:'m',text:'对话记忆\n用户：去海边吧\n数字人：那年下雨'}]

test('nickname, emotional cues and factual questions do not wait on generation',()=>{
  for(const text of ['我是谁？','爸爸','我好想你','你还记得海边吗？','我今天学会了游泳','晚安']){
    assert.ok(preferLocalReply(text,reply(text,profile,[saved])))
  }
  assert.match(reply('我叫什么？',profile,[]).text,/小树/)
  assert.equal(preferLocalReply('今天风很大。',reply('今天风很大。',profile,[])),false)
})
test('model sees relevant text and corrections without files or unconfirmed records',()=>{
  const style={...saved,id:'voice',text:'经常叫我小宝',kind:'style'}
  const input=contextFor('今天去了海边',[...other,recent,{...saved,asset:{url:'private'}},style])
  assert.deepEqual(input.map(m=>m.id),['voice','s'])
  assert.equal(input[1].asset,undefined)
  assert.match(reply('我叫什么？',{},input).text,/小宝/)
})

test('only confirmed human material informs recall and proactive greetings',()=>{
  assert.deepEqual(retrieve('爸，还记得海边吗？',other),[])
  assert.deepEqual(reply('还记得海边吗？',profile,[...other,saved]).sources,['s'])
  assert.deepEqual(greeting(profile,[...other,recent,saved]).sources,['n'])
  assert.doesNotMatch(greeting(profile,other).text,/海边/)
  assert.match(greeting(profile,[recent]).text,/小树/)
})
test('a claim needs review, questions, hypotheticals and a request to forget are excluded',()=>{
  assert.equal(suggestMemory('以前爸爸常带我去海边。').kind,'story')
  assert.equal(suggestMemory('我今天学会游泳了').kind,'recent')
  assert.equal(suggestMemory('他常说饭要慢慢吃。').kind,'style')
  for(const text of ['爸爸以前去过海边吗？','别记住今天我去海边了','假如我今天去了医院','数字人：我今天学滑冰了'])
    assert.equal(suggestMemory(text),null)
})
test('conversation pauses and unsupported events do not become claims',()=>{
  assert.match(reply('这个先不聊了',profile,[saved]).text,/先不说/)
  assert.match(reply('那年去了哪里？',profile,[]).text,/说不准/)
  assert.equal(reply('我心里很难过',profile,[]).emotion,'thoughtful')
  assert.doesNotMatch(greeting(profile,[{...recent,text:'今天我很难过。'}]).text,/难过/)
})
test('prompt excludes aborted assistant turns and pending memories',()=>{
  const prompt=buildPrompt({text:'那年海边？',profile,memories:other,
    messages:[{role:'assistant',text:'我去了海边',interrupted:true}]})
  assert.deepEqual(prompt.sources,[])
  assert.equal(prompt.messages.length,2)
  assert.doesNotMatch(prompt.messages[0].content,/海边/)
})
test('mono PCM has the expected duration and sample rate',async()=>{
  const wav=wave([new Float32Array(4800)],48000)
  const view=new DataView(await wav.arrayBuffer())
  assert.equal(view.getUint32(24,true),16000)
  assert.equal(view.getUint32(40,true),3200)
})
test('portable archive preserves photos and rejects script URLs',()=>{
  const data={format:'UploadSoul family v1',profile,photos:[],scene:'coast',memories:[saved,recent]}
  assert.deepEqual(readBackup(JSON.parse(JSON.stringify(data))).profile,profile)
  assert.throws(()=>readBackup({...data,memories:[{...saved,asset:{url:'javascript:no'}}]}))
})
test('LoomInk imports original text and transcript, never generated chapter',async()=>{
  function entry(path,value) {
    const name=Buffer.from(path), content=Buffer.from(value), h=Buffer.alloc(30)
    h.writeUInt32LE(0x04034b50);h.writeUInt32LE(content.length,18);h.writeUInt32LE(content.length,22)
    h.writeUInt16LE(name.length,26)
    return Buffer.concat([h,name,content])
  }
  const meta={format:'LoomInk local story archive',version:1,files:{original:'a.md',chapter:'b.md'},transcriptText:'本人录音'}
  const zip=new Blob([entry('metadata.json',JSON.stringify(meta)),entry('a.md','## 原始文字\n\n老家的小桥'),entry('b.md','整理后的故事')])
  assert.equal(await readStory(zip),'老家的小桥\n本人录音')
})
