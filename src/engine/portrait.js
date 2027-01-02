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

// Compare only the selected movie and crop, never faces between identities.
// Pose, eye aperture, face coverage and local edge contrast are heuristics.
export function frameScore(points,width,height,gray){
  if(points?.length!==478)return -Infinity
  const x=i=>points[i].x*width,y=i=>points[i].y*height
  const span=x(454)-x(234),tall=y(152)-y(10)
  if(span<52||tall<56||x(234)<0||x(454)>=width||y(10)<0||y(152)>=height)return -Infinity
  const roll=Math.abs(y(33)-y(263))/span
  const turn=Math.abs(x(1)-(x(33)+x(263))/2)/span
  if(turn>.21||roll>.24)return -Infinity
  const open=Math.min(y(145)-y(159),y(374)-y(386))/span
  const mouth=Math.abs(y(14)-y(13))/span
  let edges=0,n=0
  const left=Math.max(1,Math.ceil(x(234)+.16*span)),right=Math.min(width-1,x(454)-.16*span)
  const top=Math.max(1,Math.ceil(y(10)+.22*tall)),bottom=Math.min(height-1,y(152)-.2*tall)
  for(let j=top;j<bottom;j+=2)for(let i=left;i<right;i+=2){
    const k=j*width+i
    edges+=Math.min(60,Math.abs(4*gray[k]-gray[k-width]-gray[k+width]-gray[k-1]-gray[k+1]))
    n++
  }
  if(!n)return -Infinity
  return Math.min(14,edges/n)+Math.min(5,span/62)+Math.min(5,open*140)-turn*32-roll*21-mouth*20
}

export async function bestFrame({video,zoom,left,top},alive,progress){
  if(pending)throw Error('请等当前处理结束')
  pending=true
  const start=video.currentTime
  let detector
  try{
    const root=new URL(import.meta.env.BASE_URL+'cpu-v1/',location.origin).href
    const {FilesetResolver,FaceLandmarker}=await import(/* @vite-ignore */ root+'vision_bundle.mjs')
    const vision=await FilesetResolver.forVisionTasks(root.slice(0,-1))
    detector=await FaceLandmarker.createFromOptions(vision,{
      baseOptions:{modelAssetPath:root+'face.task',delegate:'CPU'},runningMode:'IMAGE',numFaces:2
    })
    const w=video.videoWidth/zoom,h=video.videoHeight/zoom,scale=Math.min(1,720/Math.max(w,h))
    const canvas=document.createElement('canvas')
    const width=canvas.width=Math.round(w*scale),height=canvas.height=Math.round(h*scale)
    const ctx=canvas.getContext('2d',{willReadFrequently:true})
    const gray=new Uint8Array(width*height)
    let score=-Infinity,chosen=start
    const end=Math.min(video.duration-.04,start+12)
    const count=Math.max(2,Math.min(16,Math.ceil((end-start)*4)))
    for(let i=0;i<count&&alive();i++){
      progress(i+1,count)
      const at=Math.max(0,start+(end-start)*i/(count-1))
      await frameAt(video,at)
      if(!alive())return null
      ctx.drawImage(video,(video.videoWidth-w)*left/100,(video.videoHeight-h)*top/100,w,h,0,0,width,height)
      const faces=detector.detect(canvas).faceLandmarks
      if(faces.length!==1)continue
      const pixels=ctx.getImageData(0,0,width,height).data
      for(let j=0;j<gray.length;j++)gray[j]=pixels[4*j+1]
      const weight=frameScore(faces[0],width,height,gray)
      if(weight>score){score=weight;chosen=at}
    }
    if(!alive())return null
    await frameAt(video,chosen)
    return Number.isFinite(score)?chosen:null
  }catch(e){
    if(alive())await frameAt(video,start).catch(()=>{})
    throw e
  }finally{detector?.close();pending=false}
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
