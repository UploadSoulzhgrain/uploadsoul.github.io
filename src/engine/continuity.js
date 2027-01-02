import {confirmed,greeting,intent,suggestMemory} from '../reunion/mind.js'
import {decide,tendencies} from './decision.js'
import {storyRecall,casualEpisode,casualReply} from './episodes.js'
import {valueReply} from './values.js'
import {dateOf} from './timeline.js'

const day=86400000
const privateLine=/伤心|失望|难受|心烦|心痛|紧张|焦虑|压力|委屈|打击|痛苦|吵架|没有钱|生气|意外|葬礼|病危|秘密|隐私|私密|别提|别记|不想聊|别保存|不要记|保密|忘掉|账号|口令|密码|住址|电话|护照|病|住院|欠债|去世|过世|离开人世|离婚|失业|悲伤|受伤|自杀|伤害|害怕|难过|抑郁|分手|银行卡|验证码|身份证|\d{5}|https?:|@/iu
const prompt=/^(?:那|好|嗯)?(?:你(?:来|先)?(?:起个话题|找个话题|说点什么|说点别的|想聊什么|聊聊吧|说吧|问我点什么)|聊点别的吧|随便聊聊|今天聊什么|聊点什么)[呀啊吧呢吗？?！。，]*$/u
const affirmative=/^(?:是[的啊]|好[啊呀的]?|嗯+|对[啊呀的]?|想听|说吧|行|好哇)[。！!，, ]*$/u
const stopTopic=/换个话题|别聊|不想|先别|不要问|不问|别问|不提|算了|算啦|停下|别再|跳过|让我静|你听着就好/u
const finished=/没通过|不去了|没去|放弃了|没有去|取消|结束了|完事了|已经.*了|做完|办完|考完|搬完|面完|面试完|没过|通过了|考上|过了|没考上|落选|录取|失败|没成|没成功|搞定|顺利完成|实现了|解决了|拿到.{0,4}(?:通知|证书|offer)|回来了|到家了/iu
const open=/计划|准备|想去|想学|打算|报名|快要|就要|下周|下个月|明天|后天|还没|正在|等结果|希望|要去|约了|会去/u
const third=/朋友|同事|爸爸|妈妈|孩子|儿子|女儿|他|她|同学|别人|小王|小李/u
const trouble=/好难|压力|心烦|不顺|难过|紧张|担心|委屈|难受|糟糕|焦虑|烦躁|没做好|不开心|失落|沮丧|心里堵|没过|没成功|考砸|没考好|没通过/u
const glad=/好消息|成功了|通过了|太好了|好开心|真高兴|考上了|录取了|升职了|拿到.*offer|得奖了|终于学会|太棒了/iu
const tired=/好累|太累|好疲|累坏|累了|没力气|筋疲力尽|累得/u
const topics=[
  ['面试',/面试|应聘|工作机会|拿到.{0,3}offer/iu],['考试',/考试|考研|考证|考完|备考/],['搬家',/搬家|搬到|搬新家|搬完/],
  ['旅行',/出游|旅行|旅游|出发|度假/],['回老家',/回老家|回乡/],['学车',/学车|驾照|驾考/],
  ['游泳',/游泳|泳池/],['跑步',/跑步|跑马拉松|晨跑/],['骑车',/自行车|骑车|骑行/],['做饭',/学做菜|下厨|做饭|做菜/],
  ['中秋',/中秋|月饼/],['过年',/春节|过年|除夕/],['海边',/海边|海滩|海岸/],['钓鱼',/钓鱼|鱼竿/],
  ['工作',/加班|上班|工作|项目/],['毕业',/毕业|答辩/],['上学',/上学|入学|开学/]
]
const topicOf=text=>topics.find(([,re])=>re.test(text))?.[0]
const subjectOf=m=>m.topicKey?.trim()||topicOf(m.text)
const namedTopic=(text,list)=>unique(confirmed(list).filter(m=>m.kind!=='style').map(m=>m.topicKey?.trim())
  .filter(key=>key&&text.includes(key))).sort((a,b)=>b.length-a.length)[0]
