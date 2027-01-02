import { Guide } from './Guide'
import { LanguageProvider, LanguageSwitch, useLanguage } from './Language'
import React, { useEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import './style.css'
import './guide.css'
import { type Candidate, type Change } from './report'
import { ResultsHeading, DifferenceDetail, names } from './Results'
import { TreeView, UnifiedView } from './DiffViews'
import { Directories } from './Directories'
import { XmlTools } from './XmlTools'
import { XsdValidation } from './XsdValidation'
import { MergePanel } from './MergePanel'

type SourceLine = { number: number; text: string; mark: {start:number;end:number}|null }
type Profile = { name: string; key: string; autoKey: boolean; ignore: boolean; ignoreComments?: boolean; ignoredAttributes?: string; ignoredElements?: string; ignoredXPath?: string }
const profilesKey = 'xmlComparator.profiles.v1'
function readProfiles(): Profile[] {
  try {
    const data: unknown = JSON.parse(localStorage.getItem(profilesKey) ?? '[]')
    return Array.isArray(data) ? data.filter((p): p is Profile =>
      p && typeof p.name === 'string' && typeof p.key === 'string' && typeof p.autoKey === 'boolean' && typeof p.ignore === 'boolean')
      .map(p=>({...p,ignoreComments:typeof p.ignoreComments==='boolean' ? p.ignoreComments : false,
        ignoredAttributes:typeof p.ignoredAttributes==='string' ? p.ignoredAttributes : '',
        ignoredElements:typeof p.ignoredElements==='string' ? p.ignoredElements : '',
        ignoredXPath:typeof p.ignoredXPath==='string' ? p.ignoredXPath : ''})) : []
  } catch { return [] }
}
type Source = { name: string; value: string | File }
const beforeExample = '<catalogue>\n  <produit id="A" prix="10"/>\n  <produit id="B" prix="20"/>\n  <produit id="C" prix="30"/>\n</catalogue>'
const afterExample = '<catalogue>\n  <produit id="B" prix="20"/>\n  <produit id="C" prix="30"/>\n  <produit id="A" prix="12"/>\n</catalogue>'

const englishBefore='<catalog>\n  <product id="A" price="10"/>\n  <product id="B" price="20"/>\n  <product id="C" price="30"/>\n</catalog>'
const englishAfter='<catalog>\n  <product id="B" price="20"/>\n  <product id="C" price="30"/>\n  <product id="A" price="12"/>\n</catalog>'

function guideTopic() {
  const match=location.hash.match(/^#guide(?:\/([a-z-]+))?$/)
  return match ? match[1] || 'start' : null
}

function App() {
  const { t, en, msg } = useLanguage()
  const [topic,setTopic]=useState(guideTopic)
  const returnTo=useRef<HTMLElement|null>(null)
  const guideOpen=topic!==null
  useEffect(()=>{
    const update=()=>{
      if(!guideOpen && guideTopic()) {
        returnTo.current=document.querySelector<HTMLElement>('.guide-help:focus, header .guide-link:focus')
      }
      setTopic(guideTopic())
    }
    window.addEventListener('hashchange',update)
    return ()=>window.removeEventListener('hashchange',update)
  },[guideOpen])
  useEffect(()=>{
    document.title=guideOpen ? t('Guide des fonctionnalités')+' · xmlComparator' : 'xmlComparator'
  },[guideOpen,en])
  useEffect(()=>{
    if(guideOpen) {
      const current=document.getElementById('topic-'+topic) ?? document.getElementById('topic-start')
      current?.focus({preventScroll:true})
      window.scrollTo(0,0)
    } else if(returnTo.current) {
      returnTo.current.focus()
      returnTo.current.scrollIntoView({block:'center'})
      returnTo.current=null
    }
  },[topic])
  const [left,setLeft]=useState<Source>({name:'Document de départ',value:''})
  const [right,setRight]=useState<Source>({name:'Nouveau document',value:''})
  const [key,setKey]=useState('id'), [autoKey,setAutoKey]=useState(true), [ignore,setIgnore]=useState(true)
  const [ignoreComments,setIgnoreComments]=useState(false), [ignoredAttributes,setIgnoredAttributes]=useState(''), [ignoredElements,setIgnoredElements]=useState('')
  const [ignoredXPath,setIgnoredXPath]=useState('')
  const [exclusionCounts,setExclusionCounts]=useState<{before:number;after:number}|null>(null)
  const [changes,setChanges]=useState<Change[] | null>(null), [selected,setSelected]=useState(0)
  const [busy,setBusy]=useState(false), [progress,setProgress]=useState(''), [cancelled,setCancelled]=useState(false), [error,setError]=useState(''), [filter,setFilter]=useState('all')
  const [view,setView]=useState<'side'|'unified'|'tree'>('side')
  const [showDirectories,setShowDirectories]=useState(false)
  const [showTools,setShowTools]=useState(false)
  const [showXsd,setShowXsd]=useState(false)
  const [showMerge,setShowMerge]=useState(false)
  const [withoutSourceSnippets,setWithoutSourceSnippets]=useState(false)
  const [entriesCollapsed,setEntriesCollapsed]=useState(false)
  const [profiles,setProfiles]=useState<Profile[]>(readProfiles)
  const [profileName,setProfileName]=useState('')
  const [profileMessage,setProfileMessage]=useState('')
  const worker=useRef<Worker | null>(null)
  const [lines,setLines]=useState<{left: SourceLine[]; right: SourceLine[]}>({left:[],right:[]})
  const [lineCounts,setLineCounts]=useState<number[]>([0,0])
  const [lineStart,setLineStart]=useState<[number,number]>([1,1])
  const [candidateFocus,setCandidateFocus]=useState<{side:'left'|'right'; line:number; offset:number}|null>(null)
  const requestId=useRef(0)
  const leftScroll=useRef<HTMLDivElement>(null)
  const rightScroll=useRef<HTMLDivElement>(null)
  const firstDifference=useRef<HTMLDivElement>(null)
  useEffect(() => () => worker.current?.terminate(), [])
  const reset = () => { setEntriesCollapsed(false); worker.current?.terminate(); worker.current=null; setBusy(false); setProgress(''); setCancelled(false); setChanges(null); setSelected(0); setError(''); setLines({left:[],right:[]}); setLineCounts([0,0]); setLineStart([1,1]); setCandidateFocus(null); setExclusionCounts(null) }
  const keyParts=key.split('\n').map(s=>s.trim()).filter(Boolean)
  const validKey=keyParts.length>0 && new Set(keyParts).size===keyParts.length && !keyParts.some(k=>ignoredAttributes.split('\n').map(s=>s.trim()).includes(k))
  const rules={ignoreComments,ignoreAttributes:ignoredAttributes.split('\n').map(s=>s.trim()).filter(Boolean),ignoreElements:ignoredElements.split('\n').map(s=>s.trim()).filter(Boolean),ignoreXPath:ignoredXPath.trim()}
  const rulesJson=JSON.stringify(rules)
  const compare=(sourceLeft:Source=left,sourceRight:Source=right,preview=false) => {
    reset();
    setFilter('all'); setSelected(0)
    if (preview && !rules.ignoreXPath) { setError('Saisissez une expression XPath à prévisualiser.'); return }
    if (!autoKey && !keyParts.length) { setError("Indiquez un attribut identifiant."); return }
    if (!autoKey && new Set(keyParts).size!==keyParts.length) { setError('La clé contient plusieurs fois le même attribut.'); return }
    if (!autoKey && keyParts.some(k=>rules.ignoreAttributes.includes(k))) { setError('L’attribut d’identification est exclu.'); return }
    setBusy(true); setProgress('Préparation du traitement…')
    const w=new Worker(new URL('./worker.ts', import.meta.url), {type:'module'}); worker.current=w
    w.onmessage=(event) => {
      if (worker.current !== w) return
      if(event.data.type === 'window') {
        if (event.data.request === requestId.current) setLines({left:event.data.left,right:event.data.right})
        return
      }
      if(event.data.type === 'progress') { setProgress(event.data.message); return }
      if(event.data.type === 'error') {
        setError(event.data.error); setBusy(false); w.terminate(); worker.current=null
      } else if (preview) {
        setExclusionCounts(event.data.counts); setBusy(false); w.terminate(); worker.current=null
      } else {
        setChanges(event.data.changes); setExclusionCounts(event.data.counts); setLineCounts(event.data.lineCounts); setBusy(false)
      }
    }
    w.onerror=(event) => { if (worker.current !== w) return; setError(event.message); setBusy(false); w.terminate(); worker.current=null }
    w.postMessage({before:sourceLeft.value,after:sourceRight.value,key:autoKey ? '' : key.trim(),ignoreWhitespace:ignore,exclusions:rulesJson})
  }
  const visible=useMemo(()=>filter==='all' ? changes ?? [] : (changes ?? []).filter(c=>c.kind===filter),[changes,filter])
  const current=visible[Math.min(selected, Math.max(0,visible.length-1))]
  useEffect(() => {
    const navigate=(event:KeyboardEvent) => {
      if (guideOpen || !event.altKey || !visible.length || (event.key!=='ArrowDown' && event.key!=='ArrowUp')) return
      event.preventDefault()
      const delta=event.key==='ArrowDown' ? 1 : -1
      setSelected(previous => (previous + delta + visible.length) % visible.length)
    }
    window.addEventListener('keydown',navigate)
    return () => window.removeEventListener('keydown',navigate)
  },[visible.length,guideOpen])
  const syncScroll=(side:'left'|'right', event:React.UIEvent<HTMLDivElement>) => {
    const other=side==='left' ? rightScroll.current : leftScroll.current
    if (other && (other.scrollTop!==event.currentTarget.scrollTop || other.scrollLeft!==event.currentTarget.scrollLeft)) {
      other.scrollTop=event.currentTarget.scrollTop
      other.scrollLeft=event.currentTarget.scrollLeft
    }
  }
  useEffect(() => {
    if (!changes || !worker.current) return
    const request = ++requestId.current
    worker.current.postMessage({type:'window',left:lineStart[0],right:lineStart[1],request,
      leftFocus:candidateFocus?.side==='left' ? candidateFocus : {line:current?.before_line,offset:current?.before_offset},
      rightFocus:candidateFocus?.side==='right' ? candidateFocus : {line:current?.after_line,offset:current?.after_offset}})
  },[changes,lineStart,current?.before_line,current?.after_line,current?.before_offset,current?.after_offset,candidateFocus])
  const showSourceLines = (change: Change | undefined) => {
    setCandidateFocus(null)
    if (change) setLineStart([Math.max(1,(change.before_line ?? 1)-5),Math.max(1,(change.after_line ?? 1)-5)])
    leftScroll.current?.scrollTo(0,0)
    rightScroll.current?.scrollTo(0,0)
  }
  useEffect(() => { showSourceLines(current) },[current])
  useEffect(() => {
    if (!candidateFocus || view!=='side') return
    const target=candidateFocus.side==='left' ? leftScroll.current : rightScroll.current
    target?.focus({preventScroll:true}); target?.scrollIntoView({block:'nearest'})
  },[candidateFocus,view])
  const showCandidate=(side:'left'|'right', candidate:Candidate) => {
    setView('side'); setCandidateFocus({side,line:candidate.line,offset:candidate.offset})
    setLineStart(([left,right])=>side==='left' ? [Math.max(1,candidate.line-5),right] : [left,Math.max(1,candidate.line-5)])
  }
  const moveWindow=(delta:number) => setLineStart(([a,b]) => [
    Math.max(1,Math.min(lineCounts[0],a+delta)),
    Math.max(1,Math.min(lineCounts[1],b+delta))
  ])
  const goToFirstDifference=() => {
    setFilter('all')
    setSelected(0)
    setView('side')
    // Pagination may have moved the window while the first item stayed selected.
    showSourceLines(changes?.[0])
    requestAnimationFrame(()=>firstDifference.current?.scrollIntoView({block:'start'}))
  }
  const saveProfile=() => {
    const name=profileName.trim()
    if (!name) { setProfileMessage('Saisissez un nom de profil.'); return }
    if (!autoKey && !validKey) { setProfileMessage('Vérifiez les attributs de la clé et les exclusions.'); return }
    const next=[...profiles.filter(p=>p.name!==name),{name,key,autoKey,ignore,ignoreComments,ignoredAttributes,ignoredElements,ignoredXPath}].sort((a,b)=>a.name.localeCompare(b.name))
    try { localStorage.setItem(profilesKey,JSON.stringify(next)); setProfiles(next); setProfileMessage('Profil enregistré sur cet appareil.') }
    catch { setProfileMessage('Impossible d’enregistrer le profil dans ce navigateur.') }
  }
  const applyProfile=(name:string) => {
    const profile=profiles.find(p=>p.name===name)
    if (!profile) return
    reset(); setProfileName(profile.name); setKey(profile.key); setAutoKey(profile.autoKey); setIgnore(profile.ignore); setIgnoreComments(profile.ignoreComments ?? false); setIgnoredAttributes(profile.ignoredAttributes ?? ''); setIgnoredElements(profile.ignoredElements ?? ''); setIgnoredXPath(profile.ignoredXPath ?? '')
    setProfileMessage('Profil chargé.')
  }
  const deleteProfile=() => {
    const next=profiles.filter(p=>p.name!==profileName.trim())
    try { localStorage.setItem(profilesKey,JSON.stringify(next)); setProfiles(next); setProfileName(''); setProfileMessage('Profil supprimé.') }
    catch { setProfileMessage('Impossible de supprimer le profil dans ce navigateur.') }
  }
  const displayName=(source:Source)=>source.value instanceof File ? source.name : msg(source.name)
  const previewCounts=exclusionCounts && (en
    ? `XPath matches ${exclusionCounts.before} node${exclusionCounts.before===1?'':'s'} in the original version and ${exclusionCounts.after} in the new version.`
    : `XPath sélectionne ${exclusionCounts.before} nœud(s) dans la version de départ et ${exclusionCounts.after} dans la nouvelle version.`)
  const input=(source:Source,set:(s:Source)=>void,label:string) => <section className="source">
    <div className="source-title"><span>{msg(label)}</span><span className="source-name">{displayName(source)}</span></div>
    <div className="drop" onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault(); const f=e.dataTransfer.files[0]; if(f){reset();set({name:f.name,value:f})}}}>
      <div className="drop-icon">↥</div><strong>{t("Déposez un fichier XML ici")}</strong><small>{t("ou sélectionnez un fichier sur votre appareil")}</small>
      <label className="file-button">{t("Choisir un fichier")}<input type="file" aria-label={`${t("Choisir un fichier")} — ${msg(label)}`} accept=".xml,text/xml,application/xml" onChange={e=>{const f=e.currentTarget.files?.[0];e.currentTarget.value='';if(f){reset();set({name:f.name,value:f})}}}/></label>
    </div>
    <label className="paste-label">{t("Ou collez votre XML")}<textarea aria-label={`${t("XML à coller")} — ${msg(label)}`} spellCheck={false} value={typeof source.value==='string'?source.value:''} placeholder={t("<racine>…</racine>")} onChange={e=>{reset();set({name:label,value:e.target.value})}}/></label>
  </section>
  return <main id="compare"><header><div className="brand"><div className="mark">〈/〉</div><div><strong>xmlComparator</strong><small>{t("COMPARAISON STRUCTURELLE")}</small></div></div><div className="header-actions"><span className="privacy">● &nbsp;{t("Traitement local")}</span>
    <a className="guide-link" href={guideOpen?"#compare":"#guide"}>{guideOpen?t("Retour au comparateur"):t("Guide des fonctionnalités")}</a>
    <LanguageSwitch/>
    {!guideOpen && <button className="secondary" onClick={()=>{reset();setLeft({name:en?'before.xml':'avant.xml',value:en?englishBefore:beforeExample});setRight({name:en?'after.xml':'après.xml',value:en?englishAfter:afterExample})}}>{t("Charger un exemple")}</button>}</div></header>
  {guideOpen && <Guide topic={topic}/>}
  <div className="content" hidden={guideOpen}><div className="intro"><span className="eyebrow">{t("COMPARAISON XML")}</span><h1>{t("Voyez ce qui a changé")}<span>.</span></h1><p>{t("Comparez vos fichiers XML et retrouvez les différences importantes, en toute simplicité.")}</p></div>
  <div className={`entry-stack ${entriesCollapsed?'collapsed':''}`}>
  {changes&&<div className="entry-actions"><button className="secondary" aria-expanded={!entriesCollapsed} onClick={()=>{setEntriesCollapsed(!entriesCollapsed);if(!entriesCollapsed)requestAnimationFrame(()=>firstDifference.current?.scrollIntoView({block:'start'}))}}>{entriesCollapsed?t("Afficher les fichiers et réglages"):t("Replier les entrées")}</button></div>}
  <div className="entry-content">
  <div className="directory-toggle"><button className="secondary" aria-expanded={showDirectories} onClick={()=>setShowDirectories(!showDirectories)}>{showDirectories ? t("Masquer la comparaison de dossiers") : t("Comparer des dossiers")}</button></div>
  {showDirectories && <Directories keyName={autoKey ? '' : key.trim()} validKey={autoKey || validKey} ignoreWhitespace={ignore} exclusions={rulesJson} onOpen={(a,b)=>{
    const sourceLeft={name:a.name,value:a}, sourceRight={name:b.name,value:b}
    setLeft(sourceLeft); setRight(sourceRight); compare(sourceLeft,sourceRight)
  }}/>}
  <div className="sources">{input(left,setLeft,"Version de départ")}{input(right,setRight,"Nouvelle version")}</div>
  <div className="settings"><label>{t("Identification")} <select value={autoKey ? 'auto' : 'manual'} onChange={e=>{reset();setAutoKey(e.target.value==='auto')}}><option value="auto">{t("Automatique")}</option><option value="manual">{t("Attribut personnalisé")}</option></select></label>{!autoKey&&<label>{t("Attributs de la clé")}<textarea rows={2} className="key-input" aria-label={t("Attribut identifiant")} value={key} onChange={e=>{reset();setKey(e.target.value)}} placeholder={'id\ncode'}/></label>}<label className="check"><input type="checkbox" checked={ignore} onChange={e=>{reset();setIgnore(e.target.checked)}}/> {t("Ignorer l’indentation")}</label><div className="settings-spacer"/>{busy?<button className="secondary" onClick={()=>{reset();setCancelled(true)}}>{t("Annuler")}</button>:<button className="primary" onClick={()=>compare()}>{t("Comparer les fichiers")} <span>→</span></button>}</div>
  <div className="directory-toggle"><button className="secondary" aria-expanded={showTools} onClick={()=>setShowTools(!showTools)}>{showTools ? t("Masquer les outils XML") : t("Recherche XPath et formatage")}</button></div>
  {showTools && <XmlTools left={left} right={right} onUse={(side,value)=>{reset();if(side==='left')setLeft({name:"XML formaté",value});else setRight({name:"XML formaté",value})}}/>}
  <div className="directory-toggle"><button className="secondary" aria-expanded={showXsd} onClick={()=>setShowXsd(!showXsd)}>{showXsd ? t("Masquer la validation XSD") : t("Validation XSD")}</button></div>
  {showXsd && <XsdValidation left={left} right={right}/>}
  <details className="rules">
    <summary>{t("Règles d’exclusion")}</summary>
    <p>{t("Les noms qualifiés utilisent la forme")} <code>{t("{URI}nom")}</code>{t(". Un nom par ligne. Exclure un identifiant peut modifier les associations.")}</p>
    <div className="rule-fields"><label>{t("Attributs à ignorer")}<textarea aria-label={t("Attributs à ignorer")} value={ignoredAttributes} onChange={e=>{reset();setIgnoredAttributes(e.target.value)}} placeholder={'timestamp\nupdatedAt'}/></label>
    <label>{t("Éléments à ignorer")}<textarea aria-label={t("Éléments à ignorer")} value={ignoredElements} onChange={e=>{reset();setIgnoredElements(e.target.value)}} placeholder={'audit\nmetadata'}/></label></div>
    <label>{t("Exclusion XPath")} <input aria-label={t("Exclusion XPath")} value={ignoredXPath} onChange={e=>{reset();setIgnoredXPath(e.target.value)}} placeholder={t("//audit ou //@timestamp")}/></label>
    <p>{t("Les clés composées utilisent un attribut par ligne. L’expression sélectionne des éléments ou des attributs. Les préfixes sont résolus depuis chaque racine.")}</p>
    <button className="secondary" disabled={busy} onClick={()=>compare(left,right,true)}>{t("Aperçu XPath")}</button>
    {exclusionCounts&&<p role="status">{previewCounts}</p>}
    <label className="check"><input type="checkbox" checked={ignoreComments} onChange={e=>{reset();setIgnoreComments(e.target.checked)}}/> {t("Ignorer les commentaires")}</label>
  </details>
  <section className="profiles" aria-label={t("Profils de comparaison")}>
    <strong>{t("Profils")}</strong>
    <label>{t("Charger")} <select aria-label={t("Charger un profil")} value="" onChange={e=>applyProfile(e.target.value)}><option value="">{t("Choisir un profil")}</option>{profiles.map(p=><option key={p.name} value={p.name}>{p.name}</option>)}</select></label>
    <label>{t("Nom")} <input aria-label={t("Nom du profil")} value={profileName} onChange={e=>setProfileName(e.target.value)} placeholder={t("Mon profil")}/></label>
    <button className="secondary" onClick={saveProfile}>{t("Enregistrer")}</button>
    <button className="secondary" onClick={deleteProfile} disabled={!profiles.some(p=>p.name===profileName.trim())}>{t("Supprimer")}</button>
    <span role="status">{msg(profileMessage)}</span>
  </section>
  </div></div>
  {busy&&<div className="notice" role="status">{msg(progress)}</div>}
  {cancelled&&<div className="notice" role="status">{t("Traitement annulé. Aucun résultat n’a été produit.")}</div>}
  {error&&<div className="notice error" role="alert">{msg(error)}</div>}
  {changes&&<section className="results">{exclusionCounts&&<div className="notice">{previewCounts}</div>}
    <ResultsHeading automaticKey={autoKey} report={{changes,options:{
      key:autoKey ? 'automatique' : key.trim(),
      ignoreWhitespace:ignore,ignoreComments,
      ignoreAttributes:rules.ignoreAttributes.join('\n'),
      ignoreElements:rules.ignoreElements.join('\n'),
      ignoreXPath:rules.ignoreXPath
    }}} onFirst={goToFirstDifference} onError={setError}
      withoutSourceSnippets={withoutSourceSnippets} setWithoutSourceSnippets={setWithoutSourceSnippets}/>
  <div className="merge-toggle"><button className="secondary" aria-expanded={showMerge} onClick={()=>setShowMerge(!showMerge)}>{showMerge?t("Masquer la fusion"):t("Fusionner des différences")}</button></div>
  {showMerge&&<MergePanel keyName={autoKey ? '' : key.trim()} left={left} right={right} changes={changes} ignoreWhitespace={ignore} ignoreComments={ignoreComments} exclusions={rulesJson} onUse={value=>{reset();setRight({name:en?'merged.xml':'fusion.xml',value});setShowMerge(false)}}/>}
  {current&&<DifferenceDetail current={current} count={visible.length} selected={selected}
    onSelect={setSelected} onCandidate={showCandidate} detailRef={firstDifference}/>}
  <nav className="view-tabs" aria-label={t("Vues de comparaison")}>
    <button aria-pressed={view==='side'} onClick={()=>setView('side')}>{t("Côte à côte")}</button>
    <button aria-pressed={view==='unified'} onClick={()=>setView('unified')}>{t("Vue unifiée")}</button>
    <button aria-pressed={view==='tree'} onClick={()=>setView('tree')}>{t("Arborescence des différences")}</button>
  </nav>
  {view==='side' && <div className="source-view">
    <div className="source-view-bar"><strong>{t("Documents côte à côte")}</strong><div><button onClick={()=>moveWindow(-40)}>{t("↑ Lignes précédentes")}</button><button onClick={()=>moveWindow(40)}>{t("Lignes suivantes ↓")}</button></div></div>
    <div className="source-columns">{([['left',displayName(left),candidateFocus?.side==='left' ? candidateFocus.line : current?.before_line],['right',displayName(right),candidateFocus?.side==='right' ? candidateFocus.line : current?.after_line]] as const).map(([side,name,highlight]) =>
      <div className="source-column" key={side}><div className="source-column-title">{name} <span>{side==='left' ? lineCounts[0] : lineCounts[1]} {t("lignes")}</span></div>
        <div className="source-lines" tabIndex={0} role="region" aria-label={`${t("Lignes du fichier")} ${name}`} ref={side==='left' ? leftScroll : rightScroll} onScroll={event=>syncScroll(side,event)}>{lines[side].map(line=><div key={line.number} className={line.number===highlight?'source-line highlighted':'source-line'}><span>{line.number}</span><code>{line.mark ? <>{line.text.slice(0,line.mark.start)}<mark>{line.text.slice(line.mark.start,line.mark.end)}</mark>{line.text.slice(line.mark.end)}</> : line.text || ' '}</code></div>)}</div>
      </div>
    )}</div>
    <small>{t("40 lignes affichées à la fois. Les longues lignes sont abrégées autour de la différence sélectionnée.")}</small>
  </div>}
  {view==='unified' && <UnifiedView changes={visible} selected={selected} onSelect={setSelected}/>}
  {view==='tree' && <TreeView changes={visible} selected={selected} onSelect={setSelected}/>}
  <div className="counts">{Object.entries(names).map(([kind,label])=>{
    const count=changes.filter(c=>c.kind===kind).length
    const plural=kind!=='uncertain' && (en ? count!==1 : count>1)
    return <button key={kind} aria-pressed={filter===kind} className={filter===kind?'active':''}
      onClick={()=>{setFilter(filter===kind?'all':kind);setSelected(0)}}>
      <b className={kind}>{count}</b> {msg(label)}{plural?'s':''}
    </button>
  })}</div></section>}
  <footer>{t("Vos fichiers restent sur votre appareil.")} <span>{t("xmlComparator · Outil de comparaison XML")}</span></footer></div></main>
}
createRoot(document.getElementById('root')!).render(<LanguageProvider><App/></LanguageProvider>)
