import { launchBrowser } from './browser-launch.mjs'
import { parseXmlDocument } from 'slimdom'
import fontoxpath from 'fontoxpath'
import assert from 'node:assert/strict'
const {evaluateXPathToNodes}=fontoxpath

const browser=await launchBrowser()
try {
 const page=await browser.newPage()
 await page.goto(process.env.BASE_URL ?? 'http://127.0.0.1:4173/')
 const sources=page.locator('.source textarea')
 async function report(before,after,key='auto') {
  if(key!=='auto') {
   await page.getByLabel('Identification').selectOption('manual')
   await page.getByLabel('Attribut identifiant').fill(key)
  } else await page.getByLabel('Identification').selectOption('auto')
  await sources.nth(0).fill(before);await sources.nth(1).fill(after)
  await page.getByRole('button',{name:'Comparer les fichiers'}).click()
  await page.locator('.results').waitFor()
  const download=page.waitForEvent('download')
  await page.getByRole('button',{name:'Exporter JSON'}).click()
  const stream=await (await download).createReadStream(),parts=[]
  for await(const part of stream) parts.push(part)
  return JSON.parse(Buffer.concat(parts).toString('utf8')).changes
 }
 function selected(xml,path) {
  const document=parseXmlDocument(xml)
  return evaluateXPathToNodes(path,document)
 }
 const before='<a x="1"><v>1</v></a>',after='<b x="2"><v>2</v></b>'
 const root=await report(before,after)
 const attribute=root.find(change=>change.path==='/a/@x')
 const text=root.find(change=>change.path==='/a/v[1]/node()')
 assert.equal(attribute.after_path,'/b/@x')
 assert.equal(selected(before,attribute.path)[0].value,'1')
 assert.equal(selected(after,attribute.after_path)[0].value,'2')
 assert.equal(selected(before,text.path)[0].data,'1')
 assert.equal(selected(after,text.after_path)[0].data,'2')

 const namespaceBefore='<r xmlns:p="urn:r"><p:item p:v="1"/></r>'
 const namespaceAfter='<r xmlns:q="urn:r"><q:item q:v="2"/></r>'
 const namespaced=await report(namespaceBefore,namespaceAfter)
 assert.equal(namespaced[0].path,'/r/Q{urn:r}item[1]/@Q{urn:r}v')
 assert.equal(selected(namespaceBefore,namespaced[0].path)[0].value,'1')
 assert.equal(selected(namespaceAfter,namespaced[0].path)[0].value,'2')

 const quoteBefore='<r><x id="a&apos;b&quot;c" v="1"/></r>'
 const quoteAfter='<r><x id="a&apos;b&quot;c" v="2"/></r>'
 const quoted=await report(quoteBefore,quoteAfter,'id')
 assert.equal(quoted.length,1)
 assert(selected(quoteBefore,quoted[0].path)[0])
 assert.equal(selected(quoteAfter,quoted[0].path)[0].value,'2')
 console.log('Chemins d’origine/destination, EQName et clés à guillemets évalués sur les bons nœuds')
} finally {await browser.close()}