const actors=text=>(text.match(/外婆|外公|爷爷|奶奶|爸爸|妈妈|叔叔|姑姑|姥姥|姥爷|哥哥|姐姐|弟弟|妹妹|舅舅|阿姨|儿子|女儿/gu)||[]).map(x=>({姥姥:'外婆',姥爷:'外公'})[x]||x)
const unique=items=>[...new Set(items)]
const stamp=row=>Number(row.createdAt)||0
const simple=t=>t.trim().replace(/[。！？，,!?]+$/u,'')
const excerpt=text=>simple(text).slice(0,48)+(simple(text).length>48?'…':'')
const guidance=[
  ['listen','陪着听',/慢慢说|听你|听着|陪着|抱抱|在呢|先听|别急|我陪你|没关系|不追问/],
  ['solve','帮着想办法',/先把|你先|先去|一起想|办法|试试|不妨|试一下|动手|解决|咱们先/],
  ['light','轻松打趣',/哈哈|嘿嘿|打趣|幽默|逗人|开玩笑|乐呵/]
]
export const approaches=guidance.map(([value,label])=>({value,label}))

// A prior from settings plus evidence from distinct, approved phrases.
// No model-generated line, chat partner response or draft counts as evidence.
export function characterize(profile,list){
  const known=confirmed(list).filter(m=>m.kind==='style'&&!m.opening&&!privateLine.test(m.text))
  const habit=tendencies(known)
  const pairs=[...new Map(known.filter(m=>m.cue).map(m=>[simple(m.text),m])).values()].slice(0,80)
  const notes=known.filter(m=>!m.cue&&!m.situation)
  const scores=guidance.map(([key,label,re])=>{
    const examples=pairs.filter(m=>re.test(m.text))
    const direction=notes.find(m=>re.test(m.text)&& !/不爱|从不|不喜欢|不要|不想/.test(m.text))
    const prior=re.test(profile.description||'')?1.6:0
    return {key,label,examples,direction,score:examples.length+prior+(direction?3:0)}
  }).sort((a,b)=>b.score-a.score)
  const explicit=scores.find(x=>x.key===profile.responseMode)
  const lead=explicit||(scores[0].score>=1.5&&scores[0].score-scores[1].score>=.5?scores[0]:null)
  const key=lead?.key||(profile.style==='幽默轻松'?'light':profile.style==='安静倾听，少问'?'listen':profile.style==='沉稳朴实'?'solve':'adaptive')
  const label=guidance.find(g=>g[0]===key)?.[1]||'随情境变化'
  const noQuestion=habit.listen||/少问|先听|不追问|不爱追问/.test((profile.style||'')+(profile.description||''))
  const brief=habit.short||/简短|朴实|寡言/.test(profile.style||'')
  const votes=new Map()
  for(const m of pairs){
    const phrase=m.text.match(/^(嗯哼|哎呀|哎哟|得嘞|哎哟喂|好嘞|嘿嘿|哈哈|哎|嗨|欸|嗯|好嘛|来来来|瞧瞧|慢慢来|别着急|甭急|乖乖)[，,。！! ]/u)?.[1]
    if(phrase)votes.set(phrase,[...(votes.get(phrase)||[]),m.id])
  }
  const frequent=[...votes.entries()].sort((a,b)=>b[1].length-a[1].length)[0]
  const tag=frequent?.[1].length>=2?frequent[0]:''
  const evidence=explicit?[]:[...(lead?.examples||[]).map(m=>m.id),lead?.direction?.id].filter(Boolean)
  return {key,label,brief,noQuestion,tag,tagIds:tag?frequent[1]:[],count:habit.count,
    sources:unique([...evidence,...habit.sources]).slice(0,6),empirical:!explicit&&evidence.length>=2}
}

