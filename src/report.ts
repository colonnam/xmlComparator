export type Candidate = { line: number; offset: number; file_offset?: number; sibling_position: number; preview?: string }
export type Change = {
  kind: string; path: string; before: string | null; after: string | null; detail: string
  matched_by: string | null; before_line: number | null; after_line: number | null
  before_context: string | null; after_context: string | null
  before_offset?: number; after_offset?: number; before_file_offset?: number; after_file_offset?: number
  before_candidates?: Candidate[]; after_candidates?: Candidate[]
  before_position: number[] | null; after_position: number[] | null
  before_parent_position?: number[]; after_parent_position?: number[]
  before_previous_position?: number[]; before_next_position?: number[]
  content_pairs?: [number, number][]
  cross_parent?: boolean; after_path?: string
  destination_before_parent_position?: number[]; source_after_parent_position?: number[]
}
export type Report = {
  options: { key: string; ignoreWhitespace: boolean; ignoreComments: boolean; ignoreAttributes: string; ignoreElements: string; ignoreXPath: string }
  changes: Change[]
}

export function summarizeChanges(changes: Change[]) {
  const elements = new Set<string>()
  let operations = 0, toReview = 0
  for (const change of changes) {
    if (change.kind === 'uncertain') { toReview++; continue }
    operations++
    // Les commentaires et instructions hors racine ne sont pas des éléments.
    if (change.path === '/doctype()' || change.path.startsWith('/prologue()/') || change.path.startsWith('/épilogue()/')) continue
    if (change.before_offset != null) elements.add(`before:${change.before_offset}`)
    else if (change.after_offset != null) elements.add(`after:${change.after_offset}`)
  }
  const incomplete=changes.some(change=>change.kind==='uncertain' && change.path==='/doctype()')
  return incomplete ? { elements: elements.size, operations, toReview, incomplete:true as const } : { elements: elements.size, operations, toReview }
}

export function summaryText(summary:ReturnType<typeof summarizeChanges>, en:boolean) {
  if(!en) return `${summary.elements} élément${summary.elements>1?'s':''} ${summary.incomplete ? `repéré${summary.elements>1?'s':''} sous réserve` : `identifié${summary.elements>1?'s':''}`} · ${summary.operations} opération${summary.operations>1?'s':''} ${summary.incomplete ? `détectée${summary.operations>1?'s':''} sous réserve` : `confirmée${summary.operations>1?'s':''}`} · ${summary.toReview} cas à vérifier`
  const {elements,operations,toReview,incomplete}=summary
  return `${elements} element${elements===1?'':'s'} ${incomplete?'provisionally identified':'identified'} · ${operations} operation${operations===1?'':'s'} ${incomplete?'pending review':'confirmed'} · ${toReview} to review`
}

