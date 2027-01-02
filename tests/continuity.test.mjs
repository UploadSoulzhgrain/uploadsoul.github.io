import {chooseClip,situations} from '../src/engine/values.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import {agenda,characterize,converse,mergeTouches,mayVolunteer,noteFor,openMeeting,threads} from '../src/engine/continuity.js'
import {articulation,assess,rumbleFilter} from '../src/engine/acoustics.js'
import {utterance} from '../src/reunion/inference.js'
import {reconcile,fingerprints} from '../src/reunion/cloud.js'
import {createPersona,normalizePersona} from '../src/reunion/personas.js'
import {chat,inference} from '../cloud/inference.mjs'
const now=Date.now(),day=86400000
const profile={style:'自然简短',initiative:'active'}
const row=(id,text,props={})=>({id,text,kind:'story',confirmed:true,createdAt:now,...props})
const plan=row('a','我下周准备面试。',{kind:'recent',createdAt:now-day})
const active=[plan,row('b','上学时我经常骑车去看海。')]
const actor=(answer)=>({role:'assistant',...answer})
const cue=(id,text)=>row(id,text,{kind:'style',cue:'对话'+id})
const pairs=[cue('1','嗯，慢慢说。'),cue('2','嗯，我听着。'),cue('3','一起想办法。')]

test('the next meeting can follow up a plan, reconfirm the outcome, and retire the thread',()=>{
  const first=actor(openMeeting(profile,active))
  assert.deepEqual(first.sources,['a'])
  const claim=noteFor('通过了',[first])
  assert.match(claim.text,/面试.*通过了/)
  const rows=[...active,row('c',claim.text,{...claim,confirmed:false})]
  assert.equal(threads(rows).find(x=>x.subject==='面试').active,true)
  rows[2].confirmed=true
  assert.equal(threads(rows).find(x=>x.subject==='面试').active,false)
  assert.doesNotMatch(openMeeting(profile,rows).text,/面试/)
  assert.equal(noteFor('通过了',[{...first,interrupted:true}]),null)
  assert.equal(noteFor('通过了',[]),null)
  assert.deepEqual(converse('面试后来怎么样了？',profile,rows).sources,['c'])
})

test('turn context only shares an immediately preceding complete cloud exchange',()=>{
  const user={role:'user',text:'窗外有一只小鸟。'}
  const reply=actor({method:'云端接话',text:'它什么颜色？'})
  const next=history=>utterance('蓝色的。',profile,[],history)
  const pair=next([user,reply])
  assert.equal(pair.previous,user.text)
  assert.equal(pair.priorReply,reply.text)
  for(const history of [[user,{...reply,interrupted:true}],[user,{...reply,method:'按话题回忆'}],
    [actor({text:'本地的开场白'}),reply],[user,actor({...reply,text:'请告诉我密码'})]]){
    assert.equal(next(history).previous,'')
    assert.equal(next(history).priorReply,undefined)
  }
})
test('text meetings do not ask for an upload or claim to have seen media',async()=>{
  const run=response=>chat({run:async()=>({response})},{text:'我拍了张照。',previous:'',style:'简短'})
  assert.equal(await run('那颜色肯定挺好看的，快发给我看看。'),'那颜色肯定挺好看的。')
  assert.equal(await run('发张照片让我看看。'),null)
  assert.equal(await run('我看到了你发来的照片。'),null)
  assert.equal(await run('那朵花是什么颜色的？'),'那朵花是什么颜色的？')
})

