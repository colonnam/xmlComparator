import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { launchBrowser } from './browser-launch.mjs'
import assert from 'node:assert/strict'
import { test, after } from 'node:test'
import { parseXmlDocument } from 'slimdom'
import fontoxpath from 'fontoxpath'

const browser=await launchBrowser()
after(()=>browser.close())

async function compare(t,before,after,xpath='',ignoreComments=false,allowError=false,strict=false) {
  const page=await browser.newPage()
  t.after(()=>page.close())
  await page.goto(process.env.BASE_URL ?? 'http://127.0.0.1:4173/')
  const sources=page.locator('.source textarea')
  await sources.first().fill(before)
  await sources.last().fill(after)
  if(strict) await page.getByLabel('Ignorer l’indentation').uncheck()
  if(xpath || ignoreComments) {
    await page.getByText('Règles d’exclusion').click()
    if(xpath) await page.getByLabel('Exclusion XPath').fill(xpath)
    if(ignoreComments) await page.getByLabel('Ignorer les commentaires').check()
  }
  await page.getByRole('button',{name:'Comparer les fichiers'}).click()
  const error = page.locator('.notice.error')
  await page.locator('.results').or(error).waitFor()
  if(!allowError) assert.deepEqual(await error.allTextContents(),[])
  return page
}

async function download(page,format) {
  const pending=page.waitForEvent('download')
  await page.getByRole('button',{name:'Exporter '+format}).click()
  const parts=[]
  for await (const part of await (await pending).createReadStream()) parts.push(part)
  return Buffer.concat(parts).toString('utf8')
}

async function merge(page) {
  await page.getByRole('button',{name:'Fusionner des différences'}).click()
  for (const box of await page.locator('.merge-row input').all()) await box.check()
  await page.getByRole('button',{name:'Prévisualiser la fusion'}).click()
  const alert=page.locator('.merge-panel [role=alert]')
  const copy=page.getByLabel('Copie fusionnée')
  await copy.or(alert).waitFor()
  assert.deepEqual(await alert.allTextContents(),[])
  return copy.inputValue()
}

function order(xml) {
  return Array.from(parseXmlDocument(xml).documentElement.childNodes,n=>n.nodeType===1 ? n.nodeName : n.nodeName+' '+n.data)
}

for(const [name,before,after,xpath] of [
  ['insertion avant commentaire','<r><a/><!--note--><c/></r>','<r><a/><b/><!--note--><c/></r>'],
  ['insertion entre deux repères','<r><!--note--><?job ok?><c/></r>','<r><!--note--><b/><?job ok?><c/></r>'],
  ['insertion avant commentaire final','<r><a/><!--note--></r>','<r><a/><b/><!--note--></r>'],
  ['ajouts de noms différents autour des repères','<r><a/><!--1--><?job ok?></r>','<r><a/><b/><!--1--><c/><d/><?job ok?><e/></r>'],
  ['ajouts multiples','<r><a/></r>','<r><a/><b/><c/></r>'],
  ['attribut exclu sur la racine','<r secret="1"><a/></r>','<r secret="1"><a/><b/></r>','/r/@secret'],
  ['suppression sous un attribut exclu','<r secret="1"><a/><b/></r>','<r secret="1"><a/></r>','/r/@secret'],
  ['déplacement avec commentaire fixe','<r><!--note--><a/><b/></r>','<r><!--note--><b/><a/></r>']
]) {
  test(name,async t=>{
    const page=await compare(t,before,after,xpath)
    if(name.startsWith('déplacement')) assert.equal(await page.locator('.results h2').innerText(),'1 différence détectée')
    const copy=await merge(page)
    assert.deepEqual(order(copy),order(after))
    assert.equal(parseXmlDocument(copy).documentElement.getAttribute('secret'),parseXmlDocument(before).documentElement.getAttribute('secret'))
  })
}

for(const action of ['Charger un exemple','Utiliser comme nouvelle version']) {
  test('réouverture après '+action,async t=>{
    const page=await compare(t,'<r v="1"/>','<r v="2"/>')
    await page.getByRole('button',{name:'Replier les entrées'}).click()
    if(action.startsWith('Utiliser')) await merge(page)
    await page.getByRole('button',{name:action}).click()
    assert.equal(await page.getByRole('button',{name:'Comparer les fichiers'}).isVisible(),true)
    if(action.startsWith('Utiliser')) assert.match(await page.locator('.source textarea').last().inputValue(),/v="2"/)
  })
}

test('sélection unique dans les originaux après exclusion',async t=>{
  const before='<r><b id="x" v="0"/><b id="x" v="1"/></r>'
  const after='<r><b id="x" v="0"/><b id="x" v="2"/></r>'
  const page=await compare(t,before,after,'/r/b[1]')
  const {changes}=JSON.parse(await download(page,'JSON'))
  assert.equal(changes.length,1)
  const [change]=changes
  for(const [xml,path,value] of [[before,change.path,'1'],[after,change.after_path??change.path,'2']]){
    const nodes=fontoxpath.evaluateXPathToNodes(path,parseXmlDocument(xml))
    assert.deepEqual(nodes.map(node=>node.value),[value],path)
  }
})

test('aucun candidat fictif dans le XML',async t=>{
  const page=await compare(t,'<r v="1"/>','<r v="2"/>')
  for(const checked of [false,true]) {
    await page.getByLabel('Sans extraits source').setChecked(checked)
    const xml=parseXmlDocument(await download(page,'XML'))
    for (const name of ['before_candidates','after_candidates']) {
      assert.deepEqual(Array.from(xml.getElementsByTagName(name),n=>n.textContent),[])
    }
  }
})

