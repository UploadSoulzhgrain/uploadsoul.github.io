import {speech} from './speech.mjs'
import {inference} from './inference.mjs'
const MiB = 1024 * 1024
const uuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/
const origins = new Set(['https://www.uploadsoul.com', 'https://uploadsoul.com',
  'http://127.0.0.1:5814', 'http://localhost:5814'])
const json = (value, status = 200) => Response.json(value, {status})
const fail = status => json({error: status}, status)
const objectKey = tag => 'snapshots/' + tag + '.usoul'
const query = (db, sql, ...args) => db.prepare(sql).bind(...args)
const maxFile = 40 * MiB

async function identify(request, env) {
  const authorization = request.headers.get('authorization') || ''
  if (!/^Bearer [\w.-]{20,8192}$/.test(authorization)) return null
  const result = await fetch(env.SUPABASE_URL + '/auth/v1/user', {
    headers: {authorization, apikey: env.SUPABASE_PUBLISHABLE_KEY},
    redirect: 'manual', signal: AbortSignal.timeout(8000)
  })
  if (result.status >= 500 || result.status === 429) throw Error('auth unavailable')
  if (!result.ok) return null
  const user = await result.json()
  return user.role === 'authenticated' && !user.is_anonymous && uuid.test(user.id) ? user.id : null
}

async function allowance(db, name, limit) {
  const result = await query(db, 'INSERT INTO limits_daily(day,operation,used) VALUES(?,?,1) ' +
    'ON CONFLICT(day,operation) DO UPDATE SET used=used+1 WHERE used < ?',
  Math.floor(Date.now()/86400000), name, limit).run()
  return result.meta.changes === 1
}

// Collect only abandoned or superseded objects. If a write result is ambiguous,
// its object remains registered until a later sweep can prove it is unused.
async function discard(env, tag) {
  await env.VAULT.delete(objectKey(tag))
  await query(env.DB, 'DELETE FROM objects WHERE tag=?', tag).run()
}
async function sweep(env) {
  const {results} = await query(env.DB, 'SELECT o.tag FROM objects o LEFT JOIN heads h ON o.tag=h.tag ' +
    'WHERE h.tag IS NULL AND o.started < ? LIMIT 4', Date.now()-3600000).all()
  for (const row of results) await discard(env, row.tag)
}
function metadata(head) {
  const {slot,tag,revision,modified,bytes} = head
  return {slot,tag,revision,modified,bytes}
}
const selectHead = 'SELECT h.slot,h.tag,h.revision,h.modified,o.bytes FROM heads h ' +
  'JOIN objects o ON h.tag=o.tag AND o.owner=h.owner WHERE h.owner=?'

async function replace(request, env, owner, slot, prev) {
  const size = Number(request.headers.get('content-length'))
  if (!Number.isSafeInteger(size) || size < 53 || size > maxFile) return fail(413)
  if (request.headers.get('content-type') !== 'application/octet-stream') return fail(415)
  if (!await allowance(env.DB, 'publish', 200)) return fail(429)
  const bytes = new Uint8Array(await request.arrayBuffer())
  if (bytes.length !== size || new TextDecoder().decode(bytes.subarray(0,8)) !== 'USOUL-1\n') return fail(400)
  await sweep(env)
  const tag = crypto.randomUUID()
  const started = Date.now()
  // Admission includes in-flight and orphan objects. No select-then-insert race.
  const reserved = await query(env.DB, 'INSERT INTO objects(tag,owner,bytes,started) ' +
    'SELECT ?,?,?,? WHERE (SELECT COALESCE(SUM(bytes),0) FROM objects) + ? <= ? ' +
    'AND (SELECT COALESCE(SUM(bytes),0) FROM objects WHERE owner=?) + ? <= ? ' +
    'AND (SELECT COUNT(*) FROM objects WHERE owner=?) < 32',
  tag, owner, size, started, size, 512*MiB, owner, size, 128*MiB, owner).run()
  if (!reserved.meta.changes) return fail(507)
  await env.VAULT.put(objectKey(tag), bytes)
  const modified = Date.now()
  if (modified - started > 600000) return fail(503)
  const written = prev
    ? await query(env.DB, 'UPDATE heads SET tag=?,revision=revision+1,modified=? ' +
      'WHERE owner=? AND slot=? AND tag=?', tag,modified,owner,slot,prev.tag).run()
    : await query(env.DB, 'INSERT INTO heads(owner,slot,tag,revision,modified) ' +
      'VALUES (?,?,?,1,?) ON CONFLICT(owner,slot) DO NOTHING',owner,slot,tag,modified).run()
  if (!written.meta.changes) {
    await discard(env, tag)
    return fail(409)
  }
  if (prev) await discard(env,prev.tag).catch(()=>{})
  return json({slot,tag,revision:(prev?.revision || 0)+1,modified,bytes:size},prev ? 200 : 201)
}

