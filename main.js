import {createIcons, AudioLines, CircleHelp, ChevronUp, ChevronDown, ListFilter, Trash2, RefreshCw, Mic, Square, Play} from 'lucide'
import {createPace,exercise,readingTime} from './pace.js'
import {readTranslation} from './import.js'
import {connect} from './glasses.js'
import {createCaptions} from './captions.js'
import {createStream} from './stream.js'
import {initial,visible,current,frame,layout,speakerName,act,reconcile,recap,labels,samples} from './view.js'

const $=id=>document.getElementById(id)
const s=initial()
const scenes=[samples,[
  ['ja','1','교토행 열차가 곧 도착합니다.'],
  ['ja','2','어느 승강장으로 가야 하죠?'],
  ['ja','1','원래 2번이었는데 변경됐어요.'],
  ['ja','2','그럼 4번으로 가면 될까요?'],
  ['ja','1','네, 4번 승강장에서 타세요.']
],[
  ['en','1','이 가방은 얼마인가요?'],
  ['en','2','원래 가격은 50달러예요.'],
  ['en','1','현금으로 내면 할인되나요?'],
  ['en','2','현금이면 45달러예요.'],
  ['en','3','카드로는 할인받기 어려워요.']
]]
const status={connecting:'연결 중',waiting:'수신 대기',live:'번역 중',stalled:'수신 지연',delayed:'응답 지연'}
let bridge,session,scene=0,refresh=()=>{},renderTimer,locked=false
const isStatic=location.hostname.endsWith('.github.io')
const basic=__BASIC__||isStatic
const pacer=createPace()
let waking,replay,readId=0
createIcons({icons:{AudioLines,CircleHelp,ChevronUp,ChevronDown,ListFilter,Trash2,RefreshCw,Mic,Square,Play}})
if(basic){
  $('guide').querySelectorAll('p')[3].textContent='기본 번역은 Even 앱에서 시작하세요. 이 버전에서는 가상 대화와 가져온 기록의 자막만 표시합니다.'
  $('setup').hidden=true
  $('guide').querySelectorAll('p')[2].textContent='A와 B는 예시 또는 기록에 적힌 화자입니다. 화자 표시가 없으면 물음표로 표시합니다.'
}
function paint(){
  clearTimeout(waking)
  const now=performance.now()
  s.screen=null
  if((session||replay)&&s.anchor==null){
    s.screen=pacer.update(visible(s),now,$('speed').value)
    if(s.screen.wake)waking=setTimeout(paint,Math.max(10,Math.ceil(s.screen.wake-now)))
  }
  frame(s).forEach((text,i)=>$('h'+i).textContent=text)
  $('prev').disabled=!(current(s).older||s.screen?.idle)
  $('next').disabled=$('latest').disabled=s.anchor==null&&!s.screen?.idle
  refresh()
}
function notice(text=''){
  $('message').textContent=text
  $('message').hidden=!text
}
function item(r,tag){
  const line=document.createElement(tag)
  const label=document.createElement('b')
  label.textContent=speakerName(r.speaker)
  const caption=document.createElement('span')
  caption.textContent=r.text
  line.append(label,caption)
  if(tag==='button'){
    const state=document.createElement('small')
    state.textContent=r.partial?'인식 중':labels[r.lang]||r.lang
    line.append(state)
    line.setAttribute('aria-current',String(current(s).row?.id===r.id))
    line.onclick=()=>{
      s.anchor=r.id===visible(s).at(-1)?.id?null:r.id
      if(s.anchor==null)pacer.reset()
      render()
      window.scrollTo(0,0)
    }
  }
  return line
}
function render(){
  clearTimeout(renderTimer)
  renderTimer=0
  reconcile(s)
  const {row,total}=current(s)
  $('pair').textContent=s.mode==='import'||replay?.prior?.mode==='import'?'가져온 기록':(labels[s.mode==='demo'||replay?s.rows[0]?.lang:s.hint]||'자동 감지')+' → 한국어'
  $('focus').disabled=!s.focus&&(!row||row.speaker==='?')
  $('focus').textContent=s.focus?'전체로 돌아가기':row&&row.speaker!=='?'?speakerName(row.speaker)+'만 보기':'화자 미확인'
  $('language').disabled=!!session||!!replay||basic||s.mode==='import'
  $('basic').hidden=$('demo').hidden=!!session||!!replay
  $('start').hidden=basic||!!session||!!replay
  $('play').hidden=!!session
  $('play').querySelector('span').textContent=replay?'재생 종료':s.mode==='import'?'기록 재생':'속도 시험'
  $('start').disabled=locked
  $('stop').hidden=!session
  $('clear').disabled=!s.rows.length||!!session||!!replay
  $('summary').disabled=!total
  $('info').textContent=replay?'재생 중 · +숫자는 두 자막 사이의 문장 수입니다. 지난 자막은 목록에서 볼 수 있습니다.':
    s.mode==='import'?'가져온 기록 · 화자 표시가 없으면 ?로 보입니다. 자동으로 화자를 추정하지 않습니다.':
    s.mode==='demo'?'가상 대화입니다. 안경을 한 번 탭하면 현재 화자만 볼 수 있어요.':
    session?'한국어 자막 제외 · 화자 선택 중에도 주변 음성이 Soniox에 전송됩니다.':
    '기록은 메모리에만 남습니다. 새 번역을 시작하면 지워집니다.'
  $('demo').lastChild.textContent=s.mode==='demo'?'다른 예시':'예시 보기'
  const names=new Set(s.rows.map(r=>r.speaker))
  if(s.focus)names.add(s.focus)
  const speakers=[null,...names]
  const key=JSON.stringify([speakers,s.focus])
  if($('speakers').dataset.key!==key){
    $('speakers').dataset.key=key
    $('speakers').replaceChildren(...speakers.map(name=>{
      const b=document.createElement('button')
      b.textContent=name?'화자 '+speakerName(name):'전체'
      b.setAttribute('aria-pressed',String(name===s.focus))
      b.onclick=()=>{
        s.focus=name
        s.anchor=null
        pacer.reset()
        render()
        $('speakers').querySelector('[aria-pressed=true]')?.focus({preventScroll:true})
      }
      return b
    }))
  }
  $('speakers').hidden=!s.focus&&names.size<2
  // Keep existing DOM nodes stable while the user is reading older lines.
  const history=$('rows')
  const previous=new Map(Array.from(history.children).map(el=>[el.dataset.id,el]))
  let pos=0
  for(const r of [...visible(s)].reverse()){
    const id=String(r.id)
    let el=previous.get(id)
    const key=JSON.stringify([r.text,r.partial,r.lang,r.speaker])
    if(!el||el.dataset.content!==key){
      el?.remove()
      el=item(r,'button')
      el.dataset.content=key
      el.dataset.id=id
    }
    el.setAttribute('aria-current',String(row?.id===r.id))
    if(history.children[pos]!==el)history.insertBefore(el,history.children[pos]??null)
    previous.delete(id)
    pos++
  }
  previous.forEach(el=>el.remove())
  paint()
}
function action(kind){
  if(!s.anchor&&s.screen?.idle&&kind==='next'){pacer.reset();render();return}
  act(s,kind)
  if(s.anchor==null)pacer.reset()
  render()
}
function loadDemo(){
  if(session)return
  Object.assign(s,{mode:'demo',anchor:null,focus:null,rows:scenes[scene].map(([lang,speaker,text],i)=>({id:i+1,lang,speaker,text,partial:false}))})
  if(!locked)notice()
  render()
}
for(const id of ['prev','next'])$(id).onclick=()=>action(id)
$('focus').onclick=()=>action('tap')
$('latest').onclick=()=>{s.anchor=null;pacer.reset();render()}
$('demo').onclick=()=>{
  if(s.mode!=='demo'&&s.rows.length&&!confirm('지금 자막을 모두 지우고 예시를 볼까요?'))return
  scene=(scene+1)%scenes.length
  loadDemo()
  window.scrollTo(0,0)
}
const hud=document.querySelector('.hud')
let y=null
hud.addEventListener('touchstart',e=>{y=e.touches[0].clientY},{passive:true})
hud.addEventListener('touchend',e=>{
  if(y==null)return
  const dy=e.changedTouches[0].clientY-y
  if(Math.abs(dy)>32)action(dy>0?'next':'prev')
  else if(Math.abs(dy)<8)action('tap')
  y=null
},{passive:true})
for(const btn of document.querySelectorAll('.close'))btn.onclick=()=>btn.closest('dialog').close()
$('help').onclick=()=>$('guide').showModal()
for(const [key,value] of Object.entries(labels))$('hint').add(new Option(value,key))
$('hint').value=s.hint
$('hint').onchange=()=>{s.hint=$('hint').value;render()}
$('language').onclick=()=>$('options').showModal()
$('clear').onclick=()=>$('erase').showModal()
$('eraseNow').onclick=()=>{
  $('erase').close()
  if(session)return
  Object.assign(s,{mode:'ended',focus:null,anchor:null,rows:[]})
  $('points').replaceChildren()
  if(!locked)notice()
  render()
}
$('summary').onclick=()=>{
  const list=recap(visible(s))
  $('points').replaceChildren(...list.map(r=>item(r,'div')))
  if(!list.length)$('points').textContent='아직 확정된 자막이 없습니다.'
  $('recap').showModal()
}
$('recap').onclose=()=>$('points').replaceChildren()
$('start').onclick=()=>{
  const available=!!bridge&&!isStatic
  $('live').hidden=!available
  $('offline').hidden=available
  $('chosen').textContent=labels[s.hint]+' → 한국어 · 화자 자동 구분'
  $('setup').showModal()
}
$('setup').onclose=()=>$('live').reset()
if(!__BASIC__)$('live').onsubmit=e=>{
  e.preventDefault()
  if(!bridge||isStatic||session||locked||!$('ok').checked||!$('key').value.trim())return
  const caps=createCaptions()
  let prior={...s}
  const active=createStream({
    bridge,key:$('key').value.trim(),hint:s.hint,
    onStatus:code=>{
      if(session!==active)return
      s.status=status[code]
      notice(code==='stalled'?'마이크 수신이 늦어지고 있어요. 안경 연결을 확인하세요.':s.status+' · Soniox로 음성 전송')
      render()
    },
    onMessage:msg=>{
      if(session!==active)return
      if(msg.tokens?.some(token=>token.is_final&&token.text?.trim()))prior=null
      s.rows=caps.push(msg)
      if(!renderTimer)renderTimer=setTimeout(render,160)
    },
    onEnd:message=>{
      if(session!==active)return
      s.rows=caps.push({finished:true})
      caps.clear()
      session=null
      s.mode='ended'
      if(prior&&!s.rows.length)Object.assign(s,prior)
      prior=null
      locked=!!message?.includes('마이크 종료 미확인')
      notice(message||'번역을 종료했습니다.')
      render()
    }
  })
  $('live').reset()
  $('setup').close()
  session=active
  pacer.reset()
  Object.assign(s,{mode:'live',status:'연결 중',rows:[],focus:null,anchor:null})
  $('stop').disabled=false
  render()
  window.scrollTo(0,0)
  active.start()
}
$('stop').onclick=()=>{
  if(!session)return
  $('stop').disabled=true
  s.status='종료 중'
  notice('마이크를 닫고 마지막 자막을 확인하고 있어요.')
  render()
  session.stop()
}
loadDemo()
if(!isStatic)connect(()=>frame(s),action,text=>{$('device').textContent=text},layout,b=>{bridge=b})
  .then(update=>{refresh=update;refresh()})
  .catch(()=>{$('device').textContent='G2 연결 확인 필요'})

