import { launchBrowser } from '../tests/browser-launch.mjs'
import assert from 'node:assert/strict'
import { performance } from 'node:perf_hooks'

const browser=await launchBrowser()
try {
 const page=await browser.newPage()
 await page.goto(process.env.BASE_URL ?? 'http://127.0.0.1:4173/')
 const count=120000
 const first=[]
 const second=[]
 for(let i=0;i<count;i++){
  const item=`<produit id="${String(i).padStart(7,'0')}" prix="00000010" nom="Article de catalogue representatif"/>\n`
  first.push(item)
  second.push(i%100===0?item.replace('00000010','00000011'):item)
 }
 function make(items) {
  const prefix='<catalogue>\n'+items.join('')
  const padding=10_000_000-Buffer.byteLength(prefix)-'</catalogue>'.length
  assert(padding>=0)
  return prefix+' '.repeat(padding)+'</catalogue>'
 }
 const before=make(first),after=make(second)
 assert.equal(Buffer.byteLength(before),10_000_000)
 assert.equal(Buffer.byteLength(after),10_000_000)
 const inputs=page.locator('.source input[type=file]')
 await inputs.nth(0).setInputFiles({name:'before.xml',mimeType:'application/xml',buffer:Buffer.from(before)})
 await inputs.nth(1).setInputFiles({name:'after.xml',mimeType:'application/xml',buffer:Buffer.from(after)})
 await page.getByRole('button',{name:'Comparer les fichiers'}).click()
 await page.getByRole('heading',{name:'1200 différences détectées'}).waitFor({timeout:60000})
 const samples=[]
 for(let i=2;i<=101;i++) {
  const started=performance.now()
  await page.getByRole('button',{name:'Différence suivante'}).click()
  await page.waitForFunction(expected=>document.querySelector('.nav span')?.textContent===expected,`${i} / 1200`)
  const expectedId=String((i-1)*100).padStart(7,'0')
  await page.waitForFunction(id=>{
   const lines=[...document.querySelectorAll('.source-column .source-line.highlighted code')]
   return lines.length===2 && lines.every(line=>line.textContent.includes(`id="${id}"`))
  },expectedId)
  samples.push(performance.now()-started)
 }
 const sorted=[...samples].sort((a,b)=>a-b)
 const p95=sorted[Math.ceil(sorted.length*0.95)-1]
 const p50=sorted[Math.ceil(sorted.length*0.5)-1]
 await page.getByRole('button',{name:'Comparer les fichiers'}).click()
 await page.getByRole('button',{name:'Annuler',exact:true}).waitFor()
 const cancelStart=performance.now()
 await page.getByRole('button',{name:'Annuler',exact:true}).click()
 await page.getByRole('button',{name:'Comparer les fichiers'}).waitFor()
 const cancelMs=performance.now()-cancelStart
 await page.waitForTimeout(1500)
 assert.equal(await page.locator('.results').count(),0,'Un ancien résultat ne doit pas revenir après annulation')
 console.log(JSON.stringify({bytes:10_000_000,items:count,changes:1200,navigations:samples.length,median_ms:Math.round(p50*10)/10,p95_ms:Math.round(p95*10)/10,max_ms:Math.round(sorted.at(-1)*10)/10,cancel_ms:Math.round(cancelMs*10)/10,post_cancel_results:0},null,2))
} finally { await browser.close() }
