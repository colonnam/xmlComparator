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
  const crOnly = price => `<r>\r<pad>é😀</pad>\r<item id="focus" prix="${price}"/>\r</r>`
  await page.locator('.source input[type=file]').nth(0).setInputFiles({name:'cr-before.xml',mimeType:'application/xml',buffer:Buffer.from(crOnly('1'))})
  await page.locator('.source input[type=file]').nth(1).setInputFiles({name:'cr-after.xml',mimeType:'application/xml',buffer:Buffer.from(crOnly('2'))})
  await page.getByRole('button', { name: 'Comparer les fichiers' }).click()
  await page.getByRole('heading', { name: '1 différence détectée' }).waitFor()
  assert.equal(await page.locator('.values small').first().textContent(), 'VERSION DE DÉPART  · LIGNE 3')
  assert.match(await page.locator('.source-column').first().locator('.source-line.highlighted').textContent(), /id="focus" prix="1"/)
  const rawXml=price=>`<r>\n<pad>é😀</pad>\n<x v="${price}"/>\n</r>`
  function file(value,bom) {
    const body=Buffer.from(rawXml(value))
    return bom?Buffer.concat([Buffer.from([0xef,0xbb,0xbf]),body]):body
  }
  const noBom=file('1',false),withBom=file('2',true)
  await page.locator('.source input[type=file]').nth(0).setInputFiles({name:'no-bom.xml',mimeType:'application/xml',buffer:noBom})
  await page.locator('.source input[type=file]').nth(1).setInputFiles({name:'bom.xml',mimeType:'application/xml',buffer:withBom})
  await page.getByRole('button',{name:'Comparer les fichiers'}).click()
  await page.getByRole('heading',{name:'1 différence détectée'}).waitFor()
  assert.equal(await page.locator('.values small').first().textContent(),'VERSION DE DÉPART  · LIGNE 3')
  const firstReport=page.waitForEvent('download');await page.getByRole('button',{name:'Exporter JSON'}).click()
  const firstStream=await (await firstReport).createReadStream(),firstParts=[];for await(const part of firstStream)firstParts.push(part)
  const firstChange=JSON.parse(Buffer.concat(firstParts).toString('utf8')).changes[0]
  assert.equal(firstChange.before_file_offset,noBom.indexOf(Buffer.from('<x')))
  assert.equal(firstChange.after_file_offset,withBom.indexOf(Buffer.from('<x')))
  assert.equal(firstChange.after_offset,firstChange.after_file_offset-3)
  const withBomBefore=file('1',true),noBomAfter=file('2',false)
  await page.locator('.source input[type=file]').nth(0).setInputFiles({name:'bom-before.xml',mimeType:'application/xml',buffer:withBomBefore})
  await page.locator('.source input[type=file]').nth(1).setInputFiles({name:'no-bom-after.xml',mimeType:'application/xml',buffer:noBomAfter})
  await page.getByRole('button',{name:'Comparer les fichiers'}).click()
  await page.getByRole('heading',{name:'1 différence détectée'}).waitFor()
  const secondReport=page.waitForEvent('download');await page.getByRole('button',{name:'Exporter JSON'}).click()
  const secondStream=await (await secondReport).createReadStream(),secondParts=[];for await(const part of secondStream)secondParts.push(part)
  const secondChange=JSON.parse(Buffer.concat(secondParts).toString('utf8')).changes[0]
  assert.equal(secondChange.before_file_offset,withBomBefore.indexOf(Buffer.from('<x')))
  assert.equal(secondChange.after_file_offset,noBomAfter.indexOf(Buffer.from('<x')))
  await page.locator('.source textarea').first().fill(rawXml('1'))
  await page.locator('.source textarea').last().fill(rawXml('2'))
  await page.getByRole('button',{name:'Comparer les fichiers'}).click()
  await page.getByRole('heading',{name:'1 différence détectée'}).waitFor()
  const pastedReport=page.waitForEvent('download');await page.getByRole('button',{name:'Exporter JSON'}).click()
  const pastedStream=await (await pastedReport).createReadStream(),pastedParts=[];for await(const part of pastedStream)pastedParts.push(part)
  const pastedChange=JSON.parse(Buffer.concat(pastedParts).toString('utf8')).changes[0]
  assert.equal(pastedChange.before_file_offset,undefined)
  assert.equal(pastedChange.after_file_offset,undefined)
  await page.getByLabel('Identification').selectOption('manual')
  await page.getByLabel('Attribut identifiant').fill('id')
  const duplicateBefore=Buffer.concat([Buffer.from([0xef,0xbb,0xbf]),Buffer.from('<r><x id="d" v="1"/><x id="d" v="2"/></r>')])
  const duplicateAfter=Buffer.from('<r><x id="d" v="3"/><x id="d" v="4"/></r>')
  await page.locator('.source input[type=file]').nth(0).setInputFiles({name:'candidate-bom.xml',mimeType:'application/xml',buffer:duplicateBefore})
  await page.locator('.source input[type=file]').nth(1).setInputFiles({name:'candidate-no-bom.xml',mimeType:'application/xml',buffer:duplicateAfter})
  await page.getByRole('button',{name:'Comparer les fichiers'}).click()
  await page.getByRole('heading',{name:'Comparaison à vérifier'}).waitFor()
  const candidateDownload=page.waitForEvent('download');await page.getByRole('button',{name:'Exporter JSON'}).click()
  const candidateStream=await (await candidateDownload).createReadStream(),candidateParts=[];for await(const part of candidateStream)candidateParts.push(part)
  const candidate=JSON.parse(Buffer.concat(candidateParts).toString('utf8')).changes[0].before_candidates[0]
  assert.equal(candidate.file_offset,duplicateBefore.indexOf(Buffer.from('<x')))
  assert.equal(candidate.file_offset,candidate.offset+3)
  console.log('Extraits de longues lignes et positions UTF-8/UTF-16 vérifiés')
} finally {
  if (browser) await browser.close()
  if (server) await new Promise(resolve => server.httpServer.close(resolve))
}
