import { parseXmlDocument, type Document, type Element, type Node } from 'slimdom'
import fontoxpath from 'fontoxpath'

const { evaluateXPathToNodes } = fontoxpath

export type Target = { path: number[]; attribute: string | null }

// XPath sees one nonempty text node per run of text and CDATA. Preserve
// the original nodes for serialization and the identity of excluded elements.
export function withXPathText<T>(document: Document, evaluate:()=>T):T {
  const restore:Array<()=>void>=[]
  function visit(parent:Element) {
    for(let node=parent.firstChild;node;) {
      if(node.nodeType===1) visit(node as Element)
      if(node.nodeType!==4) { node=node.nextSibling; continue }
      let first=node
      while(first.previousSibling?.nodeType===3) first=first.previousSibling
      const run:Node[]=[]
      node=first
      while(node && (node.nodeType===3 || node.nodeType===4)) {
        run.push(node)
        node=node.nextSibling
      }
      const next=node
      const value=run.map(n=>n.nodeValue).join('')
      const text=value ? parent.ownerDocument.createTextNode(value) : null
      for(const child of run) parent.removeChild(child)
      if(text) parent.insertBefore(text,next)
      restore.push(()=>{
        if(text) parent.removeChild(text)
        for(const child of run) parent.insertBefore(child,next)
      })
    }
  }
  try {
    visit(document.documentElement)
    return evaluate()
  } finally {
    for(const undo of restore.reverse()) undo()
  }
}

export function excludedNodes(document: Document, expression: string) {
  return withXPathText(document,()=>evaluateXPathToNodes(expression,document as any,null,null,{
    namespaceResolver:(prefix:string)=>document.documentElement?.lookupNamespaceURI(prefix) ?? null
  }))
}

export function xpathTargets(xml:string, expression:string): Target[] {
  const document=parseXmlDocument(xml)
  return exclusionTargets(excludedNodes(document,expression))
}

export function exclusionTargets(nodes: ReturnType<typeof excludedNodes>): Target[] {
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
