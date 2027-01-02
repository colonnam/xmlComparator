import { useLanguage } from './Language'
import React, { useState } from 'react'
import type { Candidate } from './report'

type Props = { before: Candidate[]; after: Candidate[]; crossParent?: boolean; onSelect: (side:'left'|'right', candidate:Candidate)=>void }
const pageSize = 25
function CandidateColumn({ title, side, candidates, onSelect }: { title:string; side:'left'|'right'; candidates:Candidate[]; onSelect:Props['onSelect'] }) {
  const { t } = useLanguage()
  const [page,setPage]=useState(0), [pageInput,setPageInput]=useState('1')
  const pages=Math.max(1,Math.ceil(candidates.length/pageSize))
  const current=Math.min(page,pages-1)
  const go=(next:number)=>{const target=Math.max(0,Math.min(pages-1,next));setPage(target);setPageInput(String(target+1))}
  const jump=()=>{const value=Number(pageInput);go(Number.isInteger(value) ? value-1 : current)}
  return <section aria-label={`${t("Candidats")} ${title.toLowerCase()}`}>
    <strong>{title} · {candidates.length} {t("candidat")}{candidates.length>1?'s':''}</strong>
    <ul>{candidates.slice(current*pageSize,(current+1)*pageSize).map(candidate=><li key={candidate.offset}>
      <button onClick={()=>onSelect(side,candidate)}><span>{t("Ligne")} {candidate.line} · position {candidate.sibling_position} {t("· octet")} {candidate.offset}</span> <code>{candidate.preview}</code></button>
    </li>)}</ul>
    {pages>1&&<div className="candidate-pages"><button disabled={current===0} onClick={()=>go(current-1)}>{t("← Précédents")}</button><span> {current+1} / {pages} </span><button disabled={current>=pages-1} onClick={()=>go(current+1)}>{t("Suivants →")}</button><label>Page <input aria-label={`Page ${title.toLowerCase()}`} type="number" min="1" max={pages} value={pageInput} onChange={event=>setPageInput(event.target.value)} onKeyDown={event=>{if(event.key==='Enter')jump()}}/></label><button onClick={jump}>{t("Aller")}</button></div>}
  </section>
}
export function CandidateReview({before,after,crossParent,onSelect}:Props) {
  const { t } = useLanguage()
  return <div className="candidate-review"><strong>{t("Candidats à examiner")}</strong><p>{t("Choisissez un candidat pour afficher sa position dans le document. Les aperçus peuvent être abrégés.")}</p>{crossParent&&<p>{t("La liste comprend tous les éléments partageant cet identifiant, y compris ceux déjà associés.")}</p>}<div className="candidate-columns">
    <CandidateColumn title={t("Version de départ")} side="left" candidates={before} onSelect={onSelect}/>
    <CandidateColumn title={t("Nouvelle version")} side="right" candidates={after} onSelect={onSelect}/>
  </div></div>
}
