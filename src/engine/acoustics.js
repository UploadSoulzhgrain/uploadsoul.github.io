// Optional second-order Butterworth rumble filter. Applied only to the
// selected samples, never to the source recording or to a stored original.
export function rumbleFilter(samples,rate,cutoff=85){
  const w=2*Math.PI*cutoff/rate,cos=Math.cos(w),a=Math.sin(w)/Math.SQRT2
  const b0=(1+cos)/(2*(1+a)),a1=-2*cos/(1+a),a2=(1-a)/(1+a)
  let x1=samples[0]||0,x2=x1,y1=0,y2=0
  return samples.map(x=>{
    const y=b0*(x-2*x1+x2)-a1*y1-a2*y2
    x2=x1;x1=x;y2=y1;y1=y
    return y
  })
}

export function assess(samples,rate){
  const n=Math.round(rate*.025)
  const energy=[]
  let clipped=0
  for(let i=0;i<samples.length;i+=n){
    let sum=0
    const end=Math.min(samples.length,i+n)
    for(let j=i;j<end;j++){
      sum+=samples[j]**2
      if(Math.abs(samples[j])>=.999)clipped++
    }
    energy.push(10*Math.log10(1e-10+sum/(end-i)))
  }
  const sorted=[...energy].sort((a,b)=>a-b)
  const floor=sorted[Math.floor(.12*sorted.length)]
  const high=sorted[Math.floor(.9*sorted.length)]
  const threshold=Math.max(-60,Math.min(high-15,floor+9))
  let last=-1,longest=0,start=-1,active=0
  energy.forEach((v,i)=>{
    if(v<threshold)return
    if(start===-1||i-last>18)start=i
    last=i;longest=Math.max(longest,i-start+1);active++
  })
  const duration=samples.length/rate
  const warnings=[]
  if(clipped>samples.length*.002)warnings.push('有削波失真，换一段更稳的原录音')
  if(high<-38)warnings.push('声音很轻，试听时留意底噪')
  if(high-floor<7)warnings.push('强弱变化小，需试听背景声')
  if(longest*.025<5)warnings.push('连续有声不足 5 秒，优先留作原声短句')
  else if(duration<10||duration>20)warnings.push('若用于复刻，可再选一段 10–20 秒的清晰单人语音')
  return {warnings,seconds:Math.min(duration,active*.025),longest:Math.min(duration,longest*.025)}
}

// Estimate a continuous jaw/rounding envelope from the decoded original.
// High-frequency consonants should not open the mouth like a sustained vowel.
// This is spectral animation, without predicting individual phonemes.
export function articulation(samples,rate){
  const step=Math.max(1,Math.round(rate*.016)),rows=[]
  const low=1-Math.exp(-2*Math.PI*800/rate),mid=1-Math.exp(-2*Math.PI*3200/rate)
  let l=0,m=0
  for(let i=0;i<samples.length;i+=step){
    const end=Math.min(i+step,samples.length)
    let lo=0,body=0,high=0
    for(let j=i;j<end;j++){
      const x=samples[j]
      l+=low*(x-l);m+=mid*(x-m)
      lo+=l*l;body+=(m-l)**2;high+=(x-m)**2
    }
    const total=lo+body+high+1e-10
    rows.push({power:Math.sqrt(total/(end-i)),low:lo/total,hiss:high/total})
  }
  const ordered=rows.map(r=>r.power).sort((a,b)=>a-b)
  const peak=Math.max(.012,ordered[Math.floor(ordered.length*.94)]||0)
  const floor=Math.min(peak*.17,(ordered[Math.floor(ordered.length*.08)]||0)*1.3)
  let jaw=0,round=0
  const frames=rows.map(r=>{
    const power=Math.min(1,Math.max(0,(r.power-floor)/(peak-floor)))
    const target=Math.sqrt(power)*(1-.82*r.hiss)
    jaw+=(target-jaw)*(target>jaw?.68:.36)
    round+=((r.low-.55)*jaw-round)*.45
    return {jaw,round}
  })
  return seconds=>frames[Math.floor(seconds*rate/step)]||{jaw:0,round:0}
}
