import React,{useState,useRef,useEffect} from 'react'
import {Link,useLocation,useNavigate} from 'react-router-dom'
import {ArrowLeft,ArrowRight,MessagesSquare,AudioLines,BookOpen,Check,ChevronRight,Image as Photo,Plus,Trash2,UserRound,Video,Upload,Cloud,Heart,HardDrive,Download} from 'lucide-react'
import {useAuth} from '../contexts/AuthContext'
import {useLocalizedNavigate} from '../hooks/useLocalizedNavigate'
import Logo from '../components/common/Logo'
import CloudDialog from './CloudDialog'
import ArchiveDialog from './ArchiveDialog'
import Reunion,{Settings,MemoryPanel} from './Reunion'
import {entryKey,newId,personaTypes,createPersona,describe,normalizePersona} from './personas'
import {listPeople,load,putPerson,download,readRecord} from './storage'
import {legacy} from './legacy.js'
import {readBackup} from './attachments'
import './studio.css'
import {Learning,LearningDemo} from './Learning.jsx'
import {useDevice} from './useDevice.js'

const panes=[['memory','记忆',BookOpen],['looks','形象',Photo],['voice','声音与个性',AudioLines],['learn','试聊',MessagesSquare]]
const archive=data=>download({...data,format:'UploadSoul persona v2'})

function Identity({initial,submit,disabled}){
  const [kind,setKind]=useState(initial==='immortality'?initial:'rebirth')
  const [name,setName]=useState(''),[nickname,setNickname]=useState(''),[relation,setRelation]=useState('')
  return <form className="studio-identity" onSubmit={e=>{
    e.preventDefault()
    if(!name.trim()||disabled)return
    submit(createPersona(kind,{name:name.trim(),nickname:nickname.trim(),relationship:kind==='immortality'?'本人':relation.trim()}))
  }}>
    <h1>为谁创建数字分身？</h1>
    <div className="studio-types">{['immortality','rebirth'].map(k=>
      <button type="button" key={k} aria-pressed={k===kind} onClick={()=>setKind(k)}>
        {k==='immortality'?<UserRound/>:<Heart/>}<strong>{personaTypes[k].label}</strong>
        {k===kind&&<Check/>}
      </button>)}</div>
    <p>{personaTypes[kind].goal}</p>
    <label>分身的名字<input required maxLength={16} value={name} onChange={e=>setName(e.target.value)} placeholder={kind==='immortality'?'你的名字或昵称':'名字或你熟悉的称呼'}/></label>
    {kind==='rebirth'&&<label>与你的关系<input maxLength={24} value={relation} onChange={e=>setRelation(e.target.value)} placeholder="家人、朋友、伴侣…"/></label>}
    <label>分身怎么称呼你<input maxLength={16} value={nickname} onChange={e=>setNickname(e.target.value)} placeholder="可选，填一个熟悉的称呼"/></label>
    <button className="us-primary" disabled={!name.trim()||disabled}>建立档案，添加资料 <ArrowRight size={17}/></button>
  </form>
}

function Directory({people,open,add,remove,backup}){
  const [confirm,setConfirm]=useState(null)
  return <>
    <div className="studio-row"><h1>我的数字分身</h1><button className="us-outline" onClick={add}><Plus size={16}/>新建</button></div>
    <p>每个分身有自己的记忆、形象和声音资料。</p>
    {people.map(p=><article className="studio-person" key={p.id}>
      <button className="studio-open" onClick={()=>open(p.id)}>
        <span>{Array.from(p.name)[0]||'人'}</span><div><strong>{p.name||'未命名'}</strong>
          <small>{personaTypes[p.type].tag} · {p.confirmed} 条记忆{p.pending?' · '+p.pending+' 条待确认':''}</small>
          {p.sync&&<small>{p.sync.dirty?'有本机修改待同步':'上次同步至第 '+p.sync.revision+' 版'}</small>}</div>
        <span>{p.ready?'见面':'继续创建'}</span><ChevronRight size={16}/>
      </button>
      <div className="studio-ops">
        <button onClick={()=>open(p.id,true)}>整理资料</button>
        <button onClick={()=>backup(p.id)}><Download size={14}/>备份</button>
        {confirm===p.id?<><button className="us-red" onClick={()=>remove(p.id)}>仅删除本机档案</button>
          <button onClick={()=>setConfirm(null)}>取消</button></>:
          <button aria-label={'删除'+p.name} onClick={()=>setConfirm(p.id)}><Trash2 size={14}/></button>}
      </div>
    </article>)}
  </>
}

