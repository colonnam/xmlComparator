import React, { useEffect, useRef, useState } from 'react'

type Source = {name:string;value:string|File}
type Props = {left:Source;right:Source;onUse:(side:'left'|'right',value:string)=>void}
type Result = {path:string;summary:string}

export function XmlTools({left,right,onUse}:Props) {
  const [side,setSide]=useState<'left'|'right'>('left')
  const [expression,setExpression]=useState('')
  const [results,setResults]=useState<Result[]|null>(null)
  const [truncated,setTruncated]=useState(false)
  const [formatted,setFormatted]=useState<string|null>(null)
  const [busy,setBusy]=useState(false)
  const [message,setMessage]=useState('')
  const worker=useRef<Worker|null>(null)
  useEffect(()=>()=>worker.current?.terminate(),[])
  const cancel=()=>{
    worker.current?.terminate(); worker.current=null; setBusy(false)
  }
  useEffect(()=>{
    cancel(); setResults(null); setFormatted(null); setMessage('')
  },[left,right,side])
  const run=(action:'xpath'|'format')=>{
    cancel(); setMessage(''); setResults(null); setFormatted(null); setBusy(true)
    const w=new Worker(new URL('./toolsWorker.ts',import.meta.url),{type:'module'})
    worker.current=w
    w.onmessage=e=>{
      if(worker.current!==w) return
      setBusy(false); w.terminate(); worker.current=null
      if(e.data.type==='error') setMessage(e.data.error)
      else if(e.data.type==='xpath') {setResults(e.data.results);setTruncated(e.data.truncated)}
      else setFormatted(e.data.text)
    }
    w.onerror=e=>{if(worker.current!==w)return; setMessage(e.message);setBusy(false);w.terminate();worker.current=null}
    w.postMessage({action,source:(side==='left'?left:right).value,expression})
  }
  return <section className="xml-tools" aria-label="Outils XML">
    <div className="tools-head"><strong>Recherche et formatage</strong><label>Document <select value={side} onChange={e=>setSide(e.target.value as 'left'|'right')}><option value="left">Version de départ</option><option value="right">Nouvelle version</option></select></label></div>
    <div className="tools-controls"><label>Expression XPath <input value={expression} onChange={e=>setExpression(e.target.value)} placeholder="//produit[@id='A']"/></label><button className="secondary" disabled={busy} onClick={()=>run('xpath')}>Rechercher</button><button className="secondary" disabled={busy} onClick={()=>run('format')}>Formater le XML</button>{busy&&<button className="secondary" onClick={()=>{cancel();setMessage('Opération annulée.')}}>Annuler l’opération</button>}</div>
    <small>XPath 3.1 sélectionnant des nœuds. Les préfixes sont résolus depuis la racine. Le formatage peut modifier l’indentation entre éléments.</small>
    {busy&&<p role="status">Traitement en cours…</p>}{message&&<p role="alert">{message}</p>}
    {results&&<div className="xpath-results"><strong>{results.length}{truncated?' premiers résultats':` résultat${results.length===1?'':'s'}`}</strong>{truncated&&<small>La liste est limitée à 100 nœuds.</small>}<ul>{results.map((r,i)=><li key={i}><code>{r.path}</code><span>{r.summary}</span></li>)}</ul></div>}
    {formatted!==null&&<div className="formatted"><label>XML formaté<textarea aria-label="XML formaté" readOnly value={formatted}/></label><button className="secondary" onClick={()=>onUse(side,formatted)}>Utiliser ce XML</button></div>}
  </section>
}
