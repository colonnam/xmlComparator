import { launchBrowser } from '../tests/browser-launch.mjs'
import assert from 'node:assert/strict'
import { performance } from 'node:perf_hooks'

const size=10_000_000, count=100_000, runs=Number(process.env.RUNS ?? 5), crossParent=process.env.CROSS_PARENT==='1'
assert(Number.isInteger(runs) && runs>0 && runs<=5)
function document(shift) {
  const parts=[]
  for(let i=0;i<count;i++) parts.push(`<x id="a" v="${i+shift}"/>`)
  const elements=parts.join('')
  const content=crossParent ? (shift===0 ? `<r><g id="A">${elements}</g><g id="B"/>` : `<r><g id="A"/><g id="B">${elements}</g>`) : `<r>${elements}`
  const remaining=size-Buffer.byteLength(content)-4
  assert(remaining>=0)
  const result=content+' '.repeat(remaining)+'</r>'
  assert.equal(Buffer.byteLength(result),size)
  return result
}
const before=document(0), after=document(count)
const browser=await launchBrowser()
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
  for(let i=0;i<runs;i++) {
    const previous=await page.evaluate(()=>window.__comparisonResponses), start=performance.now()
    await page.getByRole('button',{name:'Comparer les fichiers'}).click()
    await page.waitForFunction(value=>window.__comparisonResponses>value,previous,{timeout:60000})
    await page.getByRole('heading',{name:'Comparaison à vérifier'}).waitFor({timeout:60000})
    durations.push(Math.round(performance.now()-start))
  }
  assert.equal(await page.locator('.result-summary').textContent(),'0 élément identifié · 0 opération confirmée · 1 cas à vérifier')
  const left=page.getByRole('region',{name:'Candidats version de départ'})
  const right=page.getByRole('region',{name:'Candidats nouvelle version'})
  assert.match(await left.textContent(),/100000 candidats/)
  assert.match(await right.textContent(),/100000 candidats/)
  assert.equal(await left.locator('li').count(),25)
  await left.getByLabel('Page version de départ').fill('4000')
  await left.getByRole('button',{name:'Aller',exact:true}).click()
  assert.equal(await left.locator('li').count(),25)
  assert.match(await left.locator('li').last().textContent(),/position 100000.*v="99999"/)
  const event=page.waitForEvent('download')
  await page.getByRole('button',{name:'Exporter JSON'}).click()
  const stream=await (await event).createReadStream(),parts=[]
  for await(const part of stream)parts.push(part)
  const report=JSON.parse(Buffer.concat(parts).toString('utf8'))
  assert.equal(report.changes.length,1)
  assert.equal(report.changes[0].before_candidates.length,count)
  assert.equal(report.changes[0].after_candidates.length,count)
  assert.equal(report.changes[0].before_candidates.at(-1).sibling_position,count)
  assert.match(report.changes[0].after_candidates.at(-1).preview,/v="199999"/)
  console.log(JSON.stringify({browser:await browser.version(),case:crossParent?'entre parents':'frères',bytes_per_file:size,candidates_per_side:count,runs,durations_ms:durations,visible_per_page:25,json_bytes:parts.reduce((sum,p)=>sum+p.length,0)},null,2))
} finally { await browser.close() }
