import React from 'react'
import {createRoot} from 'react-dom/client'
import {BrowserRouter,Routes,Route,Link,Navigate} from 'react-router-dom'
import i18n from 'i18next'
import {initReactI18next} from 'react-i18next'
import {AuthProvider,useAuth} from '../../src/contexts/AuthContext'
import '../../src/index.css'
import Studio from '../../src/reunion/Studio'
import {Menu} from 'lucide-react'
import Logo from '../../src/components/common/Logo'
import {HelmetProvider} from 'react-helmet-async'
import zh from '../../src/i18n/locales/zh-CN/translation.json'
import en from '../../src/i18n/locales/en/translation.json'
import HomePage from '../../src/pages/HomePage'
import LoginPage from '../../src/pages/LoginPage'
import RegisterPage from '../../src/pages/RegisterPage'

i18n.use(initReactI18next).init({lng:'zh-CN',resources:{'zh-CN':{translation:zh},en:{translation:en}}})
export function Home(){
  const {user}=useAuth()
  const [opened,setOpened]=React.useState(false)
  const outside='https://www.uploadsoul.com'
  return <HelmetProvider>
    <div className="soul-centered"><header>
      <a className="logo" href="/"><Logo size="md"/></a>
      <nav className={opened?'open':''} id="home-menu" onClick={()=>setOpened(false)}>
        <Link to="/studio/">我的数字分身</Link>
        <a href={outside+'/companion'}>情感陪伴</a><a href={outside+'/virtual-pet'}>虚拟宠物</a>
        <a href={outside+'/virtual-love'}>虚拟恋人</a><a href={outside+'/digital-immortality'}>数字永生</a>
        <a href={outside+'/digital-rebirth'}>数字重生</a><a href="#explore">留痕 ﹀</a>
      </nav>
      <div className="user">
        <a href={outside+'/en/'}>EN</a>
        {user?<a className="sign" href={outside+'/dashboard'}>我的账号</a>:<a className="sign" href={outside+'/login'}>登录 / 注册</a>}
        <button type="button" id="menu" aria-label="导航" aria-expanded={opened} aria-controls="home-menu" onClick={()=>setOpened(!opened)}><Menu size={23}/></button>
      </div>
    </header></div>
    <HomePage/>
  </HelmetProvider>
}
export function Account({register=false}){
  const {session}=useAuth()
  if(session)return <Navigate to="/studio/" replace/>
  return register?<RegisterPage/>:<LoginPage standalone/>
}
createRoot(document.getElementById('root')).render(<BrowserRouter><AuthProvider><Routes>
  <Route path="/" element={<Home/>}/>
  <Route path="/studio/home" element={<Home/>}/>
  <Route path="/login" element={<Account/>}/>
  <Route path="/studio/login" element={<Account/>}/>
  <Route path="/register" element={<Account register/>}/>
  <Route path="/dashboard" element={<Navigate to="/studio" replace/>}/>
  <Route path="*" element={<Studio/>}/>
</Routes></AuthProvider></BrowserRouter>)
