import { launchBrowser } from './browser-launch.mjs'
import { preview } from 'vite'
import assert from 'node:assert/strict'

let browser, server
try {
  let base = process.env.BASE_URL
  if (!base) {
    server = await preview({ preview: { host: '127.0.0.1', port: 0, strictPort: true } })
    base = `http://127.0.0.1:${server.httpServer.address().port}/`
  }
  browser = await launchBrowser()
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(String(error)))
  await page.addInitScript(() => {
    window.__progressMessages = []
    const NativeWorker = window.Worker
    window.Worker = new Proxy(NativeWorker, { construct(target, args, newTarget) {
      const worker = Reflect.construct(target, args, newTarget)
      worker.addEventListener('message', event => { if (event.data?.type === 'progress') window.__progressMessages.push(event.data.message) })
      return worker
    } })
  })
  await page.route('**/assets/xml_comparator_bg-*.wasm', async route => {
    await new Promise(resolve => setTimeout(resolve, 700))
    await route.continue().catch(() => {})
  })
  await page.goto(base)
  await page.getByRole('button', { name: 'Charger un exemple' }).click()
  await page.getByRole('button', { name: 'Comparer les fichiers' }).click()
  await page.getByRole('status').filter({ hasText: 'Chargement du moteur…' }).waitFor()
  assert.equal(await page.getByRole('button', { name: 'Annuler', exact: true }).count(), 1)
  await page.getByRole('heading', { name: '2 différences détectées' }).waitFor()
  assert.deepEqual(await page.evaluate(() => window.__progressMessages), [
    'Chargement du moteur…', 'Lecture de la version de départ…', 'Lecture de la nouvelle version…',
    'Analyse et comparaison des documents…', 'Préparation des extraits…'
  ])
  assert.equal(await page.locator('.notice[role=status]').count(), 0)
  await page.locator('summary').click()
  await page.getByLabel('Exclusion XPath').fill('//produit/@prix')
  await page.getByRole('button', { name: 'Aperçu XPath' }).click()
  await page.getByText(/XPath sélectionne 3 nœud\(s\).*3 dans la nouvelle version/).first().waitFor()
  assert.equal(await page.locator('.results').count(), 0)
  assert.equal((await page.evaluate(() => window.__progressMessages)).length, 10)
  assert.deepEqual(errors, [])
  console.log('Étapes de progression, comparaison et aperçu XPath vérifiés')
} finally {
  if (browser) await browser.close()
  if (server) await new Promise(resolve => server.httpServer.close(resolve))
}
