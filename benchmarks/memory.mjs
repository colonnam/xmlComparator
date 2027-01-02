import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { spawn, execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdtemp, writeFile, rm, stat } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

// La somme des RSS des descendants est un indicateur sur macOS/Linux, pas
// une mesure de mémoire physique unique : les pages partagées sont comptées plusieurs fois.
if (!['darwin', 'linux'].includes(process.platform)) throw new Error('Ce benchmark nécessite ps sous macOS ou Linux.')
const exec = promisify(execFile)
const dir = await mkdtemp(path.join(os.tmpdir(), 'xmlcomparator-memory-'))
const executable = process.env.CHROME_PATH || chromium.executablePath()
let child, browser, interval
let sampling = false, phase = 'démarrage', samples = [], samplerErrors = []
let footprintSampling = false, footprintSamples = [], footprintErrors = [], footprintInterval
let processIds = []
async function sample() {
  if (sampling || !child?.pid) return
  sampling = true
  const samplePhase = phase
  try {
    const { stdout } = await exec('ps', ['-axo', 'pid=,ppid=,rss='], { maxBuffer: 8 * 1024 * 1024 })
    const processes = stdout.trim().split('\n').map(line => line.trim().split(/\s+/).map(Number)).filter(a => a.length === 3 && a.every(Number.isFinite))
    const descendants = new Set([child.pid])
    let changed = true
    while (changed) {
      changed = false
      for (const [pid, ppid] of processes) if (descendants.has(ppid) && !descendants.has(pid)) { descendants.add(pid); changed = true }
    }
    const owned = processes.filter(([pid]) => descendants.has(pid))
    if (!owned.some(([pid]) => pid === child.pid)) throw new Error('Processus Chromium principal introuvable')
    processIds = owned.map(([pid]) => pid)
    samples.push({ phase: samplePhase, rss_kib: owned.reduce((sum, [, , rss]) => sum + rss, 0), processes: owned.length })
  } catch (error) { samplerErrors.push(String(error)) } finally { sampling = false }
}
async function sampleFootprint() {
  if (process.platform !== 'darwin' || footprintSampling || !processIds.length) return
  footprintSampling = true
  const samplePhase = phase, ids = [...processIds]
  try {
    const args = ['--noCategories', '-f', 'bytes', ...ids.flatMap(pid => ['-p', String(pid)])]
    const { stdout } = await exec('footprint', args, { maxBuffer: 8 * 1024 * 1024 })
    const found = [...stdout.matchAll(/\[(\d+)\]: 64-bit/g)].map(match => Number(match[1]))
    const total = stdout.match(/Summary Footprint:\s*(\d+) B/) || stdout.match(/Footprint:\s*(\d+) B/)
    if (!total || ids.some(pid => !found.includes(pid))) throw new Error('Résultat incomplet pour les processus Chromium')
    footprintSamples.push({ phase: samplePhase, bytes: Number(total[1]), processes: found.length })
  } catch (error) { footprintErrors.push({ phase: samplePhase, error: String(error) }) } finally { footprintSampling = false }
}