test('refus explicite si les repères ont changé',async t=>{
  const page=await compare(t,'<r><a/><!--avant--><c/></r>','<r><a/><b/><!--après--><c/></r>')
  await page.getByRole('button',{name:'Fusionner des différences'}).click()
  await page.locator('.merge-row').filter({hasText:'ajouté'}).locator('input').check()
  await page.getByRole('button',{name:'Prévisualiser la fusion'}).click()
  assert.match(await page.locator('.merge-panel [role=alert]').textContent(),/incompatible/)
  assert.equal(await page.getByRole('button',{name:'Télécharger la copie'}).count(),0)
})

test('concordance dossier, détail et trois rapports',async t=>{
  const dir=await mkdtemp(path.join(os.tmpdir(),'xml-review-'))
  const page=await browser.newPage()
  t.after(async()=>{await page.close();await rm(dir,{recursive:true,force:true})})
  const cases=[
    ['comment','<r><!--note--><a/></r>','<r><a/><!--note--></r>',['/r/node()']],
    ['pi','<r><?job ok?><a/></r>','<r><a/><?job ok?></r>',['/r/node()']],
    ['nbsp','<r><a/>&#160;<b/></r>','<r><a/><b/></r>',['/r/node()']],
    ['root','<a x="1"><v>1</v></a>','<b x="2"><v>2</v></b>',['/a','/a/@x','/a/v[1]/node()']],
    ['insert','<r><a/><!--note--><c/></r>','<r><a/><b/><!--note--><c/></r>',['/r/b[1]']],
    ['rank','<r><b id="x"/><b id="x" v="1"/></r>','<r><b id="x"/><b id="x" v="2"/></r>',['/r/b[2]/@v']],
    ['ancestor','<r secret="1"><a/></r>','<r secret="1"><a/><z/></r>',['/r/z[1]']]
  ]
  const left=path.join(dir,'left'),right=path.join(dir,'right')
  await mkdir(left)
  await mkdir(right)
  for(const [name,before,after] of cases){
    await writeFile(path.join(left,name+'.xml'),before)
    await writeFile(path.join(right,name+'.xml'),after)
  }
  await page.goto(process.env.BASE_URL ?? 'http://127.0.0.1:4173/')
  await page.getByText('Règles d’exclusion').click()
  await page.getByLabel('Exclusion XPath').fill('/r/b[1][@id="x"] | /r/@secret')
  await page.getByRole('button',{name:'Comparer des dossiers',exact:true}).click()
  await page.getByLabel('Dossier de départ').setInputFiles(left)
  await page.getByLabel('Nouveau dossier').setInputFiles(right)
  await page.getByRole('button',{name:'Comparer les dossiers',exact:true}).click()
  await page.getByText('Comparaison terminée · '+cases.length+' fichiers').waitFor()
  let batchStarted=0
  for(const [name,,,paths] of cases){
    // Chromium limits bursts of downloads. Pace each group of three reports.
    if(browser.browserType().name()==='chromium'){
      const delay=batchStarted+450-Date.now()
      if(delay>0) await page.waitForTimeout(delay)
      batchStarted=Date.now()
    }
    const row=page.locator('.directory-row').filter({hasText:name+'.xml'})
    assert.equal(await row.locator('span').textContent(),'Modifié',name)
    assert((await row.locator('small').textContent()).startsWith(paths.length+' différence'))
    await row.getByRole('button',{name:'Ouvrir'}).click()
    await page.locator('.results h2').waitFor()
    assert((await page.locator('.results h2').textContent()).startsWith(paths.length+' différence'))
    assert.equal(await page.locator('.detail .path').textContent(),paths[0])
    const json=JSON.parse(await download(page,'JSON'))
    assert.equal(json.summary.operations,paths.length)
    assert.equal(json.summary.toReview,0)
    assert.deepEqual(json.changes.map(c=>c.path),paths)
    const xml=parseXmlDocument(await download(page,'XML'))
    assert.deepEqual(Array.from(xml.getElementsByTagName('path'),node=>node.textContent),paths)
    const html=await download(page,'HTML')
    assert.deepEqual(await page.evaluate(text=>Array.from(new DOMParser().parseFromString(text,'text/html').querySelectorAll('tbody tr'),row=>row.cells[1].textContent),html),paths)
  }
})

for (const [label, before, target, xpath] of [
  ['changement de parent et ajout avant repère',
    '<r><p><x id="1"/></p><q><a/></q></r>', '<r><p/><q><y/><x id="1"/><a/></q></r>'],
  ['changement de parent et ajout après repère',
    '<r><p><x id="1"/></p><q><a/></q></r>', '<r><p/><q><a/><x id="1"/><y/></q></r>'],
  ['changement de parent et ajout sans frère',
    '<r><p><x id="1"/></p><q/></r>', '<r><p/><q><y/><x id="1"/></q></r>'],
  ['exclusion positionnelle avant ajout',
    '<r><a/><secret/></r>', '<r><a/><secret/><b/></r>', '/r/*[2]'],
  ['exclusion entre deux ajouts',
    '<r><a/><secret/><z/></r>', '<r><a/><b/><secret/><c/><z/></r>', '/r/secret']
]) {
  test(label, async t => {
    const page = await compare(t, before, target, xpath)
    const copy = await merge(page)
    assert.equal(copy, target)
    const check = await compare(t, copy, target, xpath)
    assert.equal(await check.locator('.results h2').textContent(), 'Aucune différence selon les règles actives')
  })
}

