// A single locally selected portrait and, optionally, a few seconds of silent
// motion. The only network reads in this module are static, same-origin assets.
let pending=false
const clamp=(value,limit)=>Math.max(-limit,Math.min(limit,value))
export function motionTrack(raw){
  if(raw.length<8||raw.some(v=>v.length!==3||!v.every(Number.isFinite)))return []
  const medians=[0,1,2].map(i=>raw.map(p=>p[i]).sort((a,b)=>a-b)[Math.floor(raw.length/2)])
  return raw.map((row,i)=>row.map((_,axis)=>{
    const sample=n=>raw[Math.max(0,Math.min(i+n,raw.length-1))][axis]
    const average=(sample(-2)+2*sample(-1)+4*sample(0)+2*sample(1)+sample(2))/10
    return +clamp(average-medians[axis],[.15,.085,.05][axis]).toFixed(5)
  }))
}

async function frameAt(video,time){
  if(Math.abs(video.currentTime-time)<.002&&video.readyState>=2)return
  await new Promise((resolve,reject)=>{
    function cleanup(){
      clearTimeout(timer);video.removeEventListener('seeked',done);video.removeEventListener('error',failed)
    }
    function done(){cleanup();resolve()}
    function failed(){cleanup();reject(Error('无法读取这段视频'))}
    const timer=setTimeout(failed,3500)
    video.addEventListener('seeked',done);video.addEventListener('error',failed)
    video.currentTime=time
  })
}
async function sampleMovements(detector,{video,zoom,left,top},alive){
  const w=video.videoWidth/zoom,h=video.videoHeight/zoom,scale=Math.min(1,640/Math.max(w,h))
  const canvas=document.createElement('canvas')
  canvas.width=Math.round(w*scale);canvas.height=Math.round(h*scale)
  const ctx=canvas.getContext('2d'),start=video.currentTime,rows=[]
  const end=Math.min(start+3,video.duration-.03)
  for(let t=start;t<end&&alive();t+=.125){
    await frameAt(video,t)
    ctx.drawImage(video,(video.videoWidth-w)*left/100,(video.videoHeight-h)*top/100,w,h,0,0,canvas.width,canvas.height)
    const r=detector.detect(canvas)
    const a=r.facialTransformationMatrixes?.[0]?.data
    if(r.faceLandmarks.length!==1||a?.length!==16)break
    // Column-major rotation. Avoid stitching across a shot change.
    const angles=[Math.atan2(a[8],a[10]),Math.atan2(a[9],a[10]),Math.atan2(a[1],a[0])]
    if(rows.length&&angles.some((n,i)=>Math.abs(n-rows.at(-1)[i])>.3))break
    rows.push(angles)
  }
  return motionTrack(rows)
}

export async function fitPortrait(url,source,alive=()=>true){
  if(pending)throw Error('请等当前照片处理完成')
  pending=true
  let detector
  try{
    const root=new URL(import.meta.env.BASE_URL+'cpu-v1/',location.origin).href
    const {FilesetResolver,FaceLandmarker}=await import(/* @vite-ignore */ root+'vision_bundle.mjs')
    const vision=await FilesetResolver.forVisionTasks(root.slice(0,-1))
    const image=new Image()
    image.src=url
    await image.decode()
    if(!alive())throw Error('已取消')
    const scale=Math.min(1,1400/Math.max(image.width,image.height))
    const canvas=document.createElement('canvas')
    canvas.width=Math.round(image.width*scale);canvas.height=Math.round(image.height*scale)
    canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height)
    detector=await FaceLandmarker.createFromOptions(vision,{
      baseOptions:{modelAssetPath:root+'face.task',delegate:'CPU'},
      runningMode:'IMAGE',numFaces:2,outputFacialTransformationMatrixes:Boolean(source)
    })
    const faces=detector.detect(canvas).faceLandmarks
    if(faces.length!==1||faces[0].length!==478)throw Error('请选择一张清晰的单人正面照')
    const points=faces[0].map(p=>[p.x,p.y,p.z].map(n=>+n.toFixed(6)))
    if(points.some(p=>!p.every(Number.isFinite))||Math.abs(points[454][0]-points[234][0])*canvas.width<65)
      throw Error('人脸太小，请放大后重试')
    const track=source?await sampleMovements(detector,source,alive).catch(()=>[]):[]
    return {src:canvas.toDataURL('image/webp',.94),keepFrame:true,points,static:false,...(track.length?{track}:{})}
  }finally{
    pending=false
    detector?.close()
  }
}
