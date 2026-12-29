import { launchBrowser } from './browser-launch.mjs'
import assert from 'node:assert/strict'
const browser=await launchBrowser()
try {
 const page=await browser.newPage()
 await page.goto(process.env.BASE_URL ?? 'http://127.0.0.1:4173/')
 await page.getByLabel('Identification').selectOption('manual')
 await page.getByLabel('Attribut identifiant').fill('id')
 const sources=page.locator('.source textarea')
 const xml=values=>'<r>'+values.map(id=>`<x id="${id}"/>`).join('')+'</r>'
 let seed=1234567
 const random=()=>{seed=(seed*16807)%2147483647;return seed}
 const original=['a','b','c','d','e']
 for(let round=0;round<35;round++){
  const target=[...original]
  for(let i=target.length-1;i>0;i--){const j=random()%(i+1);[target[i],target[j]]=[target[j],target[i]]}
  if(round%3===0) target.splice(random()%target.length,1)
  if(round%4===0) target.splice(random()%(target.length+1),0,'z')
  await sources.nth(0).fill(xml(original));await sources.nth(1).fill(xml(target))
  await page.getByRole('button',{name:'Comparer les fichiers'}).click()
  await page.locator('.results h2').waitFor()
  const heading=await page.locator('.results h2').textContent()
  if(heading.startsWith('Aucune')) {assert.deepEqual(target,original);continue}
  const open=page.getByRole('button',{name:'Fusionner des différences'})
  if(await open.count()) await open.click()
  const boxes=page.locator('.merge-row input:not(:disabled)')
  const n=await boxes.count()
  for(let i=0;i<n;i++) await boxes.nth(i).check()
  assert(n>0,`Aucune opération pour ${target}`)
  await page.getByRole('button',{name:'Prévisualiser la fusion'}).click()
  await Promise.race([page.getByLabel('Copie fusionnée').waitFor({timeout:15000}),page.locator('.merge-panel [role=alert]').waitFor({timeout:15000})]).catch(()=>{})
  const errors=page.locator('.merge-panel [role=alert]')
  if(await errors.count()) throw Error(`Cas ${round}, cible ${target}: ${await errors.textContent()}`)
  const text=await page.getByLabel('Copie fusionnée').inputValue()
  const actual=await page.evaluate(text=>[...new DOMParser().parseFromString(text,'application/xml').querySelectorAll('x')].map(e=>e.getAttribute('id')),text)
  assert.deepEqual(actual,target,`Cas ${round}`)
 }
 console.log('35 permutations avec ajouts et suppressions vérifiées')
} finally { await browser.close() }
