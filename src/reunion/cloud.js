import {mergeTouches} from '../engine/continuity.js'
import {lockArchive, unlockArchive} from './archive.js'
import {readBackup} from './attachments.js'
import {normalizePersona,newId} from './personas.js'

const endpoint = import.meta.env?.VITE_MEMORY_ORIGIN || 'https://uploadsoul-memory.kingsleyzhang2011.workers.dev'
const base = endpoint + '/v1/archives'
const errors = {
  401:'请重新登录后同步。', 403:'当前站点不允许同步。', 404:'云端档案已移除，请刷新列表。',
  409:'云端版本已改变，请刷新后重试。', 413:'加密后超过 40 MB，请先精简附件。', 429:'今日同步次数已达上限。',
  507:'云端空间不足，请先清理不需要的云端副本。'
}
const uuid=/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/
export function vault(owner,session,send=fetch){
  async function request(method,head,body){
    if (!owner || session?.user?.id!==owner || !session.access_token) throw Error(errors[401])
    if (head && !uuid.test(head.slot)) throw Error('档案编号无效')
    const headers={Authorization:'Bearer '+session.access_token}
    if (head?.tag) headers['If-Match']='"'+head.tag+'"'
    else if (head) headers['If-None-Match']='*'
    let response
    try{
      response=await send(base+(head?'/'+head.slot:''),{method,headers,body,
        credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',
        signal:AbortSignal.timeout(90000)})
    }catch{throw Error('无法连接云端。本机资料仍然保留，请检查网络并刷新。')}
    if (!response.ok) throw Object.assign(Error(errors[response.status]||'云服务暂时不可用，请稍后再试。'),{status:response.status})
    return response
  }
  return {
    async list(){return (await (await request('GET')).json()).archives},
    async get(head,pass){
      const file=await (await request('GET',head)).blob()
      const data=await unlockArchive(file,pass)
      if (data.cloud?.owner!==owner || data.cloud?.slot!==head.slot) throw Error('副本归属不匹配')
      return normalizePersona(readBackup(data))
    },
    async put(head,data,pass){
      const {slot}=head
      const body=await lockArchive({...normalizePersona(readBackup({...data,format:'UploadSoul persona v2'})),
        cloud:{slot,owner}},pass)
      if (body.size>40*1024*1024)throw Error(errors[413])
      return (await request('PUT',head,body)).json()
    },
    async remove(head){await request('DELETE',head)}
  }
}

// The comparison base contains digests only. No second copy of deleted material.
async function digest(value){
  const bytes=new TextEncoder().encode(JSON.stringify(value))
  const hash=await crypto.subtle.digest('SHA-256',bytes)
  return Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('')
}
function records(data){
  const entries=new Map()
  for (const key of ['type','scene','age','ready','reference'])entries.set(key,data[key])
  for (const key of Object.keys(data.profile))entries.set('profile/'+key,data.profile[key])
  for (const key of ['memories','photos','voices']){
    for (const item of data[key]){
      const id=key+'/'+item.id
      if(entries.has(id))throw Error('资料编号重复，请检查导入的备份。')
      entries.set(id,item)
    }
  }
  return entries
}
export async function fingerprints(data){
  const out={}
  for(const [key,value] of records(data))out[key]=await digest(value)
  return out
}

// Reconcile edits from two devices against the same last synced version.
// Missing record = intentional deletion. A concurrent edit to it is a conflict.
export async function reconcile(local,remote,baseVersion){
  const left=records(local),right=records(remote)
  const l=await fingerprints(local),r=await fingerprints(remote)
  const merged={profile:{},memories:[],voices:[],photos:[]}
  for(const key of new Set([...left.keys(),...right.keys()])){
    const initial=baseVersion[key]
    if (l[key]!==r[key] && initial!==l[key] && initial!==r[key])return null
    const source=initial===l[key]?right:left
    if(!source.has(key))continue
    const [group,attr]=key.split('/')
    if(group==='profile')Object.defineProperty(merged.profile,attr,{value:source.get(key),enumerable:true})
    else if(attr!==undefined)merged[group].push(source.get(key))
    else merged[group]=source.get(key)
  }
  merged.touches=mergeTouches(local.touches,remote.touches,merged.memories)
  merged.memories.sort((a,b)=>b.createdAt-a.createdAt)
  const result=normalizePersona(merged)
  if(result.age!==merged.age || result.reference!==merged.reference)return null
  return result
}

export async function synchronize(api,local,head,pass){
  const binding=local?.sync
  if (!local){
    const data=await api.get(head,pass)
    return {data,sync:{...head,base:await fingerprints(data)}}
  }
  if (!!head!==!!binding || (head && head.slot!==binding.slot))throw Error('同步关系已变化，请刷新列表。')
  let data=normalizePersona(local.data)
  let saved
  if (head){
    // Authenticate the previous archive before replacing it, including same-device updates.
    const remote=await api.get(head,pass)
    if (binding.tag!==head.tag){
      data=await reconcile(data,remote,binding.base)
      if(!data)return {conflict:true,remote}
    }
    const f=await fingerprints(remote), next=await fingerprints(data)
    if(JSON.stringify(remote.touches)===JSON.stringify(data.touches)&&Object.keys(f).length===Object.keys(next).length && Object.keys(f).every(k=>f[k]===next[k]))saved=head
  }
  if(!saved)saved=await api.put(head||{slot:newId()},data,pass)
  return {data,sync:{...saved,base:await fingerprints(data)}}
}
