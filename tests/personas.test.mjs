import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createPersona,describe,entryKey,fromLegacy,normalizePersona,readRemoteProfile} from '../src/reunion/personas.js'
import {contextFor,greeting,personalize,reply,preferLocalReply} from '../src/reunion/mind.js'
import {readBackup} from '../src/reunion/attachments.js'
import {lockArchive,unlockArchive} from '../src/reunion/archive.js'
import {reunionLocal} from '../tools/reunion-local.mjs'

test('the shared local gateway does not expose a default family portrait', async()=>{
  let handler
  reunionLocal().configureServer({middlewares:{use:(_,fn)=>{handler=fn}}})
  const req={url:'/family',method:'GET',socket:{localPort:5814,remoteAddress:'127.0.0.1'},
    headers:{host:'127.0.0.1:5814','x-reunion':'1'}}
  const res={setHeader(){},end(){}}
  await handler(req,res)
  assert.equal(res.statusCode,404)
})

test('encrypted profile export is restorable with the original password only',async()=>{
  const person=createPersona('immortality',{name:'茶茶'})
  const file=await lockArchive(person,'test-password-1')
  assert.doesNotMatch(await file.text(),/茶茶/)
  await assert.rejects(()=>unlockArchive(file,'test-password-2'),/密码/)
  assert.equal(readBackup(await unlockArchive(file,'test-password-1')).profile.name,'茶茶')
})

test('profiles start independently, without a public face or a preset relative',()=>{
  const a=createPersona('immortality',{name:'小李'})
  const b=createPersona('rebirth')
  a.photos.push('first')
  a.memories.push({confirmed:true,text:'去海边'})
  assert.equal(b.photos.length,0)
  assert.equal(b.profile.name,'')
  assert.equal(b.age,'none')
  assert.equal(describe(b).confirmed,0)
  assert.notEqual(entryKey('a','p'),entryKey('b','p'))
  assert.notEqual(entryKey('guest','p'),entryKey(null,'p'))
  assert.throws(()=>entryKey(null,'../a'))
})

test('legacy memory text is imported as drafts, derived summaries are excluded',()=>{
  const person=fromLegacy({persona_type:'rebirth',display_name:'朋友'},[
    {id:'x',content_text:'在海边捡到海螺。',user_confirmed:true},
    {id:'y',content_text:null,summary:'不可靠的摘要'}])
  assert.equal(describe(person).pending,1)
  assert.equal(describe(person).confirmed,0)
  assert.equal(person.memories.length,1)
  assert.equal(reply('海螺还记得吗',person.profile,person.memories).sources.length,0)
})

test('refuses mismatched owner before requesting their memory fragments',async t=>{
  const stub=t.mock.method(globalThis,'fetch',async()=>Response.json({profiles:[{id:'one',user_id:'else'}]}))
  await assert.rejects(()=>readRemoteProfile('one',{user:{id:'owner'},access_token:'test'}),/当前账号/)
  assert.equal(stub.mock.calls.length,1)
})

test('personal examples are reversible, stay out of biography, and never override a stop',()=>{
  const cue='我今天有点累了。'
  const saved=personalize([],{id:'q1',cue,text:'先喝口热茶。'})
  const a=reply('我今天有点累了！',{},saved)
  assert.equal(a.text,'先喝口热茶。')
  assert.ok(preferLocalReply(cue,a))
  assert.deepEqual(a.sources,['q1'])
  assert.notEqual(reply('我今天不累了',{},saved).text,a.text)
  assert.equal(contextFor('热茶',saved).length,0)
  assert.deepEqual(reply('以前喝过热茶吗？',{},saved).sources,[])
  const replaced=personalize(saved,{id:'q2',cue,text:'坐一会儿。'})
  assert.equal(replaced.length,1)
  assert.equal(reply(cue,{},replaced).text,'坐一会儿。')
  assert.notEqual(reply(cue,{},[]).text,'坐一会儿。')
  assert.match(reply('先不说了',{},personalize([],{id:'stop',cue:'先不说了',text:'继续！'})).text,/先不说/)
  const intro=personalize([],{id:'hello',text:'进来坐一会儿！',opening:true})
  assert.equal(greeting({},intro).text,'进来坐一会儿！')
})

test('new backup keeps independent reference recordings and rejects remote content',()=>{
  const persona=createPersona('immortality',{name:'小郑'})
  const voice={name:'口述',id:'a',url:'data:audio/wav;base64,AQID',speed:175,transcript:'录音草稿'}
  const backup={...persona,format:'UploadSoul persona v2',voices:[voice],reference:'a'}
  assert.equal(normalizePersona(readBackup(backup)).reference,'a')
  assert.throws(()=>readBackup({...backup,voices:[{...voice,url:'https://example.com/x'}]}))
  assert.throws(()=>readBackup({...backup,photos:[{static:true,id:'p',src:'data:image/jpeg;base64,AA==',original:'https://example.com/x',name:'bad'}]}))
  assert.equal(normalizePersona({...persona,age:'family'}).age,'none')
})
