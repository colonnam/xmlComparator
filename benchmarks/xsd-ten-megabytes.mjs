import { launchBrowser } from '../tests/browser-launch.mjs'
import assert from 'node:assert/strict'
import { performance } from 'node:perf_hooks'

const browser=await launchBrowser()
try {
 const page=await browser.newPage()
 const base=process.env.BASE_URL ?? 'http://127.0.0.1:4173/', origin=new URL(base).origin
 const external=[]
 await page.route('**/*',route=>{
  if(new URL(route.request().url()).origin!==origin){external.push(route.request().url());return route.abort()}
  return route.continue()
 })
 await page.goto(base)
 const count=100000
 const items=Array.from({length:count},(_,i)=>`<item id="${String(i).padStart(6,'0')}" v="1" note="Données de comparaison reproductibles"/>`)
 const prefix='<r><g id="A">'+items.slice(0,count/2).join('')+'</g><g id="B">'+items.slice(count/2).join('')+'</g>'
 const xml=prefix+' '.repeat(10_000_000-Buffer.byteLength(prefix)-4)+'</r>'
 assert.equal(Buffer.byteLength(xml),10_000_000)
 const xsd='<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema"><xs:element name="r"><xs:complexType><xs:sequence><xs:element name="g" minOccurs="2" maxOccurs="2"><xs:complexType><xs:sequence><xs:element name="item" minOccurs="0" maxOccurs="unbounded"><xs:complexType><xs:attribute name="id" type="xs:string" use="required"/><xs:attribute name="v" type="xs:integer" use="required"/><xs:attribute name="note" type="xs:string" use="required"/></xs:complexType></xs:element></xs:sequence><xs:attribute name="id" type="xs:string" use="required"/></xs:complexType></xs:element></xs:sequence></xs:complexType></xs:element></xs:schema>'
 await page.locator('.source input[type=file]').first().setInputFiles({name:'document.xml',mimeType:'application/xml',buffer:Buffer.from(xml)})
 await page.getByRole('button',{name:'Validation XSD',exact:true}).click()
 await page.getByLabel('Schéma XSD principal').setInputFiles({name:'schema.xsd',mimeType:'application/xml',buffer:Buffer.from(xsd)})
 const durations=[]
 for(let i=0;i<3;i++) {
  const start=performance.now()
  await page.getByRole('button',{name:'Valider le document'}).click()
  await page.getByText('Document valide selon le schéma.').waitFor({timeout:120000})
  durations.push(Math.round(performance.now()-start))
 }
 const invalid=xml.replace('v="1"','v="x"')
 assert.equal(Buffer.byteLength(invalid),10_000_000)
 await page.locator('.source input[type=file]').first().setInputFiles({name:'invalid.xml',mimeType:'application/xml',buffer:Buffer.from(invalid)})
 await page.getByRole('button',{name:'Valider le document'}).click()
 await page.getByText('Document non valide selon le schéma.').waitFor({timeout:120000})
 assert.match(await page.locator('.xsd-errors').textContent(),/integer/)
 assert.deepEqual(external,[])
 console.log(JSON.stringify({bytes:10_000_000,items:count,case:'validation XSD locale',durations_ms:durations,resultat:'valide et mutation invalide rejetée'},null,2))
} finally { await browser.close() }
