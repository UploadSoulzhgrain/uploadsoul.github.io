import React,{useEffect,useRef,useState} from 'react'
import {Cloud,LockKeyhole,Trash2,X} from 'lucide-react'
import {checkSync} from './checkSync.js'
import {vault,synchronize,fingerprints} from './cloud'
import {readRecord,putPerson,listPeople} from './storage'

export default function CloudDialog({owner,session,close,refresh}){
  const api=vault(owner,session)
  const dialog=useRef()
  const [rows,setRows]=useState([]),[busy,setBusy]=useState(true)
  const [error,setError]=useState(''),[notice,setNotice]=useState('')
  const [action,setAction]=useState(null),[pass,setPass]=useState(''),[confirm,setConfirm]=useState('')
  function select(value){
    setAction(value);setPass('');setConfirm('');setError('');setNotice('')
  }
  async function load(){
    setBusy(true)
    setError('')
    try{
      const [people,cloud]=await Promise.all([listPeople(owner),api.list()])
      const local=people.map(person=>({person,head:cloud.find(h=>h.slot===person.sync?.slot)}))
      const extra=cloud.filter(h=>!local.some(a=>a.head===h)).map(head=>({head}))
      setRows([...local,...extra])
    }catch(e){setError(e.message);setRows([])}
    finally{setBusy(false)}
  }
  useEffect(()=>{dialog.current.showModal();load()},[])
  async function verify(){
    if(busy)return
    setBusy(true);setNotice('');setError('')
    try{setNotice(await checkSync(()=>vault(owner,session),setNotice))}
    catch(e){setNotice('');setError(e.message)}
    finally{setBusy(false)}
  }
  async function perform(e){
    e.preventDefault()
    if(busy)return
    const {person,head,mode,conflict}=action
    setBusy(true)
    setError('')
    try{
      const id=person?.id||'vault-'+head.slot
      const local=await readRecord(owner,id)
      if((!!person!==!!local)||person?.clock!==local?.clock)throw Error('本机已有变化，返回列表刷新后重试。')
      const options=local?{expected:local.clock}:{createOnly:true}
      let message
      if(mode==='remove'||mode==='detach'){
        if(mode==='remove'){
          await api.get(head,pass)
          await api.remove(head)
        }
        if(local)await putPerson(owner,id,local.data,{...options,sync:null})
        message=mode==='remove'?'云端副本已删除，本机资料不受影响。':'已解除关联，可重新上传。'
      }else if(conflict){
        const sync={...head,base:await fingerprints(conflict)}
        const fork={...local.data,profile:{...local.data.profile,name:local.data.profile.name+'（本机）'}}
        await putPerson(owner,id,conflict,{...options,sync,fork})
        message='已保留两个版本。本机修改单独保存在带“本机”的档案中。'
      }else{
        if(!head&&pass!==confirm)throw Error('两次输入的密码不一致。')
        const result=await synchronize(api,local,head,pass)
        if(result.conflict){select({...action,conflict:result.remote});return}
        await putPerson(owner,id,result.data,{...options,sync:result.sync})
        message=result.data.profile.name+' · 已同步至第 '+result.sync.revision+' 版'
      }
      select(null)
      setNotice(message)
      await refresh()
      await load()
    }catch(err){setError(err.message||'同步未完成，请刷新后重试。')}
    finally{setBusy(false)}
  }
  const {head,person,mode,conflict}=action||{}
  const remove=mode==='remove',detach=mode==='detach'
  const submit=remove?'确认删除云端副本':detach?'解除关联':conflict?'分别保留两份':!head?'加密上传':!person?'解密到本机':'合并并同步'
  return <dialog ref={dialog} className="studio-archive studio-cloud" onCancel={e=>{e.preventDefault();if(!busy)close()}}>
    <div className="studio-row"><h2><Cloud size={20}/>加密同步</h2>
      <button type="button" disabled={busy} onClick={close} aria-label="关闭"><X size={20}/></button></div>
    {!action?<><p>选择要同步的分身。记忆、照片和声音一起加密。只有手动同步时才会上传，换设备后需用同一个密码解密。</p>
      {notice&&<p role="status" className="us-cloud-ok">{notice}</p>}
      {!busy&&!error&&!rows.length&&<p>云端暂无档案。先在本机建立一个分身。</p>}
      {rows.map(({person:p,head:h})=><div key={p?.id||h.slot} className="studio-cloud-row">
        <strong>{p?.name||'加密档案 · '+h.slot.slice(0,8)}</strong>
        <small>{h?'第 '+h.revision+' 版 · '+new Date(h.modified).toLocaleString('zh-CN')+' · '+Math.ceil(h.bytes/1024)+' KB':p.sync?'云端已无副本':'仅在本机'}</small>
        <div className="studio-row"><button disabled={busy} onClick={()=>select({person:p,head:h,mode:!h&&p?.sync?'detach':'sync'})}>
          <LockKeyhole size={14}/>{h?(p?'同步更改':'取回档案'):p.sync?'解除关联':'首次上传'}</button>
          {h&&<button disabled={busy} onClick={()=>select({person:p,head:h,mode:'remove'})}><Trash2 size={14}/>删除云端</button>}</div>
      </div>)}
      <button disabled={busy} type="button" onClick={load}>{busy?'读取中…':'刷新列表'}</button>
      <details className="cut-box">
        <summary>检查同步是否正常</summary>
        <small>用当前账号模拟两端，上传、取回并合并临时虚构档案，完成后自动清理。不会打开个人资料。请保持此页打开。</small>
        <button type="button" className="us-outline" disabled={busy} onClick={verify}>运行同步自检</button>
      </details>
    </>:<form onSubmit={perform}>
      <p><strong>{person?.name||'加密档案 · '+head.slot.slice(0,8)}</strong></p>
      <p>{remove?'云端副本将被删除，本机资料保留。请输入档案密码确认。':
        detach?'本机资料会保留，下次上传将建立独立的云端副本。':
        conflict?'两台设备改动了同一份资料。可以把本机修改另存为独立档案，原档案继续与云端版本关联。':
        head?(person?'会合并两端的新资料和删除操作。若同一条资料有不同改动，可分别保留。':'在当前账号下恢复档案。本机资料未加密，请使用可信设备。'):
        '为此档案设置独立密码。请妥善保管，遗忘后无法解密。加密后的单份档案上限为 40 MB。'}</p>
      {!conflict&&!detach&&<><label>档案密码<input type="password" required minLength={10} autoComplete={head?'current-password':'new-password'} placeholder="至少 10 个字符" value={pass} onChange={e=>setPass(e.target.value)}/></label>
        {!head&&<label>再输入一次<input type="password" autoComplete="new-password" value={confirm} required onChange={e=>setConfirm(e.target.value)}/></label>}</>}
      <div className="studio-row"><button type="button" disabled={busy} onClick={()=>select(null)}>返回列表</button>
        <button type="submit" className="us-primary" disabled={busy}>{busy?'处理中…':submit}</button></div>
    </form>}
    {error&&<p role="alert">{error}</p>}
  </dialog>
}
