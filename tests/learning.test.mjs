import test from 'node:test'
import assert from 'node:assert/strict'
import {chatRows,collectChat,review} from '../src/reunion/learning.js'
import {reply,contextFor,greeting,personalize} from '../src/reunion/mind.js'

const raw='小林：到家了吗？\n阿兰：到啦，你早点歇着。\n助手：编造的往事。\n阿兰：这句没有上一句。\n小林：验证码是123456\n阿兰：谢谢\n阿兰：密码不要给别人'
test('only explicitly selected human replies to adjacent lines become pending examples',()=>{
  const rows=chatRows(raw)
  assert.deepEqual([...new Set(rows.map(r=>r.name))],['小林','阿兰'])
  const notes=collectChat(rows,'阿兰','style',[])
  assert.equal(notes.length,1)
  assert.equal(notes[0].cue,'到家了吗？')
  assert.equal(notes[0].text,'到啦，你早点歇着。')
  assert.equal(notes[0].confirmed,false)
  assert.equal(collectChat(rows,'阿兰','style',notes).length,0)
  assert.doesNotMatch(JSON.stringify(collectChat(rows,'阿兰','story',[])),/验证码|密码|编造|小林/)
  assert.equal(collectChat(chatRows('[10:30] 小林: 到了吗\n[10:31] 阿兰: 到了'),'阿兰','style',[]).length,1)
})
test('approval, learning from a reply, undo and correction stay scoped to the right source',()=>{
  const cue='到家了吗？'
  const [note]=collectChat(chatRows(raw),'阿兰','style',[])
  const answer=notes=>reply(cue,{},notes)
  assert.notEqual(answer([note]).text,note.text)
  const approved=review([note],note.id,true)
  assert.equal(answer(approved).text,note.text)
  assert.deepEqual(answer(approved).sources,[note.id])
  assert.deepEqual(contextFor(cue,approved),[])
  assert.doesNotMatch(greeting({},approved).text,/歇着/)
  const corrected=personalize(approved,{id:'temporary',text:'路上慢点。',cue})
  assert.equal(corrected[0].id,note.id)
  assert.equal(corrected[0].revision,3)
  assert.equal(answer(corrected).text,'路上慢点。')
  assert.deepEqual(answer(review(corrected,note.id,false)).sources,[])
})
