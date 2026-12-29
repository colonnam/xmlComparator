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
  await page.goto(base)
  const inputs = page.locator('.source textarea')
  async function compare(before, after, heading, summary) {
    await inputs.first().fill(before); await inputs.last().fill(after)
    await page.getByRole('button', { name: 'Comparer les fichiers' }).click()
    await page.getByRole('heading', { name: heading }).waitFor()
    assert.equal(await page.locator('.result-summary').textContent(), summary)
  }
  await page.getByRole('button', { name: 'Charger un exemple' }).click()
  await page.getByRole('button', { name: 'Comparer les fichiers' }).click()
  await page.getByRole('heading', { name: '2 différences détectées' }).waitFor()
  assert.equal(await page.locator('.result-summary').textContent(), '1 élément identifié · 2 opérations confirmées · 0 cas à vérifier')
  await compare("<r><g id='g' prix='1'/><bad><x id='a' v='1'/><x id='a' v='2'/></bad></r>", "<r><g id='g' prix='2'/><bad><x id='a' v='3'/><x id='a' v='4'/></bad></r>", '1 différence détectée', '1 élément identifié · 1 opération confirmée · 1 cas à vérifier')
  async function download(format) {
    const event = page.waitForEvent('download')
    await page.getByRole('button', { name: `Exporter ${format}` }).click()
    const stream = await (await event).createReadStream(), parts = []
    for await (const part of stream) parts.push(part)
    return Buffer.concat(parts).toString('utf8')
  }
  const json = JSON.parse(await download('JSON'))
  assert.deepEqual(json.summary, { elements: 1, operations: 1, toReview: 1 })
  assert.equal(json.changes.length, 2)
  const xml = await download('XML'), html = await download('HTML')
  const parsed = await page.evaluate(({ xml, html }) => {
    const x = new DOMParser().parseFromString(xml, 'application/xml')
    const h = new DOMParser().parseFromString(html, 'text/html')
    return { elements: x.querySelector('resume > elements')?.textContent, operations: x.querySelector('resume > operations')?.textContent,
      review: x.querySelector('resume > casAVerifier')?.textContent, html: h.querySelector('body > p')?.textContent }
  }, { xml, html })
  assert.deepEqual(parsed, { elements: '1', operations: '1', review: '1', html: '1 élément identifié · 1 opération confirmée · 1 cas à vérifier' })
  await compare("<r><x id='a' v='1'/><x id='a' v='2'/></r>", "<r><x id='a' v='3'/><x id='a' v='4'/></r>", 'Comparaison à vérifier', '0 élément identifié · 0 opération confirmée · 1 cas à vérifier')
  await compare("<r><bad><x id='a' v='1'/><x id='a' v='2'/></bad><noKey><z>1</z><z>2</z></noKey></r>", "<r><bad><x id='a' v='3'/><x id='a' v='4'/></bad><noKey><z>3</z><z>4</z></noKey></r>", 'Comparaison à vérifier', '0 élément identifié · 0 opération confirmée · 2 cas à vérifier')
  assert.match(await page.locator('.counts').textContent(), /2 À vérifier/)
  assert.doesNotMatch(await page.locator('.counts').textContent(), /vérifiers/)
  await compare('<!-- ancien --><r/>', '<!-- nouveau --><r/>', '1 différence détectée', '0 élément identifié · 1 opération confirmée · 0 cas à vérifier')
  await compare('<r/>', '<r/>', 'Aucune différence selon les règles actives', '0 élément identifié · 0 opération confirmée · 0 cas à vérifier')
  console.log('Éléments, opérations, ambiguïtés et résumés des trois exports vérifiés')
} finally {
  if (browser) await browser.close()
  if (server) await new Promise(resolve => server.httpServer.close(resolve))
}
