import * as ort from 'onnxruntime-web/wasm'
import binary from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url'
import {connect} from '../glasses.js'
import {layout} from '../view.js'
import {fbank} from '../local/fbank.js'
import {wave,segment,twoSpeakers,identify} from './turns.js'

ort.env.wasm.numThreads=1
ort.env.wasm.wasmPaths={wasm:new URL(binary,location.href).href}
const hash='e6af4d4c444f3dab01d991bb9b7d5af98eb979e329f6c8880a19d5553561ed25'
const $=id=>document.getElementById(id)
const hud=()=>Array.from({length:6},(_,i)=>$('h'+i).textContent||' ')
let bridge, busy, blocked=false, refresh=()=>{}, events=[]
const modelSize=28281139
function guide(){
 const model=$('model').files[0],file=$('wav').files[0]
 const badModel=model&&model.size!==modelSize
 const badFile=file&&(!/\.wav$/i.test(file.name)||file.size>19201024||file.size<44)
 $('modelError').textContent=badModel?'CAM++ 모델이 아닙니다. 위의 모델 받기로 내려받은 파일을 선택하세요.':''
 $('wavError').textContent=badFile?'10분 이내의 WAV 파일을 다시 선택하세요.':''
 $('model').setAttribute('aria-invalid',String(!!badModel))
 $('wav').setAttribute('aria-invalid',String(!!badFile))
 const mic=bridge&&!blocked
 if(!busy&&!events.length&&!blocked){
  const next=badModel?'음성 모델을 다시 선택하세요.':!model?'먼저 음성 모델을 선택하세요.':
   !mic&&(!file||badFile)?'WAV 파일을 선택하세요.':
   !$('consent').checked?'참여자 동의를 확인하세요.':mic?'마이크를 시작할 수 있습니다.':'파일 분석을 누르세요.'
  $('h5').textContent=next
  refresh()
 }
 controls()
}
function controls(){
 const ready=$('consent').checked&&$('model').files[0]?.size===modelSize&&!busy
 $('mic').hidden=!bridge||blocked
 $('mic').disabled=!ready
 $('file').disabled=!ready||!$('wav').files.length||$('wav').getAttribute('aria-invalid')==='true'
 $('file').hidden=!!bridge&&!blocked&&!$('wav').files.length
 $('results').hidden=!events.length
 document.querySelector('.hud').classList.toggle('idle',!busy&&!events.length)
 $('form').hidden=!!busy
 $('stop').hidden=!busy
 $('clear').disabled=!!busy||!events.length
}
function render(title,empty='대기 중'){
 $('h0').textContent='화자 구분 · '+title
 $('h1').textContent=events.length?String(events.length):' '
 $('h2').textContent=events[1]?.who||' '
 $('h3').textContent=events[1]?.text||' '
 $('h4').textContent=events[0]?.who||' '
 $('h5').textContent=events[0]?.text||empty
 refresh()
 controls()
}
function reset(){
 events=[]
 $('events').replaceChildren()
}
function say(text){$('state').textContent=text}
function cancel(){
 if(!busy)return
 busy.cancelled=true
 busy.wake?.()
}
for(const id of ['model','wav','consent'])$(id).onchange=guide
$('clear').onclick=()=>{reset();render('대기');guide();say('기록을 지웠습니다.')}
$('stop').onclick=cancel
document.addEventListener('visibilitychange',()=>{if(document.hidden)cancel()})
window.addEventListener('pagehide',cancel)
if(!location.hostname.endsWith('.github.io'))connect(hud,kind=>{if(kind==='tap')cancel()},
 text=>{$('device').textContent=text},layout,b=>{
  bridge=b
  $('sourceTitle').textContent='2. 안경 마이크 또는 파일'
  $('sourceHelp').textContent='마이크를 쓸 때는 파일을 건너뛰세요. 파일은 10분 이내의 16kHz 모노 16비트 PCM WAV를 지원합니다.'
  guide()
 })
 .then(fn=>{refresh=fn;refresh()}).catch(()=>{$('device').textContent='G2 연결 확인 필요'})
controls()

