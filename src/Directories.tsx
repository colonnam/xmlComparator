import { useLanguage } from './Language'
import React, { useEffect, useRef, useState } from 'react'

type Pair = { path:string; left:number|null; right:number|null; status:string; detail:string }
type Props = { keyName:string; validKey:boolean; ignoreWhitespace:boolean; exclusions:string; onOpen:(left:File,right:File)=>void }
const labels:Record<string,string> = { pending:'En attente', same:'Identique', changed:'Modifié', review:'À vérifier', incomplete:'Incomplet', added:'Ajouté', removed:'Supprimé', error:'Erreur' }

function indexedFiles(files: File[]): Map<string,number> {
  const result=new Map<string,number>()
  files.forEach((file,index)=>{
    if (!/\.xml$/i.test(file.name)) return
    const path=file.webkitRelativePath
    const slash=path.indexOf('/')
    if (slash < 0 || slash === path.length-1) throw new Error('Un dossier doit être sélectionné dans chaque zone.')
    const relative=path.slice(slash+1)
    if (result.has(relative)) throw new Error(`Chemin présent plusieurs fois : ${relative}`)
    result.set(relative,index)
  })
  return result
}

export function Directories({keyName,validKey,ignoreWhitespace,exclusions,onOpen}:Props) {
  const { t, en, msg } = useLanguage()
  const [left,setLeft]=useState<File[]>([]), [right,setRight]=useState<File[]>([])
  const [pairs,setPairs]=useState<Pair[]>([])
  const [status,setStatus]=useState(''), [busy,setBusy]=useState(false), [page,setPage]=useState(0)
  const worker=useRef<Worker|null>(null)
  useEffect(()=>()=>worker.current?.terminate(),[])
  const reset=()=>{
    worker.current?.terminate(); worker.current=null
    setBusy(false); setPairs([]); setStatus(''); setPage(0)
  }
  useEffect(()=>{ reset() },[keyName,validKey,ignoreWhitespace,exclusions])
  const compare=()=>{
    reset()
    if (!validKey) { setStatus('Indiquez un attribut identifiant dans les réglages.'); return }
    if (!left.length || !right.length) { setStatus('Sélectionnez deux dossiers.'); return }
    try {
      const a=indexedFiles(left), b=indexedFiles(right)
      const paths=[...new Set([...a.keys(),...b.keys()])].sort()
      if (!paths.length) { setStatus('Aucun fichier XML dans les dossiers sélectionnés.'); return }
      const list=paths.map(path=>({path,left:a.get(path) ?? null,right:b.get(path) ?? null,status:'pending',detail:''}))
      setPairs([...list]); setBusy(true); setStatus(`Comparaison en cours · 0 / ${list.length}`)
      const w=new Worker(new URL('./directoryWorker.ts',import.meta.url),{type:'module'})
      worker.current=w
      w.onmessage=event=>{
        if (worker.current !== w) return
        if(event.data.type==='item') {
          const {index,status:result,detail}=event.data
          list[index]={...list[index],status:result,detail}
          if ((index+1)%20===0 || index+1===list.length) {
            setPairs([...list])
            setStatus(`Comparaison en cours · ${index+1} / ${list.length}`)
          }
        } else if(event.data.type==='complete') {
          setBusy(false); setStatus(`Comparaison terminée · ${list.length} fichiers`)
          w.terminate(); worker.current=null
        } else {
          setBusy(false); setStatus(`Comparaison interrompue : ${event.data.error}`)
          w.terminate(); worker.current=null
        }
      }
      w.onerror=event=>{ if (worker.current !== w) return; setBusy(false); setStatus(`Comparaison interrompue : ${event.message}`); w.terminate(); worker.current=null }
      w.postMessage({left,right,pairs:list,key:keyName,ignoreWhitespace,exclusions})
    } catch (error) { setStatus(error instanceof Error ? error.message : String(error)) }
  }
  const choose=(files:FileList|null,side:'left'|'right')=>{
    reset()
    const value=files ? Array.from(files) : []
    if(side==='left') setLeft(value); else setRight(value)
  }
  const show=pairs.slice(page*50,(page+1)*50)
  return <section className="directories" aria-label={t("Comparaison de dossiers")}>
    <div className="directory-intro"><strong>{t("Comparer deux dossiers")}</strong><small>{t("Les fichiers XML sont associés par leur chemin relatif. Les autres fichiers sont ignorés.")}</small></div>
    <div className="directory-controls">
      <label className="file-button">{t("Dossier de départ")}<input aria-label={t("Dossier de départ")} type="file" {...{webkitdirectory:'',directory:''}} multiple onChange={e=>choose(e.target.files,'left')}/></label>
      <span>{left.length ? `${left.length} ${en ? (left.length===1?"file":"files") : "fichier(s)"}` : t("Aucun dossier")}</span>
      <label className="file-button">{t("Nouveau dossier")}<input aria-label={t("Nouveau dossier")} type="file" {...{webkitdirectory:'',directory:''}} multiple onChange={e=>choose(e.target.files,'right')}/></label>
      <span>{right.length ? `${right.length} ${en ? (right.length===1?"file":"files") : "fichier(s)"}` : t("Aucun dossier")}</span>
      {busy ? <button className="secondary" onClick={()=>{reset();setStatus('Comparaison annulée.')}}>{t("Annuler les dossiers")}</button> : <button className="primary" onClick={compare}>{t("Comparer les dossiers")}</button>}
    </div>
    <p role="status">{msg(status)}</p>
    {pairs.length>0 && <><div className="directory-summary">{Object.keys(labels).filter(k=>k!=='pending').map(key=><span key={key}>{msg(labels[key])} · {pairs.filter(p=>p.status===key).length}</span>)}</div>
      <div className="directory-list">{show.map(item=><div key={item.path} className="directory-row"><code>{item.path}</code><span className={item.status}>{msg(labels[item.status])}</span><small>{msg(item.detail)}</small>{item.left!==null && item.right!==null && item.status!=='pending' && <button className="secondary" onClick={()=>onOpen(left[item.left!],right[item.right!])}>{t("Ouvrir")}</button>}</div>)}</div>
      <div className="directory-pages"><button disabled={page===0} onClick={()=>setPage(page-1)}>{t("← Précédent")}</button><span>{page+1} / {Math.ceil(pairs.length/50)}</span><button disabled={(page+1)*50>=pairs.length} onClick={()=>setPage(page+1)}>{t("Suivant →")}</button></div>
    </>}
  </section>
}
