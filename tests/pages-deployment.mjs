import { launchBrowser } from './browser-launch.mjs'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

// Servir le répertoire compilé au même chemin que le site GitHub Pages.
const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../dist')
const prefix = '/xmlComparator/'
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.wasm': 'application/wasm', '.svg': 'image/svg+xml', '.json': 'application/json' }
const server = createServer(async (req, res) => {
  try {
    const pathname = new URL(req.url, 'http://localhost').pathname
    if (!pathname.startsWith(prefix) || !['GET', 'HEAD'].includes(req.method)) { res.writeHead(404).end(); return }
    const relative = decodeURIComponent(pathname.slice(prefix.length)) || 'index.html'
    const filename = path.resolve(dist, relative)
    if (!filename.startsWith(dist + path.sep)) { res.writeHead(404).end(); return }
    const bytes = await readFile(filename)
    res.writeHead(200, { 'Content-Type': types[path.extname(filename)] || 'application/octet-stream' })
    res.end(req.method === 'HEAD' ? undefined : bytes)
  } catch { res.writeHead(404).end() }
})
let browser
try {
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve) })
  const base = `http://127.0.0.1:${server.address().port}${prefix}`
  assert.equal((await fetch(base + 'missing-file.js')).status, 404)
  browser = await launchBrowser()
  const page = await browser.newPage()
  const errors = [], failures = [], responses = []
  page.on('pageerror', e => errors.push(String(e)))
  page.on('requestfailed', r => failures.push(`${r.url()} ${r.failure()?.errorText}`))
  page.on('response', r => responses.push({ url: r.url(), status: r.status() }))
  const compare = async () => {
    await page.getByRole('button', { name: 'Charger un exemple' }).click()
    await page.getByRole('button', { name: 'Comparer les fichiers' }).click()
    await page.getByRole('heading', { name: '2 différences détectées' }).waitFor()
    await page.locator('.source-column .source-line.highlighted').first().waitFor()
  }
  await page.goto(base)
  await compare()
  await page.reload()
  await compare()
  await page.getByRole('button', { name: 'Validation XSD', exact: true }).click()
  const schema = '<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema"><xs:element name="catalogue" type="xs:anyType"/></xs:schema>'
  await page.getByLabel('Schéma XSD principal').setInputFiles({ name: 'schema.xsd', mimeType: 'application/xml', buffer: Buffer.from(schema) })
  await page.getByRole('button', { name: 'Valider le document' }).click()
  await page.getByText('Document valide selon le schéma.').waitFor({ timeout: 30000 })
  assert.deepEqual(errors, [])
  assert.deepEqual(failures, [])
  assert(responses.every(r => (r.url.startsWith(base) || r.url.startsWith(`blob:${new URL(base).origin}/`)) && r.status >= 200 && r.status < 400), JSON.stringify(responses))
  const urls = responses.map(r => r.url)
  assert(urls.some(url => /\/assets\/worker-.*\.js$/.test(url)), 'Worker de comparaison absent')
  assert(urls.some(url => /\/assets\/xsdWorker-.*\.js$/.test(url)), 'Worker XSD absent')
  assert(urls.some(url => /\/assets\/xml_comparator_bg-.*\.wasm$/.test(url)), 'WASM de comparaison absent')
  assert(urls.some(url => /\/assets\/xmllint-.*\.wasm$/.test(url)), 'WASM XSD absent')
  console.log('Chemin /xmlComparator/, actualisation, comparaison et validation XSD vérifiés')
} finally {
  if (browser) await browser.close()
  await new Promise(resolve => server.close(resolve))
}
