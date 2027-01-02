import { launchBrowser } from '../tests/browser-launch.mjs'
import assert from 'node:assert/strict'
import { performance } from 'node:perf_hooks'

const target=10_000_000
const suffix='</r>'
const cases=[
 {count:10_000,keyed:false},
 {count:20_000,keyed:false},
 {count:40_000,keyed:false},
 {count:80_000,keyed:false},
 {count:40_000,keyed:true},
]
function make(count,keyed,version) {
 const child=keyed
  ? Array.from({length:count},(_,i)=>`<x id="${i}"/>`).join('')
  : '<x/>'.repeat(count)
 const prefix=`<r v="${version}">${child}`
 const padding=target-Buffer.byteLength(prefix)-Buffer.byteLength(suffix)
 assert(padding>=0,`Document too large: ${count} children`)
 const xml=prefix+' '.repeat(padding)+suffix
 assert.equal(Buffer.byteLength(xml),target)
 return xml
}
const browser=await launchBrowser()
try {
 const results=[]
 for(const {count,keyed} of cases) {
  const before=make(count,keyed,1),after=make(count,keyed,2)
  const durations=[]
  let first_ms
  for(let run=0;run<=5;run++) {
   const page=await browser.newPage()
   await page.goto(process.env.BASE_URL ?? 'http://127.0.0.1:4173/')
   const inputs=page.locator('.source input[type=file]')
   await inputs.nth(0).setInputFiles({name:'before.xml',mimeType:'application/xml',buffer:Buffer.from(before)})
   await inputs.nth(1).setInputFiles({name:'after.xml',mimeType:'application/xml',buffer:Buffer.from(after)})
   const start=performance.now()
   await page.getByRole('button',{name:'Comparer les fichiers'}).click()
   await page.getByRole('heading',{name:'1 différence détectée'}).waitFor({timeout:60_000})
   await page.waitForFunction(()=>{
    const left=[...document.querySelectorAll('.source-column .source-line.highlighted code')]
    return left.length===2 && left[0].textContent.includes('v="1"') && left[1].textContent.includes('v="2"')
   },null,{timeout:60_000})
   const elapsed=Math.round((performance.now()-start)*10)/10
   assert.equal(await page.locator('.detail .path').textContent(),'/r/@v')
   assert.equal(await page.locator('.detail .badge').textContent(),'Modification')
   assert.deepEqual(await page.locator('.values pre:not(.context)').allTextContents(),['1','2'])
   if(run===0) first_ms=elapsed
   else durations.push(elapsed)
   await page.close()
  }
  const sorted=[...durations].sort((a,b)=>a-b)
  results.push({children:count,keyed,bytes_each:target,first_ms,durations_ms:durations,median_ms:sorted[2],min_ms:sorted[0],max_ms:sorted.at(-1)})
  console.log(JSON.stringify(results.at(-1)))
 }
 console.log(JSON.stringify({benchmark:'unkeyed',runs:5,results},null,2))
} finally { await browser.close() }
