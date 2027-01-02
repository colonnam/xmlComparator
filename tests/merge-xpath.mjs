import { launchBrowser } from './browser-launch.mjs'
import assert from 'node:assert/strict'

const browser=await launchBrowser()
try {
 const page=await browser.newPage()
 await page.goto(process.env.BASE_URL ?? 'http://127.0.0.1:4173/')
 const sources=page.locator('.source textarea')
 await page.getByText('Règles d’exclusion').click()
 const xpath=page.getByLabel('Exclusion XPath')
 async function setup(before,after,expression) {
  if(await page.locator('.merge-panel').count()) await page.getByRole('button',{name:'Masquer la fusion'}).click()
  await sources.nth(0).fill(before);await sources.nth(1).fill(after);await xpath.fill(expression)
  await page.getByRole('button',{name:'Comparer les fichiers'}).click()
  await page.locator('.results').waitFor()
  if(await page.locator('.merge-panel').count()===0) await page.getByRole('button',{name:'Fusionner des différences'}).click()
  return page.locator('.merge-row')
 }
 async function addAndPreview(expression,after) {
  const rows=await setup('<r><a/></r>',after,expression)
  await rows.filter({hasText:'ajouté'}).locator('input').check()
  await page.getByRole('button',{name:'Prévisualiser la fusion'}).click()
  return rows
 }
 for(const expression of ['//inexistant','//a']) {
  await addAndPreview(expression,'<r><a/><b/></r>')
  await page.getByLabel('Copie fusionnée').or(page.locator('.merge-panel [role=alert]')).waitFor()
  assert.deepEqual(await page.locator('.merge-panel [role=alert]').allTextContents(),[])
  const copied=await page.getByLabel('Copie fusionnée').inputValue()
  assert.match(copied,/<b\s*\/>/)
 }
 for(const [expression,after] of [
  ['//b/@secret','<r><a/><b secret="X"/></r>'],
  ['//b/descendant::z','<r><a/><b><z/></b></r>'],
 ]) {
  const rows=await setup('<r><a/></r>',after,expression)
  await rows.filter({hasText:'ajouté'}).locator('input').check()
  await page.getByRole('button',{name:'Prévisualiser la fusion'}).click()
  await page.locator('.merge-panel [role=alert]').waitFor()
  assert.match(await page.locator('.merge-panel [role=alert]').textContent(),/contient des données exclues/)
  assert.equal(await page.getByLabel('Copie fusionnée').count(),0)
 }
 const rows=await setup('<r><a/><b secret="X"/></r>','<r><a/></r>','//b/@secret')
 await rows.filter({hasText:'supprimé'}).locator('input').check()
 await page.getByRole('button',{name:'Prévisualiser la fusion'}).click()
 await page.locator('.merge-panel [role=alert]').waitFor()
 assert.match(await page.locator('.merge-panel [role=alert]').textContent(),/contient des données exclues/)
 console.log('Fusions permises si XPath ne touche pas la branche; ajouts/suppressions protégés si XPath la touche')
} finally {await browser.close()}