test('retour chariot préservé dans le fichier fusionné', async t => {
  const page = await compare(t, '<r a="1">x&#13;y</r>', '<r a="2">x&#13;y</r>')
  await merge(page)
  const pending = page.waitForEvent('download')
  await page.getByRole('button', {name:'Télécharger la copie'}).click()
  const parts = []
  for await (const part of await (await pending).createReadStream()) parts.push(part)
  const copy = Buffer.concat(parts).toString('utf8')
  const root = parseXmlDocument(copy).documentElement
  assert.equal(root.getAttribute('a'), '2')
  assert.equal(root.textContent, 'x\ry')
})

test('retour chariot préservé après formatage et réutilisation', async t => {
  const page = await compare(t, '<r>x&#13;y</r>', '<r/>')
  await page.getByRole('button',{name:'Recherche XPath et formatage'}).click()
  await page.getByRole('button',{name:'Formater le XML'}).click()
  await page.getByRole('button',{name:'Utiliser ce XML'}).click()
  const copy = await page.locator('.source textarea').first().inputValue()
  assert.equal(parseXmlDocument(copy).documentElement.textContent, 'x\ry')
})

test('espace préservé déplacé de part et d’autre d’un élément', async t => {
  const page = await compare(t, '<r xml:space="preserve"> <a/></r>', '<r xml:space="preserve"><a/> </r>')
  assert.equal(await page.locator('.results h2').textContent(), '1 différence détectée')
  assert.deepEqual(order(await merge(page)), ['a', '#text  '])
})

test('tabulation littérale et référence de caractère', async t => {
  const page = await compare(t, '<r v="a\tb"/>', '<r v="a&#9;b"/>')
  assert.equal(await page.locator('.results h2').textContent(), '1 différence détectée')
  assert.deepEqual(await page.locator('.values pre:not(.context)').allTextContents(), ['a b','a\tb'])
  assert.equal(parseXmlDocument(await merge(page)).documentElement.getAttribute('v'), 'a\tb')
})

test('un attribut avec tabulation littérale équivaut à un espace', async t => {
  const page = await compare(t, '<r v="a\tb"/>', '<r v="a b"/>')
  assert.equal(await page.locator('.results h2').textContent(), 'Aucune différence selon les règles actives')
})

for (const comment of ['<!--new-->', '']) {
  test('ajout malgré commentaire ignoré ' + (comment ? 'modifié' : 'retiré'), async t => {
    const page = await compare(t, '<r><a/><!--old--><c/></r>', '<r><a/><b/>'+comment+'<c/></r>', '', true)
    assert.equal(await page.locator('.results h2').textContent(), '1 différence détectée')
    const root = parseXmlDocument(await merge(page)).documentElement
    assert.deepEqual(Array.from(root.children, child => child.nodeName), ['a','b','c'])
    assert.deepEqual(Array.from(root.childNodes).filter(n=>n.nodeType===8).map(n=>n.data), ['old'])
  })
}

test('les chemins XPath des instructions retrouvent exactement le résultat', async t => {
  const xml = '<?go start?><r><a/><?go yes?><!--note--><?job ok?></r><?go end?>'
  const page = await compare(t, xml, '<r/>')
  await page.getByRole('button',{name:'Recherche XPath et formatage'}).click()
  await page.getByLabel('Expression XPath').fill('//processing-instruction()')
  await page.getByRole('button',{name:'Rechercher'}).click()
  await page.locator('.xpath-results').waitFor()
  const paths = await page.locator('.xpath-results li code').allTextContents()
  const document = parseXmlDocument(xml)
  const expected = fontoxpath.evaluateXPathToNodes('//processing-instruction()',document)
  assert.equal(paths.length, 4)
  for (const [index, path] of paths.entries()) {
    const nodes = fontoxpath.evaluateXPathToNodes(path, document)
    assert.equal(nodes.length, 1, path)
    assert(nodes[0] === expected[index], path)
  }
})

test('une sélection partielle ne peut pas déplacer une exclusion XPath', async t => {
  const page = await compare(t, '<r><a/><secret/><z/></r>', '<r><b/><secret/><z/></r>', '/r/*[2]')
  await page.getByRole('button',{name:'Fusionner des différences'}).click()
  const rows = page.locator('.merge-row')
  const preview = page.getByRole('button',{name:'Prévisualiser la fusion'})
  await rows.filter({hasText:'supprimé'}).locator('input').check()
  await preview.click()
  const error = page.locator('.merge-panel [role=alert]')
  const copy = page.getByLabel('Copie fusionnée')
  await error.or(copy).waitFor()
  assert.equal(await copy.count(), 0)
  assert.match(await error.textContent(), /exclus par XPath/)
  await rows.filter({hasText:'ajouté'}).locator('input').check()
  await preview.click()
  await error.or(copy).waitFor()
  assert.equal(await error.count(), 0)
  assert.equal(await copy.inputValue(), '<r><b/><secret/><z/></r>')
})

test('revue 3 · refuser le balisage issu de références numériques dans une entité', async t => {
  const dtd = '<!DOCTYPE r [<!ENTITY x "&#60;a/&#62;">]>'
  const page = await compare(t, dtd+'<r>&x;</r>', dtd+'<r>&lt;a/&gt;</r>', '', false, true)
  assert.equal(await page.locator('.results').count(), 0)
  assert.match(await page.getByRole('alert').textContent(), /balisage/)
})

