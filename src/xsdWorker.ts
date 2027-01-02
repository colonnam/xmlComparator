import { parseXmlDocument } from 'slimdom'
import init, { compare_xml } from '../wasm/pkg/xml_comparator'
import { readSource } from './readXml'

const XSD='http://www.w3.org/2001/XMLSchema'
type Input={source:string|File; schema:File; extras:Array<{file:File;path:string}>}

function safePath(value:string):string {
  const segments=value.split('/')
  if (!value || value.startsWith('/') || value.includes('\\') || segments.some(s=>!s || s==='.' || s==='..') || /[?#:]/.test(value)) {
    throw new Error(`Chemin de schéma non pris en charge : ${value}`)
  }
  return segments.join('/')
}

function resolveRelative(base:string,location:string):string {
  if (!location || location.startsWith('/') || location.includes('\\') || /[?#:]/.test(location)) {
    throw new Error(`Référence XSD non locale ou invalide : ${location}`)
  }
  const parts=base.split('/'); parts.pop()
  for (const segment of location.split('/')) {
    if (!segment || segment==='.') continue
    if (segment==='..') {
      if(parts.length<=1) throw new Error(`Référence XSD hors du dossier fourni : ${location}`)
      parts.pop()
    } else parts.push(segment)
  }
  return safePath(parts.join('/'))
}

function refs(xml:string, path:string):string[] {
  const doc=parseXmlDocument(xml)
  if(doc.doctype) throw new Error(`DOCTYPE non pris en charge dans le schéma ${path}.`)
  const root=doc.documentElement
  if(root.namespaceURI!==XSD || root.localName!=='schema') throw new Error(`Le fichier ${path} n’est pas un schéma XSD.`)
  const result:string[]=[]
  for(const node of Array.from(root.childNodes) as any[]) {
    if(node.nodeType!==1 || node.namespaceURI!==XSD || !['include','import','redefine','override'].includes(node.localName)) continue
    const location=node.getAttribute('schemaLocation')
    if(!location) throw new Error(`Référence XSD sans schemaLocation dans ${path}. Fournissez une référence locale explicite.`)
    result.push(resolveRelative(path,location))
  }
  return result
}

self.onmessage=async (event:MessageEvent<Input>)=>{
 try {
  const {source,schema,extras}=event.data
  await init()
  const xml=await readSource(source)
  compare_xml(xml,xml,'',true,'{}')
  if(xml.includes('<!DOCTYPE') && parseXmlDocument(xml).doctype) throw new Error('Validation XSD indisponible pour un document avec DOCTYPE.')
  const basename=safePath(schema.name)
  const main=await readSource(schema)
  const files=new Map<string,string>()
  for(const {file,path} of extras) {
    const name='schemas/'+safePath(path)
    const contents=await readSource(file)
    if(files.has(name) && files.get(name)!==contents) throw new Error(`Deux schémas portent le même chemin : ${name}`)
    files.set(name,contents)
  }
  // A file picker exposes only the basename. Recover the actual base URI
  // from the supplied directory before resolving any relative references.
  const matches=[...files].filter(([path,text])=>path.endsWith('/'+basename) && text===main)
  if(matches.length>1) throw new Error('Emplacement ambigu du schéma principal. Sélectionnez un dossier plus précis contenant une seule copie de '+basename+'.')
  const mainPath=matches[0]?.[0] ?? 'schemas/'+basename
  if(files.has(mainPath) && files.get(mainPath)!==main) throw new Error(`Deux schémas portent le même chemin : ${mainPath}`)
  files.set(mainPath,main)
  const visited=new Set<string>()
  const pending=[mainPath]
  while(pending.length) {
    const path=pending.pop()!
    if(visited.has(path)) continue
    const text=files.get(path)
    if(text===undefined) throw new Error(`Schéma référencé manquant : ${path}. Ajoutez les fichiers XSD complémentaires.`)
    compare_xml(text,text,'',true,'{}')
    visited.add(path)
    for(const target of refs(text,path)) {
      if(!files.has(target)) throw new Error(`Schéma référencé manquant : ${target}. Ajoutez les fichiers XSD complémentaires.`)
      pending.push(target)
    }
  }
  const {validateXML,memoryPages}=await import('xmllint-wasm')
  const preload=[...visited].filter(path=>path!==mainPath).map(fileName=>({fileName,contents:files.get(fileName)!}))
  const result=await validateXML({
    xml:[{fileName:'document.xml',contents:xml}],
    schema:[{fileName:mainPath,contents:main}],preload,
    maxMemoryPages:512*memoryPages.MiB
  })
  self.postMessage({type:'result',valid:result.valid,errors:result.errors.map(e=>({message:e.message,line:e.loc?.lineNumber ?? null,file:e.loc?.fileName ?? null}))})
 } catch(error) {
  self.postMessage({type:'error',error:error instanceof Error ? error.message : String(error)})
 }
}
