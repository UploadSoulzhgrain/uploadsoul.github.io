import {newId} from './personas.js'
const reserved=/^(?:ai|assistant|system|user|bot|助手|机器人|模型|系统|数字人|分身|用户)$/iu
const unsafe=/(?:^|[\s，。！？])(?:ai|assistant|system|助手|机器人|模型|数字人|分身|用户)\s*[:：]|验证码|密码|口令|身份证|银行卡|别记|不要记|不要保存|https?:\/\/|[\d -]{11,}/iu
const normalized=text=>text.normalize('NFKC').toLowerCase().replace(/[\s\p{P}]/gu,'')
export const sameMemory=(left,right)=>left.kind===right.kind&&
  normalized(left.text)===normalized(right.text)&&normalized(left.cue||'')===normalized(right.cue||'')

// Paste only a selected conversation. Never infer which speaker the persona represents.
export function chatRows(text){
  const rows=[]
  for(const [index,line] of text.split(/\r?\n/).entries()){
    const parts=line.match(/^\s*(?:(?:\[?\d{4}[-/]\d\d?[-/]\d\d?[\s,]+)?\[?\d{1,2}:\d{2}(?::\d\d)?\]?\s*(?:-\s*)?)?([^:：\r\n]{1,28})[:：]\s*(.+)$/u)
    if(!parts)continue
    const name=parts[1].trim(),body=parts[2].trim()
    if(!name||reserved.test(name)||/^(?:\d+|https?)$/i.test(name)||!body||unsafe.test(body))continue
    rows.push({name,body,line:index+1})
  }
  return rows
}

export function collectChat(rows,who,mode,known,now=Date.now()){
  const added=[]
  for (let i=0;i<rows.length;i++){
    const row=rows[i],prev=rows[i-1]
    if(row.name!==who || reserved.test(who) || unsafe.test(row.body))continue
    const style=mode==='style'
    if(row.body.length>(style?100:3000)||!normalized(row.body))continue
    const note={kind:style?'style':'story',id:newId(),text:row.body,origin:'聊天原文 · '+who+' · 第 '+row.line+' 行',
      confirmed:false,createdAt:now,revision:1}
    if(style){
      if(!prev||prev.name===who||prev.line!==row.line-1||prev.body.length>400||unsafe.test(prev.body))continue
      note.cue=prev.body
    }
    if(!known.some(m=>sameMemory(m,note))&&!added.some(m=>sameMemory(m,note)))added.push(note)
    if(added.length>=80)break
  }
  return added.reverse()
}

export function review(list,id,accept,now=Date.now()){
  return list.map(m=>m.id!==id?m:{...m,confirmed:accept,
    reviewedAt:now,revision:(m.revision||1)+1})
}