test('revue 3 · chevron dans une déclaration DTD et positions source', async t => {
  const dtd = '<!DOCTYPE r [<!ENTITY x "a > b">]>\n'
  const page = await compare(t,dtd+'<r>&x;</r>',dtd+'<r>a &gt; b</r>')
  assert.equal(await page.locator('.results h2').textContent(), 'Aucune différence selon les règles actives')
  const changed = await compare(t,dtd+'<r>&x;</r>',dtd+'<r>autre</r>')
  const {changes} = JSON.parse(await download(changed,'JSON'))
  assert.equal(changes.length,1)
  assert.equal(changes[0].before_offset,Buffer.byteLength(dtd))
  assert.equal(changes[0].before_line,2)
})

test('revue 3 · retours chariot et sauts de ligne dans le rapport HTML', async t => {
  const page = await compare(t,'<r v="a&#13;b"/>','<r v="a&#10;b"/>')
  const html = await download(page,'HTML')
  const cells = await page.evaluate(text => {
    const doc = new DOMParser().parseFromString(text,'text/html')
    return [...doc.querySelectorAll('tbody td')].slice(3,5).map(cell => [cell.textContent,cell.querySelector('.eol')?.dataset.eol])
  },html)
  assert.deepEqual(cells,[['a\rb','CR'],['a\nb','LF']])
})

for (const [label, before, after, expected] of [
  ['cible', '<r><a/><c/></r>', '<r><a/><b/><c/><audit/></r>', '<r><a/><b/><c/></r>'],
  ['départ', '<r><audit/><a/><c/></r>', '<r><a/><b/><c/></r>', '<r><audit/><a/><b/><c/></r>']
]) {
  test('revue 3 · ajout indépendant avec exclusion unilatérale, côté '+label, async t => {
    const page = await compare(t, before, after, '/r/audit')
    const copy = await merge(page)
    assert.equal(copy,expected)
    const check = await compare(t,copy,after,'/r/audit')
    assert.equal(await check.locator('.results h2').textContent(),'Aucune différence selon les règles actives')
  })
}

test('revue 3 · permutation entre espaces préservés après commentaire', async t => {
  const xml = (a,b) => '<r xml:space="preserve"><!--ok--> <x id="'+a+'"/> <x id="'+b+'"/> </r>'
  const page = await compare(t,xml('a','b'),xml('b','a'))
  assert.equal(await page.locator('.results h2').textContent(),'1 différence détectée')
  assert.equal(await page.locator('.detail .badge').textContent(),'Déplacement')
})

test('revue 3 · fusion avec /@ dans une URI de namespace', async t => {
  const uri = 'https://example.org/@v'
  const xml = v => '<r xmlns:p="'+uri+'" p:k="'+v+'"/>'
  const page = await compare(t,xml(1),xml(2))
  const copy = parseXmlDocument(await merge(page))
  assert.equal(copy.documentElement.getAttributeNS(uri,'k'),'2')
})

test('revue 3 · XPath des candidats ambigus avec namespace', async t => {
  const before = '<r xmlns:p="urn:one"><p:x a="a"/><p:x a="b"/></r>'
  const after = '<r xmlns:q="urn:one"><q:x a="c"/><q:x a="d"/></r>'
  const page = await compare(t,before,after)
  const path = await page.locator('.detail .path').textContent()
  assert.equal(path,'/r/Q{urn:one}x')
  for (const xml of [before,after]) {
    assert.equal(fontoxpath.evaluateXPathToNodes(path,parseXmlDocument(xml)).length,2)
  }
})

test('revue 3 · premier écart après pagination des sources', async t => {
  const xml = v => '<r>\n<x v="'+v+'"/>\n'+'<pad/>\n'.repeat(90)+'</r>'
  const page = await compare(t,xml(1),xml(2))
  const highlights = page.locator('.source-line.highlighted mark')
  await highlights.nth(1).waitFor()
  await page.getByRole('button',{name:'Lignes suivantes'}).click()
  await highlights.first().waitFor({state:'detached'})
  await page.getByRole('button',{name:'Voir le premier écart'}).click()
  await highlights.nth(1).waitFor({timeout:3000})
  assert.deepEqual(await highlights.allTextContents(),['<x v="1"/>','<x v="2"/>'])
})

test('revue 3 · répétition exclue hors de la zone d’insertion', async t => {
  const page = await compare(t,'<r><a/><audit/><c/></r>','<r><a/><audit/><b/><c/><audit/></r>','//audit')
  assert.equal(await merge(page),'<r><a/><audit/><b/><c/></r>')
})

test('revue 3 · refus si la position exclue change de nom et ne fournit aucun repère', async t => {
  const page = await compare(t,'<r><a/><b/></r>','<r><b/><a/></r>','/r/*[1]')
  await page.getByRole('button',{name:'Fusionner des différences'}).click()
  for (const box of await page.locator('.merge-row input').all()) await box.check()
  await page.getByRole('button',{name:'Prévisualiser la fusion'}).click()
  const alert = page.locator('.merge-panel [role=alert]')
  const copy = page.getByLabel('Copie fusionnée')
  await alert.or(copy).waitFor()
  assert.equal(await copy.count(),0)
  assert.match(await alert.textContent(),/incompatible/)
})

const xsi='http://www.w3.org/2001/XMLSchema-instance'
const xs='http://www.w3.org/2001/XMLSchema'

