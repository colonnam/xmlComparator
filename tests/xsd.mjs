import { launchBrowser } from './browser-launch.mjs'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
const temp=await mkdtemp(path.join(os.tmpdir(),'xmlcomparator-xsd-'))
let browser
try {
 const schema='<!-- Schéma fourni --><?audit local?><xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema"><xs:include schemaLocation="sub/types.xsd"/><xs:element name="r" type="qty"/></xs:schema>'
 const types='<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema"><xs:simpleType name="qty"><xs:restriction base="xs:integer"><xs:minInclusive value="1"/></xs:restriction></xs:simpleType></xs:schema>'
 const folder=path.join(temp,'schemas')
 await mkdir(path.join(folder,'sub'),{recursive:true})
 await writeFile(path.join(folder,'sub','types.xsd'),types)
 browser=await launchBrowser()
 const page=await browser.newPage()
 const external=[],errors=[]
 await page.route('**/*',route=>{
   if(!route.request().url().startsWith('http://127.0.0.1:4173/') && !route.request().url().startsWith('blob:http://127.0.0.1:4173/')){external.push(route.request().url());return route.abort()}
   return route.continue()
 })
 page.on('pageerror',e=>errors.push(String(e)))
 await page.goto(process.env.BASE_URL ?? 'http://127.0.0.1:4173/')
 await page.locator('.source textarea').first().fill('<r>5</r>')
 await page.getByRole('button',{name:'Validation XSD',exact:true}).click()
 const main=page.getByLabel('Schéma XSD principal')
 await main.setInputFiles({name:'main.xsd',mimeType:'application/xml',buffer:Buffer.from(schema)})
 await page.getByRole('button',{name:'Valider le document'}).click()
 await page.locator('.xsd-validation [role=alert]').waitFor()
 assert.match(await page.locator('.xsd-validation [role=alert]').textContent(),/manquant/)
 await page.getByLabel('Dossier de schémas XSD').setInputFiles(folder)
 await page.getByRole('button',{name:'Valider le document'}).click()
 await page.getByText('Document valide selon le schéma.').waitFor({timeout:30000})
 await page.locator('.source textarea').first().fill('<r>0</r>')
 await page.getByRole('button',{name:'Valider le document'}).click()
 await page.getByText('Document non valide selon le schéma.').waitFor({timeout:30000})
 assert.match(await page.locator('.xsd-errors').textContent(),/minInclusive|minimum/i)
 await page.locator('.source textarea').first().fill('<r>')
 await page.getByRole('button',{name:'Valider le document'}).click()
 await page.locator('.xsd-validation [role=alert]').waitFor()
 assert.equal(await page.getByText('Document valide selon le schéma.').count(),0)
 const importMain='<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:n="urn:types"><xs:import namespace="urn:types" schemaLocation="types.xsd"/><xs:element name="r" type="n:quantity"/></xs:schema>'
 const importTypes='<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" targetNamespace="urn:types"><xs:simpleType name="quantity"><xs:restriction base="xs:integer"/></xs:simpleType></xs:schema>'
 await main.setInputFiles({name:'import.xsd',mimeType:'application/xml',buffer:Buffer.from(importMain)})
 await page.getByLabel('Schémas XSD complémentaires').setInputFiles([{name:'types.xsd',mimeType:'application/xml',buffer:Buffer.from(importTypes)}])
 await page.locator('.source textarea').first().fill('<r>12</r>')
 await page.getByRole('button',{name:'Valider le document'}).click()
 await page.getByText('Document valide selon le schéma.').waitFor({timeout:30000})
 const bad='<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema"><xs:element name="r" type="xs:noSuchType"/></xs:schema>'
 await main.setInputFiles({name:'bad.xsd',mimeType:'application/xml',buffer:Buffer.from(bad)})
 await page.locator('.source textarea').first().fill('<r>5</r>')
 await page.getByRole('button',{name:'Valider le document'}).click()
 await page.locator('.xsd-validation [role=alert]').waitFor({timeout:30000})
 assert.equal(await page.getByText('Document valide selon le schéma.').count(),0)
 const remote='<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema"><xs:include schemaLocation="https://example.invalid/x.xsd"/></xs:schema>'
 await main.setInputFiles({name:'remote.xsd',mimeType:'application/xml',buffer:Buffer.from(remote)})
 await page.getByRole('button',{name:'Valider le document'}).click()
 await page.locator('.xsd-validation [role=alert]').waitFor()
 assert.match(await page.locator('.xsd-validation [role=alert]').textContent(),/non locale/)
 assert.deepEqual(external,[])
 assert.deepEqual(errors,[])
 const cancelPage=await browser.newPage()
 await cancelPage.route('**/assets/xsdWorker-*.js',async route=>{await new Promise(resolve=>setTimeout(resolve,500));await route.continue().catch(()=>{})})
 await cancelPage.goto(process.env.BASE_URL ?? 'http://127.0.0.1:4173/')
 await cancelPage.locator('.source textarea').first().fill('<r>5</r>')
 await cancelPage.getByRole('button',{name:'Validation XSD',exact:true}).click()
 await cancelPage.getByLabel('Schéma XSD principal').setInputFiles({name:'main.xsd',mimeType:'application/xml',buffer:Buffer.from(schema)})
 await cancelPage.getByRole('button',{name:'Valider le document'}).click()
 await cancelPage.getByRole('button',{name:'Annuler la validation'}).click()
 assert.match(await cancelPage.locator('.xsd-validation [role=alert]').textContent(),/annulée/)
 assert.equal(await cancelPage.locator('.xsd-validation [role=status]').count(),0)
 await cancelPage.close()
 console.log('Validation XSD, erreurs, inclusion locale et absence de réseau vérifiées')
} finally { if(browser) await browser.close(); await rm(temp,{recursive:true,force:true}) }
