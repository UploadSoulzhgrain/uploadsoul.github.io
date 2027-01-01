import { existsSync, createReadStream, statSync } from 'node:fs'
import { resolve } from 'node:path'
import { retrieve } from '../src/reunion/mind.js'

const voice = 'http://127.0.0.1:8765'
const model = 'http://127.0.0.1:8766'
const story = resolve(process.cwd(), '../数字重生故事.MOV')
const json = (res, data, status=200) => {
  res.statusCode = status
  res.setHeader('Content-Type','application/json; charset=utf-8')
  res.end(JSON.stringify(data))
}
const clip = (v, size=120) => String(v || '').slice(0, size)

export function buildPrompt({profile={}, memories=[], text, messages=[]}) {
  const sources = retrieve(clip(text,400), memories.filter(m=>m.kind!=='style'))
  const style = memories.filter(m => m.confirmed && m.kind === 'style' && m.role !== 'assistant').slice(0,4)
  const system = [
    '你是'+clip(profile.name,20)+'的AI纪念分身。用一句家常话接住家人的近况，关心感受。不编造往事，不重复。',
    clip(profile.relationship,24)?'人物和对方的关系：'+clip(profile.relationship,24):'',
    clip(profile.style,40)+(profile.nickname?'，称对方为'+clip(profile.nickname,20):''),
    clip(profile.description,180),
    ...style.map(m=>'口吻参考：'+clip(m.text,60)),
    ...sources.map(m=>'家人说过：'+clip(m.text,140))
  ].filter(Boolean).join('\n')
  return {sources:sources.map(m=>m.id), messages:[
    {role:'system',content:system},
    ...messages.slice(-6).filter(m => ['user','assistant'].includes(m.role) && !m.interrupted)
        .map(m=>({role:m.role,content:clip(m.text,120)})),
    {role:'user',content:clip(text,400)}
  ]}
}

async function available(url) {
  try {
    const response = await fetch(url+'/health',{signal:AbortSignal.timeout(1200)})
    return response.ok ? await response.json() : {}
  } catch {return {}}
}
async function handle(req,res) {
  const host = req.headers.host || ''
  if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress) ||
      !/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host) ||
      req.headers.origin && req.headers.origin !== 'http://'+host ||
      req.headers['sec-fetch-site'] === 'cross-site') return json(res,{},403)
  res.setHeader('Cache-Control','no-store')
  res.setHeader('Cross-Origin-Resource-Policy','same-origin')
  const route = req.url.split('?')[0]
  if (route === '/health') {
    const [local,llm] = await Promise.all([available(voice),available(model)])
    return json(res,{...local, llm:llm.status === 'ok',story:existsSync(story)})
  }
  if (route === '/story' && existsSync(story)) {
    const size=statSync(story).size
    const range=req.headers.range?.match(/^bytes=(\d+)-(\d*)$/)
    const start=Number(range?.[1]||0),end=Math.min(Number(range?.[2] || size-1),size-1)
    if(start>end)return json(res,{},416)
    res.setHeader('Accept-Ranges','bytes')
    res.setHeader('Content-Type','video/mp4')
    if(range){res.statusCode=206;res.setHeader('Content-Range','bytes '+start+'-'+end+'/'+size)}
    res.setHeader('Content-Length',end-start+1)
    const file=createReadStream(story,{start,end})
    res.on('close',()=>file.destroy())
    return file.pipe(res)
  }
  const limit={'/chat':200000,'/prepare':20000,'/asr':1200000,'/tts':4096,'/portrait':13000000}[route]
  if(!limit || req.method !== 'POST' || req.headers['x-reunion'] !== '1')return json(res,{},404)
  let size=0
  const chunks=[]
  for await(const chunk of req) {
    if((size+=chunk.length)>limit)return json(res,{},413)
    chunks.push(chunk)
  }
  let body=Buffer.concat(chunks), url=voice+route, prompt
  if(route==='/chat'||route==='/prepare'){
    prompt=buildPrompt(JSON.parse(body.toString()))
    url=model+'/v1/chat/completions'
    body=JSON.stringify({messages:prompt.messages,temperature:0.55,max_tokens:route==='/prepare'?1:64,cache_prompt:true,
        chat_template_kwargs:{enable_thinking:false},repeat_penalty:1.14})
  }
  const abort=new AbortController()
  res.once('close',()=>abort.abort())
  const answer=await fetch(url,{method:'POST',body,headers:{'Content-Type':prompt?'application/json':req.headers['content-type']||'application/octet-stream'},
      signal:AbortSignal.any([abort.signal,AbortSignal.timeout(25000)])})
  if(!answer.ok)return json(res,{},answer.status)
  if(route==='/prepare'){await answer.arrayBuffer();return json(res,{ready:true})}
  if(prompt){
    const data=await answer.json()
    const text=data.choices[0].message.content.replace(/<think>[\s\S]*?<\/think>/g,'').replace(/[(（【][^）)】]*[）)】]/g,'').trim().slice(0,110)
    return json(res,{text,sources:prompt.sources})
  }
  res.setHeader('Content-Type',answer.headers.get('content-type'))
  res.end(Buffer.from(await answer.arrayBuffer()))
}

export function reunionLocal(){
  const wire=server=>{server.middlewares.use('/__reunion',(req,res)=>{
    if(req.socket.localPort!==5814)return json(res,{},404)
    handle(req,res).catch(()=>{if(!res.headersSent)json(res,{error:'local provider unavailable'},503)})
  })}
  return {name:'reunion-loopback-only',configureServer:wire,configurePreviewServer:wire}
}
