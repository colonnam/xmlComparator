import { compare_xml } from '../wasm/pkg/xml_comparator'

export async function compareWithRules(a:string,b:string,key:string,ignoreWhitespace:boolean,exclusions:string) {
  const options=JSON.parse(exclusions)
  let counts: {before:number; after:number}|null = null
  if(options.ignoreXPath) {
    // Reject unsupported input before creating a DOM or evaluating XPath.
    const checked=JSON.parse(compare_xml(a,b,key,ignoreWhitespace,'{}'))
    if(checked.some((change:any)=>change.kind==='uncertain' && change.path==='/doctype()')) throw new Error('XPath indisponible : la DTD de ce document n’est pas entièrement évaluée.')
    const {xpathTargets}=await import('./xpathExclusions')
    const beforeTargets=xpathTargets(a,options.ignoreXPath)
    const afterTargets=xpathTargets(b,options.ignoreXPath)
    counts={before:beforeTargets.length,after:afterTargets.length}
    options.beforeTargets=beforeTargets
    options.afterTargets=afterTargets
  }
  return { changes:JSON.parse(compare_xml(a,b,key,ignoreWhitespace,JSON.stringify(options))), counts }
}
