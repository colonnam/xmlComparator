import { launchBrowser } from '../tests/browser-launch.mjs'
import assert from 'node:assert/strict'
import { performance } from 'node:perf_hooks'

const size = 10_000_000, n = 100_000
const items = Array.from({ length: n }, (_, i) => `<item id="${String(i).padStart(6, '0')}" prix="10" note="catalogue reproductible"/>`)
const dupeBefore = '<duplicates><x id="a" v="1"/><x id="a" v="2"/></duplicates><noKey><z>1</z><z>2</z><z>3</z></noKey>'
const dupeAfter = '<duplicates><x id="a" v="3"/><x id="a" v="4"/></duplicates><noKey><z>1</z><z>4</z><z>5</z></noKey>'
function doc(content, extras = dupeBefore) {
  const prefix = `<r><catalogue>${content.join('')}</catalogue>${extras}`
  const remaining = size - Buffer.byteLength(prefix) - 4
  assert(remaining >= 0)
  const result = prefix + ' '.repeat(remaining) + '</r>'
  assert.equal(Buffer.byteLength(result), size)
  assert(!result.includes('\n'))
  return result
}
const original = doc(items)
const moved = doc(['<item id="nouveau" prix="10" note="catalogue reproductible"/>', ...items.slice(1), items[0].replace('prix="10"', 'prix="12"')])
const ambiguous = doc(items, dupeAfter)
const oneLine = doc(items.map((item, i) => i % 100 === 99 ? item.replace('prix="10"', 'prix="11"') : item))
const malformed = original.slice(0, -4) + '</x>'
assert.equal(Buffer.byteLength(malformed), size)
const cases = [
  { name: 'identiques', expectedSummary: {elements:0,operations:0,toReview:0}, before: original, after: original, heading: 'Aucune différence selon les règles actives', verify: changes => assert.equal(changes.length, 0) },
  { name: 'ajout déplacement modification', expectedSummary: {elements:2,operations:3,toReview:0}, before: original, after: moved, heading: '3 différences détectées', verify: changes => {
      assert.deepEqual(changes.map(c => c.kind).sort(), ['added', 'modified', 'moved'])
      assert(changes.some(c => c.kind === 'added' && c.after_context?.includes('id=\"nouveau\"')), JSON.stringify(changes))
      assert(changes.some(c => c.kind === 'moved' && c.path.includes('000000')))
      assert(changes.some(c => c.kind === 'modified' && c.path.includes('000000') && c.before === '10' && c.after === '12'))
    } },
  { name: 'identifiants dupliqués et sans clé', expectedSummary: {elements:0,operations:0,toReview:2}, before: original, after: ambiguous, heading: 'Comparaison à vérifier', verify: changes => {
      assert.deepEqual(changes.map(c => c.kind), ['uncertain', 'uncertain'])
      assert(changes.some(c => c.path.includes('duplicates'))); assert(changes.some(c => c.path.includes('noKey')))
      for (const change of changes) { assert.equal(change.before_candidates.length, 2); assert.equal(change.after_candidates.length, 2) }
    } },
  { name: 'ligne unique et dernier changement', expectedSummary: {elements:1000,operations:1000,toReview:0}, before: original, after: oneLine, heading: '1000 différences détectées', verify: changes => {
      assert.equal(changes.length, 1000)
      assert(changes.every(c => c.kind === 'modified' && c.before === '10' && c.after === '11'))
      const ids = new Set(changes.map(c => Number(c.path.match(/@id='(\d+)'/)?.[1])))
      assert.equal(ids.size, 1000)
      for (let i = 99; i < n; i += 100) assert(ids.has(i), `Modification manquante pour ${i}`)
    }, last: true },
]
const browser = await launchBrowser()
try {
  const page = await browser.newPage()
  // Attendre explicitement la réponse du nouveau worker, même si le résultat précédent a le même titre.
  await page.addInitScript(() => {
    window.__comparisonResponses = 0
    const NativeWorker = window.Worker
    window.Worker = new Proxy(NativeWorker, { construct(target, args, newTarget) {
      const worker = Reflect.construct(target, args, newTarget)
      worker.addEventListener('message', event => { if (['complete', 'error'].includes(event.data?.type)) window.__comparisonResponses++ })
      return worker
    } })
  })
  await page.goto(process.env.BASE_URL ?? 'http://127.0.0.1:4173/')
  const input = page.locator('.source input[type=file]')
  async function upload(before, after) {
    await input.nth(0).setInputFiles({ name: 'avant.xml', mimeType: 'application/xml', buffer: Buffer.from(before) })
    await input.nth(1).setInputFiles({ name: 'apres.xml', mimeType: 'application/xml', buffer: Buffer.from(after) })
  }
  async function report() {
    const event = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Exporter JSON' }).click()
    const stream = await (await event).createReadStream(), parts = []
    for await (const part of stream) parts.push(part)
    return JSON.parse(Buffer.concat(parts).toString('utf8'))
  }
  const results = []
  for (const test of cases.filter(c => !process.env.CASE || c.name.includes(process.env.CASE))) {
    console.error(`Scénario : ${test.name}`)
    await upload(test.before, test.after)
    const durations = []
    for (let i = 0; i < 5; i++) {
      const previous = await page.evaluate(() => window.__comparisonResponses)
      const start = performance.now()
      await page.getByRole('button', { name: 'Comparer les fichiers' }).click()
      await page.waitForFunction(value => window.__comparisonResponses > value, previous, { timeout: 60000 })
      await page.getByRole('heading', { name: test.heading }).waitFor({ timeout: 60000 })
      durations.push(Math.round(performance.now() - start))
    }
    const data = await report()
    assert.deepEqual(data.summary, test.expectedSummary)
    test.verify(data.changes)
    let navigation
    if (test.last) {
      await page.keyboard.press('Alt+ArrowUp')
      assert.match(await page.locator('.detail .path').textContent(), /099999/)
      await page.waitForFunction(() => [...document.querySelectorAll('.source-line.highlighted code')].length === 2 && [...document.querySelectorAll('.source-line.highlighted code')].every(e => e.textContent.includes('099999')))
      assert((await page.locator('.source-line.highlighted code').first().textContent()).length <= 504)
      assert.match(await page.locator('.values .context').last().textContent(), /099999/)
      const times = []
      for (let i = 0; i < 100; i++) {
        const expected = String(i * 100 + 99).padStart(6, '0')
        const start = performance.now()
        await page.getByRole('button', { name: 'Différence suivante' }).click()
        await page.waitForFunction(id => {
          const lines = [...document.querySelectorAll('.source-line.highlighted code')]
          return lines.length === 2 && lines.every(e => e.textContent.includes(`id="${id}"`))
        }, expected)
        times.push(performance.now() - start)
      }
      times.sort((a, b) => a - b)
      navigation = { count: times.length, median_ms: +times[49].toFixed(1), p95_ms: +times[94].toFixed(1) }
    }
    results.push({ scenario: test.name, durations_ms: durations, changes: data.changes.length, ...(navigation ? { navigation } : {}) })
  }
  if (!process.env.CASE) {
    console.error('Scénario : erreur proche de la fin')
    await upload(original, malformed)
    const errors = [], durations = []
    for (let i = 0; i < 5; i++) {
      const previous = await page.evaluate(() => window.__comparisonResponses)
      const start = performance.now()
      await page.getByRole('button', { name: 'Comparer les fichiers' }).click()
      await page.waitForFunction(value => window.__comparisonResponses > value, previous, { timeout: 60000 })
      await page.getByRole('alert').waitFor({ timeout: 60000 })
      durations.push(Math.round(performance.now() - start))
      errors.push(await page.getByRole('alert').textContent())
      assert.equal(await page.locator('.results').count(), 0)
    }
    assert(errors.every(e => /Nouveau fichier/i.test(e) && /XML invalide/i.test(e) && /octet 9999996/i.test(e)), JSON.stringify(errors))
    results.push({ scenario: 'erreur proche de la fin', durations_ms: durations, error: errors[0] })
  }
  if (!process.env.CASE || process.env.CASE === 'annulation') {
    console.error('Scénario : annulation puis nouvelle comparaison')
    await upload(original, oneLine)
    const previous = await page.evaluate(() => window.__comparisonResponses)
    await page.getByRole('button', { name: 'Comparer les fichiers' }).click()
    await page.getByRole('button', { name: 'Annuler', exact: true }).click()
    await page.getByText('Traitement annulé. Aucun résultat n’a été produit.').waitFor()
    await page.getByRole('button', { name: 'Comparer les fichiers' }).waitFor()
    await page.waitForTimeout(1500)
    assert.equal(await page.locator('.results').count(), 0)
    assert.equal(await page.evaluate(() => window.__comparisonResponses), previous)
    await page.getByRole('button', { name: 'Comparer les fichiers' }).click()
    await page.waitForFunction(value => window.__comparisonResponses > value, previous, { timeout: 60000 })
    await page.getByRole('heading', { name: '1000 différences détectées' }).waitFor({ timeout: 60000 })
    assert.equal(await page.getByText('Traitement annulé. Aucun résultat n’a été produit.').count(), 0)
    cases.find(c => c.last).verify((await report()).changes)
    results.push({ scenario: 'annulation puis nouvelle comparaison', changes: 1000 })
  }
  console.log(JSON.stringify({ browser: await browser.version(), bytes_per_file: size, items: n, results }, null, 2))
} finally { await browser.close() }