// Access recency is independent of the evidence timestamps. Changing it must
// not reorder facts, turn an old plan into news, or overwrite a concurrent edit.
export function pruneTouches(map,list){
  const ids=new Set(confirmed(list).map(m=>m.id))
  return Object.fromEntries(Object.entries(map||{}).filter(([id,t])=>ids.has(id)&&Number.isSafeInteger(t)&&t>0)
    .sort((a,b)=>b[1]-a[1]).slice(0,100))
}
export function mergeTouches(a,b,list){
  const entries=new Map(Object.entries(pruneTouches(a,list)))
  for(const [id,t] of Object.entries(pruneTouches(b,list)))entries.set(id,Math.max(entries.get(id)||0,t))
  return pruneTouches(Object.fromEntries(entries),list)
}
export function threads(list){
  const known=confirmed(list).filter(m=>m.kind!=='style').sort((a,b)=>stamp(b)-stamp(a))
  const groups=new Map()
  for(const m of known){
    const subject=subjectOf(m)
    if(!subject)continue
    const who=actors(m.text).sort().join('/')||(third.test(m.text)?'其他人':'')
    const key=[subject,who].join('|')
    if(!groups.has(key))groups.set(key,{subject,who,records:[]})
    groups.get(key).records.push(m)
  }
  return [...groups.values()].map(group=>{
    const latest=group.records.find(m=>m.kind==='recent')
    return {...group,latest,active:!!latest&&!group.who&&!latest.noPrompt&&!privateLine.test(latest.text)&&
      open.test(latest.text)&&!finished.test(latest.text)}
  })
}
export function agenda(profile,list,touches={},history=[],now=Date.now(),manual=false){
  const person=characterize(profile,list)
  if(!manual&&(person.noQuestion||profile.initiative==='quiet'))return []
  const used=new Set(history.flatMap(m=>m.role==='assistant'?m.sources||[]:[]))
  const suppressed=new Set()
  for(let i=1;i<history.length;i++){
    const last=history[i-1],turn=history[i]
    if(turn.role!=='user'||last.role!=='assistant'||intent(turn.text)!=='pause'&&!stopTopic.test(turn.text))continue
    for(const m of list)if(last.sources?.includes(m.id)&&subjectOf(m))suppressed.add(subjectOf(m))
  }
  const plans=new Set(threads(list).filter(g=>g.active).map(g=>g.latest.id))
  return confirmed(list).flatMap(m=>{
    if(m.kind==='style'||m.noPrompt||suppressed.has(subjectOf(m))||used.has(m.id)||privateLine.test([m.text,m.topicKey,m.narrator].join(' '))||stopTopic.test(m.text)||m.text.length>160)return []
    if(m.kind==='recent'&&!plans.has(m.id))return []
    const age=Math.max(0,(now-stamp(m))/day),last=touches?.[m.id]
    if(m.kind==='recent'&&age>60||!manual&&last&&now-last<day*3)return []
    if(!manual&&m.kind==='recent'&&age<1&&last)return []
    const subject=subjectOf(m)
    const who=actors(m.text)[0]
    const year=dateOf(m).slice(0,4)
    const rank=(m.kind==='recent'?5:1)+(last?-2:2)+(who?.length?1:0)+1/(1+age)
    let line
    if(m.kind==='recent'){
      const future=/下周|下个月/.test(m.text)&&age<7||/明天|后天/.test(m.text)&&age<2
      line=subject+'那件事，'+(person.noQuestion?'想说的时候，我听着。':future?'准备得怎么样了？':
        person.key==='solve'?'有进展吗？要不要一起想想？':'后来怎么样了？')
    }else{
      const hint=[year&&year+'年',who,subject].filter(Boolean).join(' · ')
      const lead=hint?hint.replaceAll(' · ','，')+'。':''
      const phrase=excerpt(m.text)
      line=person.noQuestion?lead+'有这么一段，“'+phrase+'”。':
        (year&&!phrase.includes(year)?year+'年，':'')+(m.narrator&&m.narrator!=='本人'&&m.narrator!=='我'?m.narrator+'说过':'你提过')+
        '“'+phrase+'”。'+(person.brief?'还记得吗？':'那时候，什么让你印象最深？')
    }
    if(m.episode&&m.topicKey&&!person.noQuestion)
      line='上回聊到“'+m.topicKey+'”。'+(m.episode.habit?'后来，这个习惯还一直留着吗？':'今天又想起哪件小事了？')
    return [{rank,text:line,subject,sources:[m.id],method:m.kind==='recent'?'接着上次的话':'从往事聊起',emotion:'warm',locked:true,proactive:true}]
  }).sort((a,b)=>b.rank-a.rank)
}
export function openMeeting(profile,list,touches={},now=Date.now()){
  const safe=confirmed(list).filter(m=>!m.noPrompt&&!privateLine.test([m.text,m.topicKey,m.narrator].join(' ')))
  if(safe.some(m=>m.kind==='style'&&m.opening))return greeting(profile,safe)
  if(!profile.initiative||profile.initiative==='normal'){
    const name=profile.nickname?.trim()
    return {text:(name?name+'，':'')+(name?'来啦。':'来啦，坐会儿。'),sources:[],emotion:'warm',method:'见面问候',locked:true}
  }
  const next=agenda(profile,list,touches,[],now)[0]
  if(next&&next.method==='接着上次的话')return next
  if(next&&profile.initiative==='active')return next
  if(profile.initiative==='quiet'||characterize(profile,safe).noQuestion)return greeting({...profile,style:'少问'},safe.filter(m=>m.kind==='style'))
  return greeting(profile,safe.filter(m=>m.kind==='style'||m.kind==='recent'&&!subjectOf(m)&&!touches[m.id]&&now-stamp(m)<7*day))
}
export function mayVolunteer({profile,list,history,phase,draft,panel,hidden,muted,spoken}){
  if(profile.initiative!=='active'||phase!=='ready'||draft||panel||hidden||muted||spoken)return false
  const last=history.at(-1)
  const user=history.slice().reverse().find(m=>m.role==='user')?.text||''
  return !!user&&intent(user)==='tell'&&!stopTopic.test(user)&&!privateLine.test(user)&&!trouble.test(user)&&
    !/再见|晚安|想你|累|睡|先听|打断|静一静/.test(user)&&last?.role==='assistant'&&!last.interrupted&&!last.proactive&&
    !/[?？]|吗[。！]?$/.test(last.text)&&!characterize(profile,list).noQuestion
}
const closed=/^(?:我)?(?:已经|终于|总算|还是)?(?:拿到(?:了)?(?:通知|录取通知|offer)|面试通过了|面试没通过|没过|没通过|通过了|过了|考上了|取消了|结束了|录取了|没成功|成功了|放弃了|办完了|回来了|没去|不去了|搞定了)[呀啊啦！!。，]*$/iu
export function noteFor(text,history){
  const last=history.at(-1)
  if(closed.test(text)&&last?.proactive&&!last.interrupted&&last.subject&&last.method==='接着上次的话')
    return {kind:'recent',topicKey:last.subject,text:'关于'+last.subject+'，我说“'+text+'”'}
  if(prompt.test(text)||stopTopic.test(text)||intent(text)==='pause')return null
  if(/(?:别|不要|不用|不想|不许).{0,6}(?:记|保存|存)|忘掉|删除/.test(text))return null
  const episode=casualEpisode(text)
  if(episode)return episode
  if(!privateLine.test(text)&&intent(text)==='tell'&&/^我(?:终于|刚刚|已经|刚才|总算|最近|刚)?(?:通过了|学会|完成了|参加了|决定|准备|打算|开始|面试|考完)/u.test(text)&&!/不记|别存|不要保存|如果|假如|开玩笑|假装|梦到|梦见|才怪|并没/.test(text))
    return {kind:'recent',text}
  return suggestMemory(text)
}

