// Offline, deterministic fallback. Never turn the character's own words into evidence.
const transcript = /(?:^|[\s，。！？])(?:assistant|system|AI|数字人|分身|模型|助手|机器人|用户|对话记忆)\s*[:：]/iu
const question = /[?？]|(?:吗|呢|么|不对|是不是|对不对)[呀啊吧啦]*[。！!]*$|还记得|你记得|记不记得|几几年|哪一年|几月|几号|几点|多少岁|怎么|什么|哪[里儿天年个位次种]|谁|几岁|为什么|能不能|有没有|好不好|该不该|要不要|会不会/u
const styleHint = /口头禅|口音|讲话习惯|语速|语气|说话(?:时|总|很|喜欢|爱|慢|快|简|温|不)|常(?:常)?说|总(?:是)?说|习惯说|喜欢说|爱说|经常说|总爱说|(?:总|常|喜欢|习惯|以后|平时).{0,4}(?:喊我|叫我)|以后就?叫我/u
const past = /小时候|那一?[年天次会]|当年|过去|以前|从前|当时|曾经|生前|在世|记得|小的?时候|从小|童年|老家|[12]\d{3}年/u
const family = /爸爸|父亲|爸[，,]|我爸|妈妈|母亲|我妈|爷爷|奶奶|姥姥|姥爷|外婆|外公|家里人|你[带教给陪帮送]|咱(?:俩|们)/u
const current = /今天|昨天|昨晚|明天|下周|上周|这几天|这阵子|最近|刚才|刚刚|现在|这周|今年|上个月|下个月|下星期|前几天|这两天/u
const update = /我(?:刚|又|已经|正|要|打算|准备|计划|搬|换|开始|找到|学会|考|升职|结婚|毕业|决定|报名|养了|去了|喜欢|住在|在.{1,12}(?:工作|上学|读书|上班))/u
const difficult = /难过|不开心|不高兴|不太好|不好受|失落|低落|担心|害怕|难受|烦心|焦虑|委屈|孤独|寂寞|想哭|去世|生病|住院|离世|过世|分手|失业|失眠|糟糕|心烦|伤心|没考上|没通过|失败/u
const joyful = /高兴|开心|快乐|太好了|好消息|好棒|考上|通过了|成功|录取|升职|得奖|毕业|哈哈|笑了/u
const followUp = /^(?:那|嗯|好|好啊|好的|再|还|你)?(?:后来呢?|然后呢?|还有呢?|接着(?:聊|说|讲)?|继续(?:聊|说|讲)?|说下去|多说点|再说说|上次说到哪了)[啊呀吧吗呢]?[，。！!？?]*$/u
const listenOnly = /(?:听我|让我|等我)(?:先|把话)?说完|只想让你听|不要打断|别打断/u
const stop = /别(?:再)?[说问提聊]|不要(?:再)?[说问提聊]|先不[说聊]|不想(?:再)?[说聊提]|换(?:个)?话题|不聊了|就到这|停一下|安静一会/u
const clean = value => typeof value === 'string' ? value.trim() : ''

// Only pass the current human turn here. A suggestion still needs confirmation.
export function suggestMemory(text) {
  const raw = clean(text)
  if (!raw || transcript.test(raw) || stop.test(raw) ||
      /(?:不要|别|不用|不许|不想)(?:把这.{0,5})?(?:记|保存|存)|忘掉|删除|验证码|密码|身份证|银行卡|假如|假设|如果|假装|编个|扮演|梦见|梦到/u.test(raw)) return null

  // A question can contain a plausible, but completely unverified, premise.
  for (const part of raw.split(/(?<=[。！？?!\n])/u)) {
    const line = part.trim().replace(/^(?:请)?(?:帮我)?记(?:住|一下|下来)[，,：:\s]*/u, '')
    if (line.length < 4 || question.test(line) || /^(?:你觉得|你猜|告诉我|你说说|帮我|请你)/u.test(line)) continue
    let kind
    if (styleHint.test(line)) kind = 'style'
    else if (past.test(line) || family.test(line) && !current.test(line)) kind = 'story'
    else if (update.test(line) || current.test(line) && /[我咱]|家里|了|准备|打算/u.test(line)) kind = 'recent'
    if (kind) return { text: line, kind }
  }
  return null
}

export function confirmed(memories) {
  return (Array.isArray(memories) ? memories : []).filter(m =>
    m?.confirmed === true && m.id != null && ['recent', 'story', 'style'].includes(m.kind) &&
    (!m.role || m.role === 'user') && clean(m.text) && !transcript.test(m.text) && !transcript.test(m.cue||'')
  ).sort((a, b) => (b.reviewedAt || b.createdAt || 0) - (a.reviewedAt || a.createdAt || 0))
}