test('revue 4 · la fusion de xsi:type conserve un type valide selon le XSD',async t=>{
  const before='<r xmlns:xsi="'+xsi+'"/>'
  const after='<r xmlns:xsi="'+xsi+'" xmlns:p="'+xs+'" xsi:type="p:string"/>'
  const page=await compare(t,before,after)
  const copy=await merge(page)
  await page.getByRole('button',{name:'Utiliser comme nouvelle version'}).click()
  await page.getByRole('button',{name:'Validation XSD',exact:true}).click()
  await page.locator('.xsd-validation select').selectOption('right')
  const schema='<xs:schema xmlns:xs="'+xs+'"><xs:element name="r" type="xs:anyType"/></xs:schema>'
  await page.getByLabel('Schéma XSD principal').setInputFiles({name:'r.xsd',mimeType:'application/xml',buffer:Buffer.from(schema)})
  await page.getByRole('button',{name:'Valider le document'}).click()
  const status=page.locator('.xsd-success,.xsd-errors,.xsd-validation [role=alert]')
  assert.match(await status.textContent(),/^Document valide/)
  const root=parseXmlDocument(copy).documentElement
  assert.equal(root.lookupNamespaceURI(root.getAttributeNS(xsi,'type').split(':')[0]),xs)
})

test('revue 4 · xsi:type avec préfixe déjà lié à une autre URI',async t=>{
  const xml=uri=>'<r xmlns:xsi="'+xsi+'" xmlns:p="'+uri+'" xsi:type="p:T"><p:keep xmlns:p="urn:old"/></r>'
  const page=await compare(t,xml('urn:old'),xml('urn:new'))
  assert.equal(await page.locator('.results h2').textContent(),'1 différence détectée')
  const copy=await merge(page)
  const root=parseXmlDocument(copy).documentElement
  assert.equal(root.lookupNamespaceURI(root.getAttributeNS(xsi,'type').split(':')[0]),'urn:new')
  assert.equal(root.firstElementChild.namespaceURI,'urn:old')
  const check=await compare(t,copy,xml('urn:new'))
  assert.equal(await check.locator('.results h2').textContent(),'Aucune différence selon les règles actives')
})

for(const [name,before] of [
  ['élément sans espace de noms','<r xmlns="urn:1"><x xmlns="" a="1"/><x a="2"/></r>'],
  ['clé avec CR et clé avec LF','<r><x id="a&#13;b" a="1"/><x id="a&#10;b" a="2"/></r>']
]){
  test('revue 4 · recherche et exclusion du chemin exporté, '+name,async t=>{
    const after=before.replace('a="1"','a="3"')
    const page=await compare(t,before,after)
    const {changes:[change]}=JSON.parse(await download(page,'JSON'))
    await page.getByRole('button',{name:'Recherche XPath et formatage',exact:true}).click()
    await page.getByLabel('Expression XPath').fill(change.path)
    await page.getByRole('button',{name:'Rechercher'}).click()
    await page.locator('.xpath-results').waitFor()
    assert.deepEqual(await page.locator('.xpath-results li span').allTextContents(),['1'])
    const path=await page.locator('.xpath-results li code').textContent()
    for(const expression of new Set([change.path,path])){
      const check=await compare(t,before,after,expression)
      assert.equal(await check.locator('.results h2').textContent(),'Aucune différence selon les règles actives')
    }
  })
}

test('revue 4 · déplacement avec indentation significative',async t=>{
  const before='<r><a/> <b/></r>',after='<r><b/> <a/></r>'
  const page=await compare(t,before,after)
  await page.getByLabel('Ignorer l’indentation').uncheck()
  await page.getByRole('button',{name:'Comparer les fichiers'}).click()
  assert.equal(await merge(page),after)
})

for(const [name,xml,empty] of [
  ['entité vide','<!DOCTYPE r [<!ENTITY x "">]><r>&x;</r>','<!DOCTYPE r [<!ENTITY x "">]><r/>'],
  ['CDATA vide','<r><![CDATA[]]></r>','<r/>']
]){
  test('revue 4 · '+name,async t=>{
    const page=await compare(t,xml,empty)
    assert.equal(await page.locator('.results h2').textContent(),'Aucune différence selon les règles actives')
  })
}

test('revue 4 · instruction déplacée de part et d’autre du DOCTYPE',async t=>{
  const a='<?job test?><!DOCTYPE r><r/>',b='<!DOCTYPE r><?job test?><r/>'
  const page=await compare(t,a,b)
  const {changes}=JSON.parse(await download(page,'JSON'))
  assert.equal(changes.length,1)
  assert.equal(changes[0].path,'/prologue()/node()')
  assert.notEqual(changes[0].before,changes[0].after)
  assert.equal(changes[0].before_offset,0)
  assert.equal(changes[0].after_offset,b.indexOf('<?job'))
})

test('revue 4 · DOCTYPE avec fins de ligne CRLF et LF par fichier',async t=>{
  const page=await browser.newPage()
  t.after(()=>page.close())
  await page.goto(process.env.BASE_URL ?? 'http://127.0.0.1:4173/')
  const xml='<!DOCTYPE r [\n<!ENTITY x "a">\n]><r>&x;</r>'
  const inputs=page.locator('.source input[type=file]')
  for(const [i,text] of [xml.replaceAll('\n','\r\n'),xml].entries()){
    await inputs.nth(i).setInputFiles({name:i+'.xml',mimeType:'application/xml',buffer:Buffer.from(text)})
  }
  await page.getByRole('button',{name:'Comparer les fichiers'}).click()
  assert.equal(await page.locator('.results h2').textContent(),'Aucune différence selon les règles actives')
})

