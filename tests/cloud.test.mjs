import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync} from 'node:fs'
import {vault, fingerprints, reconcile, synchronize} from '../src/reunion/cloud.js'
import {createPersona, newId} from '../src/reunion/personas.js'
import {greeting,contextFor} from '../src/reunion/mind.js'
import {checkSync} from '../src/reunion/checkSync.js'
import worker from '../cloud/worker.mjs'

test('production studio preflights allow JSON inference and reject unrelated origins',async()=>{
  const check=origin=>worker.fetch(new Request('https://engine.test/v1/express',{method:'OPTIONS',
    headers:{origin,'Access-Control-Request-Method':'POST','Access-Control-Request-Headers':'authorization,content-type'}}),{})
  const res=await check('https://www.uploadsoul.com')
  assert.equal(res.status,204)
  assert.match(res.headers.get('access-control-allow-methods'),/POST/)
  assert.match(res.headers.get('access-control-allow-headers'),/Authorization/)
  assert.equal(res.headers.get('access-control-allow-origin'),'https://www.uploadsoul.com')
  assert.equal((await check('https://unrelated.invalid')).status,403)
})

function database(){
  const sql=new DatabaseSync(':memory:')
  sql.exec(readFileSync(new URL('../cloud/migrations/0001_initial.sql',import.meta.url),'utf8'))
  return {prepare:statement=>({bind:(...args)=>{
    const stmt=sql.prepare(statement)
    return {
      run:async()=>({meta:stmt.run(...args)}),
      first:async()=>stmt.get(...args),
      all:async()=>({results:stmt.all(...args)})
    }
  }})}
}
const files=new Map()
const storage={
  async put(k,data){files.set(k,data)},
  async get(k){return files.has(k)?{body:files.get(k)}:null},
  async delete(k){files.delete(k)}
}
const note=(text,confirmed=true)=>({id:newId(),text,kind:'story',origin:'手动记录',confirmed,createdAt:Date.now()})
const make=()=>({...createPersona('rebirth',{name:'示范人物'}),memories:[note('合成测试的海岛日记。'),note('草稿内容',false)]})

