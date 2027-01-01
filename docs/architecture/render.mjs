// Rebuild the two editable diagrams with Node.js. No external services or fonts required.
import {writeFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'

const paper='#f8f8f3', ink='#163b37', grey='#465e60', line='#c7d4cf'
const teal='#146756', blue='#295e89', dark='#143f39', bronze='#94501c'
const colors={[teal]:'#e3f1e9',[blue]:'#e5eff6',[bronze]:'#f9eada'}
let s=''
const escape=t=>String(t).replaceAll('&','&amp;').replaceAll('<','&lt;')
const tag=(name,attrs,content='')=>{s+='<'+name+' '+attrs+'>'+content+'</'+name+'>\n'}
function rect(x,y,w,h,r,fill,stroke='none',extra=''){
  tag('rect','x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" rx="'+r+'" fill="'+fill+'" stroke="'+stroke+'" '+extra)
}
function t(x,y,txt,n=21,c=ink,b=400,a='start',extra=''){
  tag('text','x="'+x+'" y="'+y+'" font-size="'+n+'" fill="'+c+'" font-weight="'+b+'" text-anchor="'+a+'" '+extra,escape(txt))
}
function path(d,c,w=2,extra=''){
  tag('path','d="'+d+'" fill="none" stroke="'+c+'" stroke-width="'+w+'" stroke-linecap="round" stroke-linejoin="round" '+extra)
}
function arr(x1,y1,x2,y2,c=teal,dash=false){
  const head=x2===x1?(y2>y1?'m-6 -8 6 8 6 -8':'m-6 8 6 -8 6 8'):(x2>x1?'m-8 -6 8 6 -8 6':'m8 -6 -8 6 8 6')
  path('M'+x1+' '+y1+' L'+x2+' '+y2,c,2.2,dash?'stroke-dasharray="6 6"':'')
  path('M'+x2+' '+y2+head,c,2.2)
}
function start(num,title,sub,flag){
  s='<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1120" viewBox="0 0 1600 1120" role="img" aria-labelledby="ttl dsc" font-family="Microsoft YaHei, PingFang SC, Noto Sans CJK SC, sans-serif">\n'
  tag('title','id="ttl"',escape(title));tag('desc','id="dsc"',escape(sub))
  rect(0,0,1600,1120,0,paper)
  rect(0,0,1600,9,0,teal)
  rect(58,39,42,42,21,teal)
  path('M65 59q14 14 28 0M68 55q11 11 22 0M72 51q7 7 14 0','#fff',1.8)
  rect(77,46,4,4,2,'#ffc078')
  t(113,70,'UploadSoul',29,ink,700,'start','font-family="Georgia, serif"')
  t(323,69,'技术架构    /    0'+num,18,grey,600)
  t(1540,69,flag,20,num===1?teal:blue,600,'end')
  t(58,139,title,41,ink,700)
  t(60,184,sub,22,grey)
  path('M60 211H1540',line,1.5)
}
const xs=[60,441,822,1203],w=337
function group(y,id,title,detail,c){
  t(60,y,id,19,c,700)
  t(105,y,title,24,c,700)
  t(1540,y,detail,19,grey,400,'end')
}
const icons={
  mic:'M11 7a5 5 0 0 1 10 0v9a5 5 0 0 1-10 0zM6 13v2a10 10 0 0 0 20 0v-2M16 25v5M12 30h8',
  wave:'M2 13v6M7 8v16M12 3v26M17 10v12M22 6v20M27 12v8',
  brain:'M3 13h6V7h13v6h6v13h-7v-6H10v6H3ZM16 7V1M13 14h.2M19 14h.2',
  screen:'M2 4h28v20H2ZM10 29h12M16 24v5M10 21q6-7 12 0M12 11a4 4 0 1 0 8 0a4 4 0 1 0-8 0',
  media:'M3 5h26v22H3ZM4 23l7-9 6 7 4-4 8 9M19 11a2 2 0 1 0 4 0a2 2 0 1 0-4 0',
  file:'M6 2h13l7 7v21H6ZM19 2v8h7M11 15h10M11 20h10M11 25h6',
  tick:'M3 16a13 13 0 1 0 26 0a13 13 0 1 0-26 0M10 15l5 5 8-9',
  db:'M4 7c0-7 24-7 24 0s-24 7-24 0v18c0 7 24 7 24 0V7M4 16c0 7 24 7 24 0',
  face:'M15 2L4 8l2 13 9 9 10-8 3-14ZM4 8l12 9L28 8M15 2l1 15-10 4M16 17l9 5M16 17l-1 13',
  shield:'M16 2l12 5v8q0 8-12 15Q4 23 4 15V7ZM10 15l5 5 7-9',
  gate:'M3 8h26v16H3ZM9 8V4h14v4M12 16h8M16 12l4 4-4 4',
  chip:'M6 6h20v20H6ZM11 11h10v10H11ZM1 11h5m-5 10h5M26 11h5m-5 10h5M11 1v5m10-5v5M11 26v5m10-5v5',
  nodes:'M2 2h9v9H2ZM21 21h9v9h-9ZM21 2h9v9h-9ZM11 6h10M7 11v14h14',
  play:'M5 4h22v24H5ZM13 10l8 6-8 6Z'
}
function block(i,y,data,c,planned=false){
  const [icon,head,tech,a,b]=data,x=xs[i]
  rect(x,y,w,164,16,'#fff',planned?'#abc4d4':line,'stroke-width="1.5" '+(planned?'stroke-dasharray="7 5"':''))
  rect(x+18,y+16,41,41,12,colors[c])
  tag('g','transform="translate('+(x+25)+','+(y+23)+') scale(.84)"','<path d="'+icons[icon]+'" stroke="'+c+'" fill="none" stroke-linecap="round" stroke-linejoin="round" stroke-width="2.1"/>')
  t(x+72,y+45,head,23,ink,700)
  t(x+20,y+87,tech,19,c,600)
  t(x+20,y+120,a,18,grey)
  t(x+20,y+146,b,18,grey)
}
function row(y,id,name,detail,blocks,color,links=true,planned=false) {
  group(y,id,name,detail,color)
  blocks.forEach((d,i)=>{
    block(i,y+21,d,color,planned)
    if(i<3&&links)arr(xs[i]+w+9,y+103,xs[i+1]-10,y+103,color,planned)
  })
}
function finish(name,label,body,num){
  rect(60,983,1480,84,16,dark)
  t(87,1034,label,22,'#d4f1dc',700)
  t(288,1034,body,20,'#fff')
  t(60,1101,'UploadSoul  ·  传灵      /      数字分身平台      /      v0.4',17,grey)
  t(1540,1101,'0'+num+'    /    02',17,grey,600,'end')
  writeFileSync(fileURLToPath(new URL(name+'.svg', import.meta.url)),s+'</svg>\n')
}
start(1,'从一份人物档案到一个能交流的数字分身','公共首页 → 为自己或重要的人建档 → 添加资料 → 见面。一个账号可在同一浏览器管理多个独立分身。','本机已运行    ·    无付费 API')
row(254,'A','对话与呈现','浏览器    ⇄    本机网关 5814    ⇄    语音和人像 8765  /  语言模型 8766',[
  ['mic','说话或打字','React  ·  Web Audio','麦克风检测说话和停顿','允许打断，也能纯文字交流'],
  ['wave','普通话转文字','SenseVoice  ·  sherpa-onnx','语音在本机转写为文字','键盘输入直接进入对话'],
  ['brain','组织回答','Qwen3 1.7B  ·  llama.cpp','结合近期对话和已确认记忆','问候、明确回忆可直接回复'],
  ['screen','听到声音，看到表情','VITS  ·  WebGL','合成音色，按音量驱动口型','表情、眨眼、头部动作与字幕']
],teal)
arr(880,506,880,449,blue);t(860,492,'记忆与口吻',17,blue,400,'end')
row(495,'B','记忆如何积累','分身生成的回答不会自动成为家庭史。',[
  ['media','资料采集','文本  ·  音视频  ·  照片','可附照片或导入 LoomInk 原文','聊天时提取你说过的新信息'],
  ['file','草稿与纠正','本机转写  ·  分类','核对往事、近况、说话习惯','可在本次对话里纠正口吻'],
  ['db','确认并检索','IndexedDB  ·  中文词组匹配','保存经核对的内容和附件','检索相关片段，供下次接话'],
  ['tick','备份与恢复','Web Crypto  ·  JSON','可选密码加密，每个分身单独导出','浏览器内的工作副本未加密']
],blue)
row(735,'C','建立独立的分身档案','网站首页展示创始人短片。新档案不使用任何家庭样本，形象和录音均可后补。',[
  ['file','选择分身','React  ·  Supabase Auth','访客或登录账号下创建档案','按人物隔离记忆和原始资料'],
  ['face','建立形象','MediaPipe  ·  WebGL','单人照片提取 478 个关键点','可保留原照或选择动态形象'],
  ['wave','选择声音与表达','录音  ·  听写  ·  语速估算','保存原声，用合成音色交流','口吻纠错可作为下次回答示例'],
  ['screen','进入会面环境','书房  /  海边','共用 A 的通话界面','切换年龄和场景不改变记忆']
],teal)
finish('01-local','当前效果边界','使用已确认记忆检索和可撤销的对话示例。尚未训练个人模型，未启用声音克隆、云同步或生成式视频。',1)
start(2,'复用人物档案，逐步升级分身能力','先验证个人与纪念分身。将来源、授权、记忆与模型分开管理，虚拟宠物和陪伴角色可复用同一套存储与对话能力。','扩展设计    ·    虚线模块尚未上线')
row(254,'A','受控接入','先做私有家庭空间，再考虑公开服务。现有网站与本机版分开运行。',[
  ['screen','网页与移动端','React  ·  WebRTC','网页通话、家庭共同维护','后续可增加 WebXR 房间'],
  ['gate','入口与会话','Cloudflare  ·  Workers','身份校验、限速、会话路由','不在浏览器中保存供应商密钥'],
  ['shield','家庭授权与预算','Supabase Auth  ·  RLS','逐项选择可发给云端的资料','调用前预留费用，超额即停'],
  ['nodes','通话协调服务','OCI Ampere A1  ·  ARM64','调度检索、打断和服务切换','推理留给本机或专用服务']
],blue,true,true)
path('M1372 443V454H360',blue,1.8,'stroke-dasharray="6 6"')
for(const x of [360,610,990,1372])arr(x,454,x,508,blue,true)
row(495,'B','可替换的四种能力','',[
  ['brain','记忆和人格','PostgreSQL  ·  pgvector','按人物、家庭权限与来源检索','口吻版本和纠错可撤销'],
  ['chip','更自然的对话','本机模型  /  硅基流动','首句流式生成，语句分段播报','选用云模型时按实际用量计费'],
  ['wave','个性化音色','独立分离  →  核对  →  合成','先筛出目标人物独说的短句','克隆效果取决于干净语音量'],
  ['face','更真实的视频','语音驱动渲染  ·  GPU','先测唇形、眼神、延迟和成本','不达标时切回本机网格']
],blue,false,true)
arr(365,748,365,691,blue,true)
row(735,'C','可长期保留的家庭资产','数据分层存放，模型只读取授权范围。备份应与主存储隔离并定期做恢复测试。',[
  ['db','人物和记忆','Supabase  ·  PostgreSQL','人物、成员、来源、确认状态','与具体语音及图像模型解耦'],
  ['media','原件和衍生资料','Cloudflare R2  ·  私有桶','原片、照片、转写及年龄形象','限时授权访问，记录处理版本'],
  ['shield','独立备份与退路','加密导出  ·  本地备份副本','数据库与媒体文件分别恢复','保留旧站和可回退的版本'],
  ['screen','场景与地域','场景授权  ·  区域部署','可增购背景，家庭记忆不变','中国大陆单独评估部署与合规']
],blue,false,true)
finish('02-expansion','开通前的条件','云模型、克隆服务和 GPU 均未启用。先测 10 分钟通话，再按每月约 300 分钟评估费用，另计存储与备份。',2)