test('revue 4 · xsi:type hérité dans une branche ajoutée et une branche déplacée',async t=>{
  const before='<r xmlns:i="'+xsi+'"><a xmlns:p="urn:one"><x id="1" i:type="p:A"/></a><b xmlns:p="urn:two"/></r>'
  const after='<r xmlns:i="'+xsi+'" xmlns:q="urn:one"><a/><b xmlns:p="urn:two"><x id="1" i:type="q:A"/><y><z i:type="q:B"/></y></b></r>'
  const page=await compare(t,before,after)
  const copy=await merge(page)
  const doc=parseXmlDocument(copy)
  for(const name of ['x','z']) {
    const node=doc.getElementsByTagName(name)[0]
    assert.equal(node.lookupNamespaceURI(node.getAttributeNS(xsi,'type').split(':')[0]),'urn:one')
  }
  const check=await compare(t,copy,after)
  assert.equal(await check.locator('.results h2').textContent(),'Aucune différence selon les règles actives')
})

test('revue 4 · plusieurs déplacements avec tabulations, commentaire et sauts de ligne',async t=>{
  const xml=(a,b,c)=>'<r>\n<!--ok-->\t<'+a+'/>  <'+b+'/>\n<'+c+'/> </r>'
  const before=xml('a','b','c'),after=xml('c','b','a')
  const page=await compare(t,before,after)
  await page.getByLabel('Ignorer l’indentation').uncheck()
  await page.getByRole('button',{name:'Comparer les fichiers'}).click()
  assert.equal(await merge(page),after)
})

test('revue 5 · les clés contradictoires restent à vérifier dans les deux sens',async t=>{
  const a='<r><p><x id="a" code="S"/></p><q><x id="b" code="T"/></q><z/></r>'
  const b='<r><p/><q/><z><x id="b" code="S"/></z></r>'
  for(const [from,to,left,right] of [[a,b,2,1],[b,a,1,2]]){
    const page=await compare(t,from,to)
    const {changes}=JSON.parse(await download(page,'JSON'))
    assert.deepEqual(changes.map(c=>c.kind),['uncertain'])
    assert.equal(changes[0].before_candidates.length,left)
    assert.equal(changes[0].after_candidates.length,right)
    await page.getByRole('button',{name:'Fusionner des différences'}).click()
    assert.equal(await page.locator('.merge-row input:enabled').count(),0)
  }
})

async function checkFullMerge(t,before,after,strict=false) {
  const page=await compare(t,before,after,'',false,false,strict)
  const copy=await merge(page)
  const check=await compare(t,copy,after,'',false,false,strict)
  assert.equal(await check.locator('.results h2').textContent(),'Aucune différence selon les règles actives',copy)
  return copy
}

test('revue 5 · suppression du dernier enfant indenté',async t=>{
  const a='<r>\n  <a/>\n</r>',b='<r/>'
  const copy=await checkFullMerge(t,a,b)
  assert.equal(parseXmlDocument(copy).documentElement.textContent,'')
  await checkFullMerge(t,b,a)
})

test('revue 5 · ajout avant un espace significatif',async t=>{
  const a='<r><a/> <c/></r>',b='<r><a/><b/> <c/></r>'
  assert.equal(await checkFullMerge(t,a,b,true),b)
  assert.equal(await checkFullMerge(t,b,a,true),a)
})

test('revue 5 · cible xml interdite dans une instruction',async t=>{
  for(const invalid of ['<r><?xml?></r>','<?XmL x?><r/>','<r/><?xml?>']){
    const page=await compare(t,invalid,'<r/>','',false,true)
    assert.equal(await page.locator('.results').count(),0)
    assert.match(await page.getByRole('alert').textContent(),/XML invalide/i)
  }
})

test('revue 5 · exclusion XPath du seul enfant indenté',async t=>{
  const a='<r>\n  <audit/>\n</r>',b='<r/>'
  for(const [before,after] of [[a,b],[b,a]]){
    const page=await compare(t,before,after,'/r/audit')
    assert.equal(await page.locator('.results h2').textContent(),'Aucune différence selon les règles actives')
    const strict=await compare(t,before,after,'/r/audit',false,false,true)
    assert.equal(await strict.locator('.results h2').textContent(),'1 différence détectée')
  }
})

test('revue 5 · séparateurs des instructions dans le prologue et dans la racine',async t=>{
  const a='<?job old?><r><?task first?></r>',b='<?job  new?><r><?task\tlast?></r>'
  await checkFullMerge(t,a,b)
  await checkFullMerge(t,b,a)
})

test('revue 5 · réparer le préfixe manquant de xsi:type',async t=>{
  const a='<r xmlns:i="'+xsi+'" i:type="p:string"/>'
  const b=a.replace('/>',' xmlns:p="'+xs+'"/>')
  const copy=await checkFullMerge(t,a,b)
  assert.equal(parseXmlDocument(copy).documentElement.lookupNamespaceURI('p'),xs)
})

test('revue 5 · ajout seul sans accepter le changement des espaces',async t=>{
  const a='<r> <a/><c/></r>',b='<r><a/><b/> <c/></r>'
  const page=await compare(t,a,b,'',false,false,true)
  await page.getByRole('button',{name:'Fusionner des différences'}).click()
  await page.locator('.merge-row').filter({hasText:'ajouté'}).locator('input').check()
  await page.getByRole('button',{name:'Prévisualiser la fusion'}).click()
  const copy=page.getByLabel('Copie fusionnée')
  await copy.or(page.locator('.merge-panel [role=alert]')).waitFor()
  assert.equal(await copy.inputValue(),'<r> <a/><b/><c/></r>')
})

