import { serializeToWellFormedString, type Document } from 'slimdom'

export function serializeXml(document: Document, original: string): string {
  const declaration = original.match(/^\uFEFF?<\?xml\s+[^?]*\?>/i)?.[0]
  // XML parsers normalize literal CR to LF. Preserve a CR decoded from a
  // character reference when the copy is saved or passed through a textarea.
  const xml = serializeToWellFormedString(document).replace(/\r/g, '&#13;')
  return declaration ? declaration + '\n' + xml : xml
}
