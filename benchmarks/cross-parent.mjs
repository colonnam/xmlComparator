import { launchBrowser } from '../tests/browser-launch.mjs'
import assert from 'node:assert/strict'
import { performance } from 'node:perf_hooks'
const browser=await launchBrowser()
try {
 const page=await browser.newPage()
 await page.goto(process.env.BASE_URL ?? 'http://127.0.0.1:4173/')
 const count=100000
 const items=Array.from({length:count},(_,i)=>`<item id="${String(i).padStart(6,'0')}" v="1" note="Données de comparaison reproductibles"/>`)
 const moved=123
 const first=items.slice(0,count/2), second=items.slice(count/2)
 const newerFirst=first.filter((_,i)=>i!==moved)
 const newerSecond=[...second,items[moved].replace('v="1"','v="2"')]
 function document(a,b){
  const prefix='<r><g id="A">'+a.join('')+'</g><g id="B">'+b.join('')+'</g>'
  const bytes=Buffer.byteLength(prefix)
  assert(bytes<10_000_000-4)
  return prefix+' '.repeat(10_000_000-bytes-4)+'</r>'
 }
 const before=document(first,second), after=document(newerFirst,newerSecond)
 assert.equal(Buffer.byteLength(before),10_000_000)
 assert.equal(Buffer.byteLength(after),10_000_000)
 await page.locator('input[type=file]').nth(0).setInputFiles({name:'before.xml',mimeType:'application/xml',buffer:Buffer.from(before)})
 await page.locator('input[type=file]').nth(1).setInputFiles({name:'after.xml',mimeType:'application/xml',buffer:Buffer.from(after)})
 const durations=[]
 for(let i=0;i<5;i++){
  const start=performance.now()
  await page.getByRole('button',{name:'Comparer les fichiers'}).click()
  await page.getByRole('heading',{name:'2 différences détectées'}).waitFor({timeout:60000})
  durations.push(Math.round(performance.now()-start))
 }
 const wait=page.waitForEvent('download')
 await page.getByRole('button',{name:'Exporter JSON'}).click()
 const stream=await (await wait).createReadStream(), parts=[]
 for await(const chunk of stream)parts.push(chunk)
 const report=JSON.parse(Buffer.concat(parts).toString())
 assert.equal(report.changes.length,2)
 assert.equal(report.changes.filter(x=>x.kind==='moved'&&x.cross_parent===true).length,1)
 assert.equal(report.changes.filter(x=>x.kind==='modified'&&x.path.endsWith('/@v')).length,1)
 console.log(JSON.stringify({bytes:10_000_000,items:count,case:'déplacement entre parents et modification',durations_ms:durations},null,2))
} finally { await browser.close() }