// Local Chinese phrase matching. Remove conversational filler, never enrich the source.
function terms(value) {
  return clean(value).normalize('NFKC').toLowerCase()
    .replace(/还?记得|记不记得|有没有|能不能|想知道|告诉我|说过|说说|讲讲|聊聊|为什么|什么|怎么|哪里|哪儿|哪年|哪次|几岁|那一?[年天次会]|时候|当时|小时候|以前|爸爸|父亲|我们|咱们|你们|咱俩|有没有|是不是|上次|[你我他的了啊呀呢吧嘛吗嗯谁]/gu, ' ')
    .match(/[\p{L}\p{N}]+/gu) || []
}

export function retrieve(text, memories) {
  const query = clean(text)
  if (!query) return []
  const available = confirmed(memories)
  if (/^(?:我|你)?(?:上次|最近)(?:跟你|和你)?(?:说|聊)(?:了|过)?什么|^我的近况/u.test(query))
    return available.filter(m => m.kind === 'recent').slice(0, 3)
  const phrases = terms(query).filter(t => t.length > 1)
  const pairs = new Set(phrases.flatMap(t => Array.from({ length: t.length - 1 }, (_, i) => t.slice(i, i + 2))))
  if (!pairs.size) return []
  return available.map(m => {
    const body = terms(m.text).join(' ')
    const overlap = [...pairs].filter(p => body.includes(p)).length
    const exact = phrases.some(p => body.includes(p))
    return { m, score: overlap + (exact ? 2 : 0) }
  }).filter(hit => hit.score >= Math.min(2, pairs.size))
    .sort((a, b) => b.score - a.score)
    .slice(0, 3).map(hit => hit.m)
}

function turn(text, emotion, memory) {
  return { text, emotion, sources: memory ? [memory.id] : [] }
}

// A deliberately conservative, reversible form of example-based personalization.
// Never save the synthetic response or use a correction as biographical evidence.
function cue(value){
  return clean(value).normalize('NFKC').toLowerCase().replace(/[\p{P}\s]/gu,'').replace(/[呀啊呢啦嘛吧哈]+$/u,'')
}
function cueScore(a,b) {
  if(a===b)return 1
  if(Math.min(a.length,b.length)<6 || Math.abs(a.length-b.length)>4)return 0
  if(/[不没别无未谁何几哪吗么]/u.test(a+b)||/\d/.test(a+b))return 0
  const pairs=str=>new Set(Array.from(str.slice(1),(_,i)=>str.slice(i,i+2)))
  const left=pairs(a),right=pairs(b)
  const same=[...left].filter(item=>right.has(item)).length
  return 2*same/(left.size+right.size)
}
function example(input,known){
  const query=cue(input)
  if(!query)return null
  let best=.79,chosen=null
  for(const m of known){
    if(m.kind!=='style'||!m.cue||m.text.length>100)continue
    const score=cueScore(query,cue(m.cue))
    if(score>best){best=score;chosen=m}
    if(score===1)break
  }
  return chosen
}

export function personalize(memories, replacement, createdAt=Date.now()){
  const cueText=clean(replacement.cue).slice(0,400)
  const previous=memories.find(m=>m.kind==='style'&&(cueText?cue(m.cue)===cue(cueText):replacement.opening&&m.opening))
  const sample={id:previous?.id||replacement.id,revision:(previous?.revision||0)+1,kind:'style',origin:'口吻纠正',confirmed:true,
    text:clean(replacement.text).slice(0,100),createdAt}
  if(cueText)sample.cue=cueText
  else if(replacement.opening)sample.opening=true
  return [sample,...memories.filter(m=>!(m.kind==='style'&&
    (sample.opening&&m.opening||sample.cue&&cue(m.cue)===cue(sample.cue))))]
}

function quote(memory) {
  const value = memory.text.trim().replace(/[。！!，,\s]+$/u, '')
  return '“' + (value.length > 75 ? value.slice(0, 74) + '…' : value) + '”'
}

// For short first-person updates, preserve the event and leave out relative dates.
// Fall back to an attributed quote for complex sentences or another speaker.
function catchUp(memory,noQuestions){
  const raw=memory.text.trim().replace(/[。！!]+$/u,'')
  if(/[，,。？！：“”]|我们|他们|大家|咱们|爸爸|妈妈|你|我.*我/u.test(raw))return ''
  const m=raw.match(/^(?:今天|昨天|最近|这周|上周|刚才)?我(?:今天|昨天|最近|这周|上周|刚才)?(.{2,22})$/u)
  if(!m)return ''
  const learned=m[1].match(/^学会了?(.{1,9}?)了?$/u)
  if(learned)return '上回你说学会'+learned[1]+'了。'+(noQuestions?'真不错。':'这两天还在练吗？')
  if(/准备|计划|下周|明天|打算/.test(m[1]))return ''
  return '上回听你说，'+m[1]+'。'+(noQuestions?'咱们慢慢聊。':'后来怎么样了？')
}

