import { parseXmlDocument } from 'slimdom'
import { evaluateXPathToNodes } from 'fontoxpath'

type Target = { path: number[]; attribute: string | null }

export function xpathTargets(xml:string, expression:string): Target[] {
  const document=parseXmlDocument(xml)
  const nodes=evaluateXPathToNodes(expression,document as any,null,null,{
    namespaceResolver:(prefix:string)=>document.documentElement?.lookupNamespaceURI(prefix) ?? null
  })
  const indexes=new WeakMap<object,number>()
  const parentsIndexed=new WeakSet<object>()
  const paths=new WeakMap<object,number[]>()
  function elementPath(element:any):number[] {
    const cached=paths.get(element)
    if(cached) return cached
    const parent=element.parentNode
    if(!parent || parent.nodeType===9) { paths.set(element,[]); return [] }
    if(!parentsIndexed.has(parent)) {
      let index=0
      for(const child of Array.from(parent.childNodes) as any[]) {
        if(child.nodeType===1) indexes.set(child,index++)
      }
      parentsIndexed.add(parent)
    }
    const result=[...elementPath(parent),indexes.get(element)!]
    paths.set(element,result)
    return result
  }
  const unique=new Map<string,Target>()
  for(const node of nodes as any[]) {
    let target:Target
    if(node.nodeType===1) target={path:elementPath(node),attribute:null}
    else if(node.nodeType===2) {
      const name=node.namespaceURI ? `{${node.namespaceURI}}${node.localName}` : node.localName
      target={path:elementPath(node.ownerElement),attribute:name}
    } else throw new Error('L’exclusion XPath doit sélectionner uniquement des éléments ou des attributs.')
    unique.set(JSON.stringify(target),target)
  }
  return [...unique.values()]
}