function emotionalTurn(text,profile,list,history){
  if(intent(text)!=='tell'||/如果|假如|别人|他|她|朋友|同事|不累|不难过|不担心|不紧张|不是真的|没有压力|不觉得|才怪|要是|[“”]/u.test(text))return
  const sad=trouble.test(text)||/没考上|落选|没能通过|没被录取|没拿到/.test(text),happy=!sad&&glad.test(text)&&!/未|不|并没|没有/.test(text),worn=!sad&&!happy&&tired.test(text)
  if(!sad&&!happy&&!worn)return
  const p=characterize(profile,list)
  const subject=topicOf(text)
  const sameMood=history.slice(-6).some(m=>m.method==='按相处习惯接话'&&m.emotion===(sad?'thoughtful':happy?'happy':'calm'))
  const last=history.at(-1)
  const noAsk=p.noQuestion||last?.text?.endsWith('？')
  let line
  if(sad){
    if(sameMood)line=noAsk?'嗯，不着急。慢慢说。':'最让你放不下的，是哪一件？'
    else if(p.key==='solve')line=noAsk?'先缓一缓，咱们一件件来。':'先别把事都压在心里。咱们从哪儿理起？'
    else if(p.key==='listen'||noAsk)line='不急，想说多少就说多少。我听着。'
    else line=subject?subject+'的事让你心里不好受啊。想跟我说说吗？':'听着挺不好受的。你慢慢说。'
  }else if(happy){
    if(sameMood)line='听你这么说，我也跟着高兴。'
    else if(p.key==='light')line='哟，这可得给自己加个菜！'
    else if(p.key==='solve')line='好啊。这一步算是走稳了。'
    else line=noAsk||p.brief?'好啊，真替你高兴。':'真好！快跟我说说，当时是什么心情？'
  }else line=sameMood?'今天就先歇歇吧。':p.key==='solve'?'坐下喝口水，剩下的事缓一缓。':
    p.key==='light'?'今天够忙的，让自己也下个班吧。':p.key==='listen'?'那就歇会儿，我在呢。':'辛苦了，歇一会儿吧。'
  const tag=p.tag&&!sad&&!sameMood&&!history.some(m=>m.role==='assistant'&&m.text.startsWith(p.tag))?p.tag:''
  return {text:(tag?tag+'，':'')+line,sources:unique([...p.sources,...(tag?p.tagIds.slice(0,2):[])]),
    emotion:sad?'thoughtful':happy?'happy':'calm',method:'按相处习惯接话'}
}

