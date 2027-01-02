import { useLanguage } from './Language'
import React,{useEffect,useRef,useState} from 'react'
import type {Change} from './report'
type Source={name:string;value:string|File}
type Props={keyName:string;left:Source;right:Source;changes:Change[];ignoreWhitespace:boolean;ignoreComments:boolean;exclusions:string;onUse:(text:string)=>void}
function supported(c:Change):boolean {
 if(c.kind==='modified' && c.detail==='Commentaire ou instruction hors de la racine') return c.path==='/prologue()/node()' || c.path==='/épilogue()/node()'
 if(c.kind==='added') return c.after_position!==null && c.before_parent_position!==undefined && c.after_parent_position!==undefined
 if(c.kind==='removed') return c.before_position!==null && c.before_parent_position!==undefined && c.after_parent_position!==undefined
 if(c.kind==='moved' && c.cross_parent) return c.before_position!==null && c.after_position!==null && c.before_parent_position!==undefined && c.after_parent_position!==undefined && c.destination_before_parent_position!==undefined && c.source_after_parent_position!==undefined
 if(c.kind==='moved') return c.before_position!==null && c.after_position!==null && c.before_parent_position!==undefined && c.after_parent_position!==undefined
 return c.kind==='modified' && (c.detail==='Attribut' || c.path.endsWith('/node()')) && c.before_position!==null && c.after_position!==null
}
export function MergePanel({keyName,left,right,changes,ignoreWhitespace,ignoreComments,exclusions,onUse}:Props) {
  const { t, en, msg } = useLanguage()
 const [selected,setSelected]=useState<Set<number>>(new Set())
 const [page,setPage]=useState(0),[busy,setBusy]=useState(false),[error,setError]=useState(''),[preview,setPreview]=useState<string|null>(null)
 const worker=useRef<Worker|null>(null)
 useEffect(()=>()=>worker.current?.terminate(),[])
 useEffect(()=>{worker.current?.terminate();worker.current=null;setSelected(new Set());setPage(0);setBusy(false);setError('');setPreview(null)},[changes])
 const toggle=(index:number)=>{
  setSelected(previous=>{const next=new Set(previous);next.has(index)?next.delete(index):next.add(index);return next})
  setPreview(null);setError('')
 }
 const run=()=>{
  worker.current?.terminate();setError('');setPreview(null);setBusy(true)
  const w=new Worker(new URL('./mergeWorker.ts',import.meta.url),{type:'module'});worker.current=w
  w.onmessage=e=>{if(worker.current!==w)return;if(e.data.type==='error')setError(e.data.error);else setPreview(e.data.text);setBusy(false);w.terminate();worker.current=null}
  w.onerror=e=>{if(worker.current!==w)return;setError(e.message);setBusy(false);w.terminate();worker.current=null}
  w.postMessage({keyName,before:left.value,after:right.value,changes,selected:[...selected],ignoreWhitespace,ignoreComments,exclusions})
 }
 const download=()=>{
  if(preview===null)return
  const url=URL.createObjectURL(new Blob([preview],{type:'application/xml;charset=utf-8'}))
  const link=document.createElement('a');link.href=url;link.download=en?'merged.xml':'fusion.xml';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000)
 }
 return <section className="merge-panel" aria-label={t("Fusion sélective")}>
  <strong>{t("Fusion sélective vers la version de départ")}</strong>
  <p>{t("Sélectionnez les modifications à reprendre. Une copie est prévisualisée avant téléchargement. Le contenu mixte est fusionnable lorsque ses éléments restent associés dans le même ordre. Les insertions sans repère fiable sont refusées.")}</p>
  <div className="merge-list">{changes.slice(page*50,(page+1)*50).map((change,offset)=>{
   const index=page*50+offset
   return <label key={index} className="merge-row"><input type="checkbox" checked={selected.has(index)} disabled={!supported(change)||busy} onChange={()=>toggle(index)}/><span><b>{msg(change.detail)}</b> <code>{change.path}</code>{!supported(change)&&<small> {t("· non disponible")}</small>}</span></label>
  })}</div>
  <div className="merge-toolbar"><button disabled={page===0} onClick={()=>setPage(page-1)}>{t("← Précédent")}</button><span>{page+1} / {Math.max(1,Math.ceil(changes.length/50))}</span><button disabled={(page+1)*50>=changes.length} onClick={()=>setPage(page+1)}>{t("Suivant →")}</button><span>{selected.size} {t("sélectionnée(s)")}</span><button className="secondary" disabled={!selected.size||busy} onClick={run}>{t("Prévisualiser la fusion")}</button>{busy&&<button className="secondary" onClick={()=>{worker.current?.terminate();worker.current=null;setBusy(false);setError('Fusion annulée.')}}>{t("Annuler la fusion")}</button>}</div>
  {busy&&<p role="status">{t("Fusion en cours…")}</p>}{error&&<p role="alert">{msg(error)}</p>}
  {preview!==null&&<div className="merge-preview"><label>{t("Copie fusionnée")}<textarea aria-label={t("Copie fusionnée")} readOnly value={preview}/></label><div><button className="secondary" onClick={download}>{t("Télécharger la copie")}</button><button className="secondary" onClick={()=>onUse(preview)}>{t("Utiliser comme nouvelle version")}</button></div></div>}
 </section>
}
