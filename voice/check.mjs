import {chromium} from 'playwright-core'
import {build} from 'vite'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {wave} from './turns.js'

const prefix='local/cache.local/'
const model=prefix+'3dspeaker_speech_campplus_sv_zh-cn_16k-common.onnx'
const demo=prefix+'demo.wav'
const audio=wave(Uint8Array.from(readFileSync(demo)).buffer)
const {output}=await build({root:'voice',configFile:false,envDir:false,base:'./',build:{write:false},plugins:[{
 name:'fake-g2-only-for-tests',
 transform(source,file){
   if(!file.endsWith('/glasses.js'))return
   assert.ok(source.includes('await waitForEvenAppBridge()'))
   return source.replace('await waitForEvenAppBridge()', 'window.testG2')
 }
}]})
const assets=new Map(output.map(a=>['/'+a.fileName,a.code??a.source]))
const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge',headless:true})
const errors=[]
try{
 const page=await browser.newPage({viewport:{width:390,height:844},serviceWorkers:'block'})
 page.on('pageerror',e=>errors.push(e.message))
 page.on('console',e=>{if(['error','warning'].includes(e.type()))console.log(e.text().slice(0,300))})
 page.on('websocket',s=>errors.push(s.url()))
 page.setDefaultTimeout(8000)
 await page.route('**/*',route=>{
  const url=new URL(route.request().url())
  if(!['https://local.invalid','https://demo.github.io'].includes(url.origin)||route.request().method()!=='GET'){errors.push(url.origin);return route.abort()}
  const file=url.pathname==='/'?'/index.html':url.pathname
  if(file.includes('favicon'))return route.fulfill({status:204})
  const body=url.hostname==='demo.github.io'?readFileSync('dist-voice'+file):assets.get(file)
  return route.fulfill({body:typeof body==='string'?body:Buffer.from(body),contentType:file.endsWith('.wasm')?'application/wasm':file.endsWith('.css')?'text/css':file.endsWith('.js')?'text/javascript':'text/html; charset=utf-8'})
 })
 await page.addInitScript(()=>{
  const events=new Set()
  window.sendEvent=obj=>events.forEach(fn=>fn(obj))
  window.calls=[]
  window.framesG2=[]
  window.testG2={
   async audioControl(yes){window.calls.push(yes);return true},
   onEvenHubEvent(fn){events.add(fn);return ()=>events.delete(fn)},
   async createStartUpPageContainer(){return 0},async textContainerUpgrade(){return true},
   async rebuildPageContainer(p){window.framesG2.push(p.textObject.map(t=>t.content));return true},
   async shutDownPageContainer(){return false}
  }
 })
 const rows=async()=>page.locator('#events li').allTextContents()
 const check=async()=>{
  const lines=await rows()
  console.log(await page.innerText('#state'),lines)
  assert.deepEqual(lines.map(l=>l[0]).reverse(),['A','B','?','A','B'])
  assert.deepEqual(await page.evaluate(()=>[localStorage.length,sessionStorage.length]),[0,0])
 }
 await page.goto('https://demo.github.io/')
 assert.ok(!await page.isVisible('#mic'))
 await page.setInputFiles('#model',demo)
 await page.setInputFiles('#wav',demo)
 assert.ok(await page.isDisabled('#file'))
 await page.check('#consent')
 assert.ok(await page.isDisabled('#file'))
 assert.match(await page.innerText('#modelError'),/CAM/)
 await page.setInputFiles('#model',model)
 assert.equal(await page.innerText('#modelError'),'')
 await page.check('#consent')
 await page.click('#file')
 await page.waitForSelector('#file')
 await check()
 await page.screenshot({path:'voice.png',fullPage:true})
 await page.click('#clear')
 assert.deepEqual(await rows(),[])
 // Mix two people at the same instant, then remove the silence between turns.
 // These are failure probes, not examples of successful source separation.
 const source=name=>wave(Uint8Array.from(readFileSync(prefix+name+'-sr-1.wav')).buffer)
 const one=source('fangjun'), two=source('leijun')
 const mix=Buffer.alloc(Math.min(one.length,two.length))
 const a=Buffer.from(one), b=Buffer.from(two)
 for(let i=0;i<mix.length;i+=2)mix.writeInt16LE(Math.trunc((a.readInt16LE(i)+b.readInt16LE(i))/2),i)
 for(const [name,data] of [['overlap',mix],['no-gap',Buffer.concat([a,b])],['short',a.subarray(0,32000)],['silence',Buffer.alloc(64000)]]){
  const header=readFileSync(demo).subarray(0,44)
  header.writeUInt32LE(36+data.length,4)
  header.writeUInt32LE(data.length,40)
  await page.setInputFiles('#wav',{name:name+'.wav',mimeType:'audio/wav',buffer:Buffer.concat([header,data])})
  await page.check('#consent')
  await page.click('#file')
  await page.waitForSelector('#file')
  const result=await rows()
  console.log(name,result)
  if(name==='short')assert.equal(result[0][0],'?')
  if(name==='silence')assert.deepEqual(result,[])
 }
 await page.goto('https://local.invalid/')
 await page.waitForSelector('#mic')
 await page.setInputFiles('#model',model)
 assert.ok(await page.isDisabled('#mic'))
 await page.check('#consent')
 await page.click('#mic')
 await page.waitForFunction(()=>window.calls[0]===true)
 // Replay the exact PCM as 20 ms events over the mocked bridge, no wall-clock wait.
 await page.evaluate(data=>{
  const bytes=Uint8Array.from(atob(data),c=>c.charCodeAt(0))
  for(let i=0;i<bytes.length;i+=640){
   sendEvent({audioEvent:{audioPcm:bytes.subarray(i,i+640),source:'glasses'}})
  }
  for(let i=0;i<40;i++)sendEvent({audioEvent:{audioPcm:new Uint8Array(640),source:'glasses'}})
 },Buffer.from(audio).toString('base64'))
 await page.waitForFunction(()=>document.querySelectorAll('li').length===5)
 await check()
 const frames=await page.evaluate(()=>framesG2)
 assert.equal(frames.at(-1)[4],'B')
 await page.setViewportSize({width:320,height:640})
 await page.evaluate(()=>window.scrollTo(0,document.body.scrollHeight))
 const stop=await page.locator('#stop').boundingBox()
 assert.ok(stop.y>=0&&stop.y+stop.height<=640)
 assert.equal(await page.innerText('#stop'),'마이크 중지')
 await page.evaluate(()=>sendEvent({sysEvent:{eventType:0}}))
 await page.waitForSelector('#mic')
 assert.deepEqual(await page.evaluate(()=>calls),[true,false])
 assert.ok(await page.isDisabled('#mic'))
 await page.check('#consent')
 await page.click('#mic')
 await page.waitForFunction(()=>window.calls[2]===true)
 await page.click('#stop')
 await page.waitForSelector('#mic')
 assert.deepEqual(await page.evaluate(()=>calls),[true,false,true,false])
 assert.deepEqual(errors,[])
 console.log('PASS · real CAM++ WASM on public speech, offline WAV, mock G2 PCM and HUD, consent, tap to stop, no external requests')
}finally{await browser.close()}