// A topic identifies a collection, not a date. Pick the requested event
// within that collection before comparing years or quoting its narrator.
const eventPatterns=[
  [/搬家|搬到|迁到|迁址|搬走|搬的|搬了|搬迁/,/搬|迁居|迁址|迁到/],
  [/开业|开张|开的|开办|成立|创办/,/开张|开业|开办|开了|成立|创办|开店|挂牌|挂上.*牌/],
  [/关门|倒闭|停业|关的|关闭/,/关门|倒闭|停业|关闭|歇业/],
  [/毕业/,/毕业/],[/结婚|婚礼/,/结婚|婚礼|成家|领证/],[/出生|诞生/,/出生|生于|诞生/]
]
function linkedStory(m,method){
  const when=dateOf(m)?.slice(0,4)
  const date=when&&!m.text.includes(when)?when+'年，':''
  const phrase=excerpt(m.text)
  const narrator=m.narrator==='我'?'你':m.narrator&&m.narrator!=='本人'?m.narrator:''
  const quote=narrator?narrator+'说过，“'+phrase+'”':/[我你咱您他她]|[“”「」]/.test(phrase)?'有这么一段，“'+phrase+'”':phrase
  return {text:date+quote+'。',emotion:'warm',sources:[m.id],locked:true,method}
}