async function analyze(mic){
 if(busy||document.hidden||!$('consent').checked||(mic&&(!bridge||blocked)))return
 const model=$('model').files[0],wav=$('wav').files[0]
 if(!model||(!mic&&!wav))return
 const job=busy={cancelled:false}
 reset()
 window.scrollTo(0,0)
 $('stop').textContent='준비 취소'
 say('모델을 확인하고 있습니다.')
 render('준비','모델을 여는 중')
 let net,unsub,requested=false,deadline,detector,problem='',pending=Promise.resolve(),count=0
 const title=mic?'마이크 켜짐':'파일'
 const guess=twoSpeakers()
 function fail(text){problem=text;cancel()}
 async function embed(samples){
  if(job.cancelled)throw Error('취소')
  const x=fbank(samples)
  const input=new ort.Tensor('float32',x,[1,x.length/80,80])
  try{
   const result=await net.run({[net.inputNames[0]]:input})
   const out=result[net.outputNames[0]]
   try{return out.data.slice()}finally{out.dispose()}
  }finally{input.dispose()}
 }
 function queue(turn){
  if(job.cancelled)return
  if(++count>5){fail('분석이 밀려 중지했습니다.');return}
  pending=pending.then(async()=>{
   if(job.cancelled)return
   const spans=await identify(turn,embed,guess)
   if(job.cancelled)return
   for(const {start,end,who} of spans){
    const text=start.toFixed(1)+' – '+end.toFixed(1)+'초'
    const li=document.createElement('li')
    li.textContent=who+'　'+text
    $('events').prepend(li)
    events.unshift({who,text})
    if(events.length>50){events.pop();$('events').lastChild.remove()}
   }
   render(title)
  }).catch(()=>{if(!job.cancelled)fail('음성 분석에 실패했습니다.')}).finally(()=>{count--;turn.samples?.fill(0)})
 }
 try{
  if(model.size!==modelSize)throw Error('지정된 CAM++ 모델을 선택하세요.')
  const bytes=new Uint8Array(await model.arrayBuffer())
  if(!crypto.subtle)throw Error('이 환경에서는 모델을 검증할 수 없습니다.')
  const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),n=>n.toString(16).padStart(2,'0')).join('')
  if(digest!==hash)throw Error('모델 파일이 다릅니다. 다시 다운로드하세요.')
  if(job.cancelled)return
  net=await ort.InferenceSession.create(bytes,{executionProviders:['wasm']})
  if(job.cancelled)return
  detector=segment(queue)
  if(!mic){
   if(wav.size>19201024)throw Error('10분 이하의 WAV를 선택하세요.')
   const audio=wave(await wav.arrayBuffer())
   if(!audio||audio.length>19200000)throw Error('16kHz 모노 16비트 PCM WAV를 선택하세요.')
   say('파일을 기기에서 분석하고 있습니다.')
   $('stop').textContent='파일 분석 중지'
   render(title,'음성을 확인하고 있습니다.')
   for(let i=0;i<audio.length&&!job.cancelled;i+=32000){
    detector.push(audio.subarray(i,i+32000))
    await pending
    await new Promise(r=>setTimeout(r,0))
   }
   if(!job.cancelled)detector.flush()
   await pending
   return
  }
  say('안경 마이크 연결을 기다립니다.')
  const done=new Promise(resolve=>{job.wake=resolve})
  function watchdog(){clearTimeout(deadline);deadline=setTimeout(()=>fail('12초간 음성이 수신되지 않았습니다.'),12000)}
  unsub=bridge.onEvenHubEvent(e=>{
   if([5,6,7].includes(e.sysEvent?.eventType))return cancel()
   const a=e.audioEvent
   if(job.cancelled||!a||(a.source&&a.source!=='glasses')||!(a.audioPcm instanceof Uint8Array)||!a.audioPcm.length)return
   watchdog()
   try{detector.push(a.audioPcm)}catch{fail('잘못된 오디오 형식입니다.')}
  })
  requested=true
  const opening=Promise.resolve().then(()=>!job.cancelled&&bridge.audioControl(true,'glasses'))
  watchdog()
  const ok=await Promise.race([opening,done])
  if(job.cancelled){
   // Permission can arrive after the user cancels. Close a late grant too.
   blocked=true
   opening.then(async granted=>{
    if(!granted||await bridge.audioControl(false)){blocked=false;controls()}
   }).catch(()=>{})
   return
  }
  if(!ok)throw Error('G2 마이크 권한을 확인하세요.')
  watchdog()
  say('안경 마이크 작동 중 · 안경을 한 번 탭하거나 중지를 누르세요.')
  $('stop').textContent='마이크 중지'
  render(title,'말이 끝나기를 기다립니다.')
  await done
 }catch(e){
  problem=/^[가-힣0-9G]/.test(e.message)?e.message:'모델 실행 실패 · WebAssembly와 파일 접근을 확인하세요.'
 }finally{
  job.cancelled=true
  clearTimeout(deadline)
  try{unsub?.()}catch{}
  if(requested){
   try{
    const closed=await Promise.race([bridge.audioControl(false),new Promise(r=>setTimeout(()=>r(false),4000))])
    if(!closed)blocked=true
   }catch{blocked=true}
   if(blocked)problem='마이크 종료 미확인 · Even 앱을 종료하세요.'
  }
  detector?.clear()
  await pending
  try{await net?.release()}catch{}
  busy=null
  $('consent').checked=false
  render(blocked?'마이크 확인':'종료',events.length?' ':'표시할 발화가 없습니다.')
  say(problem||(events.length?'분석 종료 · ?는 화자 미확인입니다.':'분석을 종료했습니다.'))
  if(!events.length&&!blocked)guide()
  window.scrollTo(0,0)
 }
}
$('file').onclick=()=>analyze(false)
$('mic').onclick=()=>analyze(true)