function voice(profile, memories) {
  const habits = memories.filter(m => m.kind === 'style'&&!m.cue&&!m.opening&&!m.situation).slice(0,4).map(m=>m.text).join(' ')
  const nickname = clean(profile?.nickname) || habits.match(/(?:以后就|总是|平时|经常|常常|喜欢|习惯|爱)(?:叫我|喊我)[“「]?([\p{L}]{1,6})(?=[”」，。！!\s]|$)/u)?.[1] || ''
  const style = clean(profile?.style) + ' ' + habits
  return {
    call: nickname ? nickname + '，' : '',
    brief: /简短|寡言|话少|少说|不爱说|干脆/u.test(style),
    plain: /沉稳|严肃|严厉|朴实|平淡|内敛/u.test(style),
    noQuestions: /不(?:要|爱|喜欢)?(?:追问|问问题|反问)|少问/u.test(style),
  }
}

const hello = /^(?:爸|爸爸|妈|妈妈|在吗|在不在|听得见吗|喂|你好|嗨|早上好|晚上好)[啊呀，。！？?!]*$/u
const identity = /你是(?:谁|真人|真的|本人|AI|机器人)|你叫什么|你真的是|你是.*(?:AI|本人|爸爸|父亲|还活着)/iu
const nicknameQuery = /我叫什么|我是谁|你怎么叫我|我的(?:小名|名字|昵称)/u
const miss = /我.{0,4}(?:想你|想念你|很想爸|想爸爸)/u
const tired = /累了|好累|有点累|太累|辛苦/u
const farewell = /晚安|去睡了|再见|回头聊/u

export function preferLocalReply(input,answer){
  if(answer.locked)return true
  return Boolean(answer.personalized)||hello.test(input)||identity.test(input)||nicknameQuery.test(input)||stop.test(input)||
    farewell.test(input)||followUp.test(input)||(!question.test(input)&&
      (miss.test(input)||difficult.test(input)||answer.emotion==='happy'||tired.test(input)))||
    (answer.sources.length>0&&question.test(input))||
    /还记得|记不记得|你记得|那次|那年|小时候|以前|当年|上次.*说|你[的叫].*名字|你[几多]大|出生|老家|你.*(?:几岁|哪里人|喜欢什么|爱吃什么|做什么工作)/u.test(input)
}

// Only send text relevant to this turn. In particular, never put asset data into a model request.
export function contextFor(text, memories){
  const known=confirmed(memories)
  const related=retrieve(text,known.filter(m=>m.kind!=='style'))
  const style=known.filter(m=>m.kind==='style'&&!m.cue&&!m.opening&&!m.situation).slice(0,4)
  return [...style,...related].map(({id,text,kind,confirmed})=>({id,text,kind,confirmed}))
}

export function greeting(profile, memories) {
  const known = confirmed(memories)
  const opening=known.find(m=>m.kind==='style'&&m.opening===true)
  if(opening)return turn(opening.text,'warm',opening)
  const { call, plain, brief, noQuestions } = voice(profile, known)
  // Never surprise the listener by opening with a difficult or private story.
  const gentle = known.filter(m => !difficult.test(m.text) && !/秘密|隐私|保密|别提|私密|想你|想念/u.test(m.text))
  const recent = gentle.find(m => m.kind === 'recent')
  if (recent) {
    const chat=catchUp(recent,noQuestions)
    if(chat)return turn(call+chat,'warm',recent)
    const unfinished = /准备|打算|下周|明天|计划|要去|想去|还没/u.test(recent.text)
    const follow = noQuestions ? '想接着说，我就听着。' : unfinished ? '后来有新进展吗？' : '这两天怎么样了？'
    return turn(call + '上回你说' + quote(recent) + '。' + follow, 'warm', recent)
  }
  const story = gentle.find(m => m.kind === 'story')
  if (story) return turn(call + '想起你说的那件事了。' + quote(story) + (noQuestions ? '。' : '。还想聊聊吗？'), 'warm', story)
  if (plain || brief || noQuestions) return turn(call + '来了。坐会儿，慢慢说。', 'warm')
  return turn(call + '来啦。今天过得怎么样？', 'warm')
}

