export async function readSource(source: string | File): Promise<string> {
  let text: string
  try {
    text = typeof source === 'string'
      ? source
      : new TextDecoder('utf-8', { fatal: true }).decode(await source.arrayBuffer())
  } catch {
    throw new Error('Le fichier doit être encodé en UTF-8. Vérifiez son encodage.')
  }
  const declaration = text.match(/^\uFEFF?<\?xml\s+[^?]*\?>/i)?.[0]
  const encoding = declaration?.match(/\bencoding\s*=\s*["']([^"']+)["']/i)?.[1]
  if (encoding && !/^utf-8$/i.test(encoding)) {
    throw new Error(`Encodage XML non pris en charge : ${encoding}. Utilisez UTF-8.`)
  }
  return text
}

