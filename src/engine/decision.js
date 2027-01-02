import {datedReply,dateOf} from './timeline.js'
import {confirmed,intent,personalize,reply,retrieve} from '../reunion/mind.js'

const clean=x=>x.normalize('NFKC').toLowerCase().replace(/[\p{P}\s]/gu,'')
const avoid=/验证码|银行卡|身份证|护照|密码|自杀|伤害自己|借钱|转账|吃药|病危|保密|别提|隐私|秘密|删除|忘掉|代签|别记|电话号|https?:|(?:AI|assistant|system|助手|数字人|机器人|用户)[:：]/iu
const contrast=/但是|可是|不过|其实|并非|并不|并没|一点也不|一点都不|差一点|要是|要不是|如果|假如|反而|差点|刚才说错|开玩笑|逗你|才怪|还没|不再|从没|不太|未曾|无须|别再/u
const others=/他|她|你|爸|妈|哥|弟|姐|妹|爷|奶|姑|姨|舅|叔|外婆|外公|姥|朋友|同事|同学|邻居|师傅|家人|孩子|小孩|儿子|女儿|爱人|老公|老婆|我们|咱们|大家|有人/u
const polarity=/没|不|未|别|无|非|莫/u
const weary=/累|乏|疲|没劲|筋疲力尽|散架|精疲力尽/u
const arrived=/(?:到家|到达家|回到家|回家了|回来了)(?!公司|店|铺|饭馆|餐厅|乡|长|里去|的路上)/u
const joy=/开心|快乐|高兴|太棒|好开心|好消息|得奖|成功|通过了|考上|录取|好极了|太好了/u
const grief=/痛苦|难过|伤心|生病|害怕|委屈|想哭|受伤|着急|糟糕|失业|去世|离世|住院/u
const relations=/外婆|外公|爷爷|奶奶|姥姥|姥爷|母亲|父亲|妈妈|爸爸|舅舅|姑姑|叔叔|哥哥|弟弟|妹妹|姐姐|儿子|女儿|孙子|孙女|老婆|老公|同事|朋友|同学|丈夫|妻子|祖父|祖母/gu
const alias={姥姥:'外婆',姥爷:'外公',父亲:'爸爸',母亲:'妈妈',祖父:'爷爷',祖母:'奶奶'}
const people=t=>(t.match(relations)||[]).map(x=>alias[x]||x)
const exams=/没考好|考得不好|考砸|没及格|不及格|考坏/u
const mismatch=(a,b,re)=>re.test(a)!==re.test(b)
const privateText=t=>avoid.test(t)||/\d{5}/.test(t)
const firstPerson=t=>/^(?:今天|昨天|这次|刚刚|现在|最近|这回|刚才|刚|又)?[，, ]?我/.test(t)

export function compatible(a,b){
  if(!a||!b||privateText(a+b))return false
  if(clean(a)===clean(b))return true
  if(intent(a)!=='tell'||intent(b)!=='tell'||contrast.test(a+b)||others.test(a+b)||
    /[0-9]|[明昨]天|下周|去年|上次|以前|小时候|[“”「」]/u.test(a+b))return false
  if([weary,joy,grief,exams,arrived].some(re=>mismatch(a,b,re)))return false
  if(polarity.test(a+b)&&!(exams.test(a)&&exams.test(b)))return false
  if(!firstPerson(a)&&!/^(?:[今这]天|这回|上班|干了|工作|加班|刚|终于|累得|到家)/u.test(a))return false
  if(/(?:小.|阿.)(?:已|刚|去|回|很|累|考|到|说|也)|让人|有人|还在路上/u.test(a))return false
  return true
}

// Descriptive habits can generalize, without inserting a new biographical fact.
export function tendencies(list){
  const styles=confirmed(list).filter(m=>m.kind==='style'&&!m.opening&&!privateText(m.text))
  const distinct=new Map()
  for(const s of styles)if(s.cue&&!distinct.has(clean(s.cue)))distinct.set(clean(s.cue),s)
  const pairs=[...distinct.values()].slice(0,80)
  const asks=pairs.filter(m=>/[?？]|吗[呀啊]?[。！]?$/u.test(m.text)).length
  const lengths=pairs.map(m=>clean(m.text).length).sort((a,b)=>a-b)
  const median=lengths.length?lengths[Math.floor(lengths.length/2)]:0
  const directions=styles.filter(m=>!m.cue&&!m.situation)
  const prefers=directions.find(m=>/少问|不(?:想|爱|要|喜欢)?追问|先听|听我说完|安静倾听|不多问|喜欢追问|多问几句/.test(m.text))
  const brief=directions.find(m=>/简短|话少|惜字如金|寡言|少说|短句/.test(m.text))
  const listen=prefers?!/喜欢追问|多问几句/.test(prefers.text):pairs.length>=5&&asks/pairs.length<=.2
  const short=Boolean(brief)||(pairs.length>=5&&median<=9)
  return {count:pairs.length,median,asks,listen,short,
    sources:[...new Set([...(prefers&&listen?[prefers.id]:[]),...(brief?[brief.id]:[]),
      ...((!prefers&&listen||!brief&&short)?pairs.map(m=>m.id):[])])]}
}