test('encrypted archive round trip, account boundaries, racing versions and deletion',async t=>{
  let env={DB:database(),VAULT:storage}
  if(process.env.UPLOADSOUL_BINDING_CONFIG){
    const {createRequire}=await import('node:module')
    const {getPlatformProxy}=createRequire(import.meta.url)(process.env.WRANGLER_PACKAGE||'wrangler')
    const proxy=await getPlatformProxy({configPath:process.env.UPLOADSOUL_BINDING_CONFIG,
      persist:false,remoteBindings:true,envFiles:[]})
    env=proxy.env
    t.after(()=>proxy.dispose())
  }
  const a=newId(),b=newId(),pass=newId(),url='https://memory.example/v1/archives'
  // Replace only the identity provider in this Node process. The deployed Worker has no test route.
  const mock=async(_url,opts)=>{
    assert.equal(_url,'https://auth.test/auth/v1/user')
    const id=opts.headers.authorization.split(' ')[1]
    if(![a,b].includes(id))return Response.json({}, {status:403})
    return Response.json({id,role:'authenticated'})
  }
  const req=async(path,init={})=>{
    const headers=new Headers(init.headers)
    if(init.body)headers.set('Content-Length',String(init.body.size))
    const request=new Request(path,{...init,headers})
    const original=globalThis.fetch
    let operation
    try{globalThis.fetch=mock;operation=worker.fetch(request,{
      DB:env.DB,VAULT:env.VAULT,SUPABASE_URL:'https://auth.test',SUPABASE_PUBLISHABLE_KEY:'test'
    })}finally{globalThis.fetch=original}
    return operation
  }
  const client=id=>vault(id,{user:{id},access_token:id},req)
  const alice=client(a),bob=client(b)
  assert.match(await checkSync(()=>client(a)),/自检通过/)
  assert.deepEqual(await alice.list(),[])
  assert.equal((await req(url)).status,401)
  assert.equal((await req(url,{headers:{Origin:'https://unrelated.test'}})).status,403)
  assert.equal((await req(url,{method:'OPTIONS',headers:{Origin:'http://127.0.0.1:5814'}})).status,204)
  assert.equal((await req(url,{headers:{authorization:'Bearer '+newId()}})).status,401)
  await assert.rejects(vault(b,{user:{id:a},access_token:a},req).list(),/登录/)
  const data=make()
  data.memories[0].asset={name:'demo.png',url:'data:image/png;base64,AA=='}
  let active
  try{
    const first=await synchronize(alice,{data},null,pass)
    const head=first.sync
    active=head
    assert.equal(head.revision,1)
    assert.equal((await alice.list()).length,1)
    assert.equal((await bob.list()).length,0)
    await assert.rejects(bob.get(head,pass),/移除/)
    await assert.rejects(bob.remove(head),/移除/)
    await assert.rejects(bob.put(head,data,pass),/版本/)
    await assert.rejects(alice.get(head,'wrong-test-pass'),/密码/)
    const ciphertext=await (await req(url+'/'+head.slot,{headers:{
      authorization:'Bearer '+a,'if-match':'"'+head.tag+'"'
    }})).text()
    assert.ok(ciphertext.startsWith('USOUL-1\n'))
    assert.doesNotMatch(ciphertext,/海岛日记|草稿内容|示范人物|image\/png/)
    const loaded=await synchronize(alice,null,head,pass)
    assert.deepEqual(loaded.data,data)
    assert.equal(contextFor('草稿内容',loaded.data.memories).length,0)
    assert.match(greeting({},loaded.data.memories).text,/海岛日记/)
    const different=structuredClone(data)
    different.memories.push(note('远程新增'))
    const edits=await Promise.allSettled([alice.put(head,different,pass),alice.put(head,different,pass)])
    assert.equal(edits.filter(e=>e.status==='fulfilled').length,1)
    active=edits.find(e=>e.status==='fulfilled').value
    await assert.rejects(alice.remove(head),/版本/)
    first.data.memories.push(note('本机新增'))
    const both=await synchronize(alice,first,active,pass)
    active=both.sync
    assert.equal(active.revision,3)
    assert.equal(both.data.memories.length,4)
    assert.deepEqual(await alice.get(active,pass),both.data)
    await alice.remove(active)
    active=null
    assert.deepEqual(await alice.list(),[])
    assert.equal(files.size,0)
  }finally{
    if(active)await alice.remove(active)
  }
})
test('merge detects divergent edits and delete-versus-edit, propagates intentional removal',async()=>{
  const data=make(),base=await fingerprints(data),left=structuredClone(data),right=structuredClone(data)
  left.memories[0].text='左边改了'
  right.memories[0].text='右边改了'
  assert.equal(await reconcile(left,right,base),null)
  left.memories.shift()
  assert.equal(await reconcile(left,right,base),null)
  right.memories=data.memories
  right.profile.style='慢些'
  const merged=await reconcile(left,right,base)
  assert.equal(merged.memories.length,1)
  assert.equal(merged.profile.style,'慢些')
  assert.doesNotMatch(JSON.stringify(base),/海岛日记/)
})
test('Worker requires a valid active owner, conditional writes, valid file headers and size',async t=>{
  const id=newId(),slot=newId(),url='https://example.com/v1/archives/'+slot
  const env={DB:database(),VAULT:storage}
  const invoke=headers=>worker.fetch(new Request(url,{method:'PUT',headers:{authorization:'Bearer '+id,...headers}}),env)
  t.mock.method(globalThis,'fetch',async()=>Response.json({id,role:'authenticated',is_anonymous:true}))
  assert.equal((await invoke({})).status,401)
  globalThis.fetch.mock.mockImplementation(async()=>Response.json({id,role:'authenticated'}))
  assert.equal((await invoke({})).status,409)
  const headers={'if-none-match':'*'}
  assert.equal((await invoke(headers)).status,413)
  headers['content-length']='999999999'
  assert.equal((await invoke(headers)).status,413)
  headers['content-length']='500'
  assert.equal((await invoke(headers)).status,415)
  headers['content-type']='application/octet-stream'
  assert.equal((await invoke(headers)).status,400)
  assert.equal(files.size,0)
})
