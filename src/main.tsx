import React, { useEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import './style.css'
import { renderReport, summarizeChanges, type Candidate, type Change } from './report'
import { CandidateReview } from './CandidateReview'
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
const names: Record<string,string> = { added: 'Ajout', removed: 'Suppression', modified: 'Modification', moved: 'Déplacement', uncertain: 'À vérifier' }

function App() {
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
  useEffect(() => () => worker.current?.terminate(), [])
  const reset = () => { worker.current?.terminate(); worker.current=null; setBusy(false); setProgress(''); setCancelled(false); setChanges(null); setSelected(0); setError(''); setLines({left:[],right:[]}); setLineCounts([0,0]); setLineStart([1,1]); setCandidateFocus(null); setExclusionCounts(null) }
  const keyParts=key.split('\n').map(s=>s.trim()).filter(Boolean)
  const validKey=keyParts.length>0 && new Set(keyParts).size===keyParts.length && !keyParts.some(k=>ignoredAttributes.split('\n').map(s=>s.trim()).includes(k))
  const rules={ignoreComments,ignoreAttributes:ignoredAttributes.split('\n').map(s=>s.trim()).filter(Boolean),ignoreElements:ignoredElements.split('\n').map(s=>s.trim()).filter(Boolean),ignoreXPath:ignoredXPath.trim()}
  const rulesJson=JSON.stringify(rules)
  const compare=(sourceLeft:Source=left,sourceRight:Source=right,preview=false) => {
    reset();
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
  const summary=useMemo(()=>summarizeChanges(changes ?? []),[changes])
  const visible=(changes ?? []).filter(c=>filter==='all'||c.kind===filter)
  const current=visible[Math.min(selected, Math.max(0,visible.length-1))]
  useEffect(() => {
    const navigate=(event:KeyboardEvent) => {
      if (!event.altKey || !visible.length || (event.key!=='ArrowDown' && event.key!=='ArrowUp')) return
      event.preventDefault()
      const delta=event.key==='ArrowDown' ? 1 : -1
      setSelected(previous => (previous + delta + visible.length) % visible.length)
    }
    window.addEventListener('keydown',navigate)
    return () => window.removeEventListener('keydown',navigate)
  },[visible.length])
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
  useEffect(() => {
    setCandidateFocus(null)
    if (current) setLineStart([Math.max(1,(current.before_line ?? 1)-5),Math.max(1,(current.after_line ?? 1)-5)])
  },[current])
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
  const exportReport=(format:'json'|'xml'|'html') => {
    try {
      const text=renderReport({ options:{key:autoKey ? 'automatique' : key.trim(),ignoreWhitespace:ignore,ignoreComments,ignoreAttributes:rules.ignoreAttributes.join('\n'),ignoreElements:rules.ignoreElements.join('\n'),ignoreXPath:rules.ignoreXPath}, changes:changes ?? [] },format)
      const mime={json:'application/json',xml:'application/xml',html:'text/html'}[format]
      const url=URL.createObjectURL(new Blob([text],{type:`${mime};charset=utf-8`}))
      const a=document.createElement('a'); a.href=url; a.download=`comparaison.${format}`; a.click()
      setTimeout(()=>URL.revokeObjectURL(url),1000)
    } catch (e) { setError(e instanceof Error ? e.message : String(e)) }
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
  const input=(source:Source,set:(s:Source)=>void,label:string) => <section className="source">
    <div className="source-title"><span>{label}</span><span className="source-name">{source.name}</span></div>
    <div className="drop" onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault(); const f=e.dataTransfer.files[0]; if(f){reset();set({name:f.name,value:f})}}}>
      <div className="drop-icon">↥</div><strong>Déposez un fichier XML ici</strong><small>ou sélectionnez un fichier sur votre appareil</small>
      <label className="file-button">Choisir un fichier<input type="file" aria-label={`Choisir un fichier — ${label}`} accept=".xml,text/xml,application/xml" onChange={e=>{const f=e.target.files?.[0];if(f){reset();set({name:f.name,value:f})}}}/></label>
    </div>
    <label className="paste-label">Ou collez votre XML<textarea aria-label={`XML à coller — ${label}`} spellCheck={false} value={typeof source.value==='string'?source.value:''} placeholder="<racine>…</racine>" onChange={e=>{reset();set({name:label,value:e.target.value})}}/></label>
  </section>
  return <main><header><div className="brand"><div className="mark">〈/〉</div><div><strong>xmlComparator</strong><small>COMPARAISON STRUCTURELLE</small></div></div><div className="header-actions"><span className="privacy">● &nbsp;Traitement local</span><button className="secondary" onClick={()=>{reset();setLeft({name:'avant.xml',value:beforeExample});setRight({name:'après.xml',value:afterExample})}}>Charger un exemple</button></div></header>
  <div className="content"><div className="intro"><span className="eyebrow">COMPARAISON XML</span><h1>Voyez ce qui a changé<span>.</span></h1><p>Comparez vos fichiers XML et retrouvez les différences importantes, en toute simplicité.</p></div>
  <div className="directory-toggle"><button className="secondary" aria-expanded={showDirectories} onClick={()=>setShowDirectories(!showDirectories)}>{showDirectories ? 'Masquer la comparaison de dossiers' : 'Comparer des dossiers'}</button></div>
  {showDirectories && <Directories keyName={autoKey ? '' : key.trim()} validKey={autoKey || validKey} ignoreWhitespace={ignore} exclusions={rulesJson} onOpen={(a,b)=>{
    const sourceLeft={name:a.name,value:a}, sourceRight={name:b.name,value:b}
    setLeft(sourceLeft); setRight(sourceRight); compare(sourceLeft,sourceRight)
  }}/>}
  <div className="sources">{input(left,setLeft,'Version de départ')}{input(right,setRight,'Nouvelle version')}</div>
  <div className="directory-toggle"><button className="secondary" aria-expanded={showTools} onClick={()=>setShowTools(!showTools)}>{showTools ? 'Masquer les outils XML' : 'Recherche XPath et formatage'}</button></div>
  {showTools && <XmlTools left={left} right={right} onUse={(side,value)=>{reset();if(side==='left')setLeft({name:'XML formaté',value});else setRight({name:'XML formaté',value})}}/>}
  <div className="directory-toggle"><button className="secondary" aria-expanded={showXsd} onClick={()=>setShowXsd(!showXsd)}>{showXsd ? 'Masquer la validation XSD' : 'Validation XSD'}</button></div>
  {showXsd && <XsdValidation left={left} right={right}/>}
  <div className="settings"><label>Identification <select value={autoKey ? 'auto' : 'manual'} onChange={e=>{reset();setAutoKey(e.target.value==='auto')}}><option value="auto">Automatique</option><option value="manual">Attribut personnalisé</option></select></label>{!autoKey&&<label>Attributs de la clé<textarea rows={2} className="key-input" aria-label="Attribut identifiant" value={key} onChange={e=>{reset();setKey(e.target.value)}} placeholder={'id\ncode'}/></label>}<label className="check"><input type="checkbox" checked={ignore} onChange={e=>{reset();setIgnore(e.target.checked)}}/> Ignorer l’indentation</label><div className="settings-spacer"/>{busy?<button className="secondary" onClick={()=>{reset();setCancelled(true)}}>Annuler</button>:<button className="primary" onClick={()=>compare()}>Comparer les fichiers <span>→</span></button>}</div>
  <details className="rules">
    <summary>Règles d’exclusion</summary>
    <p>Les noms qualifiés utilisent la forme <code>{'{URI}nom'}</code>. Un nom par ligne. Exclure un identifiant peut modifier les associations.</p>
    <div className="rule-fields"><label>Attributs à ignorer<textarea aria-label="Attributs à ignorer" value={ignoredAttributes} onChange={e=>{reset();setIgnoredAttributes(e.target.value)}} placeholder={'timestamp\nupdatedAt'}/></label>
    <label>Éléments à ignorer<textarea aria-label="Éléments à ignorer" value={ignoredElements} onChange={e=>{reset();setIgnoredElements(e.target.value)}} placeholder={'audit\nmetadata'}/></label></div>
    <label>Exclusion XPath <input aria-label="Exclusion XPath" value={ignoredXPath} onChange={e=>{reset();setIgnoredXPath(e.target.value)}} placeholder="//audit ou //@timestamp"/></label>
    <p>Les clés composées utilisent un attribut par ligne. L’expression sélectionne des éléments ou des attributs. Les préfixes sont résolus depuis chaque racine.</p>
    <button className="secondary" disabled={busy} onClick={()=>compare(left,right,true)}>Aperçu XPath</button>
    {exclusionCounts&&<p role="status">XPath sélectionne {exclusionCounts.before} nœud(s) dans la version de départ et {exclusionCounts.after} dans la nouvelle version.</p>}
    <label className="check"><input type="checkbox" checked={ignoreComments} onChange={e=>{reset();setIgnoreComments(e.target.checked)}}/> Ignorer les commentaires</label>
  </details>
  <section className="profiles" aria-label="Profils de comparaison">
    <strong>Profils</strong>
    <label>Charger <select aria-label="Charger un profil" value="" onChange={e=>applyProfile(e.target.value)}><option value="">Choisir un profil</option>{profiles.map(p=><option key={p.name} value={p.name}>{p.name}</option>)}</select></label>
    <label>Nom <input aria-label="Nom du profil" value={profileName} onChange={e=>setProfileName(e.target.value)} placeholder="Mon profil"/></label>
    <button className="secondary" onClick={saveProfile}>Enregistrer</button>
    <button className="secondary" onClick={deleteProfile} disabled={!profiles.some(p=>p.name===profileName.trim())}>Supprimer</button>
    <span role="status">{profileMessage}</span>
  </section>
  {busy&&<div className="notice" role="status">{progress}</div>}
  {cancelled&&<div className="notice" role="status">Traitement annulé. Aucun résultat n’a été produit.</div>}
  {error&&<div className="notice error" role="alert">{error}</div>}
  {changes&&<section className="results">{exclusionCounts&&<div className="notice">XPath sélectionne {exclusionCounts.before} nœud(s) dans la version de départ et {exclusionCounts.after} dans la nouvelle version.</div>}<div className="notice">Version web initiale. Les commentaires, espaces de noms et contenus mixtes ne sont pas encore comparés intégralement.</div><div className="results-heading"><div><span className="eyebrow">RÉSULTAT DE LA COMPARAISON</span><h2>{summary.incomplete ? 'Comparaison incomplète : DTD non évaluée' : summary.operations ? `${summary.operations} différence${summary.operations>1?'s':''} détectée${summary.operations>1?'s':''}` : summary.toReview ? 'Comparaison à vérifier' : 'Aucune différence selon les règles actives'}</h2><p className="result-summary">{summary.elements} élément{summary.elements>1?'s':''} {summary.incomplete ? `repéré${summary.elements>1?'s':''} sous réserve` : `identifié${summary.elements>1?'s':''}`} · {summary.operations} opération{summary.operations>1?'s':''} {summary.incomplete ? `détectée${summary.operations>1?'s':''} sous réserve` : `confirmée${summary.operations>1?'s':''}`} · {summary.toReview} cas à vérifier</p></div><div className="exports"><button className="secondary" onClick={()=>exportReport('json')}>↓ &nbsp;Exporter JSON</button><button className="secondary" onClick={()=>exportReport('xml')}>↓ &nbsp;Exporter XML</button><button className="secondary" onClick={()=>exportReport('html')}>↓ &nbsp;Exporter HTML</button></div></div>
  <div className="merge-toggle"><button className="secondary" aria-expanded={showMerge} onClick={()=>setShowMerge(!showMerge)}>{showMerge?'Masquer la fusion':'Fusionner des différences'}</button></div>
  {showMerge&&<MergePanel left={left} right={right} changes={changes} ignoreComments={ignoreComments} onUse={value=>{reset();setRight({name:'fusion.xml',value});setShowMerge(false)}}/>}
  <nav className="view-tabs" aria-label="Vues de comparaison">
    <button aria-pressed={view==='side'} onClick={()=>setView('side')}>Côte à côte</button>
    <button aria-pressed={view==='unified'} onClick={()=>setView('unified')}>Vue unifiée</button>
    <button aria-pressed={view==='tree'} onClick={()=>setView('tree')}>Arborescence des différences</button>
  </nav>
  {view==='side' && <div className="source-view">
    <div className="source-view-bar"><strong>Documents côte à côte</strong><div><button onClick={()=>moveWindow(-40)}>↑ Lignes précédentes</button><button onClick={()=>moveWindow(40)}>Lignes suivantes ↓</button></div></div>
    <div className="source-columns">{([['left',left.name,candidateFocus?.side==='left' ? candidateFocus.line : current?.before_line],['right',right.name,candidateFocus?.side==='right' ? candidateFocus.line : current?.after_line]] as const).map(([side,name,highlight]) =>
      <div className="source-column" key={side}><div className="source-column-title">{name} <span>{side==='left' ? lineCounts[0] : lineCounts[1]} lignes</span></div>
        <div className="source-lines" tabIndex={0} role="region" aria-label={`Lignes du fichier ${name}`} ref={side==='left' ? leftScroll : rightScroll} onScroll={event=>syncScroll(side,event)}>{lines[side].map(line=><div key={line.number} className={line.number===highlight?'source-line highlighted':'source-line'}><span>{line.number}</span><code>{line.mark ? <>{line.text.slice(0,line.mark.start)}<mark>{line.text.slice(line.mark.start,line.mark.end)}</mark>{line.text.slice(line.mark.end)}</> : line.text || ' '}</code></div>)}</div>
      </div>
    )}</div>
    <small>40 lignes affichées à la fois. Les longues lignes sont abrégées autour de la différence sélectionnée.</small>
  </div>}
  {view==='unified' && <UnifiedView changes={visible} selected={selected} onSelect={setSelected}/>}
  {view==='tree' && <TreeView changes={visible} selected={selected} onSelect={setSelected}/>}
  <div className="counts">{Object.entries(names).map(([k,v])=><button key={k} aria-pressed={filter===k} className={filter===k?'active':''} onClick={()=>{setFilter(filter===k?'all':k);setSelected(0)}}><b className={k}>{changes.filter(c=>c.kind===k).length}</b> {v}{k!=='uncertain' && changes.filter(c=>c.kind===k).length>1?'s':''}</button>)}</div>
  {current&&<div className="detail"><div className="detail-bar"><span className={'badge '+current.kind}>{names[current.kind]}</span><div className="nav"><button onClick={()=>setSelected((selected-1+visible.length)%visible.length)} aria-label="Différence précédente">↑</button><span title="Alt + flèche haut ou bas">{selected+1} / {visible.length}</span><button onClick={()=>setSelected((selected+1)%visible.length)} aria-label="Différence suivante">↓</button></div></div><code className="path">{current.path}</code>{current.after_path&&<p>Destination <code>{current.after_path}</code></p>}<p>{current.detail}{current.matched_by ? ` · Association par @${current.matched_by}` : ''}</p>{current.kind==='uncertain' && (current.path==='/doctype()' ? <p>La DTD externe, les entités paramètres ou les attributs par défaut ne sont pas évalués. Aucune ressource externe n’est chargée.</p> : current.before_candidates && current.after_candidates ? <CandidateReview key={`${current.before_offset}-${current.after_offset}-${current.detail}`} before={current.before_candidates} after={current.after_candidates} crossParent={current.detail==='Identifiant non unique entre parents'} onSelect={showCandidate}/> : <p>La liste des candidats n’est pas disponible pour ce cas.</p>)}<div className="values"><div><small>VERSION DE DÉPART {current.before_line ? ` · LIGNE ${current.before_line}` : ''}</small><pre className="context">{current.before_context ?? '—'}</pre><pre>{current.before ?? '—'}</pre></div><div><small>NOUVELLE VERSION {current.after_line ? ` · LIGNE ${current.after_line}` : ''}</small><pre className="context">{current.after_context ?? '—'}</pre><pre>{current.after ?? '—'}</pre></div></div></div>}</section>}
  <footer>Vos fichiers restent sur votre appareil. <span>xmlComparator · Outil de comparaison XML</span></footer></div></main>
}
createRoot(document.getElementById('root')!).render(<App/>)
