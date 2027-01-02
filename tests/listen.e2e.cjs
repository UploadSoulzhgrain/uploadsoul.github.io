const assert=require('node:assert/strict')
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright')
const {pathToFileURL}=require('node:url')
const path=require('node:path')
function clip(name,hz){
  const data=Buffer.alloc(8044)
  data.write('RIFF',0);data.writeUInt32LE(data.length-8,4);data.write('WAVEfmt ',8)
  data.writeUInt32LE(16,16);data.writeUInt16LE(1,20);data.writeUInt16LE(1,22)
  data.writeUInt32LE(16000,24);data.writeUInt32LE(32000,28)
  data.writeUInt16LE(2,32);data.writeUInt16LE(16,34)
  data.write('data',36);data.writeUInt32LE(data.length-44,40)
  for(let i=0;i<4000;i++)data.writeInt16LE(Math.round(5800*Math.sin(2*Math.PI*hz*i/16000)),44+2*i)
  return {name:name+'.wav',mimeType:'audio/wav',buffer:data}
}
;(async()=>{
  const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_BIN,args:['--mute-audio']})
  try{
    const p=await browser.newPage({viewport:{width:360,height:820}})
    p.setDefaultTimeout(6500)
    const req=[],errors=[]
    p.on('request',r=>{if(!r.url().startsWith('file:'))req.push(r.url())})
    p.on('pageerror',e=>errors.push(e.message))
    await p.goto(pathToFileURL(path.resolve('tools/reunion-voice/listen.html')).href)
    const input=(n,name,hz)=>p.locator('input').nth(n).setInputFiles(clip(name,hz))
    await input(0,'ref',270);await input(1,'one',430);await input(2,'two',0)
    await p.locator('#start').click()
    await p.getByText(/几乎无声/).waitFor()
    await input(2,'two',560)
    await p.locator('#start').click()
    await p.locator('#audition').waitFor()
    assert(await p.locator('#show').isDisabled())
    assert.doesNotMatch(await p.locator('body').innerText(),/one\.wav|two\.wav/)
    for(let n=0;n<3;n++){
      const play=p.locator('[data-play="'+n+'"]')
      await play.click()
      await p.locator('[data-play="'+n+'"][aria-pressed=true]').waitFor({state:'hidden'})
    }
    await p.locator('#show:enabled').waitFor()
    for(let i=0;i<8;i++)await p.locator('select').nth(i).selectOption(String(1+i%5))
    await p.locator('#show').click()
    const text=await p.locator('#result').innerText()
    for(const name of ['one.wav','two.wav','像不像本人 1','像不像本人 5'])assert(text.includes(name))
    assert(await p.evaluate(()=>document.body.scrollWidth<=innerWidth))
    await p.locator('#clear').click()
    await p.locator('#start').waitFor()
    assert.deepEqual(req,[]);assert.deepEqual(errors,[])
    console.log('Offline blind listening passed. Silent input rejected, all 3 clips played, 8 scores verified, no network.')
  }finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1})
