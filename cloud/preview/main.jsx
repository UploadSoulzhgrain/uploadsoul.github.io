import React,{useState} from 'react'
import {createRoot} from 'react-dom/client'
import {BrowserRouter,Routes,Route,Link,Navigate} from 'react-router-dom'
import i18n from 'i18next'
import {initReactI18next} from 'react-i18next'
import {AuthProvider,useAuth} from '../../src/contexts/AuthContext'
import '../../src/index.css'
import Studio from '../../src/reunion/Studio'
import Logo from '../../src/components/common/Logo'
import {HelmetProvider} from 'react-helmet-async'
import zh from '../../src/i18n/locales/zh-CN/translation.json'
import en from '../../src/i18n/locales/en/translation.json'
import HomePage from '../../src/pages/HomePage'

i18n.use(initReactI18next).init({lng:'zh-CN',resources:{'zh-CN':{translation:zh},en:{translation:en}}})
export function Home(){
  const {user}=useAuth()
  return <HelmetProvider>
    <header style={{background:'#0a0a10',padding:'16px 6vw',display:'flex',alignItems:'center',justifyContent:'space-between',color:'#efdfc1'}}>
      <Link to="/"><Logo size="sm"/></Link>
      <nav style={{display:'flex',gap:'22px',fontSize:14}}>
        <Link to="/studio">我的分身</Link>
        {!user&&<Link to="/login">登录</Link>}
      </nav>
    </header>
    <HomePage/>
  </HelmetProvider>
}
export function Login(){
  const {session,signIn}=useAuth()
  const [busy,setBusy]=useState(false),[error,setError]=useState('')
  if(session)return <Navigate to="/studio" replace/>
  return <div className="us-app studio">
    <div className="studio-top"><a href="https://www.uploadsoul.com/"><Logo size="sm"/></a>
      <Link to="/studio">返回我的分身</Link></div>
    <div className="studio-grid">
      <aside style={{backgroundImage:"url('/reunion/study.png')"}}>
        <div className="studio-heading"><h2>留住熟悉的声音</h2><p>换一台设备，也能接着整理同一个人的故事。</p></div>
      </aside>
      <div className="us-panel studio-sheet"><div className="studio-scroll">
        <form className="studio-identity" onSubmit={async e=>{
          e.preventDefault()
          const values=new FormData(e.currentTarget)
          setBusy(true);setError('')
          try{
            const {error}=await signIn({email:values.get('email').trim(),password:values.get('password')})
            if(error)setError('无法登录，请检查邮箱、密码和网络。')
          }catch{setError('暂时无法登录，请稍后重试。')}
          finally{setBusy(false)}
        }}>
          <h1>登录 UploadSoul</h1>
          <p>使用原网站的邮箱账号。访客档案留在这台设备上，不会自动转入账号。</p>
          <label>邮箱<input name="email" type="email" required autoComplete="username"/></label>
          <label>账号密码<input name="password" type="password" required autoComplete="current-password"/></label>
          {error&&<p role="alert">{error}</p>}
          <button className="us-primary" disabled={busy}>{busy?'正在登录…':'登录并继续'}</button>
          <div className="studio-import"><a href="https://www.uploadsoul.com/register">注册新账号</a><Link to="/studio">先用访客模式</Link></div>
        </form>
      </div></div>
    </div>
  </div>
}
createRoot(document.getElementById('root')).render(<BrowserRouter><AuthProvider><Routes>
  <Route path="/" element={<Home/>}/>
  <Route path="/login" element={<Login/>}/>
  <Route path="*" element={<Studio/>}/>
</Routes></AuthProvider></BrowserRouter>)
