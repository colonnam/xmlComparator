import { useLanguage } from './Language'
import React, { useEffect, useRef, useState } from 'react'
type Source={name:string;value:string|File}
type Props={left:Source;right:Source}
type Validation={valid:boolean;errors:Array<{message:string;line:number|null;file:string|null}>}
export function XsdValidation({left,right}:Props) {
  const { t, msg } = useLanguage()
 const [side,setSide]=useState<'left'|'right'>('left')
 const [schema,setSchema]=useState<File|null>(null)
 const [extras,setExtras]=useState<File[]>([])
 const [busy,setBusy]=useState(false)
 const [error,setError]=useState('')
 const [result,setResult]=useState<Validation|null>(null)
 const worker=useRef<Worker|null>(null)
 const clear=()=>{worker.current?.terminate();worker.current=null;setBusy(false);setError('');setResult(null)}
 useEffect(()=>()=>worker.current?.terminate(),[])
 useEffect(()=>{clear()},[left,right,side,schema,extras])
 const run=()=>{
  clear()
  if(!schema) {setError('Sélectionnez un schéma XSD principal.');return}
  setBusy(true)
  const w=new Worker(new URL('./xsdWorker.ts',import.meta.url),{type:'module'})
  worker.current=w
  w.onmessage=e=>{
   if(worker.current!==w)return
   if(e.data.type==='error')setError(e.data.error)
   else setResult({valid:e.data.valid,errors:e.data.errors})
   setBusy(false);w.terminate();worker.current=null
  }
  w.onerror=e=>{if(worker.current!==w)return;setError(e.message);setBusy(false);w.terminate();worker.current=null}
  w.postMessage({source:(side==='left'?left:right).value,schema,extras:extras.map(file=>({file,path:file.webkitRelativePath ? file.webkitRelativePath.slice(file.webkitRelativePath.indexOf('/')+1) : file.name}))})
 }
 return <section className="xsd-validation" aria-label={t("Validation XSD")}>
  <div className="tools-head"><strong>{t("Validation XSD")}</strong><label>Document <select value={side} onChange={e=>setSide(e.target.value as 'left'|'right')}><option value="left">{t("Version de départ")}</option><option value="right">{t("Nouvelle version")}</option></select></label></div>
  <div className="xsd-inputs">
   <label>{t("Schéma principal")} <input aria-label={t("Schéma XSD principal")} type="file" accept=".xsd,application/xml,text/xml" onChange={e=>setSchema(e.target.files?.[0]??null)}/></label>
   <label>{t("Schémas complémentaires")} <input aria-label={t("Schémas XSD complémentaires")} type="file" multiple accept=".xsd,application/xml,text/xml" onChange={e=>setExtras(Array.from(e.target.files??[]))}/></label>
   <label>{t("Dossier de schémas")} <input aria-label={t("Dossier de schémas XSD")} type="file" {...{webkitdirectory:'',directory:''}} multiple onChange={e=>setExtras(Array.from(e.target.files??[]))}/></label>
   {busy?<button className="secondary" onClick={()=>{clear();setError('Validation annulée.')}}>{t("Annuler la validation")}</button>:<button className="secondary" onClick={run}>{t("Valider le document")}</button>}
  </div>
  <small>{t("Fournissez les imports et inclusions dans les fichiers ou le dossier complémentaire. Les références réseau ne sont pas chargées.")}</small>
  {busy&&<p role="status">{t("Validation en cours…")}</p>}{error&&<p role="alert">{msg(error)}</p>}
  {result&&<div className={result.valid?'xsd-success':'xsd-errors'} role="status"><strong>{result.valid?t("Document valide selon le schéma."):t("Document non valide selon le schéma.")}</strong><ul>{result.errors.map((e,i)=><li key={i}>{e.file && `${e.file}`}{e.line && ` · ${t("ligne")} ${e.line}`}{(e.file||e.line) && ' — '}{e.message}</li>)}</ul></div>}
 </section>
}
