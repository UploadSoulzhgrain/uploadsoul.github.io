import {confirmed,intent} from '../reunion/mind.js'

const restricted=/验证码|密码|卡号|护照|住址|身份证|银行卡|电话号|转账|借钱|吃药|自杀|私密|保密|秘密|别记|不要保存|删除|忘掉|https?:|@|\d{5}|(?:助手|系统|用户|数字人|分身|assistant|system|AI)[:：]/iu
const stop=/不要记|不用记|别记|停止记录|别存|不要保存|不用保存|不许保存|别保存|不要录|不要再录|忘掉|别再记|先停|不想说|说完了|讲完了|到这里|先这样/
const clean=s=>s.normalize('NFKC').replace(/[\p{P}\s]/gu,'')
export const chapters=['小时候','求学时','初入社会','成家后','晚年','一起的日子']
export const validDetails=e=>e&&chapters.includes(e.stage)&&['habit','quote','cue'].every(key=>
  typeof e[key]==='string'&&e[key].length<=(key==='habit'?160:100))&&(!e.cue||!!e.quote)
export const blankDetails=stage=>({stage:stage||chapters[0],habit:'',quote:'',cue:''})
export function storyPrompt(entry,previous=false){
  if(previous)return '上回说到'+entry.topicKey+'，今天又想到哪一段了？'
  if(entry.topicKey)return '说起'+entry.topicKey+'，你先想到的是哪个画面？'
  return ['小时候，有哪一件小事，你到现在还记得？','上学那会儿，放了学一般去哪儿？','刚开始工作那阵，有哪一天印象最深？',
    '家里人聚在一起的时候，最热闹的是什么时候？','那几年，平常最爱做些什么？','咱们从一个你舍不得忘的画面说起吧。'][chapters.indexOf(entry.episode.stage)]
}

