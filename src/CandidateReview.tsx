import React, { useState } from 'react'
import type { Candidate } from './report'

type Props = { before: Candidate[]; after: Candidate[]; crossParent?: boolean; onSelect: (side:'left'|'right', candidate:Candidate)=>void }
const pageSize = 25
function CandidateColumn({ title, side, candidates, onSelect }: { title:string; side:'left'|'right'; candidates:Candidate[]; onSelect:Props['onSelect'] }) {
  const [page,setPage]=useState(0), [pageInput,setPageInput]=useState('1')
  const pages=Math.max(1,Math.ceil(candidates.length/pageSize))
  const current=Math.min(page,pages-1)
  const go=(next:number)=>{const target=Math.max(0,Math.min(pages-1,next));setPage(target);setPageInput(String(target+1))}
  const jump=()=>{const value=Number(pageInput);go(Number.isInteger(value) ? value-1 : current)}
  return <section aria-label={`Candidats ${title.toLowerCase()}`}>
    <strong>{title} · {candidates.length} candidat{candidates.length>1?'s':''}</strong>
    <ul>{candidates.slice(current*pageSize,(current+1)*pageSize).map(candidate=><li key={candidate.offset}>
      <button onClick={()=>onSelect(side,candidate)}><span>Ligne {candidate.line} · position {candidate.sibling_position} · octet {candidate.offset}</span> <code>{candidate.preview}</code></button>
    </li>)}</ul>
    {pages>1&&<div className="candidate-pages"><button disabled={current===0} onClick={()=>go(current-1)}>← Précédents</button><span> {current+1} / {pages} </span><button disabled={current>=pages-1} onClick={()=>go(current+1)}>Suivants →</button><label>Page <input aria-label={`Page ${title.toLowerCase()}`} type="number" min="1" max={pages} value={pageInput} onChange={event=>setPageInput(event.target.value)} onKeyDown={event=>{if(event.key==='Enter')jump()}}/></label><button onClick={jump}>Aller</button></div>}
  </section>
}
export function CandidateReview({before,after,crossParent,onSelect}:Props) {
  return <div className="candidate-review"><strong>Candidats à examiner</strong><p>Choisissez un candidat pour afficher sa position dans le document. Les aperçus peuvent être abrégés.</p>{crossParent&&<p>La liste comprend tous les éléments partageant cet identifiant, y compris ceux déjà associés.</p>}<div className="candidate-columns">
    <CandidateColumn title="Version de départ" side="left" candidates={before} onSelect={onSelect}/>
    <CandidateColumn title="Nouvelle version" side="right" candidates={after} onSelect={onSelect}/>
  </div></div>
}
