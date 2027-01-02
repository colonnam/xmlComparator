import { launchBrowser } from './browser-launch.mjs'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

const temp=await mkdtemp(path.join(os.tmpdir(),'xmlcomparator-directories-'))
let browser
try {
  const left=path.join(temp,'depart'), right=path.join(temp,'apres')
  await mkdir(path.join(left,'sous'),{recursive:true})
  await mkdir(path.join(right,'sous'),{recursive:true})
  await Promise.all([
    writeFile(path.join(left,'sous','same.xml'),'<r><x/></r>'),
    writeFile(path.join(right,'sous','same.xml'),'<r><x/></r>'),
    writeFile(path.join(left,'sous','changed.xml'),'<r><x id="a" v="1"/></r>'),
    writeFile(path.join(right,'sous','changed.xml'),'<r><x id="a" v="2"/></r>'),
    writeFile(path.join(left,'composite.xml'),"<r><x code='a' shop='1' price='1'/><x code='a' shop='2'/></r>"),
    writeFile(path.join(right,'composite.xml'),"<r><x code='a' shop='1' price='2'/><x code='a' shop='2'/></r>"),
    writeFile(path.join(left,'removed.xml'),'<r/>'),
    writeFile(path.join(right,'added.xml'),'<r/>'),
    writeFile(path.join(left,'bad.xml'),'<r/>'),
    writeFile(path.join(right,'bad.xml'),'<r>'),
    writeFile(path.join(left,'external-dtd.xml'),'<!DOCTYPE r SYSTEM "https://example.invalid/r.dtd"><r/>'),
    writeFile(path.join(right,'external-dtd.xml'),'<!DOCTYPE r SYSTEM "https://example.invalid/r.dtd"><r/>'),
    writeFile(path.join(left,'external-dtd-changed.xml'),'<!DOCTYPE r SYSTEM "https://example.invalid/r.dtd"><r v="1"/>'),
    writeFile(path.join(right,'external-dtd-changed.xml'),'<!DOCTYPE r SYSTEM "https://example.invalid/r.dtd"><r v="2"/>'),
    writeFile(path.join(left,'ignore.txt'),'not xml')
  ])
  browser=await launchBrowser()
  const page=await browser.newPage()
  await page.route('**/assets/directoryWorker-*.js',async route=>{ await new Promise(resolve=>setTimeout(resolve,500)); await route.continue() })
  const exceptions=[]
  page.on('pageerror',error=>exceptions.push(String(error)))
  await page.goto(process.env.BASE_URL ?? 'http://127.0.0.1:4173/')
  await page.getByRole('button',{name:'Comparer des dossiers',exact:true}).click()
  await page.getByLabel('Dossier de départ').setInputFiles(left)
  await page.getByLabel('Nouveau dossier').setInputFiles(right)
  await page.getByRole('button',{name:'Comparer les dossiers',exact:true}).click()
  await page.getByRole('button',{name:'Annuler les dossiers'}).click()
  await page.getByText('Comparaison annulée.').waitFor({timeout:3000})
  assert.equal(await page.locator('.directory-row').count(),0)
  await page.getByRole('button',{name:'Comparer les dossiers',exact:true}).click()
  await page.getByText('Comparaison terminée · 8 fichiers').waitFor()
  const rows=page.locator('.directory-row')
  assert.equal(await rows.count(),8)
  for(const [name,status] of [['added.xml','Ajouté'],['removed.xml','Supprimé'],['sous/same.xml','Identique'],['sous/changed.xml','Modifié'],['bad.xml','Erreur'],['external-dtd.xml','Incomplet'],['external-dtd-changed.xml','Incomplet']]){
    assert.match(await rows.filter({hasText:name}).textContent(),new RegExp(status))
  }
  assert.match(await rows.filter({hasText:'external-dtd.xml'}).textContent(),/0 opérations détectées sous réserve · DTD non évaluée/)
  assert.match(await rows.filter({hasText:'external-dtd-changed.xml'}).textContent(),/1 opération détectée sous réserve · DTD non évaluée/)
  await page.getByLabel('Ignorer l’indentation').uncheck()
  await page.waitForFunction(()=>document.querySelectorAll('.directory-row').length===0)
  await page.getByRole('button',{name:'Comparer les dossiers',exact:true}).click()
  await page.getByText('Comparaison terminée · 8 fichiers').waitFor()
  await page.getByText('Règles d’exclusion').click()
  await page.getByLabel('Attributs à ignorer').fill('v')
  await page.waitForFunction(()=>document.querySelectorAll('.directory-row').length===0)
  await page.getByRole('button',{name:'Comparer les dossiers',exact:true}).click()
  await page.getByText('Comparaison terminée · 8 fichiers').waitFor()
  assert.match(await rows.filter({hasText:'sous/changed.xml'}).textContent(),/Identique/)
  await page.getByLabel('Attributs à ignorer').fill('')
  await page.getByLabel('Exclusion XPath').fill('//x/@v')
  await page.waitForFunction(()=>document.querySelectorAll('.directory-row').length===0)
  await page.getByRole('button',{name:'Comparer les dossiers',exact:true}).click()
  await page.getByText('Comparaison terminée · 8 fichiers').waitFor()
  assert.match(await rows.filter({hasText:'sous/changed.xml'}).textContent(),/Identique.*XPath 1 \/ 1/)
  await page.getByLabel('Exclusion XPath').fill('')
  await page.waitForFunction(()=>document.querySelectorAll('.directory-row').length===0)
  await page.getByRole('button',{name:'Comparer les dossiers',exact:true}).click()
  await page.getByText('Comparaison terminée · 8 fichiers').waitFor()
  await page.getByLabel('Identification').selectOption('manual')
  await page.getByLabel('Attribut identifiant').fill('code\nshop')
  await page.waitForFunction(()=>document.querySelectorAll('.directory-row').length===0)
  await page.getByRole('button',{name:'Comparer les dossiers',exact:true}).click()
  await page.getByText('Comparaison terminée · 8 fichiers').waitFor()
  assert.match(await rows.filter({hasText:'composite.xml'}).textContent(),/Modifié.*1 différence/)
  await page.getByLabel('Identification').selectOption('auto')
  await page.waitForFunction(()=>document.querySelectorAll('.directory-row').length===0)
  await page.getByRole('button',{name:'Comparer les dossiers',exact:true}).click()
  await page.getByText('Comparaison terminée · 8 fichiers').waitFor()
  await rows.filter({hasText:'sous/changed.xml'}).getByRole('button',{name:'Ouvrir'}).click()
  await page.getByRole('heading',{name:'1 différence détectée'}).waitFor()
  assert.match(await page.locator('.detail .path').textContent(),/@v/)
  assert.deepEqual(exceptions,[])
  console.log('Dossiers, sous-dossiers, erreurs et détail vérifiés')
} finally {
  if(browser) await browser.close()
  await rm(temp,{recursive:true,force:true})
}
