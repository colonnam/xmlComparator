import init from '../wasm/pkg/xml_comparator'
import { compareWithRules } from './compareWithRules'
import { readSource } from './readXml'
import { summarizeChanges } from './report'

type Pair = { path: string; left: number | null; right: number | null }
type Work = { left: File[]; right: File[]; pairs: Pair[]; key: string; ignoreWhitespace: boolean; exclusions: string }

self.onmessage = async (event: MessageEvent<Work>) => {
  const {left,right,pairs,key,ignoreWhitespace,exclusions}=event.data
  try {
    await init()
    for (let i=0;i<pairs.length;i++) {
      const pair=pairs[i]
      let status: string
      let detail = ''
      if (pair.left === null) status='added'
      else if (pair.right === null) status='removed'
      else {
        try {
          const a=await readSource(left[pair.left])
          const b=await readSource(right[pair.right])
          const {changes,counts}: {changes:Array<{kind:string}>;counts:{before:number;after:number}|null}=await compareWithRules(a,b,key,ignoreWhitespace,exclusions)
          const summary=summarizeChanges(changes as any)
          status=summary.incomplete ? 'incomplete' : summary.toReview ? 'review' : summary.operations ? 'changed' : 'same'
          detail=summary.incomplete ? `${summary.operations} opération${summary.operations===1?'':'s'} ${summary.operations===1?'détectée':'détectées'} sous réserve · DTD non évaluée` : `${summary.operations} différence${summary.operations===1?'':'s'}` + (summary.toReview ? ` · ${summary.toReview} à vérifier` : '') + (counts ? ` · XPath ${counts.before} / ${counts.after}` : '')
        } catch (error) {
          status='error'
          detail=error instanceof Error ? error.message : String(error)
        }
      }
      self.postMessage({type:'item', index:i, status, detail})
    }
    self.postMessage({type:'complete'})
  } catch (error) {
    self.postMessage({type:'error', error:error instanceof Error ? error.message : String(error)})
  }
}
