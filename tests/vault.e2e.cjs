/* Exercise deployed static assets. Fake Auth responses and archive transport in
   an empty, disposable Chromium context. Real binding coverage lives in cloud.test.mjs. */
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright')
const {randomUUID}=require('node:crypto')
const assert=require('node:assert/strict')
const base=process.env.STUDIO_PREVIEW||'https://uploadsoul-memory.kingsleyzhang2011.workers.dev'
const id=randomUUID(),pwd=randomUUID()
const errors=[]
let blob,head
;(async()=>{
  const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_BIN||undefined})
  async function device(width){
    const page=await browser.newPage({viewport:{width,height:900},locale:'zh-CN'})
    page.setDefaultTimeout(12500)
    page.on('pageerror',err=>errors.push(err.message))
    await page.route('**/*',async route=>{
      const req=route.request(),url=new URL(req.url())
      if(url.hostname.endsWith('.supabase.co')&&url.pathname.startsWith('/auth/v1/')){
        const user={id,role:'authenticated',email:'sample@example.invalid'}
        if(url.pathname.endsWith('/token'))return route.fulfill({json:{
          access_token:randomUUID(),refresh_token:randomUUID(),expires_in:3600,token_type:'bearer',user}})
        return route.fulfill({json:user})
      }
      if(url.origin!==base&&url.origin!=='https://uploadsoul-memory.kingsleyzhang2011.workers.dev')return route.abort()
      if(!url.pathname.startsWith('/v1/archives'))return route.continue()
      assert.match(req.headers().authorization||'',/^Bearer /)
      if(req.method()==='PUT'){
        blob=req.postDataBuffer()
        assert.equal(blob.subarray(0,8).toString(),'USOUL-1\n')
        assert.doesNotMatch(blob.toString(),/阿兰|早点歇着/)
        head={slot:url.pathname.split('/').pop(),tag:randomUUID(),revision:(head?.revision||0)+1,modified:Date.now(),bytes:blob.length}
        return route.fulfill({json:head})
      }
      if(req.method()==='DELETE'){head=blob=null;return route.fulfill({status:204})}
      if(url.pathname==='/v1/archives')return route.fulfill({json:{archives:head?[head]:[]}})
      return route.fulfill({body:blob,contentType:'application/octet-stream'})
    })
    const click=name=>page.getByRole('button',{name,exact:true}).first().click()
    const fill=(name,text)=>page.getByLabel(name,{exact:true}).fill(text)
    await page.goto(base+'/studio/',{waitUntil:'domcontentloaded'})
    await page.getByText('登录后可加密同步').click()
    await page.getByRole('button',{name:'使用 Google 账号登录'}).waitFor()
    await fill('邮箱地址','sample@example.invalid')
    await fill('密码',randomUUID())
    await click('立即登录')
    await page.getByText('加密同步',{exact:true}).waitFor()
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth))
    return {page,click,fill}
  }
  try{
    const a=await device(1400)
    await a.fill('分身的名字','阿兰')
    await a.click('建立档案，添加资料')
    await a.page.getByText('从聊天记录学习').click()
    await a.fill('聊天片段','小林：到家了吗？\n阿兰：到啦，你早点歇着。')
    await a.page.locator('.us-import-chat select').selectOption({label:'阿兰'})
    await a.click('加入待确认（1）')
    await a.click('确认记住')
    await a.click('我的分身')
    await a.click('加密同步')
    await a.click('首次上传')
    await a.fill('档案密码',pwd)
    await a.fill('再输入一次',pwd)
    await a.click('加密上传')
    await a.page.getByText(/已同步至第 1 版/).waitFor()
    const b=await device(390)
    await b.click('加密同步')
    await b.click('取回档案')
    await b.fill('档案密码',pwd)
    await b.click('解密到本机')
    await b.page.getByText(/已同步至第 1 版/).waitFor()
    await b.click('关闭')
    await b.click('整理资料')
    await b.page.getByText('到啦，你早点歇着。').waitFor()
    await b.click('暂停使用')
    await b.click('我的分身')
    await b.click('加密同步')
    await b.click('同步更改')
    await b.fill('档案密码',pwd)
    await b.click('合并并同步')
    await b.page.getByText(/已同步至第 2 版/).waitFor()
    await b.click('删除云端')
    await b.fill('档案密码',pwd)
    await b.click('确认删除云端副本')
    await b.page.getByText(/云端副本已删除/).waitFor()
    assert.equal(blob,null)
    assert.deepEqual(errors,[])
    console.log('PASS hosted studio, synthetic login, human review, encrypted desktop → mobile restore, suspend, update, delete')
  }finally{
    if(errors.length)console.error(errors)
    for(const ctx of browser.contexts())for(const p of ctx.pages()){
      if(process.exitCode||!blob&&head)continue
      const alert=await p.locator('[role=alert]').allInnerTexts()
      if(alert.length)console.log(alert)
    }
    await browser.close()
  }
})().catch(err=>{console.error(err);process.exitCode=1})