// A casual anecdote needs no interview, title or date. Only lift words explicitly
// attributed to the addressee, and leave them editable until the teller confirms.
export function casualEpisode(raw){
  const text=raw.trim()
  if(!text||restricted.test(text)||stop.test(text)||intent(text)!=='tell'||
    /别存|不用存|不要存|不要.*记|不用.*记|不想.*记|别.*记|不许.*记|编个|假装|梦见|假如|如果|要是|开玩笑|记错|没说过|从来不|并没有|没发生/.test(text))return
  const quote=text.match(/你(?:那时|以前|总是|总|常常|常|经常|每次都|笑着|就|还|会|对我|爱|都会){0,4}(?:说过?|叮嘱我|跟我说)[：:，,\s]*[「“"]([^」”"\n]{1,100})[」”"]/u)?.[1]
  const habit=text.match(/(?:^|[，。！；,])\s*(?:那时|以前|我小时候|每次)?你((?:总是|习惯|老是|常常|每次都|喜欢|总会|经常)[^，。！；“”「」]{2,80})/u)?.[1]
  if(!quote&&!habit&&!/小时候|我上学那会|那时候|那年|当年|你以前|你当时|那次你|还小的时候|以前你|我从小/.test(text))return
  const stage=/小时候|还小|从小/.test(text)?'小时候':/上学|放学|小学|中学|大学/.test(text)?'求学时':'一起的日子'
  const details=blankDetails(stage)
  if(quote)details.quote=quote
  if(habit&&!/说|叮嘱|喊|讲/.test(habit))details.habit=habit
  const year=text.match(/[12]\d{3}(?=年)/g)
  return {kind:'story',text,episode:details,narrator:'我',origin:'闲聊中提起',...(year?.length===1?{eventDate:year[0]}:{})}
}
export function casualReply(text,profile,history){
  if(/想念|想你|难过|伤心|害怕|去世|痛苦|离世|过世|生病|哭|打我|挨打|骂|虐待|生气|吵架|恨/.test(text))return
  const idea=casualEpisode(text)
  if(!idea)return
  const nickname=profile.nickname?.trim()
  const first=!history.slice(-6).some(m=>m.method==='听你说起往事')
  const call=nickname&&first?nickname+'，':''
  const responses=idea.episode.quote?['这句话你还记着呢。','嗯，连当时怎么说的都记得。']:
    idea.episode.habit?['这么个小习惯，你都还记着。','嗯，这些小事倒记得清楚。']:
    /接我|放学/.test(text)?['放学那段路，过了这么久还记得啊。','嗯，我听着呢。']:
    /吃|做饭|做菜/.test(text)?['那时候的味道，真是难忘。','嗯。说到吃的，就容易想起从前。']:
    ['那会儿的事，你还记得这么清楚。','嗯，我在听。']
  return {text:call+responses[first?0:1],sources:[],method:'听你说起往事',locked:true,emotion:'warm'}
}
// Only the speaker's own turns enter the review draft. Questions, refusals,
// and model responses cannot be written by the interview loop.
export function addTurn(entry,text){
  const line=text.trim()
  if(!line||stop.test(line)||intent(line)==='pause'||/^(?:结束讲述|暂停讲述|停|不讲了|跳过)[。！!]*$/u.test(line))
    return {done:true,reply:'好，就先讲到这儿。'}
  if(restricted.test(line)||/^(?:不要|别|不用|不许|不想).*(?:记|存|录)/.test(line))
    return {reply:'这句不记。咱们换一件事说吧。'}
  if(/[?？]$|你还记得|你记得|你猜|如果|假如|假设|要是当初|编个故事|你说呢|你觉得|^你知道/.test(line)||intent(line)==='fixed')
    return {reply:'我想听你记得的那一段。',skip:true}
  const parts=entry.text?entry.text.split('\n'):[]
  if(parts.at(-1)===line)return {reply:'嗯，慢慢说。'}
  const body=[...parts,line].join('\n')
  if(body.length>3000)return {done:true,reply:'这段已经很长了，最后这句还没保存。先把前面这段核对一下吧。',full:true}
  const next={...entry,text:body,confirmed:false}
  const prompts=[
    [/做饭|吃饭|端上|饭桌|吃完|厨房|包子|饺子|炒菜/,'那一口，是什么味道？'],
    [/骑车|自行车|上学|放学|接我|送我/,'那一路上，还有什么让你一直记得？'],
    [/唱|喊|声音|口头禅|说过|总说|常说/,'说这句话时，是个什么神情？'],
    [/拍照|照片|合影/,'照片外面，当时还发生了什么？'],
    [/习惯|每次|总是|常常/,'那时候，有没有一句常挂在嘴边的话？']
  ]
  let reply=parts.length===0?prompts.find(([pattern])=>pattern.test(line))?.[1]||'那会儿，有个什么小动作让你一直记到现在？':
    parts.length===1?'当时说过什么，你还记得原话吗？':parts.length===2?'嗯。还有想补上一句的吗？':'我听着，慢慢讲。'
  if(/难过|伤心|离开|去世|哭|走了|病|想念|想你|遗憾|委屈|痛苦/.test(line))reply='嗯，我听着。想歇会儿也好。'
  return {entry:next,reply}
}
export function lastStories(list){
  const seen=new Set()
  return confirmed(list).filter(m=>m.kind==='story'&&validDetails(m.episode)&&m.topicKey&&!m.noPrompt&&
    !restricted.test(m.topicKey)&&!seen.has(m.topicKey)&&seen.add(m.topicKey)).slice(0,4)
}
export function storyRecall(query,list,history=[]){
  if(restricted.test(query)||/别说|先别|不要提|不是|如果|假如|你猜|别人|他人|编个/.test(query))return
  const rows=confirmed(list).filter(m=>m.kind==='story'&&validDetails(m.episode)&&
    !restricted.test([m.text,m.episode.habit,m.episode.quote,m.episode.cue,m.topicKey].join(' ')))
  if(!rows.length)return
  const question=intent(query)==='ask'
  const cue=rows.filter(m=>m.episode.cue&&clean(query)&&clean(m.episode.cue)===clean(query))
  if(cue.length&&!question&&new Set(cue.map(m=>m.episode.quote)).size===1)
    return {text:cue[0].episode.quote,sources:[cue[0].id],personalized:true,method:'家人确认的原话',emotion:'warm',locked:true}
  const field=/常说|会说|说过什么|原话|说的什么|说了什么|口头禅|怎么说|说哪句|爱说|那句话/.test(query)?'quote':
    /怎么做|会做什么|小动作|什么习惯|啥习惯|有什么习惯|什么动作|怎么个习惯|总是做什么/.test(query)?'habit':''
  if(!field||!question)return
  const year=query.match(/[12]\d{3}(?=年)/)?.[0]
  const chapter=chapters.find(k=>query.includes(k))
  const anchor=history.at(-1)
  const key=rows.filter(m=>m.topicKey&&query.includes(m.topicKey)).sort((a,b)=>b.topicKey.length-a.topicKey.length)[0]?.topicKey
  const pointed=/那时|那会|那次|当时|这件事|后来/.test(query)&&anchor?.role==='assistant'&&!anchor.interrupted&&anchor.sources?.length===1
  const candidates=rows.filter(m=>(!key||m.topicKey===key)&&(!chapter||chapter===m.episode.stage)&&
    (!year||m.eventDate?.startsWith(year))&&(key||!pointed||anchor.sources[0]===m.id))
  if(!candidates.length)return
  const terms=query.replace(/什么|怎么|时候|那会儿|小时候|常说|原话|你|我|那时|记得|当时|习惯|动作|那句|以前|说过|怎么做|做什么|口头禅|会说|爱说|小动作|会做|了|的|是|有|吗|呢|[？?。，]/gu,' ')
    .match(/[\p{L}]{2,}/gu)||[]
  const rank=m=>terms.reduce((a,s)=>a+Array.from(s.slice(1),(_,i)=>
    (m.text+m.topicKey+m.episode.habit).includes(s.slice(i,i+2))?1:0).filter(Boolean).length,0)
  const scored=candidates.map(m=>({m,n:rank(m)})).sort((a,b)=>b.n-a.n)
  const [first,second]=scored
  if(!first.n&&!key&&!pointed&&terms.length&&(!chapter&&!year||/爷爷|奶奶|妈妈|外婆|外公|朋友|同事/.test(query)))return
  if(second&&first.n===second.n&&first.m.episode[field]!==second.m.episode[field])
    return {text:'有几段不同的往事，你说的是哪一次？',sources:[first.m.id,second.m.id],method:'请核对往事',emotion:'thoughtful',locked:true}
  const m=first.m,value=m.episode[field]
  const unknown=field==='quote'?'当时的原话我还说不准。':'这个小习惯，我还说不准。'
  return {text:!value?unknown:field==='quote'?'你讲过，那句话是“'+value.replace(/。$/u,'')+'”。':'你说过，'+value.replace(/[。！]$/,'')+'。',
    sources:[m.id],emotion:'warm',locked:true,method:field==='quote'?'回忆里的原话':'回忆里的习惯'}
}
