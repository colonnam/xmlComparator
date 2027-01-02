import { useLanguage } from './Language'
import React, { useEffect, useMemo, useState } from 'react'
import { DifferenceValue } from './Results'
import type { Change } from './report'

const labels: Record<string,string> = { added:'Ajout', removed:'Suppression', modified:'Modification', moved:'Déplacement', uncertain:'À vérifier' }
type Props = { changes: Change[]; selected: number; onSelect: (index:number)=>void }

export function UnifiedView({changes, selected, onSelect}: Props) {
  const { t, msg } = useLanguage()
  const pageSize=50
  const [page,setPage]=useState(0)
  useEffect(()=>setPage(Math.floor(selected/pageSize)),[selected,changes])
  const pages=Math.max(1,Math.ceil(changes.length/pageSize))
  const safePage=Math.min(page,pages-1)
  return <section className="diff-view" aria-label={t("Vue unifiée des différences")}>
    <div className="view-toolbar"><strong>{t("Vue unifiée")}</strong><div><button disabled={safePage===0} onClick={()=>setPage(safePage-1)}>{t("← Précédent")}</button><span> {safePage+1} / {pages} </span><button disabled={safePage>=pages-1} onClick={()=>setPage(safePage+1)}>{t("Suivant →")}</button></div></div>
    {changes.length===0 && <p>{t("Aucune différence dans ce filtre.")}</p>}
    <div className="diff-list">{changes.slice(safePage*pageSize,(safePage+1)*pageSize).map((change,offset)=>{
      const index=safePage*pageSize+offset
      return <button key={index} className={index===selected?'diff-row is-selected':'diff-row'} aria-pressed={index===selected} onClick={()=>onSelect(index)}>
        <span className={'diff-label '+change.kind}>{msg(labels[change.kind] ?? change.kind)}</span><code>{change.path}</code>
        <span className="diff-values"><span>− <DifferenceValue value={change.before}/></span><span>+ <DifferenceValue value={change.after}/></span></span>
      </button>
    })}</div>
  </section>
}

type Branch = { label:string; children:Map<string,Branch>; changes:number[] }
function splitPath(path:string): string[] {
  const parts:string[]=[]
  let start=0, braces=0, brackets=0, quote=''
  for(let i=0;i<path.length;i++){
    const c=path[i]
    if(quote) { if(c===quote) quote=''; continue }
    if(brackets && (c==='"'||c==="'")) { quote=c; continue }
    if(c==='{') braces++
    else if(c==='}') braces=Math.max(0,braces-1)
    else if(!braces && c==='[') brackets++
    else if(!braces && c===']') brackets=Math.max(0,brackets-1)
    else if(c==='/' && !braces && !brackets) {
      if(i>start) parts.push(path.slice(start,i))
      start=i+1
    }
  }
  if(start<path.length) parts.push(path.slice(start))
  return parts
}
function makeTree(changes:Change[]):Branch {
  const root:Branch={label:'',children:new Map(),changes:[]}
  changes.forEach((c,index)=>{
    let branch=root
    for(const segment of splitPath(c.path)){
      if(!branch.children.has(segment)) branch.children.set(segment,{label:segment,children:new Map(),changes:[]})
      branch=branch.children.get(segment)!
    }
    branch.changes.push(index)
  })
  return root
}
function TreeBranch({branch,changes,selected,onSelect,level}:{branch:Branch; changes:Change[]; selected:number; onSelect:(i:number)=>void; level:number}) {
  const { t, msg } = useLanguage()
  const [open,setOpen]=useState(level<2)
  const expandable=branch.children.size>0 || branch.changes.length>0
  return <li>
    <div className="tree-line"><button className="tree-toggle" aria-label={`${open?t("Replier"):t("Déplier")} ${branch.label}`} aria-expanded={open} onClick={()=>setOpen(!open)} disabled={!expandable}>{open?'▾':'▸'}</button><code>{branch.label}</code></div>
    {open && <ul>
      {branch.changes.map(index=><li key={index}><button className={index===selected?'tree-change is-selected':'tree-change'} aria-pressed={index===selected} onClick={()=>onSelect(index)}><span className={changes[index].kind}>{msg(labels[changes[index].kind] ?? changes[index].kind)}</span> <small>{msg(changes[index].detail)}</small></button></li>)}
      {[...branch.children.values()].map(child=><TreeBranch key={child.label} branch={child} changes={changes} selected={selected} onSelect={onSelect} level={level+1}/>)}
    </ul>}
  </li>
}
export function TreeView({changes,selected,onSelect}:Props) {
  const { t } = useLanguage()
  const tree=useMemo(()=>makeTree(changes),[changes])
  return <section className="diff-view tree-view" aria-label={t("Arborescence des différences")}>
    <div className="view-toolbar"><strong>{t("Arborescence des différences")}</strong></div>
    {changes.length===0 ? <p>{t("Aucune différence dans ce filtre.")}</p> :
      <ul>{[...tree.children.values()].map(branch=><TreeBranch key={branch.label} branch={branch} changes={changes} selected={selected} onSelect={onSelect} level={0}/>)}</ul>}
  </section>
}
