import {chromium} from 'playwright-core'
import {build} from 'vite'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const {output}=await build({configFile:false,envDir:false,base:'./',define:{__BASIC__:'false'},build:{write:false},plugins:[{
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
 const page=await browser.newPage({viewport:{width:390,height:844},serviceWorkers:'block',hasTouch:true})
 page.setDefaultTimeout(4500)
 page.on('pageerror',err=>errors.push(String(err)))
 await page.route('**/*',route=>{
  const url=new URL(route.request().url())
  if(!['https://local.invalid','https://demo.github.io'].includes(url.origin)){errors.push(url.origin);return route.abort()}
  const file=url.pathname==='/'?'/index.html':url.pathname
  if(file.includes('favicon'))return route.fulfill({status:404})
  const body=url.hostname==='demo.github.io'?readFileSync('dist-basic'+file):assets.get(file)
  return route.fulfill({body,contentType:file.endsWith('.css')?'text/css':file.endsWith('.js')?'text/javascript':'text/html; charset=utf-8'})
 })
 await page.addInitScript(()=>{
  const events=new Set()
  window.sendEvent=obj=>events.forEach(fn=>fn(obj))
  window.calls=[]
  window.testG2={
   async audioControl(yes){window.calls.push(yes);return true},
   onEvenHubEvent(fn){events.add(fn);return ()=>events.delete(fn)},
   async createStartUpPageContainer(){return 0},async textContainerUpgrade(){return true},
   async rebuildPageContainer(){return true},async shutDownPageContainer(){return false}
  }
  window.WebSocket=class{
   constructor(url,protocols){
    window.ws=this
    this.protocols=protocols
    this.readyState=1
    this.bufferedAmount=0
    this.sent=[]
    setTimeout(()=>this.onopen(),1)
   }
   response(data){this.onmessage?.({data:JSON.stringify(data)})}
   close(){this.readyState=3}
   send(data){
    this.sent.push(data)
    if(data==='')setTimeout(()=>this.response({finished:true,tokens:[{source_language:'zh',translation_status:'translation',language:'ko',speaker:'1',text:'감사합니다.',is_final:true}]}),1)
   }
  }
 })
 const click=id=>page.click('#'+id)
 await page.clock.install()
 await page.goto('https://demo.github.io/')
 await page.waitForSelector('#rows button')
 await page.screenshot({path:'phone.png'})
 assert.equal(await page.isVisible('#start'),false)
 assert.equal(await page.isVisible('#key'),false)
 assert.equal(await page.isDisabled('#language'),true)
 await click('demo')
 assert.match(await page.innerText('#pair'),/일본어/)
 await click('demo')
 assert.equal(await page.locator('#speakers button').count(),4)
 await page.setViewportSize({width:320,height:700})
 await page.emulateMedia({colorScheme:'dark',reducedMotion:'reduce'})
 assert.equal(await page.evaluate(()=>document.body.scrollWidth<=innerWidth),true)
 await page.screenshot({path:'compact.png'})

 // Exercise the packaged Basic build without a microphone or an API key.
 await page.setViewportSize({width:390,height:844})
 await page.emulateMedia({colorScheme:'light',reducedMotion:'reduce'})
 await click('basic')
 await page.fill('#source','   \n  ')
 await click('read')
 assert.match(await page.innerText('#problem'),/붙여 넣거나/)
 await page.fill('#source','在哪里？')
 await click('read')
 assert.match(await page.innerText('#problem'),/한글/)
 const transcript=[
  '在哪里？',
  '[화자 A] 번역: 공항행 버스는 어디에서 타나요?',
  '화자 B: 请往左走 → 왼쪽 3번 출구로 가세요.',
  '한국어: 막차는 오후 9시입니다.',
  '화자 A: 지금도 표를 살 수 있나요?',
  '화자 B: 매표소에서 구매할 수 있어요.'
 ].join('\n')
 await page.setInputFiles('#file',{name:'여행 기록.txt',mimeType:'text/plain',buffer:Buffer.from(transcript)})
 await page.waitForFunction(text=>document.querySelector('#source').value===text,transcript)
 await page.check('#tags')
 await click('read')
 await page.waitForSelector('#importer',{state:'hidden'})
 assert.equal(await page.textContent('#pair'),'가져온 기록')
 assert.deepEqual(await page.locator('#rows button b').allTextContents(),['B','A','?','B','A'])
 assert.doesNotMatch(await page.innerText('#rows'),/请往左走|在哪里|화자 [AB]|한국어:/)
 assert.match(await page.innerText('#message'),/기록 5개/)
 await page.screenshot({path:'import.png'})
 await click('focus')
 assert.equal(await page.locator('#rows button').count(),2)
 await click('focus')
 await click('prev')
 await click('prev')
 assert.equal(await page.textContent('#h4'),'?')
 assert.ok(await page.isDisabled('#focus'))
 await click('latest')

 // Advance the browser clock through a long silence and rewind the retained text.
 await page.selectOption('#speed','fast')
 await click('play')
 assert.equal(await page.isVisible('#basic'),false)
 assert.equal(await page.locator('#rows button').count(),1)
 await page.clock.runFor(6400)
 assert.equal(await page.locator('#rows button').count(),5)
 await page.clock.runFor(3400)
 assert.equal((await page.textContent('#h5')).trim(),'')
 assert.equal((await page.textContent('#h3')).trim(),'')
 await click('prev')
 assert.match(await page.innerText('#h5'),/매표소/)
 await click('play')
 assert.equal(await page.textContent('#pair'),'가져온 기록')
 await page.selectOption('#speed','slow')
 await click('play')
 await page.clock.runFor(1600)
 assert.equal(await page.locator('#rows button').count(),1)
 await page.clock.runFor(18000)
 assert.match(await page.textContent('#message'),/재생을 마쳤습니다/)
 assert.equal(await page.locator('#rows button').count(),5)
 await click('clear')
 await click('eraseNow')
 await click('basic')
 assert.equal(await page.inputValue('#source'),'')
 assert.equal(await page.isChecked('#tags'),false)
 await page.fill('#source','화자 A: 표를 주세요.\n谢谢')
 await page.check('#allLines')
 await click('read')
 assert.deepEqual(await page.locator('#rows button b').allTextContents(),['?','?'])
 assert.match(await page.innerText('#rows'),/谢谢/)
 assert.deepEqual(await page.evaluate(()=>[calls.length,!!window.ws,localStorage.length,sessionStorage.length]),[0,false,0,0])
 await page.goto('https://local.invalid/')
 await page.getByText('G2 연결됨',{exact:true}).waitFor()
 await page.setViewportSize({width:375,height:812})
 await click('prev')
 assert.equal(await page.textContent('#h4'),'A')
 await page.evaluate(()=>sendEvent({sysEvent:{eventType:0}}))
 assert.equal(await page.locator('#rows button').count(),3)
 await click('summary')
 assert.match(await page.textContent('#points'),/15분/)
 await page.keyboard.press('Escape')
 await click('focus')
 assert.equal(await page.locator('#rows button').count(),6)
 await click('language')
 await page.selectOption('#hint','zh')
 await page.click('#options button')
 await click('start')
 await page.fill('#key','snx_temp_example')
 await page.click('#live button[type=submit]')
 assert.equal(await page.evaluate(()=>Boolean(window.ws)),false)
 await page.check('#ok')
 await page.click('#live button[type=submit]')
 await page.waitForFunction(()=>window.ws?.sent.length)
 assert.equal(await page.inputValue('#key'),'')
 assert.deepEqual(await page.evaluate(()=>JSON.parse(ws.sent[0]).language_hints),['zh','ko'])
 await page.evaluate(()=>{
   sendEvent({audioEvent:{audioPcm:new Uint8Array(3200),source:'glasses'}})
   ws.response({tokens:[
    {language:'ko',text:'비공개 한국어',is_final:true,translation_status:'none'},
    {language:'ko',source_language:'zh',speaker:'1',text:'좋은 아침입니다.',translation_status:'translation',is_final:true},
    {language:'ko',source_language:'zh',speaker:'2',text:'안녕하세요.',translation_status:'translation',is_final:true}
   ]})
 })
 await page.waitForFunction(()=>document.querySelector('#h5').textContent==='안녕하세요.')
 assert.equal(await page.locator('#rows button').count(),2)
 assert.doesNotMatch(await page.textContent('body'),/비공개 한국어/)
 assert.equal(await page.evaluate(()=>ws.sent[1].byteLength),3200)
 await page.screenshot({path:'live-mock.png'})
 await click('stop')
 await page.waitForSelector('#start')
 assert.equal(await page.textContent('#h5'),'감사합니다.')
 assert.deepEqual(await page.evaluate(()=>calls),[true,false])
 assert.deepEqual(await page.evaluate(()=>[localStorage.length,sessionStorage.length]),[0,0])
 await click('start')
 await page.fill('#key','snx_temp_invalid')
 await page.check('#ok')
 await page.click('#live button[type=submit]')
 await page.waitForFunction(()=>ws.protocols.includes('snx_temp_invalid')&&ws.sent.length)
 await page.evaluate(()=>ws.response({error_code:401}))
 await page.waitForSelector('#start')
 assert.equal(await page.textContent('#h5'),'감사합니다.')
 await click('clear')
 await click('eraseNow')
 assert.equal(await page.locator('#rows button').count(),0)
 assert.doesNotMatch(await page.textContent('body'),/좋은 아침입니다/)
 assert.deepEqual(errors,[])
 console.log('PASS · Basic 0.2, Korean TXT, speaker labels and unknowns, replay speed, blank and rewind, mock G2 consent, PCM, filters, final captions, restore and clear')
}finally{await browser.close()}
