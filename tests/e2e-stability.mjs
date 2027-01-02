import { launchBrowser } from './browser-launch.mjs'
import assert from 'node:assert/strict'

const browser=await launchBrowser()
try {
 const page=await browser.newPage()
 await page.goto(process.env.BASE_URL ?? 'http://127.0.0.1:4173/')
 await page.getByRole('button',{name:'Charger un exemple'}).click()
 const sources=page.locator('.source textarea')
 const originalBefore=await sources.first().inputValue(),originalAfter=await sources.last().inputValue()
 await page.getByRole('button',{name:'Comparer les fichiers'}).click()
 await page.getByRole('heading',{name:'2 différences détectées'}).waitFor()
 assert.match(await page.locator('.detail').textContent(),/@id/)
 assert.equal(await page.locator('.result-summary').textContent(),'1 élément identifié · 2 opérations confirmées · 0 cas à vérifier')
 async function download(format) {
  const event=page.waitForEvent('download');await page.getByRole('button',{name:`Exporter ${format}`}).click()
  const stream=await (await event).createReadStream(),parts=[];for await(const part of stream)parts.push(part)
  return Buffer.concat(parts).toString('utf8')
 }
 const json=JSON.parse(await download('JSON')),xml=await download('XML'),html=await download('HTML')
 assert.equal(json.changes.length,2)
 assert.equal(xml.split('<difference>').length-1,2)
 const rows=await page.evaluate(({xml,html})=>{
  const parser=new DOMParser()
  const x=parser.parseFromString(xml,'application/xml')
  const h=parser.parseFromString(html,'text/html')
  return {
   xml:[...x.querySelectorAll('difference')].map(row=>['kind','path','before','after'].map(key=>row.querySelector(key).textContent)),
   html:[...h.querySelectorAll('tbody tr')].map(row=>[0,1,3,4].map(i=>row.cells[i].textContent))
  }
 },{xml,html})
 const expectedRows=json.changes.map(c=>[c.kind,c.path,c.before,c.after])
 assert.deepEqual(rows.xml,expectedRows)
 assert.deepEqual(rows.html,expectedRows)
 assert(json.changes.some(change=>change.kind==='moved'&&change.matched_by==='id'&&change.before==='1'&&change.after==='3'&&change.path.includes("@id='A'")))
 assert(json.changes.some(change=>change.kind==='modified'&&change.before==='10'&&change.after==='12'))
 await page.getByRole('button',{name:'Fusionner des différences'}).click()
 const mergeRows=page.locator('.merge-row')
 for(const row of await mergeRows.all()) await row.locator('input').check()
 await page.getByRole('button',{name:'Prévisualiser la fusion'}).click()
 const merged=page.getByLabel('Copie fusionnée')
 await merged.or(page.locator('.merge-panel [role=alert]')).waitFor()
 assert.deepEqual(await page.locator('.merge-panel [role=alert]').allTextContents(),[])
 const mergedText=await merged.inputValue()
 const expected=await page.evaluate(()=>document.querySelectorAll('.source textarea')[1].value)
 const expectedTree=await page.evaluate(text=>{
  const d=new DOMParser().parseFromString(text,'application/xml')
  return [...d.documentElement.children].map(node=>`${node.getAttribute('id')}:${node.getAttribute('prix')}`)
 },expected)
 const actualTree=await page.evaluate(text=>{
  const d=new DOMParser().parseFromString(text,'application/xml')
  return [...d.documentElement.children].map(node=>`${node.getAttribute('id')}:${node.getAttribute('prix')}`)
 },mergedText)
 assert.deepEqual(actualTree,expectedTree)
 assert.equal(await sources.first().inputValue(),originalBefore)
 assert.equal(await sources.last().inputValue(),originalAfter)
 await page.getByRole('button',{name:'Masquer la fusion'}).click()
 await sources.first().fill(mergedText)
 await sources.last().fill(originalAfter)
 await page.getByRole('button',{name:'Comparer les fichiers'}).click()
 await page.getByRole('heading',{name:'Aucune différence selon les règles actives'}).waitFor()
 assert.equal(await page.locator('.result-summary').textContent(),'0 élément identifié · 0 opération confirmée · 0 cas à vérifier')
 console.log('Exemple complet : déplacements, prix, trois exports, copie fusionnée puis zéro écart')
} finally {await browser.close()}