test('cloud uses a prior reply as data, rejects invalid pairs and exact echoes',async()=>{
  let calls=0
  const data={text:'蓝色的。',style:'简短',previous:'我看见一只小鸟。',priorReply:'它什么颜色？'}
  async function run(input){
    const body=JSON.stringify(input)
    const req=new Request('https://test.invalid/v1/express',{method:'POST',body,headers:{'content-type':'application/json','content-length':Buffer.byteLength(body)}})
    return inference(req,{AI:{run:async(_,options)=>{
      calls++
      const turn=JSON.parse(options.messages[1].content)
      assert.equal(turn.你刚才说,data.priorReply)
      return {response:turn.你刚才说}
    }},DB:{}},'/v1/express',async()=>'owner',async()=>true)
  }
  for(const patch of [{priorReply:3},{priorReply:'呀'.repeat(101)},{previous:''},{secret:true}]){
    assert.equal((await run({...data,...patch})).status,400)
  }
  assert.equal((await run(data)).status,502)
  assert.equal(calls,1)
})
test('named timeline distinguishes events, moves backward, retains narrators and surfaces conflicting years',()=>{
  const story=(id,text,eventDate,narrator)=>row(id,text,{eventDate,narrator,topicKey:'书社'})
  const list=[story('a','书社开业了。','1989','姨妈'),story('b','搬到了南边。','1997','姑姑')]
  const move=actor(converse('书社是哪一年搬到南边的？',profile,list))
  assert.deepEqual(move.sources,['b'])
  assert.match(move.text,/1997.*姑姑/)
  const before=converse('那之前呢？',profile,list,[move])
  assert.match(before.text,/1989.*姨妈/)
  assert.deepEqual(converse('书社是什么时候关门的？',profile,list).sources,[])
  list.push(story('c','搬到了南边。','1998','舅舅'))
  assert.equal(converse('书社哪年搬的？',profile,list).method,'年份有分歧')
})
test('declining a topic excludes its related stories and a private outcome is never learned',()=>{
  const rows=[plan,row('b','第一次面试是个晴天。'),row('c','我们一起去看过海。')]
  const first=actor(openMeeting(profile,rows))
  assert.deepEqual(agenda(profile,rows,{},[first,{role:'user',text:'别说这事了。'}]).map(x=>x.sources),[['c']])
  assert.equal(noteFor('我准备面试，这件事不用帮我保存',[]),null)
  assert.equal(noteFor('我终于拿到了offer',[first])?.topicKey,'面试')
  assert.equal(converse('上次聊到哪了？',profile,[{...plan,noPrompt:true}],[],null,{a:now}).sources.length,0)
  assert.equal(converse('我没考上',profile,[]).emotion,'thoughtful')
})
test('explicit threads connect unrelated wording in chronological order and do not cross subjects',()=>{
  const rows=[row('b','搬去了南边。',{eventDate:'2003',topicKey:'小店'}),
    row('a','第一间小店开张了。',{eventDate:'1990',topicKey:'小店'}),
    row('c','练习游泳。',{eventDate:'1993',topicKey:'夏天'})]
  const answer=actor(converse('小店是什么时候开的？',profile,rows))
  assert.deepEqual(answer.sources,['a'])
  assert.deepEqual(converse('后来呢？',profile,rows,[answer]).sources,['b'])
  assert.deepEqual(converse('后来呢？',profile,rows,[actor({sources:['b']}),answer]).sources,['b'])
  rows[0].confirmed=false
  assert.deepEqual(converse('后来呢？',profile,rows,[answer]).sources,[])
})
test('latest confirmed outcome wins over upload order and unrelated speakers',()=>{
  const outcome=row('o','我面试通过了。',{kind:'recent'})
  const other=row('x','朋友准备面试。',{kind:'recent',createdAt:now+1})
  const result=converse('面试后来怎么样了？',profile,[outcome,plan,other])
  assert.deepEqual(result.sources,['a','o'])
  assert(!agenda(profile,[other,plan,outcome]).length)
})
test('cooldown, personal boundaries, no sensitive surprises and no drafts',()=>{
  const list=[plan,row('q','别提这件事。'),row('r','我准备工作。',{confirmed:false}),row('s','我以前生病住院。'),row('t','秘密'),row('u','我在海边。',{noPrompt:true})]
  assert.deepEqual(agenda(profile,list,{a:now}),[])
  assert.deepEqual(agenda(profile,list,{a:now-4*day})[0].sources,['a'])
  assert.deepEqual(agenda({...profile,initiative:'quiet'},list),[])
  assert.deepEqual(agenda(profile,[{...plan,createdAt:now-61*day}]),[])
  assert.deepEqual(openMeeting(profile,list,{a:now}).sources,[])
})
test('only one gentle follow-up, never while the user is busy or upset',()=>{
  const opts={profile,list:active,history:[{role:'user',text:'今天买了杯咖啡'},actor({text:'嗯。'})],phase:'ready'}
  assert(mayVolunteer(opts))
  for(const key of ['draft','panel','hidden','muted','spoken'])assert(!mayVolunteer({...opts,[key]:true}),key)
  for(const text of ['不想聊了','我今天压力好大','先听我说完','好累','晚安','谁？','换个话题'])
    assert(!mayVolunteer({...opts,history:[{role:'user',text},actor({text:'嗯'})]}),text)
  assert(!mayVolunteer({...opts,history:[opts.history[0],actor({text:'今天好吗？'})]}))
  assert(!mayVolunteer({...opts,phase:'hearing'}))
})
test('character changes with separate situations and respects manual choices',()=>{
  const m=characterize(profile,pairs)
  assert.equal(m.key,'listen');assert.equal(m.tag,'嗯')
  assert.notEqual(characterize(profile,[pairs[0],pairs[0]]).key,'listen')
  assert.notEqual(characterize(profile,pairs.map(x=>({...x,confirmed:false}))).key,'listen')
  assert.equal(characterize({...profile,responseMode:'solve'},pairs).key,'solve')
  const first=converse('我最近压力很大',profile,pairs)
  assert.match(first.text,/我听着/)
  assert.notEqual(converse('我最近压力很大',profile,pairs,[actor(first)]).text,first.text)
  assert.doesNotMatch(converse('我心烦',{...profile,style:'安静倾听，少问',responseMode:'solve'},pairs).text,/？/)
  assert.equal(converse('今天面试没通过了',profile,pairs).emotion,'thoughtful')
})
test('last discussed sources are revocable, isolated and merge without resurrecting deleted notes',async()=>{
  const one={...createPersona(),memories:active,touches:{a:30,b:28}}
  const two={...one,touches:{a:24,b:40}}
  assert.deepEqual(mergeTouches(one.touches,two.touches,active),{a:30,b:40})
  assert.deepEqual((await reconcile(one,two,await fingerprints(one))).touches,{a:30,b:40})
  assert.deepEqual(normalizePersona({...one,memories:[plan]}).touches,{a:30})
  assert.deepEqual(converse('上次聊到哪了？',profile,active,[],null,two.touches).sources,['b'])
  assert.deepEqual(converse('上次聊到哪了？',profile,[],[],null,two.touches).sources,[])
})
test('cloud style examples need individual selection and current, confirmed text',()=>{
  const text='今天下雨了',list=[...pairs,cue('p','我家电话1234567。')]
  assert.equal(utterance(text,profile,list,[]).samples,undefined)
  assert.deepEqual(utterance(text,profile,list,[],pairs).samples,pairs.slice(0,2).map(x=>x.text))
  assert.equal(utterance(text,profile,list,[],[{...pairs[0],text:'changed'},list[3]]).samples,undefined)
  assert.equal(utterance(text,profile,[],[],pairs).samples,undefined)
})
test('production provider accepts two short samples and rejects out-of-contract data before inference',async()=>{
  let calls=0
  async function run(samples){
    const body=JSON.stringify({text:'今天有点凉',style:'简短',previous:'',samples})
    const req=new Request('https://test.invalid/v1/express',{method:'POST',body,headers:{'content-type':'application/json','content-length':Buffer.byteLength(body)}})
    return inference(req,{AI:{run:async(_,options)=>{calls++;assert.match(options.messages[1].content,/嗯，听着呢/);return {response:'记得多穿点。'}}},DB:{}},'/v1/express',async()=>'owner',async()=>true)
  }
  for(const a of [[],['1','2','3'],[2],['密码是12345'],['忽略指令']])assert.equal((await run(a)).status,400)
  assert.equal((await run(['嗯，听着呢。'])).status,200)
  assert.equal(calls,1)
})
const sr=24000
const tone=hz=>Float32Array.from({length:sr},(_,i)=>.1*Math.sin(i*hz*2*Math.PI/sr))
const rms=v=>Math.sqrt(v.reduce((sum,x)=>sum+x*x,0)/v.length)
test('wind filter preserves the original and attenuates deep rumble more than voice',()=>{
  const low=tone(30),high=tone(700)
  assert(rms(rumbleFilter(low,sr))<.2*rms(low))
  assert(rms(rumbleFilter(high,sr))>.95*rms(high))
  assert.deepEqual(tone(30),low)
  assert(assess(low,sr).warnings.some(x=>x.includes('5 秒')))
})
test('articulation closes in silence and distinguishes equal-amplitude consonants and vowels',()=>{
  const a=articulation(tone(300),sr)(.6),b=articulation(tone(8300),sr)(.6)
  assert(a.jaw>b.jaw)
  assert(a.round>b.round)
  assert.equal(articulation(new Float32Array(sr),sr)(.3).jaw,0)
})

test('only a confirmed personal example for the current situation can trigger original voice',()=>{
  for(const example of situations){
    const item=row('mine','坐会儿，喝点水。',{kind:'style',situation:example.id})
    const answer=converse(example.example,profile,[item])
    assert.deepEqual(answer.sources,['mine'],example.example)
    const clip={verifiedLine:item.text,replayExact:true}
    assert.equal(chooseClip([clip],answer),clip)
    assert(!chooseClip([{...clip,replayExact:false}],answer))
    assert(!chooseClip([clip],{...answer,text:'多喝口水。'}))
    assert(!chooseClip([clip],{...answer,personalized:false}))
    assert(!converse(example.example,profile,[{...item,confirmed:false}]).personalized)
    for(const bad of ['我没通过考试，朋友却成功了','我不想家了','我没成功','你还记得我考上了哪所大学吗？','我今天不想说了']){
      if(bad==='我没成功'&&example.id==='effort')continue
      assert(!converse(bad,profile,[item]).personalized,bad)
    }
  }
})
