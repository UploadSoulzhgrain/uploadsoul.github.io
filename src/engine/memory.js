import {confirmed} from '../reunion/mind.js'
// Stateless per-person fitting. The embedding model is shared, fitted weights are not.
const compact=t=>t.normalize('NFKC').toLowerCase().replace(/[\p{P}\s]+/gu,'')
export function dot(a,b){
  let x=0
  for(let i=0;i<a.length;i++)x+=a[i]*b[i]
  return Math.max(-1,Math.min(1,x))
}
export function tokenizer(vocab){
  const ids=new Map(vocab.split(/\r?\n/).map((s,i)=>[s,i]))
  const id=s=>ids.get(s)??ids.get('[UNK]')
  return text=>{
    const words=text.toLowerCase().normalize('NFD').replace(/\p{M}/gu,'').match(/\p{Script=Han}|[a-z0-9]+|[^\s]/gu)||[]
    const result=[id('[CLS]')]
    for(const word of words){
      let at=0
      if(word.length>100){result.push(id('[UNK]'));continue}
      while(at<word.length&&result.length<159){
        let end=word.length
        const piece=()=> (at?'##':'')+word.slice(at,end)
        while(end>at&&!ids.has(piece()))end--
        if(end===at){result.push(id('[UNK]'));break}
        result.push(id(piece()));at=end
      }
      if(result.length>=159)break
    }
    return [...result,id('[SEP]')]
  }
}
export function embedder(ort,session,vocab){
  const encode=tokenizer(vocab)
  return async text=>{
    // Retrieval aliases only. Never change a saved quote or the polarity check.
    const normalized=text.replace(/姥姥/g,'外婆').replace(/姥爷/g,'外公')
      .replace(/太阳升起(?:来)?|太阳出来/g,'日出')
      .replace(/(?:筋疲力尽|精疲力尽|疲惫不堪)/g,'很累')
      .replace(/上班上得|工作得/g,'工作')
    const ids=encode(normalized),shape=[1,ids.length]
    const tensor=a=>new ort.Tensor('int64',BigInt64Array.from(a,BigInt),shape)
    const {last_hidden_state:states}=await session.run({input_ids:tensor(ids),
      attention_mask:tensor(ids.map(()=>1)),token_type_ids:tensor(ids.map(()=>0))})
    const v=states.data.slice(0,states.dims[2])
    const norm=Math.hypot(...v)
    if(!norm||!Number.isFinite(norm))throw Error('无效的向量')
    return v.map(x=>x/norm)
  }
}
// Fit a small, regularized classifier to the person's dialogue pairs using
// online least squares in the kernel feature space. One label per distinct
// response. Same-label examples reinforce one another. Rebuild after revocation.
function kernel(sim){return Math.exp(5*(sim-1))}
export function fitReplies(rows){
  const labels=[...new Set(rows.map(r=>compact(r.text)))]
  const classes=rows.map(r=>labels.indexOf(compact(r.text)))
  const weights=[]
  for(let i=0;i<rows.length;i++){
    const similarities=rows.slice(0,i).map(x=>kernel(dot(x.vector,rows[i].vector)))
    const residual=new Float64Array(labels.length)
    residual[classes[i]]=1
    for(let j=0;j<i;j++)for(let k=0;k<labels.length;k++)residual[k]-=similarities[j]*weights[j][k]
    // Residual update with self-kernel 1 and regularization .1.
    weights.push(residual.map(x=>x/1.1))
  }
  // Coordinate descent refines the solution to (K + .1 I) W = Y.
  const gram=rows.map(a=>rows.map(b=>kernel(dot(a.vector,b.vector))))
  for(let epoch=0;epoch<6;epoch++)for(let i=0;i<rows.length;i++){
    for(let k=0;k<labels.length;k++){
      let error=Number(classes[i]===k)
      for(let j=0;j<rows.length;j++)if(i!==j)error-=gram[i][j]*weights[j][k]
      weights[i][k]=error/1.1
    }
  }
  return vector=>{
    if(!rows.length)return null
    const scores=labels.map((_,k)=>({k,score:0,similarity:-1}))
    for(let i=0;i<rows.length;i++){
      const similarity=dot(vector,rows[i].vector)
      const c=scores[classes[i]]
      if(similarity>c.similarity){c.similarity=similarity;c.row=rows[i]}
      const factor=kernel(similarity)
      for(const s of scores)s.score+=factor*weights[i][s.k]
    }
    scores.sort((a,b)=>b.score-a.score)
    const top=scores[0]
    return {...top,margin:top.score-(scores[1]?.score||0),second:scores[1]?.row}
  }
}
export function evidence(memories){
  const out=[]
  for(const m of confirmed(memories)){
    if(!m.id)continue
    const base={id:m.id,kind:m.kind,revision:m.revision||1}
    if(m.kind==='style'){
      if(m.cue&&m.text.length<=100)out.push({...base,cue:m.cue,text:m.text})
    }else if(['story','recent'].includes(m.kind)){
      // Sentence windows keep a later fact in a long interview discoverable.
      let chunk=''
      for(const sentence of m.text.match(/[^。！？!?\n]{1,115}[。！？!?]?/gu)||[]){
        if((chunk+sentence).length>125){out.push({...base,text:chunk});chunk=''}
        chunk+=sentence
      }
      if(chunk.trim())out.push({...base,text:chunk})
    }
  }
  return out
}
export async function buildMemory(rows,encode,cache=new Map()){
  const facts=[],examples=[],keep=new Set()
  let computed=0
  for(const row of rows){
    const key=row.cue||row.text
    keep.add(key)
    if(!cache.has(key)){cache.set(key,await encode(key));computed++}
    const item={...row,vector:cache.get(key)}
    if(row.cue)examples.push(item)
    else facts.push(item)
  }
  for(const key of cache.keys())if(!keep.has(key))cache.delete(key)
  const predict=fitReplies(examples.slice(0,80))
  const report={examples:Math.min(80,examples.length),facts:facts.length,computed}
  return {report,async search(input){
    const vector=await encode(input)
    const best=predict(vector)
    const hits=facts.map(row=>({id:row.id,text:row.text,score:dot(vector,row.vector)})).sort((a,b)=>b.score-a.score)
    const ranked=[]
    for(const hit of hits){
      if(!ranked.some(m=>m.id===hit.id))ranked.push(hit)
      if(ranked.length===12)break
    }
    const row=best?.row
    return {report,hits:ranked,example:row?{id:row.id,similarity:best.similarity,
      score:best.score,margin:best.margin,alternative:best.second?.id}:null}
  }}
}
