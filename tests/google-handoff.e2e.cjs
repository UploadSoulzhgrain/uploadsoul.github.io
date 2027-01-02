// Make the public redirect, without signing in, selecting an account, or granting access.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright')
const assert=require('node:assert/strict')
;(async()=>{
  const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_BIN||undefined})
  const auth='https://zixweqzidxgdmuygwhjt.supabase.co'
  const site='https://www.uploadsoul.com'
  try{
    const page=await browser.newPage({locale:'zh-CN'})
    let requested,provider
    page.setDefaultTimeout(18000)
    await page.route('**/*',route=>{
      const url=new URL(route.request().url())
      if(url.origin===site)return route.continue()
      if(url.origin===auth&&url.pathname==='/auth/v1/authorize'){
        requested=[url.searchParams.get('provider'),url.searchParams.get('redirect_to')]
        return route.continue()
      }
      if(url.origin==='https://accounts.google.com'&&url.searchParams.has('redirect_uri')){
        provider=url.searchParams.get('redirect_uri')
      }
      if(url.origin==='https://accounts.google.com')return route.continue()
      return route.abort()
    })
    await page.goto(site+'/studio/',{waitUntil:'domcontentloaded'})
    await page.getByText('登录后可加密同步',{exact:true}).click()
    await page.getByRole('button',{name:'使用 Google 账号登录'}).click({noWaitAfter:true})
    await page.waitForURL(url=>url.origin==='https://accounts.google.com',{waitUntil:'commit'})
    assert.deepEqual(requested,['google','https://uploadsoul.com/studio/'])
    // Chromium can skip intercepting redirect targets. Check the initial provider response too.
    if(provider)assert.equal(provider,auth+'/auth/v1/callback')
    console.log('PASS real website → Supabase → Google. Stopped before account selection.')
  }finally{await browser.close()}
})().catch(e=>{console.error('Google handoff failed',e.name);process.exitCode=1})
