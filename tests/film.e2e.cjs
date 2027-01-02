const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright')
const assert=require('node:assert/strict')
const base=process.env.STUDIO_PREVIEW||'https://uploadsoul-memory.kingsleyzhang2011.workers.dev'
;(async()=>{
  const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_BIN||undefined})
  try{
    for(const [width,height] of [[1440,900],[390,844],[844,390],[320,568]]){
      const p=await browser.newPage({viewport:{width,height},locale:'zh-CN',reducedMotion:width===320?'reduce':'no-preference'})
      const errors=[]
      p.on('pageerror',e=>errors.push(e.message))
      p.on('request',r=>{if(r.url().includes('cloudinary'))errors.push('Cloudinary requested')})
      await p.route('**/*',r=>r.request().url().startsWith(base+'/')?r.continue():r.abort())
      p.setDefaultTimeout(13000)
      await p.goto(base+'/',{waitUntil:'domcontentloaded'})
      await p.locator('.soul-centered .hero').waitFor()
      await p.waitForLoadState('load')
      await p.locator('.soul-centered .hero').evaluate(async el=>{
        const image=new Image()
        image.src=getComputedStyle(el,'::before').backgroundImage.split('"')[1]
        await image.decode()
        await new Promise(requestAnimationFrame)
      })
      if(process.env.FILM_CHECK)await p.screenshot({path:'dist/film-review/hero-'+width+'.jpg',quality:90})
      const clip=p.locator('.soul-screen video')
      await clip.scrollIntoViewIfNeeded()
      if(width===320){
        assert.equal(await clip.evaluate(v=>v.paused),true)
        await p.getByRole('button',{name:'播放短片'}).click()
      }
      await p.waitForFunction(()=>document.querySelector('.soul-screen video')?.currentTime>0)
      assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
      if(process.env.FILM_CHECK)await p.screenshot({path:'dist/film-review/home-'+width+'.jpg',quality:78})
      await p.getByRole('button',{name:'暂停短片'}).click()
      await p.getByRole('button',{name:width===390?'观看短片':'放大观看'}).click()
      await p.waitForFunction(()=>document.querySelector('.soul-film video')?.currentTime>0)
      const stats=await p.locator('.soul-film video').evaluate(v=>{
        const {x,y,width,height}=v.getBoundingClientRect()
        return [v.videoWidth,x,y,width,height,v.videoHeight]
      })
      const [w,x,y,ww,hh,h]=stats
      console.log(width,'x',height,stats)
      assert.equal(w,width<=600?540:900)
      assert.ok(Math.abs(ww/hh-w/h)<.005)
      assert.ok(x>=0&&y>=0&&x+ww<=width+1&&y+hh<=height+1)
      if(process.env.FILM_CHECK)await p.screenshot({path:'dist/film-review/film-'+width+'.jpg',quality:78})
      await p.getByRole('button',{name:'关闭'}).click()
      await p.locator('.soul-film').waitFor({state:'hidden'})
      assert.equal(await clip.evaluate(v=>v.paused),true)
      assert.deepEqual(errors,[])
      await p.locator('.soul-main').click()
      await p.waitForSelector('.studio-identity')
      await p.close()
    }
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
