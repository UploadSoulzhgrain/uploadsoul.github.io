import React from 'react'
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
import LoginPage from '../../src/pages/LoginPage'
import RegisterPage from '../../src/pages/RegisterPage'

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
export function Account({register=false}){
  const {session}=useAuth()
  if(session)return <Navigate to="/studio/" replace/>
  return register?<RegisterPage/>:<LoginPage standalone/>
}
createRoot(document.getElementById('root')).render(<BrowserRouter><AuthProvider><Routes>
  <Route path="/" element={<Home/>}/>
  <Route path="/login" element={<Account/>}/>
  <Route path="/studio/login" element={<Account/>}/>
  <Route path="/register" element={<Account register/>}/>
  <Route path="/dashboard" element={<Navigate to="/studio" replace/>}/>
  <Route path="*" element={<Studio/>}/>
</Routes></AuthProvider></BrowserRouter>)
