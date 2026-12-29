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
  let requests = 0
  await page.route('**/assets/worker-*.js', async route => {
    if (++requests === 1) await new Promise(resolve => setTimeout(resolve, 600))
    await route.continue().catch(() => {})
  })
  await page.goto(base)
  await page.getByRole('button', { name: 'Charger un exemple' }).click()
  await page.getByRole('button', { name: 'Comparer les fichiers' }).click()
  await page.getByRole('button', { name: 'Annuler', exact: true }).click()
  await page.getByText('Traitement annulé. Aucun résultat n’a été produit.').waitFor()
  assert.equal(await page.locator('.results').count(), 0)
  await page.waitForTimeout(1000)
  assert.equal(await page.locator('.results').count(), 0, 'Un résultat annulé est revenu')
  assert.equal(await page.getByText('Traitement annulé. Aucun résultat n’a été produit.').count(), 1)
  await page.getByRole('button', { name: 'Comparer les fichiers' }).click()
  await page.getByRole('heading', { name: '2 différences détectées' }).waitFor()
  assert.equal(await page.getByText('Traitement annulé. Aucun résultat n’a été produit.').count(), 0)
  assert.deepEqual(errors, [])
  console.log('Annulation annoncée, tâche interrompue et nouvelle comparaison vérifiées')
} finally {
  if (browser) await browser.close()
  if (server) await new Promise(resolve => server.httpServer.close(resolve))
}