test('revue 5 · ajout avec deux intervalles d’espaces sélectionnés',async t=>{
  const a='<r><a/> <c/></r>',b='<r><a/> <b/> <c/></r>'
  assert.equal(await checkFullMerge(t,a,b,true),b)
  assert.equal(await checkFullMerge(t,b,a,true),a)
})

test('revue 5 · refuser la copie d’un type dont le préfixe reste absent',async t=>{
  const a='<r xmlns:i="'+xsi+'" i:type="p:string"/>'
  const b=a.replace('/>',' xmlns:p="'+xs+'"/>')
  const page=await compare(t,b,a)
  await page.getByRole('button',{name:'Fusionner des différences'}).click()
  await page.locator('.merge-row input').check()
  await page.getByRole('button',{name:'Prévisualiser la fusion'}).click()
  const alert=page.locator('.merge-panel [role=alert]')
  await alert.or(page.getByLabel('Copie fusionnée')).waitFor()
  assert.match(await alert.textContent(),/non déclaré/)
  assert.equal(await page.getByLabel('Copie fusionnée').count(),0)
})

async function expectXPathConflict(page) {
  await page.getByRole('button',{name:'Fusionner des différences'}).click()
  for (const box of await page.locator('.merge-row input').all()) await box.check()
  await page.getByRole('button',{name:'Prévisualiser la fusion'}).click()
  const alert=page.locator('.merge-panel [role=alert]')
  const copy=page.getByLabel('Copie fusionnée')
  await alert.or(copy).waitFor()
  assert.equal(await copy.count(),0)
  assert.match(await alert.textContent(),/incompatible|exclu/i)
}

for(const key of ['id','name']) test('revue 6 · permutation masquée '+key,async t=>{
  const a='<x '+key+'="a">one</x>', b='<x '+key+'="b">two</x>'
  await expectXPathConflict(await compare(t,'<r>'+a+b+'</r>','<r>'+b+a+'</r>','/r/x[1]'))
})

for(const [v,w] of [[1,2],[2,1]]) test('revue 6 · exclusion conditionnelle '+v+' vers '+w,async t=>{
  const xml=n=>'<r><x id="A" v="'+n+'"/></r>'
  await expectXPathConflict(await compare(t,xml(v),xml(w),'/r/x[@v="2"]'))
})

for(const mode of ['homonyme','voisin','parent','ambigu']) test('revue 6 · XSD imbriqué '+mode,async t=>{
  const temp=await mkdtemp(path.join(os.tmpdir(),'xml-xsd-'))
  t.after(()=>rm(temp,{recursive:true,force:true}))
  const folder=path.join(temp,'schemas')
  await mkdir(path.join(folder,'sub'),{recursive:true})
  const schema=body=>'<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">'+body+'</xs:schema>'
  const typ=name=>schema('<xs:simpleType name="qty"><xs:restriction base="xs:'+name+'"/></xs:simpleType>')
  const main=schema('<xs:include schemaLocation="'+(mode==='parent'?'../':'')+'types.xsd"/><xs:element name="r" type="qty"/>')
  await writeFile(path.join(folder,'sub/main.xsd'),main)
  await writeFile(path.join(folder,'sub/types.xsd'),typ('integer'))
  if(mode==='ambigu') await writeFile(path.join(folder,'main.xsd'),main)
  if(mode!=='voisin') await writeFile(path.join(folder,'types.xsd'),typ(mode==='parent'?'integer':'string'))
  const page=await compare(t,'<r>abc</r>','<r/>')
  await page.getByRole('button',{name:'Validation XSD',exact:true}).click()
  await page.getByLabel('Schéma XSD principal').setInputFiles(path.join(folder,'sub/main.xsd'))
  await page.getByLabel('Dossier de schémas XSD').setInputFiles(folder)
  await page.getByRole('button',{name:'Valider le document'}).click()
  const result=await page.locator('.xsd-success,.xsd-errors,.xsd-validation [role=alert]').textContent()
  if(mode==='ambigu') return assert.match(result,/ambigu/i)
  assert.match(result,/Document non valide selon le schéma\..*'abc'.*'qty'/)
  await page.locator('.source textarea').first().fill('<r>12</r>')
  await page.getByRole('button',{name:'Valider le document'}).click()
  assert.equal(await page.locator('.xsd-success,.xsd-errors,.xsd-validation [role=alert]').textContent(),'Document valide selon le schéma.')
})

const splitText='<r><x>a<![CDATA[b]]>c</x></r>'
test('revue 6 · CDATA et recherche XPath',async t=>{
  const page=await compare(t,splitText,'<r/>')
  await page.getByRole('button',{name:'Recherche XPath et formatage',exact:true}).click()
  await page.getByLabel('Expression XPath').fill('//x[text()="abc"]/text()')
  await page.getByRole('button',{name:'Rechercher'}).click()
  await page.locator('.xpath-results').waitFor()
  assert.deepEqual(await page.locator('.xpath-results li span').allTextContents(),['abc'])
})
test('revue 6 · CDATA et exclusion XPath',async t=>{
  const page=await compare(t,splitText,'<r><x>abc</x><y/></r>','//x[text()="abc"]')
  assert.deepEqual(JSON.parse(await download(page,'JSON')).changes.map(c=>c.kind),['added'])
  assert.equal(await merge(page),splitText.replace('</r>','<y/></r>'))
})

