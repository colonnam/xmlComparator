import { parseXmlDocument, serializeToWellFormedString } from 'slimdom'
import { evaluateXPathToNodes } from 'fontoxpath'
import init, { compare_xml } from '../wasm/pkg/xml_comparator'
import { readSource } from './readXml'

function pathFor(node: any): string {
  if (node.nodeType===9) return '/'
  if (node.nodeType===2) {
    const name=node.namespaceURI ? `Q{${node.namespaceURI}}${node.localName}` : node.localName
    return `${pathFor(node.ownerElement)}/@${name}`
  }
  if (node.nodeType!==1) {
    const type=node.nodeType===3 ? 'text()' : node.nodeType===8 ? 'comment()' : 'node()'
    const siblings=Array.from(node.parentNode?.childNodes ?? []) as any[]
    const index=siblings.filter(n=>n.nodeType===node.nodeType).indexOf(node)+1
    return `${pathFor(node.parentNode)}/${type}[${index}]`
  }
  const name=node.namespaceURI ? `Q{${node.namespaceURI}}${node.localName}` : node.localName
  let index=1
  for (let sibling=node.previousSibling;sibling;sibling=sibling.previousSibling) {
    if (sibling.nodeType===1 && sibling.localName===node.localName && sibling.namespaceURI===node.namespaceURI) index++
  }
  const parent=node.parentNode?.nodeType===1 ? pathFor(node.parentNode) : ''
  return `${parent}/${name}[${index}]`
}
function summary(node:any): string {
  if(node.nodeType===1) return `<${node.nodeName}>`
  if(node.nodeType===9) return 'Document'
  return String(node.value ?? node.data ?? node.nodeName ?? '').slice(0,300)
}
function indent(node:any, depth:number, preserved:boolean) {
  const setting=node.getAttributeNS('http://www.w3.org/XML/1998/namespace','space')
  const keep=setting==='preserve' ? true : setting==='default' ? false : preserved
  const children=Array.from(node.childNodes) as any[]
  for(const child of children) if(child.nodeType===1) indent(child,depth+1,keep)
  const significant=children.some(child=>(child.nodeType===3 || child.nodeType===4) && /\S/.test(child.data))
  if(keep || significant || !children.some(child=>child.nodeType===1 || child.nodeType===8 || child.nodeType===7)) return
  const doc=node.ownerDocument
  for(const child of children) {
    if(child.nodeType===3 && !/\S/.test(child.data)) node.removeChild(child)
    else node.insertBefore(doc.createTextNode('\n'+'  '.repeat(depth+1)),child)
  }
  node.appendChild(doc.createTextNode('\n'+'  '.repeat(depth)))
}
self.onmessage = async (event:MessageEvent) => {
  try {
    const text=await readSource(event.data.source)
    await init()
    const checked=JSON.parse(compare_xml(text,text,'',true,'{}')) // Même politique d’analyse que le comparateur.
    const doc=parseXmlDocument(text)
    if (event.data.action==='xpath' && checked.some((change:any)=>change.kind==='uncertain' && change.path==='/doctype()')) throw new Error('XPath indisponible : la DTD de ce document n’est pas entièrement évaluée.')
    if (event.data.action==='format' && doc.doctype) throw new Error('Formatage indisponible pour un document avec DOCTYPE afin de préserver sa déclaration DTD.')
    if(event.data.action==='xpath') {
      const expression=String(event.data.expression).trim()
      if(!expression) throw new Error('Saisissez une expression XPath.')
      const nodes=evaluateXPathToNodes(`subsequence((${expression}), 1, 101)`,doc as any,null,null,{
        namespaceResolver:(prefix:string)=>doc.documentElement?.lookupNamespaceURI(prefix) ?? null
      })
      const results=nodes.slice(0,100).map(node=>({path:pathFor(node), summary:summary(node)}))
      self.postMessage({type:'xpath',results,truncated:nodes.length>100})
    } else if(event.data.action==='format') {
      indent(doc.documentElement,0,false)
      const declaration=text.match(/^\uFEFF?<\?xml\s+[^?]*\?>/i)?.[0] ?? ''
      self.postMessage({type:'format',text:(declaration ? declaration+'\n' : '')+serializeToWellFormedString(doc)})
    } else throw new Error('Action non reconnue.')
  } catch(error) {
    self.postMessage({type:'error',error:error instanceof Error ? error.message : String(error)})
  }
}
