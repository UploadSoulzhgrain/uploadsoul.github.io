// Short home movies, mostly alternating speakers. Segment by pauses only.
// A high-pass filter is used exclusively to find activity, not on saved audio.
export function locate(samples,rate){
  const frame=Math.max(1,Math.round(.02*rate)),level=[]
  let low=0
  const alpha=1-Math.exp(-2*Math.PI*155/rate)
  for(let first=0;first<samples.length;first+=frame){
    let sum=0
    for(let i=first;i<Math.min(first+frame,samples.length);i++){
      low+=alpha*(samples[i]-low)
      sum+=(samples[i]-low)**2
    }
    level.push(Math.sqrt(sum/frame))
  }
  const sorted=[...level].sort((x,y)=>x-y)
  const floor=sorted[Math.floor(.16*level.length)]||0
  const gate=Math.max(.00012,floor*1.85)
  const runs=[]
  let start=-1,last=-1
  for(let i=0;i<=level.length;i++){
    if(level[i]>gate){
      if(start===-1)start=i
      last=i
    }
    if(start!==-1&&(i-last>=14||i===level.length)){
      if(last-start>=6)runs.push({start:Math.max(0,start-5)*frame/rate,end:Math.min(samples.length,(last+7)*frame)/rate})
      start=-1
    }
  }
  return runs
}

export function cut(samples,rate,from,to,gain=1){
  if(!Number.isFinite(from)||!Number.isFinite(to)||from<0||to>samples.length/rate+.001||
    to-from<.25||to-from>30||![1,2,4].includes(gain))throw Error('请选取 0.25 到 30 秒之间的原声')
  const region=samples.subarray(Math.round(from*rate),Math.round(to*rate))
  let peak=0,sum=0,clipped=0
  for(const v of region){
    peak=Math.max(peak,Math.abs(v))
    if(Math.abs(v)>.999)clipped++
    sum+=v*v
  }
  if(peak<.0001||!Number.isFinite(sum))throw Error('选中的部分没有可听声音')
  const factor=Math.max(1,Math.min(gain,.96/peak))
  return {pcm:region.map(v=>v*factor),gain:factor,clipped:clipped/region.length,
    db:Math.round(10*Math.log10(sum/region.length))}
}

export function envelope(samples,width=180){
  const step=Math.ceil(samples.length/width)
  const bars=[]
  for(let i=0;i<samples.length;i+=step){
    let m=0
    for(let j=i;j<Math.min(samples.length,i+step);j++)m=Math.max(m,Math.abs(samples[j]))
    bars.push(m)
  }
  const peak=Math.max(...bars,.0001)
  return bars.map(v=>Math.pow(v/peak,.55))
}
