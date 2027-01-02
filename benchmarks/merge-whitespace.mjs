import { launchBrowser } from '../tests/browser-launch.mjs'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

// Benchmark the two compiled workers. Only the merge worker is timed.
const dist=new URL('../dist/',import.meta.url)
const html=await readFile(new URL('index.html',dist),'utf8')
const main=await readFile(new URL(html.match(/src="([^"]+\.js)"/)[1],dist),'utf8')
const workers=['worker','mergeWorker'].map(name=>'assets/'+main.match(new RegExp('\\b'+name+'-[\\w-]+\\.js'))[0])
const browser=await launchBrowser()
try {
  const page=await browser.newPage()
  await page.goto(process.env.BASE_URL ?? 'http://127.0.0.1:4173/')
  const results=await page.evaluate(async ([compare,merge])=>{
    function run(script,data) {
      return new Promise((resolve,reject)=>{
        const worker=new Worker(script,{type:'module'})
        worker.onerror=e=>{worker.terminate();reject(new Error(e.message))}
        worker.onmessage=({data})=>{
          if(data.type==='progress') return
          worker.terminate()
          if(data.type==='error') reject(new Error(data.error))
          else resolve(data)
        }
        worker.postMessage(data)
      })
    }
    const parts=Array.from({length:30000},(_,i)=>'<x id="'+i+'" label="'+'a'.repeat(300)+'"/>')
    const results=[]
    for(let i=0;i<3;i++) for(const separator of ['','\n']) {
      const pad=' '.repeat(10000000-('<r>'+parts.join(separator)+'</r>').length)
      const xml=values=>'<r>'+values.join(separator)+pad+'</r>'
      const before=xml(parts),after=xml([parts[1],parts[0],...parts.slice(2)])
      const req={before,after,key:'',ignoreWhitespace:true,ignoreComments:false,exclusions:'{}'}
      const {changes}=await run(compare,req)
      const start=performance.now()
      const {text}=await run(merge,{...req,changes,selected:[0]})
      const ms=Math.round(performance.now()-start)
      results.push({lines:!!separator,bytes:before.length,count:changes.length,exact:text===after,ms})
    }
    return results
  },workers)
  for(const entry of results) {
    assert.equal(entry.bytes,10000000)
    assert.equal(entry.count,1)
    assert(entry.exact)
  }
  console.log(browser.version(),results)
} finally { await browser.close() }
