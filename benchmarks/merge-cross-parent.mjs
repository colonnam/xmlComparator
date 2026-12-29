import { launchBrowser } from '../tests/browser-launch.mjs'
import assert from 'node:assert/strict'
import { performance } from 'node:perf_hooks'
import { createHash } from 'node:crypto'

const browser=await launchBrowser()
try {
 const page=await browser.newPage()
 const external=[]
 const base=process.env.BASE_URL ?? 'http://127.0.0.1:4173/'
 const origin=new URL(base).origin
 await page.route('**/*',route=>{
  if(new URL(route.request().url()).origin!==origin){external.push(route.request().url());return route.abort()}
  return route.continue()
 })
 await page.goto(base)
 const count=100000
 const items=Array.from({length:count},(_,i)=>`<item id="${String(i).padStart(6,'0')}" v="1" note="Données de comparaison reproductibles"/>`)
 const moved=123
 const first=items.slice(0,count/2), second=items.slice(count/2)
 function doc(a,b) {
  const prefix='<r><g id="A">'+a.join('')+'</g><g id="B">'+b.join('')+'</g>'
  const bytes=Buffer.byteLength(prefix)
  assert(bytes<10_000_000-4)
  return prefix+' '.repeat(10_000_000-bytes-4)+'</r>'
 }
 const before=doc(first,second)
 const after=doc(first.filter((_,i)=>i!==moved),[...second,items[moved].replace('v="1"','v="2"')])
 assert.equal(Buffer.byteLength(before),10_000_000)
 assert.equal(Buffer.byteLength(after),10_000_000)
 const fileInputs=page.locator('input[type=file]')
 await fileInputs.nth(0).setInputFiles({name:'before.xml',mimeType:'application/xml',buffer:Buffer.from(before)})
 await fileInputs.nth(1).setInputFiles({name:'after.xml',mimeType:'application/xml',buffer:Buffer.from(after)})
 await page.getByRole('button',{name:'Comparer les fichiers'}).click()
 await page.getByRole('heading',{name:'2 différences détectées'}).waitFor({timeout:60000})
 await page.getByRole('button',{name:'Fusionner des différences'}).click()
 const boxes=page.locator('.merge-row input')
 assert.equal(await boxes.count(),2)
 for(let i=0;i<2;i++) await boxes.nth(i).check()
 const durations=[]
 for(let i=0;i<3;i++) {
  const start=performance.now()
  await page.getByRole('button',{name:'Prévisualiser la fusion'}).click()
  await page.getByLabel('Copie fusionnée').waitFor({timeout:120000})
  durations.push(Math.round(performance.now()-start))
 }
 const merged=await page.getByLabel('Copie fusionnée').inputValue()
 assert.equal(merged,after,'La copie complète doit correspondre au document cible')
 const hashes=await page.evaluate(async()=>{
  const inputs=[...document.querySelectorAll('.source input[type=file]')]
  return Promise.all(inputs.map(async input=>{
   const bytes=await input.files[0].arrayBuffer()
   const digest=await crypto.subtle.digest('SHA-256',bytes)
   return [...new Uint8Array(digest)].map(x=>x.toString(16).padStart(2,'0')).join('')
  }))
 })
 const hash=text=>createHash('sha256').update(text).digest('hex')
 assert.deepEqual(hashes,[hash(before),hash(after)])
 assert.deepEqual(external,[])
 console.log(JSON.stringify({bytes:10_000_000,items:count,case:'fusion d’un déplacement entre parents et d’une modification',durations_ms:durations,originaux:'empreintes vérifiées',resultat:'identique à la cible'},null,2))
} finally { await browser.close() }
