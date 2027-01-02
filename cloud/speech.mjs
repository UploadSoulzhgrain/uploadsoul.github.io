// Operator-provisioned, per-account voices. No reference audio, vendor ID or API key
// is accepted from the browser. Nothing is enabled by adding a vendor key alone.
const uuid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i
const json=(body,status=200)=>Response.json(body,{status})
const fail=status=>json({error:status},status)
const sfModel='FunAudioLLM/CosyVoice2-0.5B'
const maxAudio=3*1024*1024
function quota(env){
  const cap=Number(env.VOICE_DAILY_CALLS)
  return Number.isSafeInteger(cap)&&cap>0&&cap<=180?cap:0
}
function choices(env,owner,slot){
  if(!quota(env))return []
  let list
  try{list=JSON.parse(env.VOICE_BINDINGS)}catch{return []}
  if(!Array.isArray(list))return []
  return list.filter(v=>v&&v.owner===owner&&v.slot===slot&&v.approved===true&&typeof v.voice==='string'&&(
    v.provider==='siliconflow'&&env.SILICONFLOW_API_KEY&&/^speech:[^:\s]{1,64}:[\w-]{1,96}:[\w-]{1,96}$/.test(v.voice)||
    v.provider==='bailian'&&env.DASHSCOPE_API_KEY&&/^[a-z0-9-]{3,80}$/i.test(env.DASHSCOPE_WORKSPACE||'')&&
      /^cosyvoice-v3(?:\.5)?-(?:plus|flash)$/.test(v.model)&&v.voice.startsWith(v.model+'-')&&/^[\w.-]{4,160}$/.test(v.voice)
  ))
}
async function limited(response,limit){
  if(!response.ok||!response.body||Number(response.headers.get('content-length'))>limit)throw Error('provider')
  const reader=response.body.getReader()
  const chunks=[]
  let n=0
  for(;;){
    const {value,done}=await reader.read()
    if(done)break
    n+=value.byteLength
    if(n>limit){await reader.cancel();throw Error('size')}
    chunks.push(value)
  }
  const bytes=new Uint8Array(n)
  let i=0
  for(const v of chunks){bytes.set(v,i);i+=v.length}
  return bytes
}
async function synth(env,binding,text,send,signal){
  const ali=binding.provider==='bailian'
  const endpoint=ali?'https://'+env.DASHSCOPE_WORKSPACE+'.cn-beijing.maas.aliyuncs.com/api/v1/services/audio/tts/SpeechSynthesizer':
    'https://api.siliconflow.cn/v1/audio/speech'
  const body=ali?{model:binding.model,input:{voice:binding.voice,text,format:'wav',sample_rate:24000}}:
    {model:sfModel,voice:binding.voice,input:text,response_format:'wav',sample_rate:24000}
  const key=ali?env.DASHSCOPE_API_KEY:env.SILICONFLOW_API_KEY
  let response=await send(endpoint,{method:'POST',body:JSON.stringify(body),signal,redirect:'error',
    headers:{'Content-Type':'application/json',Authorization:'Bearer '+key}})
  if(ali){
    const result=JSON.parse(new TextDecoder().decode(await limited(response,65536)))
    const url=new URL(result.output.audio.url)
    if(url.protocol!=='https:'||url.username||url.password||url.port||
       !/^[a-z0-9-]+\.oss[-.][a-z0-9-]+\.aliyuncs\.com$/i.test(url.hostname))throw Error('unexpected audio URL')
    // Never forward the key or any cookies to a signed object URL.
    response=await send(url.href,{signal,redirect:'error',credentials:'omit'})
  }
  const data=await limited(response,maxAudio)
  if(data.length<44||String.fromCharCode(...data.slice(0,4))!=='RIFF'||
    String.fromCharCode(...data.slice(8,12))!=='WAVE')throw Error('invalid WAV')
  return new Response(data,{headers:{'Content-Type':'audio/wav','Cache-Control':'private, no-store'}})
}
export async function speech(request,env,identify,allowance,send=fetch){
  if(request.method!=='POST')return fail(405)
  const owner=await identify(request,env)
  if(!owner)return fail(401)
  if(request.headers.get('content-type')!=='application/json'||Number(request.headers.get('content-length'))>1024)return fail(413)
  let value
  try{value=JSON.parse(new TextDecoder().decode(await limited(new Response(request.body),1024)))}catch{return fail(400)}
  if(!value||!uuid.test(value.slot)||typeof value.slot!=='string')return fail(400)
  const {slot,text,provider}=value
  const canList=Object.keys(value).length===1
  if(!canList&&(Object.keys(value).length!==3||typeof text!=='string'||typeof provider!=='string'||!text.trim()||
    text.length>120||/[<>\u0000-\u001f]|验证码|密码|身份证|银行卡|卡号|转账|借钱|汇款|授权书|签字|https?:|\d{5}/i.test(text)))return fail(400)
  const voices=choices(env,owner,slot)
  if(!voices.length)return canList?json({providers:[]}):fail(403)
  const head=await env.DB.prepare('SELECT 1 FROM heads WHERE owner=? AND slot=?').bind(owner,slot).first()
  if(!head)return fail(403)
  if(canList)return json({providers:[...new Set(voices.map(v=>v.provider))]})
  const voice=voices.find(v=>v.provider===provider)
  if(!voice)return fail(403)
  if(!await allowance(env.DB,'voice/'+owner,Math.min(60,quota(env)))||!await allowance(env.DB,'voice',quota(env)))return fail(429)
  try{return await synth(env,voice,text,send,AbortSignal.timeout(14000))}
  catch{return fail(502)}
}
