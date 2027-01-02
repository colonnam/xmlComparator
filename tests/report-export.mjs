import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import ts from 'typescript'
const source=await readFile(new URL('../src/report.ts',import.meta.url),'utf8')
const js=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ES2022,target:ts.ScriptTarget.ES2022}}).outputText
const {renderReport}=await import(`data:text/javascript;base64,${Buffer.from(js).toString('base64')}`)
const report={options:{key:'auto',ignoreWhitespace:true,ignoreComments:false,ignoreAttributes:'secret',ignoreElements:'',ignoreXPath:''},changes:[{
 kind:'uncertain',path:'/r/x',before:null,after:null,detail:'Ambiguïté',matched_by:null,before_line:1,after_line:1,
 before_context:'<x id="a" secret="TEST_CONFIDENTIEL"/>',after_context:'<x id="a"/>',before_position:[0],after_position:[0],
 before_candidates:[{line:1,offset:3,sibling_position:1,preview:'<x id="a" description="TEST_CONFIDENTIEL">'}],
 after_candidates:[{line:1,offset:3,sibling_position:1,preview:'<x id="a" description="TEST_CONFIDENTIEL">'}],before:'1',after:'2'
}]}
for(const format of ['json','xml','html']) {
 const result=renderReport(report,format,false)
 assert.equal(result.includes('TEST_CONFIDENTIEL'),false,`${format} should remove contexts and candidate previews`)
 assert(result.includes('/r/x'),`${format} should retain the path`)
 assert(result.includes('1') && result.includes('2'),`${format} should retain compared values`)
}
const original=JSON.parse(renderReport(report,'json',true))
assert.equal(original.changes[0].before_candidates[0].preview.includes('TEST_CONFIDENTIEL'),true)
const safe=JSON.parse(renderReport(report,'json',false))
assert.equal(safe.changes[0].before_candidates[0].preview,undefined)
assert.equal(safe.changes[0].before_context,null)
console.log('Exports JSON/XML/HTML : contextes et aperçus retirés, valeurs et chemins conservés')
