import { launchBrowser } from './browser-launch.mjs'
import assert from 'node:assert/strict'
const browser=await launchBrowser()
try {
 const page=await browser.newPage()
 await page.goto(process.env.BASE_URL ?? 'http://127.0.0.1:4173/')
 const sources=page.locator('.source textarea')
 const before='<r>avant <b id="a" v="1">ancien</b> fin</r>'
 const after='<r>début <b id="a" v="2">nouveau</b> fin</r>'
 await sources.nth(0).fill(before);await sources.nth(1).fill(after)
 await page.getByRole('button',{name:'Comparer les fichiers'}).click()
 await page.getByRole('heading',{name:'3 différences détectées'}).waitFor()
 await page.getByRole('button',{name:'Fusionner des différences'}).click()
 let rows=page.locator('.merge-row')
 await rows.filter({hasText:'/r/node()'}).locator('input').check()
 await page.getByRole('button',{name:'Prévisualiser la fusion'}).click()
 await page.getByLabel('Copie fusionnée').waitFor()
 let preview=await page.getByLabel('Copie fusionnée').inputValue()
 let state=await page.evaluate(text=>{
  const r=new DOMParser().parseFromString(text,'application/xml').documentElement
  return {text:r.textContent,value:r.querySelector('b')?.getAttribute('v')}
 },preview)
 assert.deepEqual(state,{text:'début ancien fin',value:'1'})
 await rows.filter({hasText:'@v'}).locator('input').check()
 await rows.filter({hasText:"/b[@id='a']/node()"}).locator('input').check()
 await page.getByRole('button',{name:'Prévisualiser la fusion'}).click()
 await page.getByLabel('Copie fusionnée').waitFor()
 preview=await page.getByLabel('Copie fusionnée').inputValue()
 state=await page.evaluate(text=>{
  const r=new DOMParser().parseFromString(text,'application/xml').documentElement
  return {text:r.textContent,value:r.querySelector('b')?.getAttribute('v')}
 },preview)
 assert.deepEqual(state,{text:'début nouveau fin',value:'2'})
 assert.equal(await sources.nth(0).inputValue(),before)
 await page.getByRole('button',{name:'Masquer la fusion'}).click()
 await sources.nth(0).fill('<r>avant<x id="a"/><x id="b"/>fin</r>')
 await sources.nth(1).fill('<r>après<x id="b"/><x id="a"/>fin</r>')
 await page.getByRole('button',{name:'Comparer les fichiers'}).click()
 await page.getByRole('heading',{name:'2 différences détectées'}).waitFor()
 await page.getByRole('button',{name:'Fusionner des différences'}).click()
 rows=page.locator('.merge-row')
 await rows.filter({hasText:'/r/node()'}).locator('input').check()
 await page.getByRole('button',{name:'Prévisualiser la fusion'}).click()
 await page.locator('.merge-panel [role=alert]').waitFor()
 assert.match(await page.locator('.merge-panel [role=alert]').textContent(),/ajoutés, supprimés, déplacés ou ambigus/)
 assert.equal(await page.getByLabel('Copie fusionnée').count(),0)
 console.log('Fusion du texte mixte et protection des changements structurels vérifiées')
} finally { await browser.close() }
