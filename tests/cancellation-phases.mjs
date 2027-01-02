import { launchBrowser } from './browser-launch.mjs'
import { preview } from 'vite'
import assert from 'node:assert/strict'
import { performance } from 'node:perf_hooks'

let browser, server
try {
  let base=process.env.BASE_URL
  if(!base) {
    server=await preview({preview:{host:'127.0.0.1',port:0,strictPort:true}})
    base=`http://127.0.0.1:${server.httpServer.address().port}/`
  }
  browser=await launchBrowser()
  const page=await browser.newPage()
  const inputs=page.locator('.source input[type=file]')
  const before=Buffer.from('<r><x id="a" v="1"/></r>')
  const after=Buffer.from('<r><x id="a" v="2"/></r>')
  const phases=[
    {name:'lecture', progress:'Lecture de la version de départ…', patch:"const nativeArrayBuffer=Blob.prototype.arrayBuffer; Blob.prototype.arrayBuffer=async function(){await new Promise(resolve=>setTimeout(resolve,1500));return nativeArrayBuffer.call(this)};"},
    {name:'comparaison', progress:'Analyse et comparaison des documents…', patch:"const nativePost=globalThis.postMessage.bind(globalThis); globalThis.postMessage=(message,...args)=>{nativePost(message,...args);if(message?.type==='progress'&&message.message==='Analyse et comparaison des documents…'){const until=Date.now()+1500;while(Date.now()<until){}}};"},
    {name:'extraits', progress:'Préparation des extraits…', patch:"const nativePost=globalThis.postMessage.bind(globalThis); globalThis.postMessage=(message,...args)=>{nativePost(message,...args);if(message?.type==='progress'&&message.message==='Préparation des extraits…'){const until=Date.now()+1500;while(Date.now()<until){}}};"}
  ]
  for(const phase of phases) {
    await page.route('**/assets/worker-*.js',async route=>{
      const response=await route.fetch()
      const source=await response.text()
      await route.fulfill({response,body:`${phase.patch}\n${source}`})
    })
    await page.goto(base)
    await inputs.nth(0).setInputFiles({name:'before.xml',mimeType:'application/xml',buffer:before})
    await inputs.nth(1).setInputFiles({name:'after.xml',mimeType:'application/xml',buffer:after})
    await page.getByRole('button',{name:'Comparer les fichiers'}).click()
    await page.getByRole('status').filter({hasText:phase.progress}).waitFor({timeout:10_000})
    const started=performance.now()
    await page.getByRole('button',{name:'Annuler',exact:true}).click()
    await page.getByText('Traitement annulé. Aucun résultat n’a été produit.').waitFor()
    const elapsed=Math.round((performance.now()-started)*10)/10
    assert(elapsed<1000,`${phase.name}: annulation en ${elapsed} ms`)
    assert.equal(await page.locator('.results').count(),0)
    await page.unroute('**/assets/worker-*.js')
    await page.getByRole('button',{name:'Charger un exemple'}).click()
    await page.getByRole('button',{name:'Comparer les fichiers'}).click()
    await page.getByRole('heading',{name:'2 différences détectées'}).waitFor()
    await page.waitForTimeout(1700)
    assert.equal(await page.locator('.results h2').textContent(),'2 différences détectées',`${phase.name}: résultat tardif`)
    assert.match(await page.locator('.detail .path').textContent(),/catalogue/)
    console.log(JSON.stringify({phase:phase.name,cancel_ms:elapsed,late_results:0}))
  }
  console.log('Annulation contrôlée en lecture, comparaison et préparation des extraits vérifiée')
} finally {
  if(browser) await browser.close()
  if(server) await new Promise(resolve=>server.httpServer.close(resolve))
}