function StudioSession({owner,session,query,home,onHome}){
  const params=new URLSearchParams(query)
  const [people,setPeople]=useState([]),[id,setId]=useState(null),[data,setData]=useState(null)
  const [view,setView]=useState('loading'),[tab,setTab]=useState('memory')
  const [oldList,setOldList]=useState(null)
  const [old,setOld]=useState(false),[busy,setBusy]=useState(false)
  const [health,setHealth]=useState({}),[error,setError]=useState(''),[message,setMessage]=useState('')
  const [pending,setPending]=useState('')
  const [saving,setSaving]=useState(false)
  const [backup,setBackup]=useState(null),[cloud,setCloud]=useState(false)
  const {signOut}=useAuth()
  const device=useDevice(id)
  const last=useRef(null),version=useRef(0),hide=useRef(null),editor=useRef(null),commit=useRef(Promise.resolve())
  const kind=params.get('new')||params.get('persona_type')
  const remote=params.get('profile_id')
  const {l}=useLocalizedNavigate()
  const login=import.meta.env.BASE_URL==='/studio/'?'/studio/login':l('/login')
  function toast(text){
    setMessage(text);clearTimeout(hide.current)
    hide.current=setTimeout(()=>setMessage(''),4000)
  }
  useEffect(()=>{
    if(import.meta.env.VITE_STUDIO_STANDALONE==='1')return
    let active=true
    const check=()=>fetch('/__reunion/health',{cache:'no-store',signal:AbortSignal.timeout(4000)})
      .then(r=>r.json()).then(h=>{if(active)setHealth(h)}).catch(()=>{if(active)setHealth({})})
    check()
    const interval=setInterval(check,30000)
    return ()=>{active=false;clearInterval(interval);clearTimeout(hide.current)}
  },[])
  useEffect(()=>{
    let live=true
    async function start(){
      const list=await listPeople(owner)
      if(!live)return
      setPeople(list)
      if(!owner)setOld(Boolean(await load('account')))
      if(remote){
        if(!owner||!session?.access_token){if(live)setView('login');return}
        const key='old-'+remote
        const local=await readRecord(owner,key)
        const source=local?.data||await legacy(session).importProfile(remote)
        if(!live)return
        const clock=local?local.clock:await putPerson(owner,key,source,{createOnly:true})
        if(!live)return
        commit.current=Promise.resolve(clock)
        setId(key);last.current=source;setData(source);setView('collect')
      }else if(live)setView(!list.length||params.has('new')?'create':'list')
    }
    start().catch(err=>{if(live){setError(remote?err.message:'无法读取此浏览器的档案，请检查本地存储权限。');setView('failed')}})
    return ()=>{live=false}
  },[owner,remote])
  useEffect(()=>{
    if(!data||!id||last.current===data)return
    last.current=data
    const seq=++version.current
    setSaving(true)
    // Serialize this editor's writes and refuse to overwrite another tab's revision.
    commit.current=commit.current.then(expected=>putPerson(owner,id,data,{expected}))
    commit.current.then(()=>{
      if(seq===version.current){setError('');setSaving(false)}
    }).catch(()=>{if(seq===version.current){setSaving(false);setError('保存失败，其他页面可能已修改档案。请先备份本页，再刷新或检查空间。')}})
  },[owner,id,data])
  useEffect(()=>{window.scrollTo(0,0);editor.current?.scrollTo(0,0)},[view,tab])
  function update(patch){setData(prev=>({...prev,...patch}))}
  async function create(value){
    if(busy)return
    setBusy(true)
    const key=newId()
    try{
      const clock=await putPerson(owner,key,value,{createOnly:true})
      commit.current=Promise.resolve(clock)
      setId(key);last.current=value;setData(value);setTab('memory');setView('collect');setError('')
    }catch{toast('无法保存档案，请检查浏览器存储空间')}
    finally{setBusy(false)}
  }
  async function open(key,edit){
    const record=await readRecord(owner,key)
    if(!record){toast('此档案已移除');return directory()}
    const item=record.data
    commit.current=Promise.resolve(record.clock)
    last.current=item;setId(key);setData(item);setTab('memory');setView(edit||!item.ready?'collect':'room')
  }
  async function directory(){
    if(error&&data){toast('请先备份未保存的内容');return}
    try{await commit.current}catch{return}
    version.current++
    const list=await listPeople(owner)
    setPeople(list);setData(null);setId(null);setPending('');setSaving(false);setMessage('')
    setView(list.length?'list':'create')
  }
  async function remove(key){
    try{await putPerson(owner,key,null,{expected:people.find(p=>p.id===key)?.clock});await directory()}catch{toast('未能移除，请刷新后重试')}
  }
  function leave(to,force=false){
    if(!force&&editor.current?.querySelector('[data-unsaved="true"]')){setPending(to);setTab('memory');return}
    setPending('')
    if(to==='list')return directory()
    if(to==='home')return onHome()
    update({ready:true});setView('room')
  }
  const info=data?describe(data):null
  const selected=data?.photos.find(p=>p.id===data.age)
  const warning=error&&<div role="alert" className="studio-error">{error}{data&&<button onClick={()=>archive(data)}>导出备份</button>}</div>
  if(view==='room'&&data)return <>{warning}<Reunion key={id} slot={people.find(p=>p.id===id)?.sync?.slot} account={session} device={device} data={data} setData={setData} health={health} home={home} back={directory}/></>
  const collecting=view==='collect'
  return <div className="us-app studio">
    <div className="studio-top">
      <button onClick={()=>leave('home')} aria-label="返回首页"><Logo size="sm"/></button>
      {(collecting||(view==='create'&&people.length>0))?
        <button onClick={()=>leave('list')} disabled={saving||busy}><ArrowLeft size={16}/>我的分身</button>:
        <Link reloadDocument={import.meta.env.BASE_URL==='/studio/'} to={home}><ArrowLeft size={16}/>返回首页</Link>}
    </div>
    <div className="studio-grid">
      <aside style={{backgroundImage:"url('"+import.meta.env.BASE_URL+"reunion/"+(data?.scene||'study')+".png')"}}>
        <div className="studio-scene">{selected&&<img alt="" src={selected.showOriginal?selected.original:selected.src}/>}</div>
        <div className="studio-heading">
          {collecting?<><h2>{info.name}</h2><p>{info.confirmed} 条记忆　{info.photos} 张照片　{info.voices} 段原声</p></>:
          <><h2>{view==='list'?'再见一面':'从一段记忆开始'}</h2><p>{view==='list'?'选一个分身，接着上次的话题聊。':'一张老照片，一句熟悉的口头禅，都是开始。'}</p></>}
        </div>
      </aside>
      <div className="us-panel studio-sheet">
        <div className="studio-scroll" ref={editor}>
          {warning}
          {view==='loading'&&<p role="status">正在打开档案…</p>}
          {view==='failed'&&<Link to={l('/studio')}>回到我的分身</Link>}
          {view==='login'&&<><h1>登录后继续</h1><p>这个链接指向账号中保存的档案。</p>
            <Link className="us-primary" to={login} state={{from:{pathname:l('/studio/')+query}}}>登录</Link></>}
          {(view==='create'||view==='list')&&<div className="studio-account">
            {owner?<><button onClick={()=>setCloud(true)}><Cloud size={16}/>加密同步</button>
              <button title={session.user.email||'当前账号'} onClick={async()=>{const {error}=await signOut();if(error)toast('退出失败，请重试')}}>退出账号</button></>:
              <Link to={login} state={{from:{pathname:l('/studio/')}}}><Cloud size={16}/>登录后可加密同步</Link>}
          </div>}
          {(view==='create'||view==='list')&&<Link className="learn-link" to="/studio/?learn=1">
            <MessagesSquare size={18}/>先试聊，看看分身怎么学会新说法 <ChevronRight size={16}/></Link>}
          {(view==='create'||view==='list')&&owner&&<details className="cut-box" style={{marginBottom:20}}>
            <summary>从原网站导入分身</summary>
            <small>只读原账号的身份信息和记忆原文，所有记忆先存为待确认。原照片、音色和视频不移动。</small>
            {oldList===null?<button className="us-outline" disabled={busy} onClick={async()=>{
              setBusy(true)
              try{setOldList(await legacy(session).profiles())}catch(e){toast(e.message)}finally{setBusy(false)}
            }}>{busy?'读取中…':'查看我的旧档案'}</button>:oldList.length===0?<p>这个账号没有可见的旧档案。</p>:oldList.map(item=>
              <Link key={item.id} className="learn-link" to={'/studio/?profile_id='+item.id}>
                {item.display_name||'未命名'} · {people.some(p=>p.id==='old-'+item.id)?'打开本机副本':'导入本机'} <ChevronRight size={14}/>
              </Link>)}
          </details>}
          {view==='list'&&<Directory people={people} add={()=>setView('create')} open={open} remove={remove}
            backup={async key=>setBackup({person:await load(entryKey(owner,key))})}/>}
          {view==='create'&&<Identity initial={kind} submit={create} disabled={busy}/>}
          {(view==='create'||view==='list')&&<div className="studio-import">
            <label className="us-file"><Upload size={15}/>从备份新建<input type="file" disabled={busy} accept=".json,.usoul" onChange={async e=>{
              const f=e.target.files[0];e.target.value=''
              if(!f)return
              if(f.name.toLowerCase().endsWith('.usoul')){setBackup({file:f});return}
              try{await create(normalizePersona(readBackup(JSON.parse(await f.text()))))}catch{toast('请选择有效的 UploadSoul 备份')}
            }}/></label>
            {old&&<button disabled={busy} onClick={async()=>{
              const value=await load('account')
              if(value)await create(normalizePersona(value))
            }}>从早期本机档案复制</button>}
          </div>}
          {collecting&&<>
            <div className="studio-row"><h1>丰富分身</h1><small>{saving?'正在保存…':error?'未保存':'已存到本机'}</small></div>
            <nav className="studio-tabs">{panes.map(([key,title,Icon])=>
              <button key={key} aria-pressed={tab===key} onClick={()=>setTab(key)}><Icon size={16}/>{title}</button>)}</nav>
            <div hidden={tab!=='memory'}>
              <MemoryPanel list={data.memories} personType={data.type} change={memories=>update({memories})} toast={toast} health={health}/>
            </div>
            {tab==='learn'&&<Learning data={data} update={update} device={device}/>}
            {['voice','looks'].includes(tab)&&<Settings key={tab} section={tab} data={data} update={update} toast={toast} health={health}/>}
          </>}
          {message&&<p className="studio-note" role="status">{message}</p>}
        </div>
        {cloud&&owner&&<CloudDialog owner={owner} session={session} close={()=>setCloud(false)} refresh={directory}/>}
        {backup&&<ArchiveDialog {...backup} close={()=>setBackup(null)} restore={create}/>}
        {collecting?<div className="studio-finish">
          {pending&&<div className="studio-confirm">这条记忆还没保存。请先点“记下来”，或
            <button onClick={()=>leave(pending,true)}>放弃草稿并继续</button><button onClick={()=>setPending('')}>取消</button></div>}
          <div className="studio-row"><span>{data.age==='none'?'可先用文字或语音交流':'形象可随时更换'}</span>
            <button className="us-primary" disabled={saving||!!error} onClick={()=>leave('room')}><Video size={17}/>{data.ready?'进入见面':'生成分身并见面'}</button></div>
        </div>:<div className="studio-privacy"><HardDrive size={16}/><span>{owner?'当前账号 · 本机未加密。修改后请手动同步。':'访客 · 资料仅在本机，未加密。登录前请先备份。'}</span></div>}
      </div>
    </div>
  </div>
}

export default function Studio(){
  const {user,session}=useAuth()
  const location=useLocation(),navigate=useNavigate()
  const {l}=useLocalizedNavigate()
  const home=l('/')
  if(new URLSearchParams(location.search).get('learn')==='1')return <LearningDemo/>
  return <StudioSession key={(user?.id||'local')+location.search} owner={user?.id} session={session}
    query={location.search} home={home} onHome={()=>import.meta.env.BASE_URL==='/studio/'?window.location.assign(home):navigate(home)}/>
}