function escapeMarkup(value: unknown): string {
  return String(value).replace(/[&<>"'\r]/g, char => ({
    '\r': '&#13;', '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[char]!)
}
function escapeXml(value: unknown): string {
  const text = String(value)
  for (const character of text) {
    const point = character.codePointAt(0)!
    if (!(point === 9 || point === 10 || point === 13 || (point >= 0x20 && point <= 0xd7ff) || (point >= 0xe000 && point <= 0xfffd) || (point >= 0x10000 && point <= 0x10ffff))) {
      throw new Error('Export XML impossible : le résultat contient un caractère interdit en XML 1.0.')
    }
  }
  return escapeMarkup(text)
}
export function renderReport(report: Report, format: 'json' | 'xml' | 'html', includeSourceSnippets=true, englishLabel?:(label:string)=>string): string {
  if (!includeSourceSnippets) {
    report={...report,changes:report.changes.map(change=>({...change,
      before_context:null,after_context:null,
      before_candidates:change.before_candidates?.map(({preview,...candidate})=>candidate),
      after_candidates:change.after_candidates?.map(({preview,...candidate})=>candidate)
    }))}
  }
  const summary = summarizeChanges(report.changes)
  if (format === 'json') return JSON.stringify({...report, summary}, null, 2)
  const entries = Object.entries(report.options)
  if (format === 'xml') {
    const optionFields = entries.map(([name,value]) => `    <option nom="${escapeXml(name)}">${escapeXml(value)}</option>`).join('\n')
    const rows = report.changes.map(change => {
      const fields = Object.entries(change).filter(([,value]) => value !== undefined).map(([name,value]) =>
        value === null ? `    <${name} absent="true"/>` : `    <${name}>${escapeXml(Array.isArray(value) ? JSON.stringify(value) : value)}</${name}>`
      ).join('\n')
      return `  <difference>\n${fields}\n  </difference>`
    }).join('\n')
    return `<?xml version="1.0" encoding="UTF-8"?>\n<rapport>\n  <resume><elements>${summary.elements}</elements><operations>${summary.operations}</operations><casAVerifier>${summary.toReview}</casAVerifier>${summary.incomplete ? "<incomplete>true</incomplete>" : ""}</resume>\n  <options>\n${optionFields}\n  </options>\n${rows}\n</rapport>\n`
  }
  // The XML and JSON report formats stay language-independent.
  const en=!!englishLabel
  const headers=en
    ? ['Type','Path','Destination','Before','After','Details','Lines before / after','Matched by','Original context','New context','Original candidates','New candidates']
    : ['Type','Chemin','Destination','Avant','Après','Détail','Lignes avant / après','Association','Contexte avant','Contexte après','Candidats avant','Candidats après']
  const options = entries.map(([key,value]) => `<li>${escapeMarkup(key)} = ${escapeMarkup(value)}</li>`).join('')
  const candidateList = (items:Candidate[] | undefined) => items?.length
    ? `<ul>${items.map(item => `<li>${en?'Line':'Ligne'} ${item.line} · position ${item.sibling_position}${item.preview ? ` · ${escapeMarkup(item.preview)}` : ''}</li>`).join('')}</ul>` : '—'
  // Label line endings visually without adding characters to the values
  // exposed through textContent when the report is read back.
  const htmlValue = (value:string|null) => value===null ? `<em data-value-state="absent">${en?'Missing':'Absent'}</em>`
    : value==='' ? `<em data-value-state="empty">${en?'Empty string':'Chaîne vide'}</em>` : escapeMarkup(value)
    .replace(/&#13;|\n/g, token => `<span class="eol" data-eol="${token==='&#13;' ? 'CR' : 'LF'}">${token}</span>`)
  const rows = report.changes.map(c => `<tr><td>${escapeMarkup(c.kind)}</td><td><code>${escapeMarkup(c.path)}</code></td><td><code>${escapeMarkup(c.after_path ?? '—')}</code></td><td>${htmlValue(c.before)}</td><td>${htmlValue(c.after)}</td><td>${escapeMarkup(englishLabel ? englishLabel(c.detail) : c.detail)}</td><td>${escapeMarkup(c.before_line ?? '—')} / ${escapeMarkup(c.after_line ?? '—')}</td><td>${escapeMarkup(c.matched_by ?? '—')}</td><td>${escapeMarkup(c.before_context ?? '—')}</td><td>${escapeMarkup(c.after_context ?? '—')}</td><td>${candidateList(c.before_candidates)}</td><td>${candidateList(c.after_candidates)}</td></tr>`).join('\n')
  return `<!doctype html><html lang="${en?'en':'fr'}"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><title>${en?'XML report':'Rapport XML'}</title><style>body{font-family:system-ui;margin:2rem;color:#17233a}em[data-value-state]{background:#edf1f7;padding:1px 3px}.eol::before{content:attr(data-eol);font:11px monospace;color:#34465e;background:#edf1f7;padding:1px 3px}table{border-collapse:collapse;width:100%}td,th{border:1px solid #d5dbe5;text-align:left;padding:.6rem;vertical-align:top;white-space:pre-wrap;overflow-wrap:anywhere}th{background:#edf1f7}</style></head><body><h1>${en?'XML comparison report':'Rapport de comparaison XML'}</h1><p>${summaryText(summary,en)}</p><h2>Options</h2><ul>${options}</ul><table><thead><tr>${headers.map(h=>`<th>${h}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table></body></html>`
}
