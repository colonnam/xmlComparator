import { launchBrowser } from '../tests/browser-launch.mjs'
import assert from 'node:assert/strict'
import { performance } from 'node:perf_hooks'

const target=10_000_000, suffix='</r>', count=40_000
function make(version) {
 const children=Array.from({length:count},(_,i)=>`<x code="${i%1000}" shop="${Math.floor(i/1000)}" price="${i===count-1&&version===2?12:10}"/>`).join('')
 const prefix=`<r>${children}`
 const padding=target-Buffer.byteLength(prefix)-Buffer.byteLength(suffix)
 assert(padding>=0,'Document exceeds target size')
 const xml=prefix+' '.repeat(padding)+suffix
 assert.equal(Buffer.byteLength(xml),target)
 return xml
}
const before=make(1),after=make(2),browser=await launchBrowser()
try {
 const durations=[]
 for(let run=0;run<5;run++) {
  const page=await browser.newPage()
  await page.goto(process.env.BASE_URL ?? 'http://127.0.0.1:4173/')
  await page.getByLabel('Identification').selectOption('manual')
  await page.getByLabel('Attribut identifiant').fill('code\nshop')
  const inputs=page.locator('.source input[type=file]')
  await inputs.nth(0).setInputFiles({name:'before.xml',mimeType:'application/xml',buffer:Buffer.from(before)})
  await inputs.nth(1).setInputFiles({name:'after.xml',mimeType:'application/xml',buffer:Buffer.from(after)})
  const start=performance.now()
  await page.getByRole('button',{name:'Comparer les fichiers'}).click()
  await page.getByRole('heading',{name:'1 différence détectée'}).waitFor({timeout:60_000})
  assert.match(await page.locator('.detail').textContent(),/@code='999' and @shop='39'/)
  assert.match(await page.locator('.values pre').nth(1).textContent(),/10/)
  assert.match(await page.locator('.values pre').nth(3).textContent(),/12/)
  durations.push(Math.round((performance.now()-start)*10)/10)
  await page.close()
 }
 const sorted=[...durations].sort((a,b)=>a-b)
 console.log(JSON.stringify({benchmark:'composite-keys',children:count,bytes_each:target,key:'code + shop',changes:1,durations_ms:durations,median_ms:sorted[2],min_ms:sorted[0],max_ms:sorted.at(-1)},null,2))
} finally { await browser.close() }
