import React, { useEffect, useRef, useState } from 'react'
import base from './points.json'

// Triangulate the fitted 3-D face and shoulder anchors once per portrait.
function mesh(points) {
  const n=points.length
  const p=[...points,[-8,-3],[8,-3],[0,9]]
  let faces=[]
  function add(i,j,k) {
    const [a,b]=p[i], [c,d]=p[j], [e,f]=p[k]
    const den=2*(a*(d-f)+c*(f-b)+e*(b-d))
    if (Math.abs(den)<1e-10) return
    const l=a*a+b*b,m=c*c+d*d,t=e*e+f*f
    const x=(l*(d-f)+m*(f-b)+t*(b-d))/den
    const y=(l*(e-c)+m*(a-e)+t*(c-a))/den
    faces.push({i,j,k,x,y,r:(x-a)**2+(y-b)**2})
  }
  add(n,n+1,n+2)
  for(let index=0;index<n;index++) {
    const [x,y]=p[index], boundary=new Map()
    function edge(i,j){
      const key=Math.min(i,j)*2048+Math.max(i,j)
      if(boundary.has(key)) boundary.delete(key)
      else boundary.set(key,[i,j])
    }
    faces=faces.filter(t=>{
      if((x-t.x)**2+(y-t.y)**2>t.r)return true
      edge(t.i,t.j);edge(t.j,t.k);edge(t.k,t.i)
      return false
    })
    for(const [i,j] of boundary.values()) add(i,j,index)
  }
  return new Uint16Array(faces.filter(t=>Math.max(t.i,t.j,t.k)<n).flatMap(t=>[t.i,t.j,t.k]))
}
const upper=[78,191,80,81,82,13,312,311,310,415,308]
const lower=[78,95,88,178,87,14,317,402,318,324,308]
const eyelids=[[33,246,161,160,159,158,157,173,133],[362,398,384,385,386,387,388,466,263]]
const lidBelow=[[33,7,163,144,145,153,154,155,133],[362,382,381,380,374,373,390,249,263]]
function createRig(canvas,photo,points,params){
  const gl=canvas.getContext('webgl',{alpha:true,antialias:true,premultipliedAlpha:false})
  if(!gl)throw Error('WebGL unavailable')
  const program=gl.createProgram()
  function shader(type,src){
    const s=gl.createShader(type)
    gl.shaderSource(s,src);gl.compileShader(s)
    if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s))
    gl.attachShader(program,s);gl.deleteShader(s)
  }
  shader(gl.VERTEX_SHADER,'attribute vec3 pos;attribute vec2 uv; varying vec2 v; void main(){v=uv;gl_Position=vec4(2.*pos.x-1.,1.-2.*pos.y,pos.z,1.);}')
  shader(gl.FRAGMENT_SHADER,'precision mediump float;varying vec2 v;uniform sampler2D photo;uniform float mouth;void main(){if(mouth>.5){vec3 c=mix(vec3(.19,.055,.045),vec3(.34,.10,.10),v.y); c=mix(c,vec3(.72,.56,.46),.85*(1.-smoothstep(.08,.24,v.y)));gl_FragColor=vec4(c,1.);}else{gl_FragColor=texture2D(photo,v);}}')
  gl.linkProgram(program);gl.useProgram(program)
  const tex=gl.createTexture()
  gl.bindTexture(gl.TEXTURE_2D,tex)
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,photo)
  for(const p of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,p,gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR)
  const face=points.slice(0,468).map(p=>[...p])
  const cx=face[1][0],cy=face[1][1],scale=Math.abs(face[454][0]-face[234][0])
  const ratio=photo.width/photo.height
  for(let i=0;i<=16;i++)for(let j=0;j<=16;j++){
    const x=i/16,y=j/16
    if(!i||!j||i===16||j===16||Math.hypot(x-cx,(y-cy)/ratio)>.64*scale)
      face.push([x,y,.3*scale])
  }
  // Keep the two inner lip edges distinct even when the photographed lips touch.
  for(let i=1;i<10;i++){
    const top=face[upper[i]],bottom=face[lower[i]]
    const mid=(top[1]+bottom[1])/2
    top[1]=Math.min(top[1],mid-.00025)
    bottom[1]=Math.max(bottom[1],mid+.00025)
  }
  const faces=mesh(face)
  const verts=new Float32Array(face.length*3)
  const create=(attr,n)=>{
    const b=gl.createBuffer()
    const set=data=>{
      gl.bindBuffer(gl.ARRAY_BUFFER,b);gl.bufferData(gl.ARRAY_BUFFER,data,gl.DYNAMIC_DRAW)
      const id=gl.getAttribLocation(program,attr)
      gl.vertexAttribPointer(id,n,gl.FLOAT,false,0,0);gl.enableVertexAttribArray(id)
    }
    return {b,set}
  }
  const pos=create('pos',3), uv=create('uv',2), index=gl.createBuffer()
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,index);gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,faces,gl.STATIC_DRAW)
  const mouth=gl.getUniformLocation(program,'mouth')
  const st=new Float32Array(face.flatMap(p=>p.slice(0,2)))
  const lipST=new Float32Array(upper.flatMap((_,i)=>[i/10,0,i/10,1]))
  const frames=face.map(([x,y])=>{
    const jaw=Math.max(0,Math.min(1,(y-face[13][1])/(.063*scale)))
    return {jaw:jaw*Math.exp(-(((x-cx)/scale)**2*12+((y-face[14][1])/scale)**2*6)),
      head:Math.min(1,Math.max(0,1-(y-face[152][1])/(.25*scale)))*Math.min(1,Math.min(x,1-x,y,1-y)*32)}
  })
  let raf,prev=0,blinkAt=2.3,jaw=0,smile=0,phase=0
  const reduced=window.matchMedia('(prefers-reduced-motion: reduce)')
  let engaged=0
  const render=ms=>{
    raf=requestAnimationFrame(render)
    const t=ms/1000
    const {motion,emotion,level,round=0,speaking,listening,track}=params.current
    if(t-prev<(speaking ? .032 : .065))return
    phase+=Math.min(.1,t-prev)*(speaking?7.5:listening?5:3.5)
    prev=t
    if(t>blinkAt+.17)blinkAt=t+2.5+Math.random()*4.2
    const blink=t<blinkAt?0:Math.sin((t-blinkAt)*Math.PI/.17)
    const amp=reduced.matches?0:motion
    engaged+=((listening?1:0)-engaged)*.12
    jaw+=(Math.min(1,Math.max(0,speaking?level:0))-jaw)*.55
    smile+=((emotion==='happy'?1:emotion==='thoughtful'?-.25:0)-smile)*.12
    // Blend measured rotations, with a smooth reversal at either end of the sample.
    const len=track?.some(row=>row.some(a=>Math.abs(a)>.008))?track.length:0
    const cursor=len>1?(len-1)*(1-Math.cos(Math.PI*phase/(len-1)))/2:0
    const k=Math.floor(cursor)
    const angle=(axis,limit,defaultValue)=>{
      if(len<2)return defaultValue
      const a=track[k][axis], b=track[Math.min(k+1,len-1)][axis]
      return Math.min(limit,Math.max(-limit,a+(b-a)*(cursor-k)))
    }
    const pitch=amp*(angle(1,.085,.024*Math.sin(t*1.5))+(.036*engaged*Math.max(0,Math.sin(t*2.45)))+jaw*.024)
    const yaw=amp*angle(0,.15,Math.sin(t*.79)*.07+Math.sin(t*1.9)*.012)
    const roll=amp*angle(2,.05,Math.sin(t*1.2)*.022)
    const sy=Math.sin(yaw),cos=Math.cos(yaw)
    for(let i=0;i<face.length;i++){
      const [x,y,z]=face[i],{head,jaw:weight}=frames[i]
      const u=x-cx,v=(y-cy)/ratio
      const height=z-scale*.21
      const turn=(u*(cos-1)+height*sy-v*roll)*head
      const nod=(u*roll-height*pitch)*head
      // Round the outside of the shoulders below the last visible seam.
      const hem=points===base?Math.max(0,(y-.735)/.265):0
      verts[i*3]=x+turn-Math.sign(u)*Math.max(0,Math.abs(u)-.33)*hem*.48
      verts[i*3+1]=y+(nod+weight*jaw*scale*.059+Math.sin(t*1.76)*.004*scale*head)*ratio
      verts[i*3+2]=z-u*sy
    }
    // Lift inner brows gently while listening, relax them on a smile.
    for(const j of [55,65,107,285,295,336])verts[3*j+1]-=(.006*engaged-.004*smile)*scale*ratio*amp
    eyelids.forEach((line,k)=>line.forEach((id,i)=>{
      const other=lidBelow[k][i]*3+1
      verts[id*3+1]+=(verts[other]-verts[id*3+1])*(blink*.96+smile*.07)
    }))
    const inside=[]
    for(let i=0;i<11;i++){
      const coef=Math.sin(Math.PI*i/10)
      for(const id of [upper[i],lower[i]]){
        const v=id*3
        verts[v]-=(face[id][0]-face[13][0])*.19*round
        verts[v+1]+=((id===lower[i]?.048:-.009)*jaw*coef-smile*.01*(1-coef))*scale*ratio
        inside.push(verts[v],verts[v+1],verts[v+2])
      }
    }
    gl.viewport(0,0,canvas.width,canvas.height)
    gl.clear(gl.COLOR_BUFFER_BIT)
    gl.uniform1f(mouth,0);uv.set(st);pos.set(verts)
    gl.drawElements(gl.TRIANGLES,faces.length,gl.UNSIGNED_SHORT,0)
    if(jaw>.04){gl.uniform1f(mouth,1);uv.set(lipST);pos.set(new Float32Array(inside));gl.drawArrays(gl.TRIANGLE_STRIP,0,22)}
  }
  raf=requestAnimationFrame(render)
  return ()=>{cancelAnimationFrame(raf);gl.deleteTexture(tex);gl.deleteProgram(program);[pos.b,uv.b,index].forEach(b=>gl.deleteBuffer(b))}
}

export default function Portrait({image, ...props}){
  const canvas=useRef(), params=useRef(props)
  params.current=props
  const [ready,setReady]=useState(false)
  const framed=image?.showOriginal&&image?.original
  const src=framed || image?.src || import.meta.env.BASE_URL+'reunion/portrait.png'
  useEffect(()=>{
    const photo=new Image()
    setReady(false)
    let stop
    photo.onload=()=>{
      const el=canvas.current
      const scale=Math.min(900/photo.width,1100/photo.height,2)
      el.width=Math.max(1,Math.round(photo.width*scale))
      el.height=Math.max(1,Math.round(photo.height*scale))
      try {stop=createRig(el,photo,image?.points||base,params);setReady(true)}
      catch {params.current.onUnavailable?.()}
    }
    photo.src=src
    return ()=>{photo.onload=null;stop?.()}
  },[src,image])
  return <div className={'us-portrait'+(framed||image?.keepFrame?' us-uncut':'')}>
    {!ready&&<img src={src} alt="" />}
    <canvas aria-label="AI 分身" ref={canvas} style={{display:ready?'block':'none'}}/>
  </div>
}