async function handle(request, env, path) {
  const method = request.method
  if (method === 'OPTIONS') return new Response(null, {status:204})
  if (method === 'GET' && path === '/v1/health') {
    return env.DB && env.VAULT && env.SUPABASE_PUBLISHABLE_KEY
      ? json({service:'uploadsoul-memory',version:1}) : fail(503)
  }
  if(path==='/v1/speech')return speech(request,env,identify,allowance)
  if(['/v1/express','/v1/listen','/v1/sample'].includes(path)){
    return inference(request,env,path,identify,allowance)
  }
  const [,slot] = path.match(/^\/v1\/archives(?:\/([0-9a-f-]+))?$/) || []
  if (path !== '/v1/archives' && !uuid.test(slot)) return fail(404)
  const owner = await identify(request,env)
  if (!owner) return fail(401)
  if (!slot) {
    if (method !== 'GET') return fail(405)
    const {results} = await query(env.DB,selectHead+' ORDER BY h.modified DESC',owner).all()
    return json({archives:results.map(metadata)})
  }
  const prev = await query(env.DB,selectHead+' AND h.slot=?',owner,slot).first()
  if (!prev && method !== 'PUT') return fail(404)
  const expected = request.headers.get('if-match')
  if (prev && expected !== '"'+prev.tag+'"') return fail(409)
  if (!prev && request.headers.get('if-none-match') !== '*') return fail(409)
  if (method === 'PUT') return replace(request,env,owner,slot,prev)
  if (method === 'DELETE') {
    const removed = await query(env.DB,'DELETE FROM heads WHERE owner=? AND slot=? AND tag=?',
      owner,slot,prev.tag).run()
    if (!removed.meta.changes) return fail(409)
    await discard(env,prev.tag).catch(()=>{})
    return new Response(null,{status:204})
  }
  if (method !== 'GET') return fail(405)
  if (!await allowance(env.DB,'download',2000)) return fail(429)
  const file = await env.VAULT.get(objectKey(prev.tag))
  if (!file) return fail(409)
  return new Response(file.body,{headers:{'content-type':'application/octet-stream',
    'content-disposition':'attachment; filename="archive.usoul"'}})
}

export default {
  async fetch(request,env) {
    const url = new URL(request.url)
    const origin = request.headers.get('Origin')
    if (origin && origin !== url.origin && !origins.has(origin)) return fail(403)
    let res
    try {
      res = await handle(request,env,url.pathname)
    } catch {
      res = fail(503)
    }
    const h = res.headers
    h.set('Cache-Control','private, no-store')
    h.set('X-Content-Type-Options','nosniff')
    h.set('Vary','Origin')
    if (origin) {
      h.set('Access-Control-Allow-Origin',origin)
      h.set('Access-Control-Allow-Methods','GET, POST, PUT, DELETE, OPTIONS')
      h.set('Access-Control-Allow-Headers','Authorization, Content-Type, If-Match, If-None-Match')
      h.set('Access-Control-Max-Age','600')
    }
    return res
  }
}
