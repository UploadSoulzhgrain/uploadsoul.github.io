// Use an empty browser. No password, Google session, account grant or private data.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright')
const assert=require('node:assert/strict')
const web='https://www.uploadsoul.com'
const provider='https://zixweqzidxgdmuygwhjt.supabase.co'
const engine='https://uploadsoul-memory.kingsleyzhang2011.workers.dev'
;(async()=>{
  const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_BIN||undefined})
  try{
    for(const path of ['/studio/login','/login']){
      const p=await browser.newPage({locale:'zh-CN'})
      p.setDefaultTimeout(16000)
      let auth,google=false
      await p.route('**/*',async route=>{
        const req=route.request(),u=new URL(req.url())
        if(req.method()!=='GET')return route.abort()
        if(u.origin===web)return route.continue()
        if(u.origin===provider&&u.pathname==='/auth/v1/authorize'&&u.searchParams.get('provider')==='google'){
          auth=u.searchParams.get('redirect_to')
          const redirect=await route.fetch({maxRedirects:0})
          const to=new URL(redirect.headers()['location']||'/',provider)
          google=to.origin==='https://accounts.google.com'
          return route.fulfill({status:200,contentType:'text/plain',body:'Login handoff checked'})
        }
        return route.abort()
      })
      await p.goto(web+path,{waitUntil:'domcontentloaded'})
      await p.getByRole('button',{name:/Google/i}).first().click()
      await p.getByText('Login handoff checked').waitFor()
      assert(google)
      console.log(path,'Google redirect ok, return target',new URL(auth).origin+new URL(auth).pathname)
      await p.close()
    }
    const p=await browser.newPage({locale:'zh-CN'})
    await p.goto(web+'/studio/?learn=1')
    const statuses=await p.evaluate(async origin=>{
      const out=[]
      for(const route of ['health','archives','express','listen','speech']){
        const options=route==='health'||route==='archives'?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'}
        const response=await fetch(origin+'/v1/'+route,options)
        out.push(response.status)
      }
      return out
    },engine)
    console.log('status for health, unauthenticated archives, express, listen, speech',statuses)
    assert.deepEqual(statuses,[200,401,401,401,401])
    if(process.env.TEST_FIXED_SAMPLE==='yes'){
      await p.locator('details.learn-cloud summary').click()
      const wait=p.waitForResponse(r=>r.url()===engine+'/v1/sample'&&r.request().method()==='POST')
      await p.getByRole('button',{name:'生成回答'}).first().click()
      const r=await wait
      console.log('fixed fictional sample',r.status())
      assert.equal(r.status(),200)
      await p.locator('.learn-cloud-line p').first().waitFor()
    }
  }finally{await browser.close()}
})().catch(e=>{console.error(e.name,e.message.split('\n')[0].slice(0,150));process.exitCode=1})
