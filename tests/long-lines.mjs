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
  const filler = 'é😀'.repeat(2500)
  const document = (first, last) => `<r><padding>${filler}</padding><item id="premier" prix="${first}" note="x>y"/><padding>${filler}</padding><item id="dernier" prix="${last}" note="x>y"/></r>`
  await page.locator('.source textarea').first().fill(document('10', '20'))
  await page.locator('.source textarea').last().fill(document('11', '21'))
  await page.getByRole('button', { name: 'Comparer les fichiers' }).click()
  await page.getByRole('heading', { name: '2 différences détectées' }).waitFor()
  async function check(id, before, after) {
    await page.waitForFunction(({id,before,after}) => {
      const columns = [...document.querySelectorAll('.source-column .source-line.highlighted code')]
      return columns.length === 2 && columns[0].textContent.includes(`id="${id}" prix="${before}"`) && columns[1].textContent.includes(`id="${id}" prix="${after}"`)
    }, { id, before, after })
    for (const tag of await page.locator('.source-line.highlighted mark').allTextContents()) assert(tag.includes(`id=\"${id}\"`) && tag.endsWith('/>'))
    for (const text of await page.locator('.source-line.highlighted code').allTextContents()) {
      assert(text.startsWith('…'))
      assert(text.length <= 504)
      assert(!text.includes('\ufffd'), 'L’extrait ne doit pas couper un caractère Unicode')
    }
  }
  await check('premier', '10', '11')
  await page.getByRole('button', { name: 'Différence suivante' }).click()
  await check('dernier', '20', '21')
  await page.getByRole('button', { name: 'Différence précédente' }).click()
  await check('premier', '10', '11')
  console.log('Extraits de longues lignes et positions UTF-8/UTF-16 vérifiés')
} finally {
  if (browser) await browser.close()
  if (server) await new Promise(resolve => server.httpServer.close(resolve))
}
