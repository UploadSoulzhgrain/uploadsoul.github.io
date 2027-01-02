// Entirely fictional. No dependency on the founder's photos or recordings.
const examples=[
  ['我今天工作好累。','先歇口气。饭吃了没？','今天够辛苦的。说说看，什么事最累？'],
  ['我刚到家。','到了就好，早点歇着。','可算到啦！路上有没有碰到什么好玩的事？'],
  ['今天试卷发下来了，考得不好。','错一道就会一道，下回别急。','拿来，咱俩看看哪道题把你难住了？'],
  ['','小时候，外婆在老街开了一间小小的裁缝铺。','外婆以前在码头卖鱼丸，摊子就在渡口旁。'],
  ['','上学那年，我骑着红色自行车去海边看日出。','上学那年，我和同学去山顶看日出。'],
  ['','每到中秋，我都和舅舅坐在院子里分月饼。','每年中秋，姑姑都带我去河边看灯。']
]
export const prompts=['今天工作把我累坏了','干了一天活，累坏了','我今天一点都不累','外婆以前做什么生意？','一起过中秋的是谁？','我平安到家啦','我还没到家','这回考试又没考好']
export function sample(index=0){
  return {type:'rebirth',profile:{name:index?'林叔':'阿兰',nickname:'',style:'自然简短',description:'',speaker:124,rate:1,motion:.5},
    photos:[],age:'none',voices:[],scene:index?'coast':'study',
    memories:examples.map(([cue,first,second],i)=>({
      id:'demo-'+index+'-'+i,cue:cue||undefined,text:index?second:first,origin:cue?'虚构对话':'虚构口述',kind:cue?'style':'story',
      revision:1,confirmed:true,createdAt:10-i
    }))}
}