try {
  let first = '<catalogue>\n', second = first, count = 0
  while (first.length + 150 < 10_000_000) {
    const item = `<produit id="${String(count).padStart(7, '0')}" prix="00000010" nom="Article de catalogue representatif"/>\n`
    first += item
    second += count % 100 === 0 ? item.replace('00000010', '00000011') : item
    count++
  }
  const padding = ' '.repeat(10_000_000 - Buffer.byteLength(first) - '</catalogue>'.length)
  first += padding + '</catalogue>'; second += padding + '</catalogue>'
  assert.equal(Buffer.byteLength(first), 10_000_000); assert.equal(Buffer.byteLength(second), 10_000_000)
  const before = path.join(dir, 'avant.xml'), after = path.join(dir, 'apres.xml')
  await Promise.all([writeFile(before, first), writeFile(after, second)])
  first = ''; second = ''
  child = spawn(executable, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${path.join(dir, 'profile')}`, '--no-first-run', '--no-default-browser-check', '--disable-background-networking', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] })
  const endpoint = await new Promise((resolve, reject) => {
    let output = ''
    const timer = setTimeout(() => reject(new Error('Démarrage Chromium expiré')), 20000)
    child.once('error', error => { clearTimeout(timer); reject(error) })
    child.once('exit', code => { clearTimeout(timer); reject(new Error(`Chromium arrêté : ${code} ${output}`)) })
    child.stderr.on('data', data => {
      output += data.toString()
      const match = output.match(/DevTools listening on (ws:\/\/[^\s]+)/)
      if (match) { clearTimeout(timer); resolve(match[1]) }
    })
  })
  browser = await chromium.connectOverCDP(endpoint)
  const page = await browser.newPage()
  await page.goto(process.env.BASE_URL ?? 'http://127.0.0.1:4173/')
  phase = 'avant fichiers'; await sample(); await sampleFootprint(); interval = setInterval(sample, 100); footprintInterval = setInterval(sampleFootprint, 500)
  await page.waitForTimeout(1000)
  const input = page.locator('.source input[type=file]')
  for (let i = 1; i <= 5; i++) {
    phase = `comparaison ${i}`
    await input.nth(0).setInputFiles(before); await input.nth(1).setInputFiles(after)
    await page.getByRole('button', { name: 'Comparer les fichiers' }).click()
    await page.getByRole('heading', { name: `${Math.ceil(count / 100)} différences détectées` }).waitFor({ timeout: 60000 })
    await page.waitForTimeout(1000)
    await sample()
  }
  phase = 'arborescence'
  await page.getByRole('button', { name: 'Arborescence des différences', exact: true }).click()
  await page.locator('.tree-view').waitFor()
  await page.waitForTimeout(1000); await sample()
  phase = 'exports'
  for (const name of ['Exporter JSON', 'Exporter XML', 'Exporter HTML']) {
    const pending = page.waitForEvent('download')
    await page.getByRole('button', { name }).click()
    const download = await pending
    assert.equal(await download.failure(), null, `${name} a échoué`)
    const downloadedPath = await download.path()
    assert(downloadedPath)
    assert((await stat(downloadedPath)).size > 0, `${name} vide`)
  }
  await page.waitForTimeout(1000); await sample()
  phase = 'après remplacement'
  await page.getByRole('button', { name: 'Charger un exemple' }).click()
  assert.equal(await page.locator('.results').count(), 0)
  await page.waitForTimeout(3000); await sample()
  clearInterval(interval); interval = undefined; clearInterval(footprintInterval); footprintInterval = undefined
  while (footprintSampling) await new Promise(resolve => setTimeout(resolve, 10))
  while (sampling) await new Promise(resolve => setTimeout(resolve, 10))
  assert.deepEqual(samplerErrors, [])
  const phases = [...new Set(samples.map(s => s.phase))].map(name => {
    const rows = samples.filter(s => s.phase === name)
    return { phase: name, samples: rows.length, peak_mib: +(Math.max(...rows.map(s => s.rss_kib)) / 1024).toFixed(1), last_mib: +(rows.at(-1).rss_kib / 1024).toFixed(1), max_processes: Math.max(...rows.map(s => s.processes)) }
  })
  assert.equal(phases.length, 9)
  const footprints = [...new Set(footprintSamples.map(s => s.phase))].map(name => {
    const rows = footprintSamples.filter(s => s.phase === name)
    return { phase: name, samples: rows.length, peak_mib: +(Math.max(...rows.map(s => s.bytes)) / 1048576).toFixed(1), last_mib: +(rows.at(-1).bytes / 1048576).toFixed(1) }
  })
  console.log(JSON.stringify({ browser: await browser.version(), os: `${os.type()} ${os.release()} ${os.arch()}`, bytes_per_file: 10_000_000, elements: count, changes: Math.ceil(count / 100), interval_ms: 100, rss_sum_mib: phases, footprint_sum_mib: footprints, footprint_errors: footprintErrors }, null, 2))
} finally {
  if (interval) clearInterval(interval)
  if (footprintInterval) clearInterval(footprintInterval)
  if (browser) await browser.close()
  if (child && child.exitCode === null) {
    child.kill('SIGTERM')
    await new Promise(resolve => { child.once('exit', resolve); setTimeout(resolve, 3000).unref() })
  }
  await rm(dir, { recursive: true, force: true })
}
