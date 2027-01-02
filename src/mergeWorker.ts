import { parseXmlDocument } from 'slimdom'
import { serializeXml } from './serializeXml'
import { excludedNodes, exclusionTargets, type Target } from './xpathExclusions'
import init from '../wasm/pkg/xml_comparator'
import { readSource } from './readXml'
import type { Change } from './report'
import { checkXml } from './xmlCheck'
import { compareWithRules } from './compareWithRules'
import { verifyMergedChanges } from './mergeVerification'

const XSI = 'http://www.w3.org/2001/XMLSchema-instance'
const XMLNS = 'http://www.w3.org/2000/xmlns/'
type TypeName = {prefix:string|null; uri:string|null; local:string}

function readType(element:Element,allowUnbound=false):TypeName|null {
 const value=element.getAttributeNS(XSI,'type')
 if(value===null) return null
 const parts=value.replace(/^[ \t\r\n]+|[ \t\r\n]+$/g,'').split(':')
 if(parts.length>2 || parts.some(part=>!part || /[ \t\r\n]/.test(part))) {
  throw new Error('Valeur de xsi:type invalide.')
 }
 const prefix=parts.length===2 ? parts[0] : null
 const uri=prefix==='xml' ? 'http://www.w3.org/XML/1998/namespace' : element.lookupNamespaceURI(prefix)
 // The comparator retains the raw source value until its prefix is repaired.
 if(prefix && !uri && allowUnbound) return {prefix:null,uri:null,local:value}
 if(prefix && !uri) throw new Error('Préfixe de xsi:type non déclaré : '+prefix)
 return {prefix,uri,local:parts.at(-1)!}
}

function typeValue(type:TypeName|null):string|null {
 if(!type) return null
 return type.uri ? '{'+type.uri+'}'+type.local : type.local
}

// A serializer can repair attribute names but cannot infer bindings used
// inside QName values. Never overwrite a binding used by the original tree.
function bindType(element:Element,type:TypeName) {
 const attr=element.getAttributeNodeNS(XSI,'type')!
 const {uri,local}=type
 let prefix=type.prefix
 if(element.lookupNamespaceURI(prefix)===uri || prefix==='xml') return
 if(!uri) throw new Error('Impossible de conserver un xsi:type sans espace de noms sous cet espace par défaut.')
 if(!prefix || element.lookupNamespaceURI(prefix) || prefix===attr.prefix) {
  prefix=element.lookupPrefix(uri)
  if(!prefix || element.lookupNamespaceURI(prefix)!==uri) {
   let suffix=1
   do { prefix='type'+suffix++ } while(element.lookupNamespaceURI(prefix) || prefix===attr.prefix)
  }
 }
 if(element.lookupNamespaceURI(prefix)!==uri) element.setAttributeNS(XMLNS,'xmlns:'+prefix,uri)
 attr.value=prefix+':'+local
}

