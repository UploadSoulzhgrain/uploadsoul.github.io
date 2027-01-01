import React from 'react';
import { Link } from 'react-router-dom';
import { BookOpen, Feather, Play, Sparkles, X } from 'lucide-react';
import './homepage-refined.css';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../contexts/AuthContext';
import { Helmet } from 'react-helmet-async';
import { useLocalizedNavigate } from '../hooks/useLocalizedNavigate';


const HomePage = () => {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { navigate, l } = useLocalizedNavigate();
  const dialog = React.useRef(null);
  const movie = React.useRef(null);
  const { i18n } = useTranslation();
  const zh = i18n.language.startsWith('zh');
  const storyUrl = 'https://res.cloudinary.com/dj2eotipq/video/upload/v1771177153/数字重生故事_p0brpq.mp4';
  const local = window.location.port === '5814' && ['localhost','127.0.0.1'].includes(window.location.hostname);

  const publicBrowsePaths = [
    '/companion',
    '/virtual-pet',
    '/virtual-love',
    '/digital-immortality',
    '/digital-rebirth',
    '/studio',
    '/shop',
    '/vr',
    '/all-in-one',
    '/digital-world',
    '/start-experience',
    '/digital-human-experience'
  ];

  const handleAction = (path) => {
    const localizedPath = l(path);
    const canBrowse = publicBrowsePaths.some(item => path === item || path.startsWith(`${item}/`) || path.startsWith(`${item}?`));
    if (user || canBrowse) {
      navigate(path);
    } else {
      navigate('/login', { state: { from: { pathname: localizedPath } } });
    }
  };

  // 核心功能
  const features = [
    {
      id: 'companion',
      title: t('home.features.emotionalCompanion.title'),
      desc: t('home.features.emotionalCompanion.description'),
      icon: (
        <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M4.318 6.318a4.5 4.5 0 000 6.364L12 20.364l7.682-7.682a4.5 4.5 0 00-6.364-6.364L12 7.636l-1.318-1.318a4.5 4.5 0 00-6.364 0z" />
        </svg>
      ),
      link: '/companion',
      image: 'https://images.unsplash.com/photo-1516110833967-0b5716ca1387?auto=format&fit=crop&q=80&w=1000'
    },
    {
      id: 'love',
      title: t('header.virtualLove'),
      desc: t('virtualLove.description'),
      icon: (
        <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M20.84 4.61a5.5 5.5 0 00-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 00-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 000-7.78z" />
        </svg>
      ),
      link: '/virtual-love',
      image: 'https://images.unsplash.com/photo-1518196775741-201ef597dead?auto=format&fit=crop&q=80&w=1000'
    },
    {
      id: 'pet',
      title: t('home.features.virtualPet.title'),
      desc: t('home.features.virtualPet.description'),
      icon: (
        <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M14 10h4.764a2 2 0 011.789 2.894l-3.5 7A2 2 0 0115.263 21h-4.017c-.163 0-.326-.02-.485-.06L7 20m7-10V5a2 2 0 00-2-2h-.095c-.5 0-.905.405-.905.905 0 .714-.211 1.412-.608 2.006L7 11v9m7-10h-2M7 20H5a2 2 0 01-2-2v-6a2 2 0 012-2h2.5" />
        </svg>
      ),
      link: '/virtual-pet',
      image: 'https://images.unsplash.com/photo-1552053831-71594a27632d?auto=format&fit=crop&q=80&w=1000'
    },
    {
      id: 'rebirth',
      title: t('digitalRebirth.title'),
      desc: t('digitalRebirth.description'),
      icon: (
        <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
        </svg>
      ),
      link: '/studio?new=rebirth',
      image: 'https://images.unsplash.com/photo-1451187580459-43490279c0fa?auto=format&fit=crop&q=80&w=1000'
    },
    {
      id: 'immortality',
      title: t('digitalImmortality.title'),
      desc: t('digitalImmortality.description'),
      icon: (
        <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z" />
        </svg>
      ),
      link: '/studio?new=immortality',
      image: 'https://images.unsplash.com/photo-1531297484001-80022131f5a1?auto=format&fit=crop&q=80&w=1000'
    },
    {
      id: 'shop',
      title: t('home.features.shop.title'),
      desc: t('home.features.shop.description'),
      icon: (
        <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6" />
        </svg>
      ),
      link: '/shop',
      image: '/assets/cloud_snowy_estate.png'
    }
  ];

  return (
    <div className="min-h-screen bg-tech-mesh text-white">
      <Helmet>
        <title>UploadSoul 传灵 - AI数字情感陪伴平台 | 首页</title>
        <meta name="description" content="为自己或珍爱的人保存照片、声音和故事，创建可交流的数字分身。" />
      </Helmet>
      <section className="soul-hero" aria-labelledby="soul-label">
        <div className="soul-copy">
          <h1 id="soul-label">UploadSoul <span>传灵</span></h1>
          <p className="soul-line">{zh?'用照片、声音和故事，留下一个能对话的数字分身。':'Create a digital likeness from photos, voices and memories. Talk together again.'}</p>
          <div className="soul-actions">
            <Link className="soul-main" to={l('/studio')}><Sparkles size={19}/>{zh?'开启数字分身':'Get started'}</Link>
            <button type="button" onClick={()=>{dialog.current.showModal();movie.current.play().catch(()=>{})}}><span><Play size={14} fill="currentColor"/></span>{zh?'观看短片':'Watch the film'}</button>
          </div>
          <div className="soul-stories">
            <Link to={l('/our-stories')}><BookOpen size={16}/>{t('home.features.warmStories.title')}</Link>
            <Link to={l('/founder-column')}><Feather size={16}/>{t('home.features.founderColumn.title')}</Link>
          </div>
        </div>
        <div className="soul-caption"><blockquote>{t('home.hero.founderQuote')}</blockquote><small>{t('home.hero.founderLabel')}</small></div>
      </section>
      <dialog ref={dialog} className="video-demo-section soul-film" aria-label={t('home.videoDemo.title')}
        onClose={()=>movie.current.pause()} onClick={e=>{if(e.target===dialog.current)dialog.current.close()}}>
        <button aria-label={zh?'关闭':'Close'} onClick={()=>dialog.current.close()}><X size={22}/></button>
        <video ref={movie} muted loop playsInline controls preload="none">
          {local&&<source src="/__reunion/story" type="video/mp4"/>}
          <source src={storyUrl} type="video/mp4"/>
          {t('home.videoDemo.playHint')}
        </video>
      </dialog>
      {/* 功能区 - 极简卡片 */}
      <section className="py-24 px-4">
        <div className="max-w-6xl mx-auto">
          {/* 标题 */}
          <div className="text-center mb-16">
            <h2 className="text-3xl md:text-4xl font-semibold mb-4">{t('home.features.title')}</h2>
            <p className="text-white/50 max-w-xl mx-auto">{t('home.features.description')}</p>
          </div>

          {/* 功能网格 */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 auto-rows-fr">
            {features.map((feature, index) => (
              <button type="button"
                key={feature.id}
                onClick={() => handleAction(feature.link)}
                className={`card-premium text-left relative overflow-hidden group cursor-pointer flex flex-col p-8 transition-all hover:bg-white/5 ${index === 0 ? 'md:col-span-2 lg:col-span-1' : ''}`}
              >
                {/* Image Background Layer */}
                <div className="absolute inset-0 z-0">
                  <img
                    src={feature.image}
                    alt=""
                    className="w-full h-full object-cover opacity-[0.08] blur-[1px] transition-all duration-700 group-hover:scale-110 group-hover:opacity-[0.15]"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-gray-950 via-transparent to-transparent opacity-40" />
                </div>

                <div className="relative z-10 flex-1 flex flex-col">
                  {/* 图标 */}
                  <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-amber-500/20 to-orange-500/20 flex items-center justify-center mb-6 text-amber-500 group-hover:text-amber-400 transition-colors">
                    {feature.icon}
                  </div>

                  {/* 标题 */}
                  <h3 className="text-xl font-semibold mb-3 group-hover:text-amber-500 transition-all">
                    {feature.title}
                  </h3>

                  {/* 描述 */}
                  <p className="text-white/50 text-sm leading-relaxed line-clamp-2">
                    {feature.desc}
                  </p>

                  {/* 箭头 - Pushed to bottom */}
                  <div className="mt-auto pt-8 flex items-center text-white/30 group-hover:text-amber-500 transition-colors">
                    <span className="text-sm">{t('common.startExperience')}</span>
                    <svg className="w-4 h-4 ml-2 transform group-hover:translate-x-1 transition-transform" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                    </svg>
                  </div>
                </div>
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* 底部快捷入口 */}
      <section className="py-12 px-4 border-t border-white/5">
        <div className="max-w-4xl mx-auto flex flex-wrap justify-center gap-3">
          {[
            { to: '/shop', label: t('header.shop'), icon: '🛒', protected: true },
            { to: '/vr', label: t('home.features.vrExperience.title'), icon: '🥽', protected: true },
            { to: '/about', label: t('header.about'), icon: '📖', protected: false },
            { to: '/register', label: t('home.cta.freeRegister'), icon: '✨', protected: true }
          ].map((item) => (
            <button
              key={item.to}
              onClick={() => item.protected ? handleAction(item.to) : navigate(l(item.to))}
              className="px-5 py-2.5 rounded-full border border-white/10 text-white/60 hover:text-white hover:border-white/30 hover:bg-white/5 transition-all text-sm flex items-center gap-2 focus:outline-none"
            >
              <span>{item.icon}</span>
              <span>{item.label}</span>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
};

export default HomePage;
