import {fromLegacy} from './personas.js'

// The original JWT goes only to the configured Supabase origin. Never use an
// admin client here. Check response rows as well as filtering the request.
export function legacy(session,send=fetch,base=import.meta.env?.VITE_SUPABASE_URL,key=import.meta.env?.VITE_SUPABASE_ANON_KEY){
  const owner=session?.user?.id
  const uuid=/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i
  async function list(table,fields,profile){
    if(!uuid.test(owner)||!session?.access_token||!key||!base?.startsWith('https://'))throw Error('请登录旧档案所属的账号')
    const url=new URL('/rest/v1/'+table,base)
    const rows=[]
    url.searchParams.set('select',fields)
    url.searchParams.set('user_id','eq.'+owner)
    url.searchParams.set('order','id.asc')
    url.searchParams.set('limit','100')
    if(profile)url.searchParams.set('profile_id','eq.'+profile)
    let cursor=''
    for(let i=0;i<101;i++){
      if(cursor)url.searchParams.set('id','gt.'+cursor)
      const res=await send(url.href,{headers:{apikey:key,Authorization:'Bearer '+session.access_token},
        redirect:'error',credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(12000)})
      if(!res.ok)throw Error('旧版读取失败，原档案保持不变')
      const page=await res.json()
      if(!Array.isArray(page)||page.some(x=>!uuid.test(x.id)||x.user_id!==owner||profile&&x.profile_id!==profile))
        throw Error('无法确认资料归属，已停止导入')
      rows.push(...page)
      if(page.length<100)return rows
      if(cursor===page.at(-1).id)break
      cursor=page.at(-1).id
    }
    throw Error('资料过多，未写入不完整的档案')
  }
  return {
    profiles:()=>list('profiles','id,user_id,display_name,description,relationship,persona_type'),
    async importProfile(id){
      if(!uuid.test(id))throw Error('档案编号无效')
      const profile=(await this.profiles()).find(p=>p.id===id)
      if(!profile)throw Error('没有找到当前账号的旧档案')
      return fromLegacy(profile,await list('memory_fragments','id,user_id,profile_id,content_text,source_kind,created_at,memory_date',id))
    }
  }
}
