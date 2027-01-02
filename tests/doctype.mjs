import { launchBrowser } from './browser-launch.mjs'
import { preview } from 'vite'
import assert from 'node:assert/strict'

let browser, server
try {
  let base=process.env.BASE_URL
  if(!base) {
    server=await preview({preview:{host:'127.0.0.1',port:0,strictPort:true}})
    base=`http://127.0.0.1:${server.httpServer.address().port}/`
  }
  browser=await launchBrowser()
  const page=await browser.newPage(), external=[], errors=[]
  page.on('pageerror',error=>errors.push(String(error)))
  await page.route('**/*',route=>{
    const url=route.request().url()
    if(!url.startsWith(base) && !url.startsWith(`blob:${new URL(base).origin}/`)) {external.push(url);return route.abort()}
    return route.continue()
  })
  await page.goto(base)
  const source=page.locator('.source textarea')
  async function compare(before,after,heading) {
    await source.first().fill(before);await source.last().fill(after)
    await page.getByRole('button',{name:'Comparer les fichiers'}).click()
    await page.getByRole('heading',{name:heading}).waitFor()
  }
  const simple='<!DOCTYPE r><r><x id="a" v="1"/></r>'
  await compare(simple,simple.replace('v="1"','v="2"'),'1 différence détectée')
  assert.match(await page.locator('.detail .path').textContent(),/@v/)
  await page.getByRole('button',{name:'Fusionner des différences'}).click()
  await page.locator('.merge-row input').first().check()
  await page.getByRole('button',{name:'Prévisualiser la fusion'}).click()
  await page.getByText('Fusion indisponible pour un document avec DOCTYPE afin de préserver sa déclaration DTD.').waitFor()
  await page.getByRole('button',{name:'Masquer la fusion'}).click()
  await compare('<r/>','<!DOCTYPE r><r/>','1 différence détectée')
  assert.match(await page.locator('.detail .path').textContent(),/doctype/)
  assert.match(await page.locator('.result-summary').textContent(),/0 élément identifié/)
  const ent='<!DOCTYPE r [<!ENTITY base "salut"><!ENTITY msg "&base; monde">]><r>&msg;</r>'
  const literal=ent.replace('&msg;</r>','salut monde</r>')
  await compare(ent,literal,'Aucune différence selon les règles actives')
  await page.getByRole('button',{name:'Recherche XPath et formatage',exact:true}).click()
  await page.getByRole('button',{name:'Formater le XML'}).click()
  await page.getByText('Formatage indisponible pour un document avec DOCTYPE afin de préserver sa déclaration DTD.').waitFor()
  const defaults='<!DOCTYPE r [<!ATTLIST r code CDATA "a">]><r/>'
  await compare(defaults,defaults.replace('<r/>','<r code="a"/>'),'Comparaison incomplète : DTD non évaluée')
  assert.match(await page.locator('.result-summary').textContent(),/détectée sous réserve/)
  const reportEvent=page.waitForEvent('download')
  await page.getByRole('button',{name:'Exporter JSON'}).click()
  const stream=await (await reportEvent).createReadStream(),parts=[];for await(const part of stream)parts.push(part)
  assert.equal(JSON.parse(Buffer.concat(parts).toString('utf8')).summary.incomplete,true)
  async function download(format) {
    const event=page.waitForEvent('download');await page.getByRole('button',{name:`Exporter ${format}`}).click()
    const bytes=await (await event).createReadStream(),chunks=[];for await(const chunk of bytes)chunks.push(chunk)
    return Buffer.concat(chunks).toString('utf8')
  }
  const xmlReport=await download('XML'),htmlReport=await download('HTML')
  assert.equal(await page.evaluate(text=>new DOMParser().parseFromString(text,'application/xml').querySelector('resume > incomplete')?.textContent,xmlReport),'true')
  assert.match(await page.evaluate(text=>new DOMParser().parseFromString(text,'text/html').querySelector('body > p')?.textContent,htmlReport),/sous réserve/)
  const remote='<!DOCTYPE r SYSTEM "https://example.invalid/x.dtd"><r/>'
  await compare(remote,remote,'Comparaison incomplète : DTD non évaluée')
  assert.match(await page.locator('.detail').textContent(),/Aucune ressource externe n’est chargée/)
  const sameRemoteEvent=page.waitForEvent('download');await page.getByRole('button',{name:'Exporter JSON'}).click()
  const sameRemoteStream=await (await sameRemoteEvent).createReadStream(),sameRemoteParts=[];for await(const part of sameRemoteStream)sameRemoteParts.push(part)
  const sameRemote=JSON.parse(Buffer.concat(sameRemoteParts).toString('utf8'))
  assert.equal(sameRemote.summary.incomplete,true);assert.equal(sameRemote.summary.operations,0)
  const remoteOne='<!DOCTYPE r SYSTEM "https://example.invalid/x.dtd"><r v="1"/>'
  const remoteTwo=remoteOne.replace('v="1"','v="2"')
  await compare(remoteOne,remoteTwo,'Comparaison incomplète : DTD non évaluée')
  assert.match(await page.locator('.result-summary').textContent(),/1 opération détectée sous réserve/)
  assert.doesNotMatch(await page.locator('.result-summary').textContent(),/confirmée/)
  const uncertainJsonEvent=page.waitForEvent('download')
  await page.getByRole('button',{name:'Exporter JSON'}).click()
  const uncertainJsonStream=await (await uncertainJsonEvent).createReadStream(),uncertainJsonParts=[]
  for await(const part of uncertainJsonStream)uncertainJsonParts.push(part)
  const uncertainJson=JSON.parse(Buffer.concat(uncertainJsonParts).toString('utf8'))
  assert.equal(uncertainJson.summary.incomplete,true)
  assert.equal(uncertainJson.summary.operations,1)
  assert.equal(uncertainJson.summary.toReview,1)
  const uncertainXmlEvent=page.waitForEvent('download');await page.getByRole('button',{name:'Exporter XML'}).click()
  const uncertainXmlStream=await (await uncertainXmlEvent).createReadStream(),uncertainXmlParts=[];for await(const part of uncertainXmlStream)uncertainXmlParts.push(part)
  const uncertainXml=Buffer.concat(uncertainXmlParts).toString('utf8')
  assert.equal(await page.evaluate(text=>new DOMParser().parseFromString(text,'application/xml').querySelector('resume > incomplete')?.textContent,uncertainXml),'true')
  assert.equal(await page.evaluate(text=>new DOMParser().parseFromString(text,'application/xml').querySelector('resume > operations')?.textContent,uncertainXml),'1')
  const uncertainHtmlEvent=page.waitForEvent('download');await page.getByRole('button',{name:'Exporter HTML'}).click()
  const uncertainHtmlStream=await (await uncertainHtmlEvent).createReadStream(),uncertainHtmlParts=[];for await(const part of uncertainHtmlStream)uncertainHtmlParts.push(part)
  const uncertainHtml=Buffer.concat(uncertainHtmlParts).toString('utf8')
  const uncertainHtmlSummary=await page.evaluate(text=>new DOMParser().parseFromString(text,'text/html').querySelector('body > p')?.textContent,uncertainHtml)
  assert.match(uncertainHtmlSummary,/1 opération détectée sous réserve/)
  assert.doesNotMatch(uncertainHtmlSummary,/confirmée/)
  await page.getByLabel('Expression XPath').fill('//r')
  await page.getByRole('button',{name:'Rechercher'}).click()
  await page.locator('.xml-tools [role=alert]').getByText('XPath indisponible : la DTD de ce document n’est pas entièrement évaluée.').waitFor()
  await page.getByText('Règles d’exclusion').click()
  await page.getByLabel('Exclusion XPath').fill('//r')
  await page.getByRole('button',{name:'Aperçu XPath'}).click()
  await page.locator('.notice.error').getByText('XPath indisponible : la DTD de ce document n’est pas entièrement évaluée.').waitFor()
  await page.getByRole('button',{name:'Validation XSD',exact:true}).click()
  await page.getByLabel('Schéma XSD principal').setInputFiles({name:'schema.xsd',mimeType:'application/xml',buffer:Buffer.from('<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema"><xs:element name="r"/></xs:schema>')})
  await page.getByRole('button',{name:'Valider le document'}).click()
  await page.getByText('Validation XSD indisponible pour un document avec DOCTYPE.').waitFor()
  await source.first().fill('<r/>')
  await page.getByLabel('Schéma XSD principal').setInputFiles({name:'schema.xsd',mimeType:'application/xml',buffer:Buffer.from('<!DOCTYPE xs:schema SYSTEM "https://example.invalid/schema.dtd"><xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema"><xs:element name="r"/></xs:schema>')})
  await page.getByRole('button',{name:'Valider le document'}).click()
  await page.getByText(/DOCTYPE non pris en charge dans le schéma/).waitFor()
  await source.first().fill('<!DOCTYPE r [<!ENTITY x SYSTEM "https://example.invalid/x">]><r>&x;</r>')
  await source.last().fill('<r/>')
  await page.getByRole('button',{name:'Comparer les fichiers'}).click()
  await page.getByRole('alert').filter({hasText:'Entité externe non chargée'}).waitFor()
  assert.equal(await page.locator('.results').count(),0)
  assert.deepEqual(external,[]);assert.deepEqual(errors,[])
  console.log('DOCTYPE, entités internes, limites et absence de réseau vérifiés')
} finally {
  if(browser) await browser.close()
  if(server) await new Promise(resolve=>server.httpServer.close(resolve))
}
