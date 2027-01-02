import { launchBrowser } from '../tests/browser-launch.mjs'
import assert from 'node:assert/strict'
import { performance } from 'node:perf_hooks'
const browser = await launchBrowser()
const page=await browser.newPage()
const requests=[]
page.on('request',req=>requests.push(req.url()))
await page.goto((process.env.BASE_URL ?? 'http://127.0.0.1:4173/'))
let old='<catalogue>\n', fresh=old, n=0
while (old.length+150<10_000_000) {
  const item=`<produit id="${String(n).padStart(7,'0')}" prix="00000010" nom="Article de catalogue representatif"/>\n`
  old+=item; fresh+= n%100===0 ? item.replace('00000010','00000011') : item; n++
}
const pad=' '.repeat(10_000_000-Buffer.byteLength(old)-'</catalogue>'.length)
old+=pad+'</catalogue>';fresh+=pad+'</catalogue>'
assert.equal(Buffer.byteLength(old),10_000_000)
await page.locator('input[type=file]').nth(0).setInputFiles({name:'avant.xml',mimeType:'application/xml',buffer:Buffer.from(old)})
await page.locator('input[type=file]').nth(1).setInputFiles({name:'apres.xml',mimeType:'application/xml',buffer:Buffer.from(fresh)})
let first_ms, durations=[]
for (let run=0;run<=5;run++) {
 const start=performance.now()
 await page.getByRole('button',{name:'Comparer les fichiers'}).click()
 await page.getByRole('heading',{name:`${Math.ceil(n/100)} différences détectées`}).waitFor({timeout:60000})
  await page.waitForFunction(()=>{
    const lines=[...document.querySelectorAll('.source-column .source-line.highlighted code')]
    return lines.length===2 && lines[0].textContent.includes('id="0000000"') && lines[1].textContent.includes('id="0000000"')
  })
 const elapsed=Math.round(performance.now()-start)
 if(run===0) first_ms=elapsed
 else durations.push(elapsed)
}
const downloadPromise = page.waitForEvent('download')
await page.getByRole('button',{name: /Exporter JSON/}).click()
const download = await downloadPromise
const stream = await download.createReadStream()
const parts=[]
for await (const chunk of stream) parts.push(chunk)
const report = JSON.parse(Buffer.concat(parts).toString())
assert.equal(report.changes.length, Math.ceil(n/100))
const seen = new Set()
for (const change of report.changes) {
  assert.equal(change.kind, 'modified')
  assert.equal(change.before, '00000010')
  assert.equal(change.after, '00000011')
  const id = Number(change.path.match(/@id='(\d+)'/)?.[1])
  assert(Number.isInteger(id) && id % 100 === 0 && id < n)
  seen.add(id)
}
assert.equal(seen.size, Math.ceil(n/100))
const base = process.env.BASE_URL ?? 'http://127.0.0.1:4173/'
assert(requests.every(url=>url.startsWith(base) || url.startsWith(`blob:${base}`)))
console.log(JSON.stringify({n,modifications:Math.ceil(n/100),taille:10_000_000,first_ms,durations_ms:durations,network_requests:requests},null,2))
await browser.close()
