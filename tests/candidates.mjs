import { launchBrowser } from './browser-launch.mjs'
import { preview } from 'vite'
import AxeBuilder from '@axe-core/playwright'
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
  const before = Array.from({length:30},(_,i)=>`<x id='a' v='${i===25?'&lt;script&gt;evil&lt;/script&gt;':i}'/>`)
  const after = Array.from({length:30},(_,i)=>`<x id='a' v='${i+100}'/>`)
  const sources = page.locator('.source textarea')
  await sources.first().fill(`<r>\n${before.join('\n')}\n</r>`)
  await sources.last().fill(`<r>\n${after.join('\n')}\n</r>`)
  await page.getByLabel('Identification').selectOption('manual')
  await page.getByLabel('Attribut identifiant').fill('id')
  await page.getByRole('button',{name:'Comparer les fichiers'}).click()
  await page.getByRole('heading',{name:'Comparaison à vérifier'}).waitFor()
  const left=page.getByRole('region',{name:'Candidats version de départ'})
  const right=page.getByRole('region',{name:'Candidats nouvelle version'})
  assert.match(await left.textContent(),/30 candidats/)
  assert.equal(await left.locator('li').count(),25)
  await left.getByLabel('Page version de départ').fill('2')
  await left.getByRole('button',{name:'Aller',exact:true}).click()
  assert.equal(await left.locator('li').count(),5)
  assert.match(await left.getByRole('button',{name:/Ligne 27 · position 26/}).textContent(), /<script>evil<\/script>/)
  assert.equal(await page.locator('.candidate-review script').count(),0)
  await left.getByRole('button',{name:/Ligne 27 · position 26/}).click()
  await page.waitForFunction(()=>document.querySelector('.source-column:first-child .source-line.highlighted')?.textContent.includes('&lt;script&gt;evil&lt;/script&gt;'))
  assert.match(await page.locator('.source-column:first-child .source-line.highlighted').textContent(),/^27/)
  assert.match(await page.locator('.source-column:first-child .source-line.highlighted mark').textContent(), /id='a'.*&lt;script&gt;/)
  await page.getByRole('button',{name:'Vue unifiée',exact:true}).click()
  await right.getByRole('button',{name:'Suivants →'}).click()
  await right.getByRole('button',{name:/Ligne 31 · position 30/}).click()
  await page.waitForFunction(()=>document.querySelector('.source-column:last-child .source-line.highlighted')?.textContent.includes("v='129'"))
  assert.equal(await page.getByRole('button',{name:'Côte à côte',exact:true}).getAttribute('aria-pressed'),'true')
  async function download(format) {
    const event=page.waitForEvent('download'); await page.getByRole('button',{name:`Exporter ${format}`}).click()
    const stream=await (await event).createReadStream(), parts=[];for await(const part of stream)parts.push(part)
    return Buffer.concat(parts).toString('utf8')
  }
  const json=JSON.parse(await download('JSON'))
  assert.equal(json.changes[0].before_candidates.length,30)
  assert.equal(json.changes[0].after_candidates.length,30)
  assert.equal(json.changes[0].before_candidates[25].line,27)
  const xml=await download('XML'), html=await download('HTML')
  assert.equal(await page.evaluate(text=>new DOMParser().parseFromString(text,'application/xml').querySelectorAll('parsererror').length,xml),0)
  assert(html.includes('&lt;script&gt;evil&lt;/script&gt;'))
  assert.equal(await page.evaluate(text=>new DOMParser().parseFromString(text,'text/html').querySelectorAll('script').length,html),0)
  const audit=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze()
  assert.deepEqual(audit.violations.map(v=>({id:v.id,targets:v.nodes.map(n=>n.target)})),[])
  await page.getByLabel('Identification').selectOption('auto')
  await sources.first().fill('<r><z>1</z><z>2</z><z>3</z></r>')
  await sources.last().fill('<r><z>1</z><z>4</z><z>5</z></r>')
  await page.getByRole('button',{name:'Comparer les fichiers'}).click()
  await page.getByRole('heading',{name:'Comparaison à vérifier'}).waitFor()
  assert.match(await page.locator('.candidate-review').textContent(),/<z>2/)
  assert.match(await page.locator('.candidate-review').textContent(),/<z>4/)
  await sources.first().fill("<r><s id='a'><p id='p'/></s><s id='b'/><s id='c'><p id='p'/></s></r>")
  await sources.last().fill("<r><s id='a'/><s id='b'><p id='p'/></s><s id='c'><p id='p'/></s></r>")
  await page.getByRole('button',{name:'Comparer les fichiers'}).click()
  await page.getByText('La liste comprend tous les éléments partageant cet identifiant, y compris ceux déjà associés.').waitFor()
  assert.match(await page.getByRole('region',{name:'Candidats version de départ'}).textContent(),/2 candidats/)
  assert.match(await page.getByRole('region',{name:'Candidats nouvelle version'}).textContent(),/2 candidats/)
  const globalLeft=page.getByRole('region',{name:'Candidats version de départ'})
  await globalLeft.locator('li button').last().click()
  await page.waitForFunction(()=>document.querySelector('.source-column:first-child .source-line.highlighted mark')?.textContent === "<p id='p'/>")
  assert.match(await page.locator('.source-column:first-child .source-line.highlighted code').textContent(), /<s id='c'><p id='p'\/>/)
  assert.deepEqual(errors,[])
  console.log('Candidats, pagination, navigation source et exports sûrs vérifiés')
} finally {
  if (browser) await browser.close()
  if (server) await new Promise(resolve=>server.httpServer.close(resolve))
}
