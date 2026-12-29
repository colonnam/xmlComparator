import { parseXmlDocument, serializeToWellFormedString } from 'slimdom'
import init, { compare_xml } from '../wasm/pkg/xml_comparator'
import { readSource } from './readXml'
import type { Change } from './report'

type Work = {before:string|File;after:string|File;changes:Change[];selected:number[];ignoreComments:boolean}
function withinGroup(path:string,group:string):boolean {
 return path===group || (path.startsWith(group) && ['[','/'].includes(path[group.length]))
}
self.onmessage=async (event:MessageEvent<Work>)=>{
 try {
  const {before,after,changes,selected,ignoreComments}=event.data
  const oldText=await readSource(before), newText=await readSource(after)
  await init()
  compare_xml(oldText,oldText,'',true,'{}')
  compare_xml(newText,newText,'',true,'{}')
  const oldDoc=parseXmlDocument(oldText), newDoc=parseXmlDocument(newText)
  if(oldDoc.doctype || newDoc.doctype) throw new Error('Fusion indisponible pour un document avec DOCTYPE afin de préserver sa déclaration DTD.')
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
   return (Array.from(parent.childNodes) as any[]).some(n=>n.nodeType===4 || (n.nodeType===3 && (preserve || /\S/.test(n.data))))
  }
  function sameName(a:any,b:any):boolean {return a.localName===b.localName && a.namespaceURI===b.namespaceURI}
  function outside(doc:any, prologue:boolean):any[] {
   const result=[]
   let seenRoot=false
   for(const node of Array.from(doc.childNodes) as any[]) {
    if(node===doc.documentElement) {seenRoot=true;continue}
    if((prologue ? !seenRoot : seenRoot) && (node.nodeType===7 || node.nodeType===8)) result.push(node)
   }
   return result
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
    return {kind:'crossMove',parent:destination,node,previous,next,order:change.after_position!.at(-1)!,path:change.before_position!,destinationPath:change.destination_before_parent_position}
   }
   if(change.kind==='added' || change.kind==='removed' || change.kind==='moved') {
    if(!change.before_parent_position || !change.after_parent_position) throw new Error('Position du parent manquante.')
    const oldParent=resolve(oldDoc,change.before_parent_position), newParent=resolve(newDoc,change.after_parent_position)
    if(!sameName(oldParent,newParent)) throw new Error(`Parents incompatibles pour ${change.path}.`)
    if(isMixed(oldParent)||isMixed(newParent)) throw new Error(`Changement de structure dans un contenu mixte ou avec xml:space préservé impossible : ${change.path}`)
    if(change.kind==='removed') {
     const node=resolve(oldDoc,change.before_position)
     if(node.parentNode!==oldParent) throw new Error('Le parent de l’élément supprimé a changé.')
     const expanded=node.namespaceURI ? `{${node.namespaceURI}}${node.localName}` : node.localName
     if(expanded!==change.before) throw new Error('L’élément supprimé ne correspond plus à la comparaison.')
     return {kind:'remove',parent:oldParent,node,path:change.before_position!}
    }
    const target=resolve(newDoc,change.after_position)
    if(target.parentNode!==newParent) throw new Error('Le parent de l’élément cible a changé.')
    const previous=change.before_previous_position ? resolve(oldDoc,change.before_previous_position) : null
    const next=change.before_next_position ? resolve(oldDoc,change.before_next_position) : null
    if((previous && previous.parentNode!==oldParent)||(next && next.parentNode!==oldParent)) throw new Error('Un repère de position est invalide.')
    if(change.kind==='moved') {
     const node=resolve(oldDoc,change.before_position)
     if(node.parentNode!==oldParent || !sameName(node,target)) throw new Error(`Élément déplacé incompatible : ${change.path}`)
     return {kind:'move',parent:oldParent,node,previous,next,order:change.after_position!.at(-1)!,path:change.before_position!}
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
   if(change.detail==='Attribut') {
    const marker=change.path.lastIndexOf('/@')
    if(marker<0) throw new Error('Nom d’attribut introuvable.')
    const name=change.path.slice(marker+2)
    const expanded=name.match(/^\{([^}]*)\}(.+)$/)
    const ns=expanded ? expanded[1] : null, local=expanded ? expanded[2] : name
    const l=left.getAttributeNodeNS(ns,local), r=right.getAttributeNodeNS(ns,local)
    if((l?.value??null)!==change.before || (r?.value??null)!==change.after) throw new Error(`Valeur modifiée depuis la comparaison : ${change.path}`)
    return {kind:'attribute',left,right,ns,local,attribute:r,leftPath:change.before_position}
   }
   const oldChildren=(Array.from(left.childNodes) as any[]).filter(n=>n.nodeType===1)
   const newChildren=(Array.from(right.childNodes) as any[]).filter(n=>n.nodeType===1)
   const pairs=change.content_pairs
   if(oldChildren.length!==newChildren.length || !pairs || pairs.length!==oldChildren.length ||
      pairs.some(([before,after],index)=>before!==index || after!==index)) {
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
   } else {
    while(operation.left.firstChild) operation.left.removeChild(operation.left.firstChild)
    let index=0
    for(const node of Array.from(operation.right.childNodes) as any[]) {
     operation.left.appendChild(node.nodeType===1 ? operation.oldChildren[index++] : oldDoc.importNode(node,true))
    }
   }
  }
  for(const operation of removed) operation.parent.removeChild(operation.node)
  const moves=operations.filter(operation=>operation.kind==='move')
  const crossMoves=operations.filter(operation=>operation.kind==='crossMove')
  if([...moves,...crossMoves].some(move=>removed.some(item=>
    (item.path!.length <= move.path!.length && item.path!.every((v:number,i:number)=>move.path[i]===v)) ||
    (move.destinationPath && item.path!.length <= move.destinationPath.length && item.path!.every((v:number,i:number)=>move.destinationPath[i]===v))))) {
   throw new Error('Un déplacement et la suppression de son parent sont sélectionnés ensemble.')
  }
  function place(items:any[], moving:boolean) {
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
   for(const operation of items) {
    const node=moving ? operation.node : oldDoc.importNode(operation.node,true)
    if(operation.next) operation.parent.insertBefore(node,operation.next)
    else if(operation.previous) operation.parent.insertBefore(node,operation.previous.nextSibling)
    else {
     if((Array.from(operation.parent.childNodes) as any[]).some(n=>n.nodeType===1 && n!==node && !items.some(a=>a.inserted===n))) {
      throw new Error('Insertion impossible sans repère fiable. Sélectionnez les suppressions nécessaires.')
     }
     operation.parent.appendChild(node)
    }
    operation.inserted=node
   }
  }
  place(moves,true)
  // Detach all selected cross-parent moves first so swaps can be applied
  // without treating the element being moved away as an unselected anchor.
  for(const operation of crossMoves) operation.node.parentNode.removeChild(operation.node)
  place(crossMoves,true)
  place(operations.filter(operation=>operation.kind==='add'),false)
  const declaration=oldText.match(/^\uFEFF?<\?xml\s+[^?]*\?>/i)?.[0] ?? ''
  const merged=(declaration ? declaration+'\n' : '')+serializeToWellFormedString(oldDoc)
  compare_xml(merged,merged,'',true,'{}')
  self.postMessage({type:'result',text:merged})
 } catch(error) {
  self.postMessage({type:'error',error:error instanceof Error ? error.message : String(error)})
 }
}
