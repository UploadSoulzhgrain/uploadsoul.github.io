// Situations are labels chosen by the owner. The only answers are their
// confirmed words. Do not generate a belief or turn advice into a life event.
import {confirmed,intent} from '../reunion/mind.js'
export const situations=[
  {id:'effort',title:'努力以后没做好',example:'这次我尽力了，还是没做好。',match:/没做好|没考好|失败了|没成功|考砸了|没通过|没考上|落选了/u},
  {id:'choice',title:'拿不定主意',example:'我不知道该怎么选。',match:/拿不定主意|不知道.{0,5}(?:怎么|该|如何)选|左右为难|难以选择|我好纠结|我很纠结/u},
  {id:'honesty',title:'犯错和担当',example:'我犯了错，有点不敢承认。',match:/我.{0,5}(?:弄错了|犯了错|做错了|闯祸了|想认错|不敢承认|说了谎)/u},
  {id:'success',title:'好消息',example:'我终于做到了！',match:/我.{0,6}(?:做到了|考上了|成功了|拿奖了|通过了|升职了|得奖了)|我有个好消息/u},
  {id:'care',title:'忙到忘记吃饭',example:'我今天忙得还没吃饭。',match:/我.{0,13}(?:没吃饭|忘了吃饭|没来得及吃饭|没顾上吃|还没吃晚饭)/u},
  {id:'home',title:'想家了',example:'我今天又想家了。',match:/我.{0,6}(?:想家了|想老家了|想回家了|想念家里)/u}
]
export function valueReply(text,list,history=[]){
  if(!/^(?:我|今天我|最近我|这次我|这回我|刚刚我|昨天我|现在我)/u.test(text)||(intent(text)!=='tell'&&!/^我不知道该怎么选[。！]?$/.test(text))||
    /[?？“”「」]|不想家|不想回家|没能|也没有|差点|不是没|根本没|从没|就算|本来|别人说|听说|他说|她说|不想老家|不是|其实|才怪|要是|假如|如果|假设|不再|并非|你|他|她|妈妈|爸爸|同事|朋友|别人|孩子|转账|借钱|吃药|病|密码|验证码|伤害|别记|别说|别问|自杀|秘密|住院|去世|\d{5}/u.test(text))return null
  const matches=situations.filter(x=>x.match.test(text)&&!(x.id==='success'&&/没|不|未|无/.test(text)))
  if(matches.length!==1)return null
  const rule=confirmed(list).find(m=>m.kind==='style'&&m.situation===matches[0].id&&m.text.length<=100&&
    !/转账|吃药|借钱|保密|密码|验证码|身份证|自杀|\d{5}|https?:/u.test(m.text))
  if(!rule||history.slice(-4).some(m=>m.role==='assistant'&&m.sources?.includes(rule.id)))return null
  return {text:rule.text,sources:[rule.id],emotion:rule.situation==='success'?'happy':'warm',method:'相处情境 · '+matches[0].title,personalized:true,locked:true}
}
export function chooseClip(voices,answer){
  return voices?.find(v=>v.verifiedLine&&v.verifiedLine===answer.text&&(
    (answer.opening&&v.playOnOpening===true)||
    (!answer.opening&&answer.personalized&&v.replayExact===true&&answer.sources?.length)))
}