type Work = {keyName?:string;before:string|File;after:string|File;changes:Change[];selected:number[];ignoreWhitespace:boolean;ignoreComments:boolean;exclusions:string}
function withinGroup(path:string,group:string):boolean {
 return path===group || (path.startsWith(group) && ['[','/'].includes(path[group.length]))
}
self.onmessage=async (event:MessageEvent<Work>)=>{
 try {
  const {before,after,changes,selected,ignoreWhitespace=true,ignoreComments,exclusions}=event.data
  const rules=JSON.parse(exclusions)
  const oldText=await readSource(before), newText=await readSource(after)
  await init()
  const oldCheck=checkXml(oldText), newCheck=checkXml(newText)
  if(oldCheck.hasDoctype || newCheck.hasDoctype) throw new Error('Fusion indisponible pour un document avec DOCTYPE afin de préserver sa déclaration DTD.')
  const oldDoc=parseXmlDocument(oldText), newDoc=parseXmlDocument(newText)
  const types=new Map<any,TypeName>()
  // Capture inherited type names before detaching a subtree or importing it.
  function rememberTypes(source:any,copy:any) {
   const type=types.has(copy) ? null : readType(source)
   if(type) types.set(copy,type)
   for(let a=source.firstElementChild,b=copy.firstElementChild;a;a=a.nextElementSibling,b=b.nextElementSibling) rememberTypes(a,b)
  }
  const targetHasTypes=newText.includes(':type')
  const xpath=rules.ignoreXPath?.trim()
  const beforeNodes=xpath ? excludedNodes(oldDoc,xpath) : []
  const afterNodes=xpath ? excludedNodes(newDoc,xpath) : []
  const beforeXpathTargets=exclusionTargets(beforeNodes)
  const afterXpathTargets=exclusionTargets(afterNodes)
  const hidden=new Set([...beforeNodes,...afterNodes])
  const childCache=new WeakMap<object,any[]>()
  function resolve(doc:any,path:number[]|null):any {
   if(path===null) throw new Error('Position source indisponible pour une différence.')
   let element=doc.documentElement
   for(const index of path){
    let children=childCache.get(element)
    if(!children) {
     children=(Array.from(element.childNodes) as any[]).filter(n=>n.nodeType===1)
     childCache.set(element,children)
    }
    element=children[index]
    if(!element) throw new Error('La structure du document a changé depuis la comparaison.')
   }
   return element
  }
  if(!selected.length) throw new Error('Sélectionnez au moins une différence.')
  const uncertain=changes.filter(c=>c.kind==='uncertain')
  const seen=new Set<string>()
  function isMixed(parent:any):boolean {
   let preserve=false
   for(let node=parent;node && node.nodeType===1;node=node.parentNode) {
    const value=node.getAttributeNS('http://www.w3.org/XML/1998/namespace','space')
    if(value==='preserve') {preserve=true;break}
    if(value==='default') break
   }
   return (Array.from(parent.childNodes) as any[]).some(n=>n.nodeType===4 || (n.nodeType===3 && (preserve || /[^\t\r\n ]/.test(n.data))))
  }
  function sameName(a:any,b:any):boolean {return a.localName===b.localName && a.namespaceURI===b.namespaceURI}
  // A filtered addition/removal can really be an existing sibling crossing
  // the XPath boundary. Unkeyed siblings can also appear as a modification.
  const manual=(event.data.keyName ?? '').split('\n').map(s=>s.trim()).filter(Boolean)
  const automatic=['id','{http://www.w3.org/XML/1998/namespace}id','uuid','code','key']
  function identityOf(node:any):string|null {
   const attrs=new Map<string,string>()
   for(const a of Array.from(node.attributes) as any[]) {
    const name=elementName(a)
    if(a.namespaceURI!==XMLNS && !rules.ignoreAttributes?.includes(name) && !hidden.has(a)) attrs.set(name,a.value)
   }
   const keys=manual.length ? manual : automatic.filter(k=>attrs.get(k)).slice(0,1)
   return keys.length && keys.every(k=>attrs.get(k)) ? JSON.stringify(keys.map(k=>[k,attrs.get(k)])) : null
  }
  type ExcludedSibling={node:any;key:string|null;position:number}
  const groups=new Map<any,Map<string,ExcludedSibling[]>>()
  for(const node of hidden as Set<any>) {
   if(node.nodeType!==1 || groups.has(node.parentNode)) continue
   const byName=new Map<string,ExcludedSibling[]>()
   groups.set(node.parentNode,byName)
   let position=0
   for(const child of Array.from(node.parentNode.children) as any[]) {
    position++
    if(!hidden.has(child)) continue
    const name=elementName(child)
    if(!byName.has(name)) byName.set(name,[])
    byName.get(name)!.push({node:child,key:identityOf(child),position})
   }
  }
  function checkBoundary(visible:any,otherParent:any,path:string) {
   if(!groups.size) return
   const name=elementName(visible)
   const candidates=groups.get(otherParent)?.get(name)
   if(!candidates) return
   const local=groups.get(visible.parentNode)?.get(name) ?? []
   const key=identityOf(visible)
   const conflict=candidates.find((candidate,index)=>{
    if(key && candidate.key) return key===candidate.key
    return local[index]?.node.outerHTML!==candidate.node.outerHTML
   })
   if(conflict) {
    const side=otherParent.ownerDocument===oldDoc ? 'de départ' : 'cible'
    throw new Error(`Fusion incompatible avec l’exclusion XPath pour ${path}. Candidat exclu dans la version ${side} : ${name}, enfant n° ${conflict.position}. Vérifiez les deux versions sans cette règle.`)
   }
  }
  function xpathTouches(path:number[],targets:Target[]):boolean {
   return targets.some(target=>{
    const selected=target.path
    // An attribute belongs only to its owner. An excluded element covers its subtree.
    if(target.attribute!==null && selected.length<path.length) return false
    const common=Math.min(path.length,selected.length)
    return path.slice(0,common).every((index,i)=>selected[i]===index)
   })
  }
  function containsIgnoredData(node:any):boolean {
   const elementName=node.namespaceURI ? `{${node.namespaceURI}}${node.localName}` : node.localName
   if(rules.ignoreElements?.includes(elementName)) return true
   for(const attribute of Array.from(node.attributes) as any[]) {
    const name=attribute.namespaceURI ? `{${attribute.namespaceURI}}${attribute.localName}` : attribute.localName
    if(rules.ignoreAttributes?.includes(name)) return true
   }
   if(ignoreComments && Array.from(node.childNodes).some((child:any)=>child.nodeType===8)) return true
   return Array.from(node.children).some(containsIgnoredData)
  }
  function excluded(node:any,path:number[],targets:Target[]):boolean {
   return xpathTouches(path,targets) || containsIgnoredData(node)
  }
  function outside(doc:any, prologue:boolean):any[] {
   const result=[]
   let seenRoot=false
   for(const node of Array.from(doc.childNodes) as any[]) {
    if(node===doc.documentElement) {seenRoot=true;continue}
    if((prologue ? !seenRoot : seenRoot) && (node.nodeType===7 || node.nodeType===8)) result.push(node)
   }
   return result
  }
  const resized=new Map<any,any>()
  const changedSpaces=new Set<any>()
  const keepSpaces=new Set<any>()
  const partialStructure=new Set<any>()
  if(!ignoreWhitespace) {
   const chosen=new Set(selected)
   changes.forEach((c,i)=>{
    if(chosen.has(i)) return
    if(c.before_position && c.path.endsWith('/node()')) keepSpaces.add(resolve(oldDoc,c.before_position))
    if(c.before_parent_position) partialStructure.add(resolve(oldDoc,c.before_parent_position))
    if(c.destination_before_parent_position) partialStructure.add(resolve(oldDoc,c.destination_before_parent_position))
   })
  }
  const operations=selected.map(index=>{
   const change=changes[index]
   if(!change) throw new Error('Différence sélectionnée introuvable.')
   if(!change.matched_by && uncertain.some(item=>withinGroup(change.path,item.path))) throw new Error(`Association ambiguë pour ${change.path}. Corrigez la clé avant la fusion.`)
   const identity=JSON.stringify([change.kind,change.before_position,change.after_position,change.path])
   if(seen.has(identity)) throw new Error('Une différence est sélectionnée plusieurs fois.')
   seen.add(identity)
   if(change.kind==='modified' && change.detail==='Commentaire ou instruction hors de la racine') {
    if(change.path!=='/prologue()/node()' && change.path!=='/épilogue()/node()') throw new Error('Zone de document inconnue.')
    const prologue=change.path==='/prologue()/node()'
    const left=outside(oldDoc,prologue), right=outside(newDoc,prologue)
    if(ignoreComments && left.some(node=>node.nodeType===8) &&
      left.filter(node=>node.nodeType===7).length!==right.filter(node=>node.nodeType===7).length) {
     throw new Error('Impossible de modifier le nombre d’instructions sans déplacer des commentaires ignorés.')
    }
    return {kind:'outside',prologue,left,right}
   }
   if(change.kind==='moved' && change.cross_parent) {
    if(!change.before_parent_position || !change.after_parent_position || !change.destination_before_parent_position || !change.source_after_parent_position)
     throw new Error('Positions des parents manquantes pour le déplacement.')
    const source=resolve(oldDoc,change.before_parent_position)
    const sourceAfter=resolve(newDoc,change.source_after_parent_position)
    const destination=resolve(oldDoc,change.destination_before_parent_position)
    const destinationAfter=resolve(newDoc,change.after_parent_position)
    resized.set(source,sourceAfter)
    resized.set(destination,destinationAfter)
    if(source===destination || !sameName(source,sourceAfter) || !sameName(destination,destinationAfter)) throw new Error('Parents du déplacement incompatibles.')
    if([source,sourceAfter,destination,destinationAfter].some(isMixed)) throw new Error('Déplacement dans un contenu mixte ou avec xml:space préservé impossible.')
    const node=resolve(oldDoc,change.before_position), target=resolve(newDoc,change.after_position)
    if(node.parentNode!==source || target.parentNode!==destinationAfter || !sameName(node,target)) throw new Error('Élément déplacé ou parents incompatibles.')
    for(let ancestor=destination;ancestor;ancestor=ancestor.parentNode) {
     if(ancestor===node) throw new Error('Un élément ne peut pas être déplacé dans son propre descendant.')
    }
    const previous=change.before_previous_position ? resolve(oldDoc,change.before_previous_position) : null
    const next=change.before_next_position ? resolve(oldDoc,change.before_next_position) : null
    if((previous && previous.parentNode!==destination)||(next && next.parentNode!==destination)) throw new Error('Un repère de destination est invalide.')
    return {kind:'crossMove',parent:destination,node,target,previous,next,order:change.after_position!.at(-1)!,path:change.before_position!,destinationPath:change.destination_before_parent_position}
   }
   if(change.kind==='added' || change.kind==='removed' || change.kind==='moved') {
    if(!change.before_parent_position || !change.after_parent_position) throw new Error('Position du parent manquante.')
    const oldParent=resolve(oldDoc,change.before_parent_position), newParent=resolve(newDoc,change.after_parent_position)
    if(change.kind!=='moved') resized.set(oldParent,newParent)
    if(!sameName(oldParent,newParent)) throw new Error(`Parents incompatibles pour ${change.path}.`)
    if(isMixed(oldParent)||isMixed(newParent)) throw new Error(`Changement de structure dans un contenu mixte ou avec xml:space préservé impossible : ${change.path}`)
    if(change.kind==='removed') {
     const node=resolve(oldDoc,change.before_position)
     checkBoundary(node,newParent,change.path)
     if(excluded(node,change.before_position, beforeXpathTargets)) throw new Error(`Fusion bloquée : l’élément supprimé contient des données exclues de la comparaison (${change.path}).`)
     if(node.parentNode!==oldParent) throw new Error('Le parent de l’élément supprimé a changé.')
     const expanded=node.namespaceURI ? `{${node.namespaceURI}}${node.localName}` : node.localName
     if(expanded!==change.before) throw new Error('L’élément supprimé ne correspond plus à la comparaison.')
     return {kind:'remove',parent:oldParent,node,path:change.before_position!}
    }
    const target=resolve(newDoc,change.after_position)
    checkBoundary(target,oldParent,change.path)
    if(change.kind==='added' && excluded(target,change.after_position,afterXpathTargets)) throw new Error(`Fusion bloquée : l’élément ajouté contient des données exclues de la comparaison (${change.path}).`)
    if(target.parentNode!==newParent) throw new Error('Le parent de l’élément cible a changé.')
    const previous=change.before_previous_position ? resolve(oldDoc,change.before_previous_position) : null
    const next=change.before_next_position ? resolve(oldDoc,change.before_next_position) : null
    if((previous && previous.parentNode!==oldParent)||(next && next.parentNode!==oldParent)) throw new Error('Un repère de position est invalide.')
    if(change.kind==='moved') {
     const node=resolve(oldDoc,change.before_position)
     if(node.parentNode!==oldParent || !sameName(node,target)) throw new Error(`Élément déplacé incompatible : ${change.path}`)
     return {kind:'move',parent:oldParent,node,target,previous,next,order:change.after_position!.at(-1)!,path:change.before_position!}
    }
    const expanded=target.namespaceURI ? `{${target.namespaceURI}}${target.localName}` : target.localName
    if(expanded!==change.after) throw new Error('L’élément ajouté ne correspond plus à la comparaison.')
    return {kind:'add',parent:oldParent,node:target,previous,next,order:change.after_position!.at(-1)!,path:change.after_position!}
   }
   if(change.kind!=='modified' || (change.detail!=='Attribut' && !change.path.endsWith('/node()'))) throw new Error('Une opération sélectionnée ne peut pas encore être fusionnée.')
   if(change.before_position===null || change.after_position===null) throw new Error('Position manquante pour la fusion.')
   const left=resolve(oldDoc,change.before_position)
   const right=resolve(newDoc,change.after_position)
   if(left.localName!==right.localName || left.namespaceURI!==right.namespaceURI) throw new Error(`Éléments incompatibles pour ${change.path}.`)
   checkBoundary(left,right.parentNode,change.path)
   checkBoundary(right,left.parentNode,change.path)
   if(change.detail==='Attribut') {
    // Match the complete final step. URI text can itself contain "/@".
    const attribute=change.path.match(/\/@(?:Q\{([^}]*)\})?([^/{}]+)$/u)
    if(!attribute) throw new Error('Nom d’attribut introuvable.')
    const ns=attribute[1] ?? null, local=attribute[2]
    const l=left.getAttributeNodeNS(ns,local), r=right.getAttributeNodeNS(ns,local)
    const isType=ns===XSI && local==='type'
    const beforeValue=isType ? typeValue(readType(left,true)) : l?.value??null
    const afterValue=isType ? typeValue(readType(right)) : r?.value??null
    if(beforeValue!==change.before || afterValue!==change.after) throw new Error(`Valeur modifiée depuis la comparaison : ${change.path}`)
    return {kind:'attribute',left,right,ns,local,attribute:r,leftPath:change.before_position}
   }
   const oldChildren=(Array.from(left.childNodes) as any[]).filter(n=>n.nodeType===1)
   const newChildren=(Array.from(right.childNodes) as any[]).filter(n=>n.nodeType===1)
   const pairs=change.content_pairs
   if(oldChildren.length!==newChildren.length || !pairs || pairs.length!==oldChildren.length ||
      pairs.some(([before,after],index)=>before!==index || after!==index)) {
    // A strict whitespace edit can be applied after its structural edits.
    // Keep the existing refusal for mixed text, exclusions and partial groups.
    const simple=(parent:any)=>(Array.from(parent.childNodes) as any[]).every(n=>
     n.nodeType===3 || (n.nodeType===1 && !hidden.has(n) && !rules.ignoreElements?.includes(elementName(n))))
    if(!ignoreWhitespace && !partialStructure.has(left) && !isMixed(left) && !isMixed(right) &&
       simple(left) && simple(right) && !uncertain.some(c=>c.path.startsWith(change.path.slice(0,-6)))) {
     changedSpaces.add(left)
     resized.set(left,right)
     return {kind:'spaces'}
    }
    throw new Error(`Le contenu mixte a des éléments ajoutés, supprimés, déplacés ou ambigus : ${change.path}`)
   }
   if(ignoreComments && [...Array.from(left.childNodes),...Array.from(right.childNodes)].some((n:any)=>n.nodeType===8)) {
    throw new Error(`La fusion de ce texte modifierait peut-être des commentaires ignorés : ${change.path}`)
   }
   return {kind:'text',left,right,oldChildren,leftPath:change.before_position}
  })
  for(const operation of operations) {
   if(operation.kind!=='outside') continue
   if(ignoreComments && operation.left.some((node:any)=>node.nodeType===8)) {
    const original=operation.left.filter((node:any)=>node.nodeType===7)
    const replacement=operation.right.filter((node:any)=>node.nodeType===7)
    for(let i=0;i<original.length;i++) oldDoc.replaceChild(oldDoc.importNode(replacement[i],true),original[i])
   } else {
    for(const node of operation.left) oldDoc.removeChild(node)
    for(const node of operation.right) {
     if(ignoreComments && node.nodeType===8) continue
     const copy=oldDoc.importNode(node,true)
     if(operation.prologue) oldDoc.insertBefore(copy,oldDoc.documentElement)
     else oldDoc.appendChild(copy)
    }
   }
  }
  const removed=operations.filter(operation=>operation.kind==='remove')
  for(const operation of operations) {
   if(operation.kind!=='attribute' && operation.kind!=='text') continue
   if(removed.some(item=>item.path!.length <= operation.leftPath?.length && item.path!.every((v:number,i:number)=>operation.leftPath[i]===v))) {
    throw new Error('Une modification et la suppression de son parent sont sélectionnées ensemble.')
   }
   if(operation.kind==='attribute') {
    if(operation.attribute) operation.left.setAttributeNS(operation.ns,operation.attribute.name,operation.attribute.value)
    else operation.left.removeAttributeNS(operation.ns,operation.local)
    if(operation.ns===XSI && operation.local==='type') {
     const type=readType(operation.right)
     if(type) types.set(operation.left,type)
     else types.delete(operation.left)
    }
   } else {
    while(operation.left.firstChild) operation.left.removeChild(operation.left.firstChild)
    let index=0
    for(const node of Array.from(operation.right.childNodes) as any[]) {
     operation.left.appendChild(node.nodeType===1 ? operation.oldChildren[index++] : oldDoc.importNode(node,true))
    }
   }
  }
  // Replaced types already have their target binding. Read the remaining
  // source types before any change of parent can affect their resolution.
  if(oldText.includes(':type')) rememberTypes(oldDoc.documentElement,oldDoc.documentElement)
  for(const operation of removed) operation.parent.removeChild(operation.node)
  const moves=operations.filter(operation=>operation.kind==='move')
  const crossMoves=operations.filter(operation=>operation.kind==='crossMove')
  if([...moves,...crossMoves].some(move=>removed.some(item=>
    (item.path!.length <= move.path!.length && item.path!.every((v:number,i:number)=>move.path[i]===v)) ||
    (move.destinationPath && item.path!.length <= move.destinationPath.length && item.path!.every((v:number,i:number)=>move.destinationPath[i]===v))))) {
   throw new Error('Un déplacement et la suppression de son parent sont sélectionnés ensemble.')
  }
  function elementName(node:any):string {
   return node.namespaceURI ? '{'+node.namespaceURI+'}'+node.localName : node.localName
  }
  function place(items:any[]) {
   // Keep excluded elements as anchors in the original DOM. Filtered sibling
   // positions alone cannot distinguish the gaps on either side of them.
   const gaps=new Map<any,{markers:any[], targetGap:Map<any,number>}>()
   function isMarker(node:any):boolean {
    if(node.nodeType===8) return !ignoreComments
    if(node.nodeType!==1) return node.nodeType===7
    const name=elementName(node)
    return hidden.has(node) || !!rules.ignoreElements?.includes(name)
   }
   function insertionReference(operation:any):any|null {
    const {parent,previous,next}=operation
    const target=operation.target ?? operation.node
    let gap=gaps.get(parent)
    if(!gap) {
     const sourceMarkers=Array.from(parent.childNodes).filter(isMarker) as any[]
     const targetChildren=Array.from(target.parentNode.childNodes) as any[]
     // A repeated exclusion can only be paired by rank when both sides
     // have the same count. Otherwise rely on visible anchors and verify
     // that the selected XPath still resolves to the original nodes.
     const balance=new Map<string,number>()
     function countMarker(node:any, delta:number) {
      if(node.nodeType!==1) return
      const name=elementName(node)
      balance.set(name,(balance.get(name) ?? 0)+delta)
     }
     for(const node of sourceMarkers) countMarker(node,1)
     for(const node of targetChildren) if(isMarker(node)) countMarker(node,-1)
     const differences=[...balance.values()]
     if(differences.some(n=>n>0) && differences.some(n=>n<0)) {
      throw new Error('Repères exclus incompatibles entre les deux documents.')
     }
     const paired=(n:any)=>n.nodeType!==1 || balance.get(elementName(n))===0
     const markers=sourceMarkers.filter(paired)
     const targetGap=new Map<any,number>()
     let index=0
     for(const child of targetChildren) {
      if(isMarker(child)) {
       if(!paired(child)) continue
       const source=markers[index++]
       if(!source || source.nodeType!==child.nodeType || (child.nodeType===1
         ? !sameName(source,child)
         : source.nodeName!==child.nodeName || source.data!==child.data)) {
        throw new Error('Séquence de repères incompatible avec la destination (exclusions, commentaires ou instructions).')
       }
      } else if(markers.length && child.nodeType===1) targetGap.set(child,index)
     }
     if(index!==markers.length) throw new Error('Séquence de repères incompatible avec la destination (exclusions, commentaires ou instructions).')
     gap={markers,targetGap}
     gaps.set(parent,gap)
    }
    const reference=next ?? (previous ? previous.nextSibling : null)
    if(!gap.markers.length) return reference
    const index=gap.targetGap.get(target)
    if(index===undefined) throw new Error('Position cible introuvable.')
    const lower=gap.markers[index-1], upper=gap.markers[index]
    // Bound the insertion by both the surviving elements and the target markers.
    const children=Array.from(parent.childNodes)
    const position=(node:any)=>node ? children.indexOf(node) : children.length
    const start=Math.max(previous ? position(previous)+1 : 0,lower ? position(lower)+1 : 0)
    const end=Math.min(position(next),position(upper))
    if(start>end) throw new Error('Repères incompatibles avec les exclusions, commentaires ou instructions de la destination.')
    return children[previous && !next ? start : end] ?? null
   }
   for(const operation of items) {
    if(operation.next && operation.next.parentNode!==operation.parent) operation.next=null
    if(operation.previous && operation.previous.parentNode!==operation.parent) operation.previous=null
    if(operation.previous && operation.next) {
     const siblings=(Array.from(operation.parent.childNodes) as any[]).filter(n=>n.nodeType===1)
     if(siblings.indexOf(operation.previous)>=siblings.indexOf(operation.next)) {
      throw new Error('Les repères ont changé d’ordre. Sélectionnez les déplacements nécessaires.')
     }
    }
    operation.placement=operation.next ? 0 : operation.previous ? 1 : 2
   }
   items.sort((a,b)=>a.placement-b.placement || (a.placement===1 ? b.order-a.order : a.order-b.order))
   const inserted=new Set()
   for(const operation of items) {
    const node=operation.kind==='add' ? oldDoc.importNode(operation.node,true) : operation.node
    if(operation.kind==='add' && targetHasTypes) rememberTypes(operation.node,node)
    const reference=insertionReference(operation)
    if(reference) operation.parent.insertBefore(node,reference)
    else {
     const siblings=(Array.from(operation.parent.childNodes) as any[]).filter(n=>n.nodeType===1 && n!==node && !isMarker(n))
     const anchorIndex=operation.previous ? siblings.indexOf(operation.previous) : -1
     const appendIsAtTargetEnd=!operation.previous && operation.order>=siblings.length
     if(siblings.some((sibling,index)=>!inserted.has(sibling) && (operation.previous ? index>anchorIndex : !appendIsAtTargetEnd))) {
      throw new Error('Insertion impossible sans repère fiable. Sélectionnez les suppressions nécessaires.')
     }
     operation.parent.appendChild(node)
    }
    inserted.add(node)
   }
  }
  // Moves preserve whitespace by slot, not by node identity. Reading all
  // slots is linear. Touch only the gaps where the text actually changed.
  function layout(parent:any) {
   const anchors:any[]=[], spaces:string[]=['']
   for(let node=parent.firstChild;node;node=node.nextSibling) {
    if(node.nodeType===3) spaces[anchors.length]+=node.data
    else { anchors.push(node); spaces.push('') }
   }
   return {anchors,spaces}
  }
  function applySpaces(parent:any,current:ReturnType<typeof layout>,expected:string[]) {
   const {anchors,spaces}=current
   for(let i=0;i<spaces.length;i++) {
    if(spaces[i]===expected[i]) continue
    const end=anchors[i] ?? null
    let node=i===0 ? parent.firstChild : anchors[i-1].nextSibling
    while(node!==end) {
     const next=node.nextSibling
     parent.removeChild(node)
     node=next
    }
    if(expected[i]) parent.insertBefore(oldDoc.createTextNode(expected[i]),end)
   }
  }
  const moveSpaces=new Map<any,string[]>()
  for(const {parent} of moves) {
   if(!moveSpaces.has(parent)) moveSpaces.set(parent,layout(parent).spaces)
  }
  place(moves)
  for(const [parent,spaces] of moveSpaces) {
   applySpaces(parent,layout(parent),spaces)
  }
  // Detach all selected cross-parent moves first so swaps can be applied
  // without treating the element being moved away as an unselected anchor.
  for(const operation of crossMoves) operation.node.parentNode.removeChild(operation.node)
  // A move into a parent and an addition may share the same two anchors.
  // Sort them together by destination position, regardless of selection order.
  place(operations.filter(operation=>operation.kind==='add' || operation.kind==='crossMove'))
  for(const [parent,target] of resized) {
   // After removing the last child, indentation would otherwise become
   // significant leaf text. Never trim a pre-existing text-only leaf.
   if(ignoreWhitespace) {
    if(!parent.firstElementChild && !target.firstElementChild && !target.textContent) {
     const current=layout(parent)
     applySpaces(parent,current,current.spaces.map(()=>''))
    }
    continue
   }
   // An inserted element can split a gap on either side of its spaces.
   // Adjust only the positions, never import an unselected text change.
   if(keepSpaces.has(parent) || partialStructure.has(parent)) continue
   const current=layout(parent), expected=layout(target)
   if(current.anchors.length!==expected.anchors.length ||
      current.anchors.some((node,i)=>{
       const other=expected.anchors[i]
       return node.nodeType!==other.nodeType || (node.nodeType===1
         ? !sameName(node,other)
         : node.nodeName!==other.nodeName || node.data!==other.data)
      })) {
    if(changedSpaces.has(parent)) throw new Error('La structure ne permet pas de positionner les espaces sélectionnés.')
    continue
   }
   if(changedSpaces.has(parent) || current.spaces.join('')===expected.spaces.join('')) {
    applySpaces(parent,current,expected.spaces)
   }
  }
  for(const [element,type] of types) {
   if(oldDoc.contains(element)) bindType(element,type)
  }
  if(xpath) {
   const original=new Set(beforeNodes)
   const current=new Set(excludedNodes(oldDoc,xpath))
   if(current.size!==original.size || [...current].some(node=>!original.has(node))) {
    throw new Error('La fusion changerait les nœuds exclus par XPath. Vérifiez la sélection ou la règle.')
   }
  }
  const merged=serializeXml(oldDoc,oldText)
  checkXml(merged)
  const {changes:remaining}=await compareWithRules(merged,newText,event.data.keyName ?? '',ignoreWhitespace,exclusions)
  verifyMergedChanges(changes,selected,remaining)
  if(types.size) {
   // Re-read the serialized XML in case namespace fixup changed a binding.
   const copy=parseXmlDocument(merged)
   function verifyTypes(element:any,saved:any) {
    if(typeValue(types.get(element)??null)!==typeValue(readType(saved))) {
     throw new Error('La copie fusionnée ne conserve pas le type XML attendu.')
    }
    for(let a=element.firstElementChild,b=saved.firstElementChild;a;a=a.nextElementSibling,b=b.nextElementSibling) verifyTypes(a,b)
   }
   verifyTypes(oldDoc.documentElement,copy.documentElement)
  }
  self.postMessage({type:'result',text:merged})
 } catch(error) {
  self.postMessage({type:'error',error:error instanceof Error ? error.message : String(error)})
 }
}
