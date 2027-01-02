import init from '../wasm/pkg/xml_comparator'
import { compareWithRules } from './compareWithRules'
import { readSource, utf8BomBytes } from './readXml'

type Checkpoint = { byte: number; char: number }
type DocumentIndex = { text: string; starts: number[]; checkpoints: Checkpoint[] }
type Focus = { line?: number | null; offset?: number | null }
let documents: [DocumentIndex, DocumentIndex] | null = null

// Les positions du moteur Rust comptent les octets UTF-8. Les chaînes JS sont
// indexées en UTF-16. Les jalons évitent de reparcourir tout un gros document
// à chaque changement sélectionné.
function utf8Width(text: string, index: number): [number, number] {
  const code = text.charCodeAt(index)
  if (code < 0x80) return [1, 1]
  if (code < 0x800) return [2, 1]
  if (code >= 0xd800 && code <= 0xdbff && index + 1 < text.length) {
    const next = text.charCodeAt(index + 1)
    if (next >= 0xdc00 && next <= 0xdfff) return [4, 2]
  }
  return [3, 1]
}
function indexDocument(text: string): DocumentIndex {
  const starts = [0], checkpoints = [{ byte: 0, char: 0 }]
  let byte = 0, nextCheckpoint = 4096
  for (let i = 0; i < text.length;) {
    if (i >= nextCheckpoint) { checkpoints.push({byte,char:i}); nextCheckpoint = i + 4096 }
    if (text.charCodeAt(i) === 13) {
      starts.push(i + (text.charCodeAt(i + 1) === 10 ? 2 : 1))
      if (text.charCodeAt(i + 1) === 10) { i += 1; byte += 1 }
    } else if (text.charCodeAt(i) === 10) starts.push(i + 1)
    const [width, units] = utf8Width(text, i)
    byte += width; i += units
  }
  return { text, starts, checkpoints }
}
function characterOffset(doc: DocumentIndex, byteOffset: number): number | null {
  if (!Number.isSafeInteger(byteOffset) || byteOffset < 0) return null
  let low = 0, high = doc.checkpoints.length
  while (low + 1 < high) {
    const middle = Math.floor((low + high) / 2)
    if (doc.checkpoints[middle].byte <= byteOffset) low = middle
    else high = middle
  }
  let {byte,char} = doc.checkpoints[low]
  while (byte < byteOffset && char < doc.text.length) {
    const [width, units] = utf8Width(doc.text, char)
    byte += width; char += units
  }
  return byte === byteOffset ? char : null
}
function tagEnd(text: string, start: number, limit: number): number {
  let quote = ''
  for (let i = start + 1; i < limit; i++) {
    const char = text[i]
    if (quote) { if (char === quote) quote = ''; continue }
    if (char === '"' || char === "'") quote = char
    else if (char === '>') return i + 1
  }
  return limit
}
function windowLines(doc: DocumentIndex, first: number, count: number, focus?: Focus) {
  const start = Math.max(0, Math.min(doc.starts.length - 1, first - 1))
  const lines = []
  const target = focus?.line && focus.offset != null ? characterOffset(doc, focus.offset) : null
  for (let i = start; i < Math.min(doc.starts.length, start + count); i++) {
    const from = doc.starts[i]
    let end = i + 1 < doc.starts.length ? doc.starts[i + 1] - 1 : doc.text.length
    if (end > from && doc.text.charCodeAt(end - 1) === 13) end--
    const anchor = focus?.line === i + 1 && target != null && target >= from && target <= end ? target : from
    let sliceStart = Math.max(from, Math.min(anchor - 120, end - 500))
    let sliceEnd = Math.min(end, sliceStart + 500)
    // Ne jamais couper une paire de substituts Unicode.
    if (sliceStart > from && doc.text.charCodeAt(sliceStart) >= 0xdc00 && doc.text.charCodeAt(sliceStart) <= 0xdfff) sliceStart--
    if (sliceEnd < end && doc.text.charCodeAt(sliceEnd) >= 0xdc00 && doc.text.charCodeAt(sliceEnd) <= 0xdfff) sliceEnd++
    const prefix = sliceStart > from ? '…' : ''
    const text = `${prefix}${doc.text.slice(sliceStart, sliceEnd)}${sliceEnd < end ? '…' : ''}`
    const mark = focus?.line === i + 1 && target != null && target === anchor && doc.text[target] === '<'
      ? { start: prefix.length + target - sliceStart, end: prefix.length + tagEnd(doc.text, target, sliceEnd) - sliceStart } : null
    lines.push({ number: i + 1, text, mark })
  }
  return lines
}

self.onmessage = async (event: MessageEvent) => {
  try {
    if (event.data.type === 'window') {
      if (!documents) return
      self.postMessage({
        type: 'window', request: event.data.request,
        left: windowLines(documents[0], event.data.left, 40, event.data.leftFocus),
        right: windowLines(documents[1], event.data.right, 40, event.data.rightFocus)
      })
      return
    }
    const progress = (message: string) => self.postMessage({type:'progress', message})
    progress('Chargement du moteur…')
    await init()
    const { before, after, key, ignoreWhitespace, exclusions } = event.data
    progress('Lecture de la version de départ…')
    const a = await readSource(before)
    const aBomBytes=await utf8BomBytes(before)
    progress('Lecture de la nouvelle version…')
    const b = await readSource(after)
    const bBomBytes=await utf8BomBytes(after)
    progress('Analyse et comparaison des documents…')
    const compared = await compareWithRules(a, b, key, ignoreWhitespace, exclusions)
    const changes=compared.changes.map(change=>({...change,
      ...(aBomBytes===null || change.before_offset==null ? {} : {before_file_offset:change.before_offset+aBomBytes}),
      ...(bBomBytes===null || change.after_offset==null ? {} : {after_file_offset:change.after_offset+bBomBytes}),
      before_candidates:change.before_candidates?.map(candidate=>({...candidate,...(aBomBytes===null ? {} : {file_offset:candidate.offset+aBomBytes})})),
      after_candidates:change.after_candidates?.map(candidate=>({...candidate,...(bBomBytes===null ? {} : {file_offset:candidate.offset+bBomBytes})}))
    }))
    const {counts}=compared
    progress('Préparation des extraits…')
    documents = [indexDocument(a), indexDocument(b)]
    self.postMessage({ type: 'complete', changes, counts, lineCounts: documents.map(d => d.starts.length) })
  } catch (error) {
    self.postMessage({ type: 'error', error: String(error) })
  }
}
