import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { translate, translateMessage, type Label } from './english'

type Language = 'fr' | 'en'
const preference = 'xmlComparator.language'
function readLanguage(): Language {
  const requested = new URLSearchParams(location.search).get('lang')
  if (requested === 'en' || requested === 'fr') return requested
  try { return localStorage.getItem(preference) === 'en' ? 'en' : 'fr' }
  catch { return 'fr' }
}

const LanguageContext = createContext<{language:Language; choose:(lang:Language)=>void} | null>(null)
export function LanguageProvider({children}:{children:ReactNode}) {
  const [language,setLanguage]=useState(readLanguage)
  useEffect(()=>{
    document.documentElement.lang=language
  },[language])
  useEffect(()=>{
    const sync=()=>setLanguage(readLanguage())
    window.addEventListener('popstate',sync)
    return ()=>window.removeEventListener('popstate',sync)
  },[])
  function choose(lang:Language) {
    setLanguage(lang)
    const url=new URL(location.href)
    url.searchParams.set('lang',lang)
    history.replaceState(history.state,'',url)
    try { localStorage.setItem(preference,lang) } catch { /* The URL still carries the preference. */ }
  }
  return <LanguageContext.Provider value={{language,choose}}>{children}</LanguageContext.Provider>
}

const unchanged=(text:string)=>text
export function useLanguage() {
  const {language,choose}=useContext(LanguageContext)!
  const en=language==='en'
  const t:(label:Label)=>string=en ? translate : unchanged
  return {en,language,choose,t,msg:en ? translateMessage : unchanged}
}

export function LanguageSwitch() {
  const {language,choose,t}=useLanguage()
  return <div className="language-switch" role="group" aria-label={t('Langue')}>
    {(['fr','en'] as const).map(lang=>
      <button key={lang} type="button" lang={lang} aria-label={lang==='fr'?'FR · Français':'EN · English'}
        onClick={()=>choose(lang)} aria-pressed={lang===language}>{lang.toUpperCase()}</button>
    )}
  </div>
}