export function intent(input){
  if(listenOnly.test(input)||stop.test(input)||/先别问|让我静|想静一静|想静一会|不想被问|只想静静|别追问/u.test(input))return 'pause'
  if(identity.test(input)||nicknameQuery.test(input)||hello.test(input)||farewell.test(input))return 'fixed'
  if(followUp.test(input))return 'continue'
  return question.test(input)?'ask':'tell'
}

export function reply(text, profile, memories, messages = []) {
  const input = clean(text)
  const known = confirmed(memories)
  const { call, brief, plain, noQuestions } = voice(profile, known)
  const users = (Array.isArray(messages) ? messages : [])
    .filter(m => m?.role === 'user').map(m => clean(m.text)).filter(Boolean)
  const previous = users.reverse().find(t => t !== input && !followUp.test(t) && !transcript.test(t))
  const continuing = followUp.test(input)
  const ask = question.test(input)
  const prefix = users.length < 2 ? call : ''
  if (listenOnly.test(input)) return {...turn('嗯，你说，我听着。','calm'),locked:true}
  if (intent(input)==='pause') return {...turn('好，咱们先不说这个了。', 'calm'),locked:true}
  if (identity.test(input))
    return turn('我是' + (clean(profile?.name) || '家人') + '的 AI 数字分身。', 'calm')
  if (nicknameQuery.test(input)) return turn(call ? '我叫你'+call.slice(0,-1)+'。' : '你想让我怎么叫你？','warm')
  const corrected=example(input,known)
  if(corrected)return {...turn(corrected.text,difficult.test(input)?'thoughtful':joyful.test(input)?'happy':'warm',corrected),personalized:true}
  if (!input || hello.test(input))
    return turn(prefix + (plain ? '嗯，我听着。' : '在呢，我听着。'), 'warm')
  if (farewell.test(input)) return turn(/睡|晚安/u.test(input) ? '晚安，好好睡一觉。' : '好，回头聊。', 'warm')
  if (miss.test(input) && !ask)
    return turn(prefix + '我在呢。' + (brief ? '' : '咱们就这么待一会儿也好。'), 'warm')
  if (!ask && difficult.test(input)) return turn(prefix + (brief || plain ? '慢慢来，我听着。' : '听着挺不好受的。想说多少就说多少，我在听。'), 'thoughtful')
  if (!ask && tired.test(input)) return turn('那就歇一会儿。别硬撑。', 'calm')
  if (!ask && /我.*学会了/u.test(input) && !/没|没有/u.test(input))
    return turn(prefix+'学会啦？真不错。'+(noQuestions||brief?'':'跟我说说，怎么学会的？'),'happy')
  if (!ask && joyful.test(input)) return turn((plain ? '嗯，真好。' : '好啊，真替你高兴！') + (brief || noQuestions ? '' : '快跟我讲讲。'), 'happy')

  const query = continuing ? previous : input
  const memory = retrieve(query, known.filter(m=>!m.cue&&!m.opening&&!m.situation))[0]
  if (memory) {
    const lead = memory.kind === 'recent' ? '你上回说' : '你提过'
    const tail = ask && /哪|谁|几|怎么|什么|为什么|是不是/u.test(input) ? '再细的，我就说不准了。' : ''
    return turn(lead + quote(memory) + '。' + tail, difficult.test(memory.text) ? 'thoughtful' : 'warm', memory)
  }
  if (/记得|记不记得|还记不记|那次|当年|小时候|以前|那年|过去|谁|几岁|哪年/u.test(input) || continuing || ask)
    return turn('这个我说不准。' + (noQuestions || brief ? '' : '你愿意跟我说说吗？'), 'thoughtful')
  if (/谢谢|多谢/u.test(input)) return turn('跟我还客气什么。', 'warm')
  if (/^(?:嗯+|好[的啊吧]?|是啊|对[呀啊]?)[。！!]*$/u.test(input)) return turn('嗯。', 'calm')
  if (suggestMemory(input)?.kind === 'story') return turn(noQuestions ? '嗯，我在听。' : '那会儿，你印象最深的是什么？', 'thoughtful')
  if (suggestMemory(input)?.kind === 'recent') {
    if (/打球|打.*球|跑步|骑车|爬山|游泳/u.test(input)) return turn(noQuestions?'运动完歇一歇，喝口水。':'活动活动挺好的，累不累？','warm')
    if (/打算|准备|计划/u.test(input)) return turn(noQuestions?'慢慢来，一件一件办。':'你打算先从哪儿开始？','warm')
    return turn(noQuestions?'嗯，你接着说，我听着。':'嗯，那你自己觉得怎么样？','warm')
  }
  if (brief || noQuestions) return turn(users.length % 2 ? '嗯，接着说。' : '我听着呢。', 'warm')
  return turn(previous ? '嗯，后来呢？' : '你慢慢说，我听着呢。', 'warm')
}