function suitableFact(query,body){
  if(!body||privateText(body)||privateText(query))return false
  const names=people(body)
  // Relative names by themselves cannot support arbitrary biographical claims.
  for(const [asks,requires] of [
    [/生日|出生日期|哪天生/,/生日|出生|生于/],
    [/兄弟|姐妹|兄妹/,/兄弟|姐妹|兄妹|哥哥|妹妹|姐姐|弟弟/],
    [/宠物|养过|养的/,/宠物|养|猫|狗|兔|鸟|鱼缸/],
    [/生意|职业|什么工作|做什么的/,/生意|工作|职业|开[了着过]?|做|卖|执教|师|厂|当|医生|经营/],
    [/结婚|婚礼|成家/,/结婚|婚礼|成家|领证/],
    [/搬家|搬到/,/搬|迁居/],
    [/大学|小学|中学|高中/,/学校|大学|小学|中学|高中|学院/],
    [/医院|病房/,/医院|病房|卫生院/]
  ])if(asks.test(query)&&!requires.test(body))return false
  if(people(query).some(name=>!names.includes(name)))return false
  if((query.replace(/[12]\d{3}年/g,'').match(/\d+/g)||[]).some(n=>!body.includes(n)))return false
  if(/几岁|多少岁|哪一年|哪年|哪天|几月|几号|几点/.test(query)&&!/[0-9一二三四五六七八九十〇零]+[岁年月日号点]/.test(body))return false
  if(/是谁|和谁|跟谁|还有谁/.test(query)&&!names.length&&!/和|跟|与/.test(body))return false
  return true
}

function recallLine(m,text){
  const line=text.trim().replace(/[，。！!\s]+$/u,'')
  const phrase=(line.length>88?line.slice(0,86)+'…':line)
  const narrator=m.narrator?.trim()
  if(narrator&&narrator!=='本人')return (narrator==='我'?'你':narrator)+'提过，“'+phrase+'”。'
  if(m.kind==='recent')return '你上回说，“'+phrase+'”。'
  // Don't change pronouns in an oral history or attribute it to the twin.
  if(!/[我你咱您他她]|[“”「」]|[！？?!]|说过/.test(phrase)&&phrase.length<=60)return phrase+'。'
  return '有这么一段，“'+phrase+'”。'
}

function continueStory(history,known){
  const mentioned=new Set(history.flatMap(t=>t.role==='assistant'&&!t.interrupted?t.sources||[]:[]))
  const stories=known.filter(m=>m.kind==='story'&&!privateText(m.text))
  const previous=history.slice().reverse().find(t=>t.role==='assistant'&&!t.interrupted)
  const last=stories.find(m=>previous?.sources?.includes(m.id))
  if(!last)return null
  const when=dateOf(last),names=people(last.text)
  const next=stories.filter(m=>!m.noPrompt&&!mentioned.has(m.id)&&dateOf(m)>when&&when&&(
    names.length?people(m.text).some(name=>names.includes(name)):last.narrator&&last.narrator===m.narrator
  )).sort((a,b)=>dateOf(a).localeCompare(dateOf(b)))[0]
  if(!next)return {text:'后来的事我还不清楚。',emotion:'thoughtful',method:'没有后续记录',locked:true,sources:[]}
  const year=dateOf(next).slice(0,4)
  const date=next.text.includes(year)?'':year+' 年，'
  return {text:date+recallLine(next,next.text),sources:[next.id],emotion:'warm',locked:true,method:'接着时间线回忆'}
}

