import {confirmed} from '../reunion/mind.js'

export function dateOf(row){
  if(typeof row.eventDate==='string'&&/^[12]\d{3}(?:-\d{2}(?:-\d{2})?)?$/.test(row.eventDate))return row.eventDate
  const years=[...new Set(row.text.match(/[12]\d{3}(?=年)/gu))]
  return years.length===1?years[0]:''
}

export function timeline(list){
  return confirmed(list).filter(m=>m.kind==='story'||m.kind==='recent')
    .map(row=>({id:row.id,text:row.text,when:dateOf(row),exact:Boolean(row.eventDate),kind:row.kind,origin:row.origin}))
    .sort((a,b)=>(a.when||'9999').localeCompare(b.when||'9999'))
}

export function datedReply(text,list){
  const year=text.match(/(?:^|[^\d])([12]\d{3})年/u)?.[1]
  const aboutYear=/哪一年|哪年|什么时候|几几年/u.test(text)
  const events=timeline(list)
  const quoted=e=>{const name=list.find(m=>m.id===e.id)?.narrator;return !name||name==='我'?'你':name}
  if(year){
    const valid=events.filter(e=>e.when.slice(0,4)===year)
    if(!valid.length)return {sources:[],text:'那一年的事，我说不准。',emotion:'thoughtful',method:'没有对应年份',locked:true}
    if(/发生|有什么|记得|说说|聊聊|什么事|经历/.test(text.replace(/.*?\d{4}年/,'')||text)&&
      text.replace(/(?:还记得|记得|[12]\d{3}年|发生|有什么|过什么|了|吗|的|事|么|什|说说|聊聊|你|我|那|当|[?？。，, ])/gu,'').length===0){
      return {sources:[valid[0].id],text:quoted(valid[0])+'提过“'+valid[0].text.slice(0,90)+'”。',emotion:'warm',locked:true,method:'按事发年份'}
    }
  }
  if(!aboutYear)return null
  const parts=text.replace(/哪一年|哪年|什么时候|几几年|我们|咱们|记得|你|我|在|是|那|才|的|了|吗|还|啊|呀|呢|当时|[?？。，, ]/gu,' ').match(/[\p{L}]{2,}/gu)||[]
  const matches=events.filter(e=>e.when&&parts.length&&parts.every(w=>e.text.includes(w)))
  if(!matches.length)return null
  if(year&&matches.some(e=>!e.when.startsWith(year)))return {text:'我没法确认是你说的这一年。',sources:[],method:'年份有分歧',emotion:'thoughtful',locked:true}
  const years=new Set(matches.map(e=>e.when.slice(0,4)))
  if(years.size>1)return {text:'你说过不止一个年份，我不确定是哪一次。',sources:[matches[0].id,matches.find(e=>e.when.slice(0,4)!==matches[0].when.slice(0,4)).id],method:'年份有分歧',emotion:'thoughtful',locked:true}
  return {text:quoted(matches[0])+'提过，是 '+matches[0].when.slice(0,4)+' 年。',sources:[matches[0].id],method:'按事发年份',emotion:'warm',locked:true}
}
