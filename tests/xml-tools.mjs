import { parseXmlDocument } from 'slimdom'
import { launchBrowser } from './browser-launch.mjs'
import assert from 'node:assert/strict'
const browser=await launchBrowser()
try {
 const page=await browser.newPage()
 const external=[]
 await page.route('**/*',route=>{
   if(!route.request().url().startsWith('http://127.0.0.1:4173/')) {external.push(route.request().url()); return route.abort()}
   return route.continue()
 })
 const errors=[]
 page.on('pageerror',e=>errors.push(String(e)))
 await page.goto(process.env.BASE_URL ?? 'http://127.0.0.1:4173/')
 await page.getByRole('button',{name:'Charger un exemple'}).click()
 await page.getByRole('button',{name:'Recherche XPath et formatage'}).click()
 const query=page.getByLabel('Expression XPath')
 await query.fill("//produit[@id='A']/@prix")
 await page.getByRole('button',{name:'Rechercher'}).click()
 await page.getByText('1 résultat',{exact:true}).waitFor()
 assert.match(await page.locator('.xpath-results').textContent(),/@prix/)
 assert.match(await page.locator('.xpath-results').textContent(),/10/)
 await query.fill('//*[')
 await page.getByRole('button',{name:'Rechercher'}).click()
 await page.locator('.xml-tools [role=alert]').waitFor()
 await page.locator('.source textarea').first().fill('<r xmlns:p="urn:ex"><p:item id="a"/><p:item id="b"/></r>')
 await query.fill('//p:item')
 await page.getByRole('button',{name:'Rechercher'}).click()
 await page.getByText('2 résultats',{exact:true}).waitFor()
 assert.match(await page.locator('.xpath-results').textContent(),/Q\{urn:ex\}item/)
 await query.fill("doc('https://example.invalid/sensitive.xml')")
 await page.getByRole('button',{name:'Rechercher'}).click()
 await page.locator('.xml-tools [role=alert]').waitFor()
 assert.deepEqual(external,[])
 await page.locator('.source textarea').first().fill('<r><a>bonjour <b>monde</b> !</a><x xml:space="preserve"><a/><b/></x><liste><i/><i/></liste></r>')
 await page.getByRole('button',{name:'Formater le XML'}).click()
 await page.getByLabel('XML formaté').waitFor()
 const formatted=await page.getByLabel('XML formaté').inputValue()
 assert(formatted.includes('bonjour <b>monde</b> !'))
 assert.match(formatted, /xml:space="preserve"><a\s*\/><b\s*\/><\/x>/)
 assert.match(formatted, /<liste>\n\s*<i\s*\/>/)
 await page.getByRole('button',{name:'Utiliser ce XML'}).click()
 assert.equal(await page.locator('.source textarea').first().inputValue(),formatted)
 assert.deepEqual(errors,[])
 for (const space of ['\u00a0','&#160;']) {
   const xml='<r><a/>'+space+'<b/><x xml:space="preserve"> <y/> </x></r>'
   await page.locator('.source textarea').first().fill(xml)
   await page.getByRole('button',{name:'Formater le XML'}).click()
   await page.getByLabel('XML formaté').waitFor()
   const result=await page.getByLabel('XML formaté').inputValue()
   const doc=parseXmlDocument(result)
   assert.equal(doc.documentElement.childNodes[1].data,'\u00a0')
   assert.equal(doc.getElementsByTagName('x')[0].textContent,'  ')
   await page.getByRole('button',{name:'Utiliser ce XML'}).click()
 }
 console.log('XPath, espaces de noms, formatage et confinement réseau vérifiés')
} finally { await browser.close() }
