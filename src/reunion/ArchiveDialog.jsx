import React,{useState,useRef,useEffect} from 'react'
import {LockKeyhole,X} from 'lucide-react'
import {lockArchive,unlockArchive} from './archive'
import {readBackup} from './attachments'
import {normalizePersona} from './personas'
import {downloadFile,download} from './storage'

export default function ArchiveDialog({person,file,close,restore}){
  const [pass,setPass]=useState(''),[confirm,setConfirm]=useState('')
  const [working,setWorking]=useState(false),[error,setError]=useState('')
  const dialog=useRef()
  useEffect(()=>{dialog.current.showModal()},[])
  async function submit(e){
    e.preventDefault()
    setError('')
    if(working)return
    setWorking(true)
    try{
      if(file){
        await restore(normalizePersona(readBackup(await unlockArchive(file,pass))))
      }else{
        if(pass!==confirm)throw Error('两次输入的密码不一致')
        downloadFile(await lockArchive(person,pass),'usoul')
      }
      close()
    }catch(err){setError(err.message)}finally{setWorking(false)}
  }
  return <dialog className="studio-archive" ref={dialog} onCancel={e=>{e.preventDefault();if(!working)close()}}>
    <form onSubmit={submit}>
      <div className="studio-row"><h2><LockKeyhole size={20}/>{file?'从加密备份新建':'备份这个分身'}</h2>
        <button disabled={working} type="button" aria-label="关闭" onClick={close}><X size={20}/></button></div>
      <p>{file?'导入后将创建独立副本，已有档案会保留。':'照片、录音和记忆一并导出。请妥善保管密码，遗忘后无法恢复。'}</p>
      <label>备份密码<input value={pass} required minLength={10} type="password" autoComplete={file?'current-password':'new-password'} placeholder="至少 10 个字符" onChange={e=>setPass(e.target.value)}/></label>
      {!file&&<label>再输入一次<input value={confirm} type="password" required autoComplete="new-password" onChange={e=>setConfirm(e.target.value)}/></label>}
      {error&&<p role="alert">{error}</p>}
      <div className="studio-row">
        {!file&&<button type="button" disabled={working} onClick={()=>{download({...person,format:'UploadSoul persona v2'});close()}}>导出未加密 JSON</button>}
        <button className="us-primary" disabled={working}>{working?'正在处理…':file?'解密并新建':'下载加密备份'}</button>
      </div>
    </form>
  </dialog>
}
