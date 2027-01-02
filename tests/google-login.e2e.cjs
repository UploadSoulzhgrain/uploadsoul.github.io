// Exercise the real login component with a simulated OAuth provider. No Google account is used.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright')
const {randomUUID}=require('node:crypto')
const assert=require('node:assert/strict')
const base=process.env.STUDIO_PREVIEW||'https://www.uploadsoul.com'
;(async()=>{
  const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_BIN||undefined})
  try{
    const page=await browser.newPage({viewport:{width:390,height:844},locale:'zh-CN'})
    page.setDefaultTimeout(12000)
    const errors=[]
    const id=randomUUID()
    let requested,verified=false
    page.on('pageerror',e=>errors.push(e.message))
    await page.route('**/*',async route=>{
      const url=new URL(route.request().url())
      if(url.origin===base||(url.origin==='https://uploadsoul.com'&&url.pathname==='/studio/'))return route.continue()
      if(url.hostname!=='zixweqzidxgdmuygwhjt.supabase.co')return route.abort()
      if(url.pathname==='/auth/v1/authorize'){
        requested={provider:url.searchParams.get('provider'),redirect:url.searchParams.get('redirect_to')}
        const session=new URLSearchParams({
          access_token:randomUUID(),refresh_token:randomUUID(),token_type:'bearer',expires_in:'3600'
        })
        assert.equal(requested.redirect,'https://uploadsoul.com/studio/')
        return route.fulfill({status:302,headers:{location:requested.redirect+'#'+session}})
      }
      if(url.pathname==='/auth/v1/user'){
        verified=true
        return route.fulfill({json:{id,role:'authenticated',app_metadata:{provider:'google'}}})
      }
      return route.abort()
    })
    await page.goto(base+'/studio/login',{waitUntil:'domcontentloaded'})
    await page.getByRole('button',{name:'使用 Google 账号登录'}).click()
    await page.getByText('加密同步',{exact:true}).waitFor()
    assert.equal(page.url().replace(/#$/,''),base+'/studio/')
    assert.deepEqual(requested,{provider:'google',redirect:'https://uploadsoul.com/studio/'})
    assert.equal(verified,true)
    assert.deepEqual(errors,[])
    console.log('PASS original Google button, simulated sign-in and return to the studio')
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
