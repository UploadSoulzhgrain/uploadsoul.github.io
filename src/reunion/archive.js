// File format USOUL-1. All bytes after the fixed header and random parameters are authenticated.
const codec=new TextEncoder()
const header=codec.encode('USOUL-1\n')
const saltBytes=16,ivBytes=12

async function fileKey(password,salt){
  if(!crypto.subtle)throw Error('请通过 HTTPS 或本机地址使用加密备份')
  const key=await crypto.subtle.importKey('raw',codec.encode(password),'PBKDF2',false,['deriveKey'])
  return crypto.subtle.deriveKey({name:'PBKDF2',salt,hash:'SHA-256',iterations:600000},key,
    {name:'AES-GCM',length:256},false,['encrypt','decrypt'])
}
export async function lockArchive(person,password){
  if(password.length<10)throw Error('请设置至少 10 个字符的备份密码')
  const salt=crypto.getRandomValues(new Uint8Array(saltBytes))
  const iv=crypto.getRandomValues(new Uint8Array(ivBytes))
  const key=await fileKey(password,salt)
  const data=codec.encode(JSON.stringify({...person,format:'UploadSoul persona v2'}))
  const result=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:header},key,data)
  return new Blob([header,salt,iv,result],{type:'application/octet-stream'})
}
export async function unlockArchive(file,password){
  const bytes=new Uint8Array(await file.arrayBuffer())
  if(!header.every((v,i)=>bytes[i]===v))throw Error('无法识别备份格式')
  const boundary=header.length+saltBytes,start=boundary+ivBytes
  const key=await fileKey(password,bytes.subarray(header.length,boundary))
  try{
    const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.subarray(boundary,start),additionalData:header},
      key,bytes.subarray(start))
    return JSON.parse(new TextDecoder().decode(plain))
  }catch{throw Error('密码不匹配或文件已损坏，现有档案未更改')}
}
