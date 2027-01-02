import { useMemo, type Ref } from 'react'
import { CandidateReview } from './CandidateReview'
import { renderReport, summarizeChanges, type Candidate, type Change, type Report } from './report'

export const names: Record<string,string> = { added: 'Ajout', removed: 'Suppression', modified: 'Modification', moved: 'Déplacement', uncertain: 'À vérifier' }

type HeadingProps = {
  report: Report
  onFirst: () => void
  onError: (message: string) => void
  withoutSourceSnippets: boolean
  setWithoutSourceSnippets: (value: boolean) => void
}

export function ResultsHeading({report,onFirst,onError,withoutSourceSnippets,setWithoutSourceSnippets}: HeadingProps) {
  const summary=useMemo(()=>summarizeChanges(report.changes),[report.changes])
  const plural=summary.operations>1 ? 's' : ''
  const elementPlural=summary.elements>1 ? 's' : ''
  const title=summary.incomplete ? 'Comparaison incomplète : DTD non évaluée'
    : summary.operations ? `${summary.operations} différence${plural} détectée${plural}`
    : summary.toReview ? 'Comparaison à vérifier' : 'Aucune différence selon les règles actives'
  const elements=summary.incomplete ? `repéré${elementPlural} sous réserve` : `identifié${elementPlural}`
  const operations=summary.incomplete ? `détectée${plural} sous réserve` : `confirmée${plural}`
  const exportReport=(format:'json'|'xml'|'html') => {
    try {
      const text=renderReport(report,format,!withoutSourceSnippets)
      const mime={json:'application/json',xml:'application/xml',html:'text/html'}[format]
      const url=URL.createObjectURL(new Blob([text],{type:`${mime};charset=utf-8`}))
      const a=document.createElement('a'); a.href=url; a.download=`comparaison.${format}`; a.click()
      setTimeout(()=>URL.revokeObjectURL(url),1000)
    } catch (e) { onError(e instanceof Error ? e.message : String(e)) }
  }
  return <>
    <div className="results-heading">
      <div>
        <span className="eyebrow">RÉSULTAT DE LA COMPARAISON</span>
        <h2>{title}</h2>
        <p className="result-summary">
          {summary.elements} élément{elementPlural} {elements} · {summary.operations} opération{plural} {operations} · {summary.toReview} cas à vérifier
        </p>
        {report.changes.length>0 && <button className="secondary" onClick={onFirst}>Voir le premier écart</button>}
      </div>
      <div className="exports">
        <label className="check">
          <input type="checkbox" checked={withoutSourceSnippets} onChange={event=>setWithoutSourceSnippets(event.target.checked)}/> Sans extraits source
        </label>
        {(['json','xml','html'] as const).map(format=>
          <button key={format} className="secondary" onClick={()=>exportReport(format)}>↓ &nbsp;Exporter {format.toUpperCase()}</button>
        )}
      </div>
    </div>
    <p className="notice">Les exclusions ne masquent pas les extraits des rapports. Les chemins, valeurs comparées et règles peuvent encore contenir des données sensibles.</p>
  </>
}

type DetailProps = {
  current: Change
  count: number
  selected: number
  onSelect: (index: number) => void
  onCandidate: (side: 'left'|'right', candidate: Candidate) => void
  detailRef: Ref<HTMLDivElement>
}

export function DifferenceValue({value}:{value:string|null}) {
  if(value===null) return <em data-value-state="absent">Absent</em>
  if(value==='') return <em data-value-state="empty">Chaîne vide</em>
  return <>{value}</>
}

export function DifferenceDetail({current,count,selected,onSelect,onCandidate,detailRef}: DetailProps) {
  return <div className="detail" id="first-difference" ref={detailRef}>
    <div className="detail-bar">
      <span className={'badge '+current.kind}>{names[current.kind]}</span>
      <div className="nav">
        <button onClick={()=>onSelect((selected-1+count)%count)} aria-label="Différence précédente">↑</button>
        <span title="Alt + flèche haut ou bas">{selected+1} / {count}</span>
        <button onClick={()=>onSelect((selected+1)%count)} aria-label="Différence suivante">↓</button>
      </div>
    </div>
    <code className="path">{current.path}</code>
    {current.after_path && <p>Destination <code>{current.after_path}</code></p>}
    <p>{current.detail}{current.matched_by ? ` · Association par @${current.matched_by}` : ''}</p>
    {current.kind==='uncertain' && (
      current.path==='/doctype()'
        ? <p>La DTD externe, les entités paramètres ou les attributs par défaut ne sont pas évalués. Aucune ressource externe n’est chargée.</p>
        : current.before_candidates && current.after_candidates
          ? <CandidateReview key={`${current.before_offset}-${current.after_offset}-${current.detail}`}
              before={current.before_candidates} after={current.after_candidates}
              crossParent={current.detail==='Identifiant non unique entre parents'} onSelect={onCandidate}/>
          : <p>La liste des candidats n’est pas disponible pour ce cas.</p>
    )}
    <div className="values">
      <div>
        <small>VERSION DE DÉPART {current.before_line ? ` · LIGNE ${current.before_line}` : ''}</small>
        <pre className="context">{current.before_context ?? '—'}</pre>
        <pre><DifferenceValue value={current.before}/></pre>
      </div>
      <div>
        <small>NOUVELLE VERSION {current.after_line ? ` · LIGNE ${current.after_line}` : ''}</small>
        <pre className="context">{current.after_context ?? '—'}</pre>
        <pre><DifferenceValue value={current.after}/></pre>
      </div>
    </div>
  </div>
}
