import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'

const online=process.argv.includes('--public')
const base='https://heohobeom.github.io/g2-sori-travel/'
const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge',headless:true})
const page=await browser.newPage({hasTouch:true,isMobile:true,serviceWorkers:'block',reducedMotion:'reduce',locale:'ko-KR'})
page.setDefaultTimeout(12000)
const failures=[]
const check=(ok,what)=>{if(!ok)failures.push(what)}
page.on('pageerror',e=>failures.push(e.message))
page.on('websocket',()=>failures.push('unexpected websocket'))
await page.route('**/*',r=>{
 const url=r.request().url()
 if(url.endsWith('/favicon.ico'))return r.fulfill({status:204})
 if(!url.startsWith(base)||r.request().method()!=='GET'){failures.push('unexpected request');return r.abort()}
 if(online)return r.continue()
 const file=url.slice(base.length).split('?')[0]
 const path=file.startsWith('voice/')?'dist-voice/'+file.slice(6):'dist-basic/'+file
 return r.fulfill({path:path.endsWith('/')?path+'index.html':path})
})
async function box(selector){
 return page.locator(selector).first().evaluate(el=>{
  const r=el.getBoundingClientRect()
  return [r.x,r.y,r.width,r.height,r.bottom].map(Math.round)
 })
}
async function shot(name){
 if(process.argv.includes('--shots'))await page.screenshot({path:'qa/'+(online?'before':'after')+'-'+name+'.png'})
}
try{
 for(const [width,height,colorScheme] of [[320,640,'dark'],[375,812,'light'],[412,915,'dark'],[740,360,'light']]){
  await page.setViewportSize({width,height})
  await page.emulateMedia({colorScheme})
  for(const voice of [true,false]){
   await page.goto(base+(voice?'voice/':''))
   await page.waitForSelector(voice?'#model':'#rows button')
   const overflow=await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)
   const tap=await box(voice?'#file':'#basic')
   console.log(width,voice?'Voice':'Basic','overflow',overflow,'primary bottom',tap[4],'screen',height)
   check(overflow<=0,'overflow '+width+' '+voice)
   if(height>=640)check(tap[4]<=height,'primary offscreen '+width+' '+voice)
   if(width===375||width===320)await shot((voice?'voice':'basic')+width)
   if(voice){
    await page.setInputFiles('#model',{name:'not-a-model.onnx',mimeType:'application/octet-stream',buffer:Buffer.from('invalid')})
    const errorVisible=await page.evaluate(()=>/다시|다른|올바른|지정된|지원하지/.test(document.querySelector('#state').textContent)||Boolean(document.querySelector('#modelError')?.innerText.trim()))
    check(errorVisible,'no immediate model error '+width)
    continue
   }
   const target=await box('#speakers button')
   console.log('speaker target height',target[3])
   check(target[3]>=44,'small speaker target '+width)
   await page.tap('#prev')
   assert.equal(await page.innerText('#h4'),'A')
   await page.tap('#focus')
   assert.equal(await page.locator('#rows button').count(),3)
   await page.tap('#focus')
   await page.tap('#basic')
   await page.fill('#source','번역: 왼쪽 3번 출구입니다.\n오후 7시 40분에 출발해요.')
   await page.tap('#read')
   await page.waitForSelector('#importer',{state:'hidden'})
   assert.equal(await page.innerText('#h4'),'?')
   const chips=await page.locator('#speakers button:visible').count()
   check(!chips,'redundant unknown filter '+width)
   await page.locator('#prev').focus()
   await page.keyboard.press('Enter')
   assert.match(await page.innerText('#h5'),/3번/)
   await page.tap('#latest')
   assert.match(await page.innerText('#h5'),/40분/)
  }
 }
 await page.setViewportSize({width:375,height:812})
 await page.clock.install()
 await page.goto(base)
 await page.tap('#play')
 await page.clock.runFor(17000)
 assert.equal((await page.innerText('#h5')).trim(),'')
 await page.tap('#prev')
 const pinned=await page.innerText('#h5')
 await page.clock.runFor(4500)
 check((await page.innerText('#h5'))===pinned,'rewind gets replaced by initial demo')
 await page.goto(base)
 await page.tap('#basic')
 await page.fill('#source','하나\n둘\n셋\n넷\n다섯')
 await page.tap('#read')
 await page.selectOption('#speed','fast')
 await page.tap('#play')
 await page.clock.runFor(300)
 await page.selectOption('#speed','slow')
 await page.clock.runFor(1300)
 check(await page.locator('#rows button').count()===1,'speed change ignored during imported replay')
 console.log('findings',failures)
 if(!online)assert.deepEqual(failures,[])
}finally{await browser.close()}
