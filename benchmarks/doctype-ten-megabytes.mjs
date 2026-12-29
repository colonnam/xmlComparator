import { launchBrowser } from '../tests/browser-launch.mjs'
import assert from 'node:assert/strict'
import { performance } from 'node:perf_hooks'

const size=10_000_000, count=100_000
function document(changed) {
  const parts=['<!DOCTYPE r [<!ENTITY p "10">]><r>']
  for(let i=0;i<count;i++) parts.push(`<x id="${String(i).padStart(6,'0')}" prix="${changed && i%100===0?'11':'&p;'}"/>`)
  const prefix=parts.join(''), missing=size-Buffer.byteLength(prefix)-4
  assert(missing>=0)
  const text=prefix+' '.repeat(missing)+'</r>'
  assert.equal(Buffer.byteLength(text),size)
  return text
}
const before=document(false),after=document(true), browser=await launchBrowser()
try {
  const page=await browser.newPage()
  await page.addInitScript(()=>{
    window.__comparisonResponses=0
    const NativeWorker=window.Worker
    window.Worker=new Proxy(NativeWorker,{construct(target,args,newTarget){
      const worker=Reflect.construct(target,args,newTarget)
      worker.addEventListener('message',event=>{if(['complete','error'].includes(event.data?.type)) window.__comparisonResponses++})
      return worker
    }})
  })
  await page.goto(process.env.BASE_URL ?? 'http://127.0.0.1:4173/')
  const inputs=page.locator('.source input[type=file]')
  await inputs.first().setInputFiles({name:'avant.xml',mimeType:'application/xml',buffer:Buffer.from(before)})
  await inputs.last().setInputFiles({name:'apres.xml',mimeType:'application/xml',buffer:Buffer.from(after)})
  const durations=[]
  for(let i=0;i<5;i++) {
    const previous=await page.evaluate(()=>window.__comparisonResponses),start=performance.now()
    await page.getByRole('button',{name:'Comparer les fichiers'}).click()
    await page.waitForFunction(value=>window.__comparisonResponses>value,previous,{timeout:60000})
    await page.getByRole('heading',{name:'1000 différences détectées'}).waitFor({timeout:60000})
    durations.push(Math.round(performance.now()-start))
  }
  const event=page.waitForEvent('download');await page.getByRole('button',{name:'Exporter JSON'}).click()
  const stream=await (await event).createReadStream(),parts=[];for await(const part of stream)parts.push(part)
  const report=JSON.parse(Buffer.concat(parts).toString('utf8'))
  assert.equal(report.changes.length,1000)
  assert(report.changes.every(c=>c.kind==='modified' && c.before==='10' && c.after==='11'))
  const ids=new Set(report.changes.map(c=>Number(c.path.match(/@id='(\d+)'/)?.[1])))
  for(let i=0;i<count;i+=100) assert(ids.has(i))
  console.log(JSON.stringify({browser:await browser.version(),bytes_per_file:size,items:count,changes:1000,durations_ms:durations},null,2))
} finally {await browser.close()}