$('speed').onchange=()=>{
  pacer.reset()
  paint()
  replay?.reschedule?.()
}
function finishReplay(){
  if(!replay)return
  clearTimeout(replay.timer)
  Object.assign(s,replay.prior)
  replay=null
  notice(replayNotice())
  pacer.reset()
  render()
}
function replayNotice(){
  return s.mode==='import'?'기록 재생을 마쳤습니다. 표시 시간을 바꿔 다시 볼 수 있어요.':'속도 시험을 마쳤습니다.'
}
$('play').onclick=()=>{
  if(session)return
  if(replay)return finishReplay()
  const imported=s.mode==='import'
  const events=imported?visible(s).map(r=>[0,r.speaker,r.text,r.lang]):exercise
  if(!events.length)return
  replay={prior:{...s}}
  Object.assign(s,{mode:'replay',focus:null,anchor:null,rows:[]})
  pacer.reset()
  notice(imported?'선택한 기록을 읽기 속도에 맞춰 재생합니다.':'가상 식당 대화 · 자막을 읽기 편한 속도로 조절하세요.')
  function complete(){
    if(!replay)return
    if(s.anchor!=null){
      notice('마지막 문장입니다. 재생 종료를 누르면 원래 화면으로 돌아갑니다.')
      return
    }
    finishReplay()
  }
  function show(i){
    if(!replay)return
    const [at,speaker,text,lang]=events[i]
    s.rows.push({id:i+1,speaker,text,lang:lang??'zh',partial:false})
    render()
    const next=events[i+1]
    replay.reschedule=null
    if(!next){replay.timer=setTimeout(complete,8500);return}
    if(!imported){replay.timer=setTimeout(()=>show(i+1),next[0]-at);return}
    const start=performance.now()
    replay.reschedule=()=>{
      clearTimeout(replay.timer)
      const remaining=readingTime(text,$('speed').value)+250-(performance.now()-start)
      replay.timer=setTimeout(()=>show(i+1),Math.max(0,remaining))
    }
    replay.reschedule()
  }
  window.scrollTo(0,0)
  show(0)
}
$('basic').onclick=()=>{
  if(!session&&!replay)$('importer').showModal()
}
$('importer').onclose=()=>{
  readId++
  $('source').value=$('file').value=$('problem').textContent=''
  $('allLines').checked=$('tags').checked=false
  $('read').disabled=false
}
$('source').oninput=()=>{readId++;$('read').disabled=false}
$('file').onchange=async()=>{
  const file=$('file').files[0]
  if(!file)return
  const id=++readId
  $('read').disabled=true
  $('problem').textContent=''
  try{
    if(!/\.txt$/i.test(file.name)||file.size>400000)throw Error()
    const text=await file.text()
    if(id!==readId)return
    if(text.length>100000||/[\u0000\uFFFD]/u.test(text))throw Error()
    $('source').value=text
  }catch{
    if(id===readId){$('source').value='';$('problem').textContent='UTF-8 TXT 파일을 400KB, 10만 자 이하로 선택하세요.'}
  }finally{if(id===readId){$('read').disabled=false;$('file').value=''}}
}
$('read').onclick=()=>{
  if(session||replay)return
  try{
    const result=readTranslation($('source').value,{all:$('allLines').checked,labels:$('tags').checked})
    if(s.mode!=='demo'&&s.rows.length&&!confirm('현재 자막을 지우고 번역 기록을 열까요?'))return
    const names=Object.entries(result.names).map(([id,label])=>speakerName(id)+' = '+label)
    Object.assign(s,{mode:'import',focus:null,anchor:null,rows:result.rows})
    $('importer').close()
    notice([result.truncated?'총 '+result.total+'개 중 최근 50개 표시':'기록 '+result.total+'개',...names].join(' · '))
    render()
    window.scrollTo(0,0)
  }catch(e){$('problem').textContent=e.message}
}