export function decide(query,profile,list,history=[],result){
  const known=confirmed(list).filter(m=>!privateText(m.text))
  const type=intent(query)
  const turns=known.filter(m=>!m.situation&&(m.kind!=='style'||!m.cue||compatible(query,m.cue)))
  const effect=tendencies(known)
  const filtered=turns.filter(m=>!m.cue||!privateText(m.text)&&!(effect.listen&&/[?？]/.test(m.text)))
  const base=reply(query,profile,filtered,history)
  if(type==='pause'||type==='fixed')return {...base,locked:true}
  if(privateText(query))return {...reply(query,profile,[],history),locked:true}
  if(type==='continue')return continueStory(history,known)||{...base,locked:true}
  if(base.personalized)return {...base,method:'对应原话',locked:true}
  const ex=result?.example
  const row=ex&&known.find(m=>m.kind==='style'&&m.id===ex.id&&m.cue)
  if(row&&compatible(query,row.cue)&&!privateText(row.text)&&ex.similarity>=.70&&ex.score>=.18&&ex.margin>=.075&&
    !(effect.listen&&/[?？]/.test(row.text))){
    return {text:row.text,sources:[row.id],personalized:true,locked:true,method:'相似情境',emotion:weary.test(query)?'calm':base.emotion}
  }
  if(type==='ask'){
    const dated=datedReply(query,known)
    if(dated)return dated
    const year=query.match(/([12]\d{3})年/u)?.[1]
    const records=known.filter(m=>(m.kind==='recent'||m.kind==='story')&&(!year||dateOf(m).startsWith(year)))
    const lexical=retrieve(query,records)
    const semantic=(result?.hits||[]).flatMap(hit=>{
      const m=records.find(item=>item.id===hit.id)
      return m&&m.text.includes(hit.text)&&suitableFact(query,hit.text)?[{m,...hit}]:[]
    })
    const merged=new Map()
    // Reciprocal ranks combine measurements on different scales.
    function add(m,rank,part,score){
      if(!suitableFact(query,part))return
      const hit=merged.get(m.id)||{m,rank:0,score:0}
      hit.rank+=1/(5+rank)
      hit.text=part;hit.score=Math.max(hit.score,score)
      merged.set(m.id,hit)
    }
    lexical.forEach((m,i)=>add(m,i,m.text,0))
    semantic.forEach((hit,i)=>{if(hit.score>=.48)add(hit.m,i,hit.text,hit.score)})
    const [first,second]=[...merged.values()].sort((a,b)=>b.rank-a.rank||b.score-a.score)
    if(first){
      const matched=lexical.some(m=>m.id===first.m.id)
      const ambiguous=second&&first.rank-second.rank<.045&&first.score-second.score<.055
      if(ambiguous&&first.text!==second.text){
        return {text:'我想到了两件事，不知道你说的是哪一件。能再给我个提示吗？',
          sources:[first.m.id,second.m.id],method:'有多条线索',emotion:'thoughtful',locked:true}
      }
      if(matched||first.score>=.51){
        const line=first.text.trim().replace(/[，。！!\s]+$/u,'')
        return {text:recallLine(first.m,line),
          emotion:grief.test(line)?'thoughtful':'warm',sources:[first.m.id],locked:true,method:first.score?'语义回忆':'原文回忆'}
      }
    }
    return {...reply(query,profile,[],history),locked:true,method:'资料不足'}
  }
  if(/一点(?:都|也)?不累|不累|不辛苦|还没到家|没那么累|不觉得累/.test(query)){
    return {text:/没到家/.test(query)?'那就慢慢走，路上当心。':'嗯，那就好。',sources:[],emotion:'calm',locked:true}
  }
  if(effect.listen||effect.short){
    const style=(profile.style||'')+(effect.listen?' 少问':'')+(effect.short?' 寡言':'')
    const answer=reply(query,{...profile,style},filtered,history)
    if(answer.text!==base.text||effect.listen&&/[?？]/.test(answer.text)){
      return {...answer,text:effect.listen&&/[?？]/.test(answer.text)?'嗯，我听着。':answer.text,
        sources:[...new Set([...answer.sources,...effect.sources])],method:'表达习惯',locked:true}
    }
  }
  return base
}

export function revise(list,change,now=Date.now()){
  const [next,...others]=personalize(list,change,now)
  const prior=list.find(m=>m.id===next.id)
  if(prior?.confirmed&&prior.text!==next.text&&!prior.role&&prior.text.length<=100){
    next.previous={text:prior.text,origin:prior.origin||'原话',revision:prior.revision||1}
  }
  next.reviewedAt=now
  return [next,...others]
}

export function undoRevision(list,id,now=Date.now()){
  return list.map(item=>{
    const prev=item.previous
    if(item.id!==id||!prev||!item.confirmed||item.kind!=='style'||typeof prev.text!=='string'||prev.text.length>100)return item
    const restored={...item,text:prev.text,origin:typeof prev.origin==='string'?prev.origin:'原话',reviewedAt:now,revision:(item.revision||1)+1}
    delete restored.previous
    return restored
  })
}
