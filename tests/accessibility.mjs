import { launchBrowser } from './browser-launch.mjs'
import AxeBuilder from '@axe-core/playwright'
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
  const context = await browser.newContext()
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(String(error)))
  await page.goto(base)
  const audited = []
  async function audit(name) {
    const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
    const violations = result.violations.map(v => ({ id: v.id, impact: v.impact, targets: v.nodes.map(n => n.target) }))
    assert.deepEqual(violations, [], `${name} : ${JSON.stringify(violations)}`)
    audited.push(name)
  }
  await audit('ouverture')
  // Vérifier qu'un utilisateur au clavier peut atteindre et activer le choix de fichier.
  const fileInput = page.getByLabel('Choisir un fichier — Version de départ')
  // Sur macOS, WebKit utilise Option+Tab pour tous les contrôles avec le réglage clavier par défaut.
  const tabKey = process.platform === 'darwin' && process.env.BROWSER === 'webkit' ? 'Alt+Tab' : 'Tab'
  for (let i = 0; i < 20 && !await fileInput.evaluate(e => e === document.activeElement); i++) await page.keyboard.press(tabKey)
  assert(await fileInput.evaluate(e => e === document.activeElement), 'Sélecteur de fichier inaccessible au clavier')
  assert.notEqual(await fileInput.evaluate(e => getComputedStyle(e.closest('label')).outlineStyle), 'none', 'Focus du sélecteur invisible')
  const chooserEvent = page.waitForEvent('filechooser')
  await page.keyboard.press('Enter')
  const chooser = await chooserEvent
  await chooser.setFiles({ name: 'clavier.xml', mimeType: 'application/xml', buffer: Buffer.from('<r/>') })
  assert.match(await page.locator('.source-name').first().textContent(), /clavier\.xml/)
  await page.getByRole('button', { name: 'Charger un exemple' }).click()
  await page.getByRole('button', { name: 'Comparer les fichiers' }).click()
  await page.getByRole('heading', { name: '2 différences détectées' }).waitFor()
  await audit('résultat côte à côte')
  assert.equal(await page.locator('.source-lines[role=region]').count(), 2)
  await page.locator('.source-lines').first().focus()
  assert(await page.locator('.source-lines').first().evaluate(e => e === document.activeElement))
  const filter = page.locator('.counts button').first()
  assert.equal(await filter.getAttribute('aria-pressed'), 'false')
  await filter.click()
  assert.equal(await filter.getAttribute('aria-pressed'), 'true')
  await audit('filtre sélectionné')
  await filter.click()
  await page.getByRole('button', { name: 'Vue unifiée', exact: true }).click()
  await audit('vue unifiée')
  await page.getByRole('button', { name: 'Arborescence des différences', exact: true }).click()
  await audit('arborescence')
  await page.getByRole('button', { name: 'Comparer des dossiers', exact: true }).click()
  const directory = page.getByLabel('Dossier de départ')
  await directory.focus()
  assert(await directory.evaluate(e => e === document.activeElement), 'Sélecteur de dossier non accessible au clavier')
  assert.notEqual(await directory.evaluate(e => getComputedStyle(e.closest('label')).outlineStyle), 'none', 'Focus du dossier invisible')
  await page.getByRole('button', { name: 'Recherche XPath et formatage', exact: true }).click()
  await page.getByRole('button', { name: 'Validation XSD', exact: true }).click()
  await page.locator('summary').click()
  await page.getByRole('button', { name: 'Fusionner des différences', exact: true }).click()
  await audit('outils ouverts')
  assert.deepEqual(errors, [])
  console.log(`Accessibilité automatique et parcours clavier vérifiés : ${audited.join(', ')}`)
} finally {
  if (browser) await browser.close()
  if (server) await new Promise(resolve => server.httpServer.close(resolve))
}