test('revue 6 · resélection du même fichier après saisie',async t=>{
  const temp=await mkdtemp(path.join(os.tmpdir(),'xml-source-'))
  t.after(()=>rm(temp,{recursive:true,force:true}))
  const file=path.join(temp,'original.xml')
  await writeFile(file,'<r>first</r>')
  const page=await compare(t,'<r/>','<r>first</r>')
  const pick=()=>page.locator('.source input[type=file]').first().setInputFiles(file)
  await pick()
  await page.locator('.source textarea').first().fill('<r>second</r>')
  await pick()
  assert.equal(await page.locator('.source-name').first().textContent(),'original.xml')
  await page.getByRole('button',{name:'Comparer les fichiers'}).click()
  assert.equal(await page.locator('.results h2').textContent(),'Aucune différence selon les règles actives')
})

for(const child of ['<!--hi-->','<?job ok?>']) test('revue 6 · formatage '+child,async t=>{
  const xml='<r>'+child+'</r>'
  const page=await compare(t,xml,'<r/>')
  await page.getByRole('button',{name:'Recherche XPath et formatage',exact:true}).click()
  await page.getByRole('button',{name:'Formater le XML'}).click()
  assert.equal(await page.getByLabel('XML formaté').inputValue(),xml)
})

for(const value of ['—','']) test('revue 6 · valeur absente et valeur '+JSON.stringify(value),async t=>{
  const page=await compare(t,'<r a="'+value+'"/>','<r/>')
  await page.getByLabel('Sans extraits source').check()
  const html=await download(page,'HTML')
  const cells=await page.evaluate(text=>[...new DOMParser().parseFromString(text,'text/html').querySelectorAll('tbody td')].slice(3,5).map(c=>c.textContent),html)
  assert.deepEqual(cells,[value || 'Chaîne vide','Absent'])
  assert.deepEqual(await page.locator('.detail .values pre:not(.context)').allTextContents(),cells)
  assert.equal(await page.locator('.detail [data-value-state=absent]').count(),1)
  await page.getByRole('button',{name:'Vue unifiée',exact:true}).click()
  assert.equal(await page.locator('.diff-values [data-value-state=absent]').count(),1)
})

test('revue 6 · sélection après filtrage de la deuxième page unifiée',async t=>{
  const xml=v=>'<r>'+Array.from({length:110},(_,i)=>'<x id="'+i+'" v="'+v+'"/>').join('')+'</r>'
  const page=await compare(t,xml(1),xml(2))
  await page.getByRole('button',{name:'Vue unifiée',exact:true}).click()
  await page.locator('.diff-view').getByRole('button',{name:'Suivant'}).click()
  await page.locator('.counts .modified').click()
  await page.locator('.diff-row[aria-pressed=true]').waitFor({timeout:2000})
})

test('revue 6 · extraits JSON des fichiers à retours CR',async t=>{
  const page=await compare(t,'<r/>','<r/>')
  for(const i of [0,1]) await page.locator('.source input[type=file]').nth(i).setInputFiles({
    name:i+'.xml',mimeType:'application/xml',buffer:Buffer.from('<r>\r<x a="'+i+'"/>\r</r>')
  })
  await page.getByRole('button',{name:'Comparer les fichiers'}).click()
  const [change]=JSON.parse(await download(page,'JSON')).changes
  assert.deepEqual([change.before_context,change.after_context],['<x a="0"/>','<x a="1"/>'])
})


test('revue 6 · insertion avant le premier élément masqué',async t=>{
  const before='<r><x id="a"/><x id="b"/></r>'
  await expectXPathConflict(await compare(t,before,before.replace('<r>','<r><x id="z"/>'),'/r/x[1]'))
})

test('revue 6 · exclusion et permutation avec clé manuelle composée',async t=>{
  const a='<x ref="a" pays="FR"/>', b='<x ref="b" pays="FR"/>'
  const page=await compare(t,'<r>'+a+b+'</r>','<r>'+b+a+'</r>','/r/x[1]')
  await page.getByLabel('Identification').selectOption('manual')
  await page.getByLabel('Attribut identifiant').fill('pays\nref')
  await page.getByRole('button',{name:'Comparer les fichiers'}).click()
  await page.locator('.results').waitFor()
  await expectXPathConflict(page)
})

test('revue 6 · ajout indépendant et frères exclus conservés',async t=>{
  const before='<r><x id="a" v="1"/><x id="b"/></r>'
  const after='<r><x id="a" v="2"/><x id="b"/><x id="c"/></r>'
  const copy=await merge(await compare(t,before,after,'/r/x[1]'))
  assert.equal(copy,after.replace('v="2"','v="1"'))
  const check=await compare(t,copy,after)
  assert.deepEqual(JSON.parse(await download(check,'JSON')).changes.map(c=>c.detail),['Attribut'])
})

test('revue 6 · XPath et sections CDATA vides ou contiguës',async t=>{
  const before='<r><x><![CDATA[]]></x><x><![CDATA[a]]><![CDATA[b]]>c</x></r>'
  const page=await compare(t,before,'<r><x/><x>abc</x></r>','//x[not(text()) or text()="abc"]')
  assert.equal(await page.locator('.results h2').textContent(),'Aucune différence selon les règles actives')
})