export function converse(query,profile,list,history=[],result,touches={}){
  const text=query.trim()
  const type=intent(text)
  if(type==='pause'||type==='fixed')return decide(text,profile,list,history,result)
  if(prompt.test(text)){
    return agenda(profile,list,touches,history,Date.now(),true)[0]||
      {text:'说说今天吧，有没有哪一刻，让你想多停一会儿？',emotion:'warm',sources:[],locked:true,method:'换个话题'}
  }
  const last=history.at(-1)
  if(last?.proactive&&!last.interrupted&&affirmative.test(text)&&last.method==='从往事聊起'){
    const record=confirmed(list).find(m=>m.id===last.sources[0]&&!m.noPrompt)
    if(record){
      const next=converse('后来呢？',profile,list,history)
      if(next.sources.length)return next
      return {text:'那就从你记得最清楚的地方说起吧。',emotion:'warm',sources:[],locked:true}
    }
  }
  if(/^(?:我|咱们|我们)?(?:上次|上回|之前)(?:说到哪|聊到哪|在聊什么|说的是什么)/.test(text)){
    const prior=confirmed(list).filter(m=>m.kind!=='style'&&!m.noPrompt&&touches[m.id]&&!privateLine.test(m.text))
      .sort((a,b)=>touches[b.id]-touches[a.id])[0]
    if(prior)return {text:'上回聊到了“'+excerpt(prior.text)+'”。',sources:[prior.id],emotion:'warm',method:'接续上次话题',locked:true}
    return {text:'上次聊到哪儿，我还说不准。',sources:[],emotion:'thoughtful',method:'暂无上次话题',locked:true}
  }
  const recollection=storyRecall(text,list,history)
  if(recollection)return recollection
  const key=namedTopic(text,list)
  if(key&&type==='ask'&&!privateLine.test(text)&&!/谁|几岁|多少钱|生日|哪家|哪天|哪月|多少岁|哪里|住址/.test(text)){
    const named=confirmed(list).filter(m=>m.kind!=='style'&&m.topicKey===key&&!privateLine.test(m.text)&&
      actors(text).every(a=>actors(m.text).includes(a)))
      .sort((a,b)=>(dateOf(a)||'9999').localeCompare(dateOf(b)||'9999')||stamp(a)-stamp(b))
    const year=text.match(/[12]\d{3}(?=年)/)?.[0]
    const temporal=/几几年|哪年|哪一年|什么时候|何时/.test(text)
    const event=eventPatterns.find(([q])=>q.test(text.replace(key,'')))
    const supported=event?named.filter(m=>event[1].test(m.text)):named
    const matches=supported.filter(m=>(!temporal||dateOf(m))&&(!year||dateOf(m).startsWith(year)))
    const newest=/最近|最后|进展|结果|后来/.test(text)
    const match=newest?matches.at(-1):matches[0]
    if(!match)return {text:'这件事，我还说不准。',emotion:'thoughtful',sources:[],locked:true,method:'话题内资料不足'}
    if(temporal&&!year&&!newest&&!/最早|第一次|最初/.test(text)){
      const other=matches.find(m=>dateOf(m).slice(0,4)!==dateOf(match).slice(0,4)&&
        (event||simple(m.text)===simple(match.text)))
      if(other)return {text:'同一件事有两个年份，我拿不准。你记得是哪一年吗？',
        sources:[match.id,other.id],emotion:'thoughtful',locked:true,method:'年份有分歧'}
    }
    return linkedStory(match,'按话题回忆')
  }
  if(/后来|进展|怎么样|结果|最后|最近/.test(text)&&intent(text)==='ask'&&topicOf(text)&&!third.test(text)&&!privateLine.test(text)){
    const chain=threads(list).find(t=>!t.who&&t.subject===topicOf(text))
    const rows=chain?.records.filter(m=>m.kind==='recent'&&!privateLine.test(m.text))||[]
    if(rows.length>1&&!/[12]\d{3}|哪年|几月/.test(text)){
      const [end,first]=[rows[0],rows.at(-1)]
      return {text:'最早你说“'+excerpt(first.text)+'”，后来你说“'+excerpt(end.text)+'”。',sources:[first.id,end.id],emotion:'warm',locked:true,method:'近况变化'}
    }
  }
  const earlier=/^(?:那|再|这)?(?:之前|更早|以前|往前|再往前)(?:呢|的事呢|发生了什么|还有什么|还有呢)[啊呀。？！?!]*$/u.test(text)
  if((type==='continue'||earlier)&&last?.role==='assistant'&&!last.interrupted&&last.sources?.length===1){
    const notes=confirmed(list).filter(m=>m.kind!=='style'&&!privateLine.test(m.text))
    const anchor=notes.find(m=>m.id===last.sources[0])
    if(anchor?.topicKey&&dateOf(anchor)){
      const direction=earlier?-1:1
      const next=notes.filter(m=>m.topicKey===anchor.topicKey&&dateOf(m)&&!m.noPrompt&&
        direction*dateOf(m).localeCompare(dateOf(anchor))>0)
        .sort((a,b)=>direction*dateOf(a).localeCompare(dateOf(b)))[0]
      if(next)return linkedStory(next,earlier?'回到更早的往事':'同一段往事')
      return {text:(earlier?'之前':'后面')+'发生了什么，我还不清楚。',sources:[],locked:true,method:'没有相邻记录',emotion:'thoughtful'}
    }
  }
  const answer=decide(text,profile,list,history,result)
  if(!answer.locked&&!answer.personalized&&!answer.sources.length){
    const reflection=casualReply(text,profile,history)
    if(reflection)return reflection
  }
  const rule=valueReply(text,list,history)
  if(rule&&!answer.personalized&&!(characterize(profile,list).noQuestion&&/[?？]/.test(rule.text)))return rule
  if(answer.locked||answer.personalized||answer.sources.length||intent(text)!=='tell')return answer
  if(closed.test(text)&&last?.proactive&&!last.interrupted&&last.method==='接着上次的话'){
    return emotionalTurn(text,profile,list,history)||
      {text:'嗯，我听到了。',sources:[],emotion:'warm',method:'接着上次的话',locked:true}
  }
  return emotionalTurn(text,profile,list,history)||answer
}
