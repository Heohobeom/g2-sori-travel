import {createIcons, AudioLines, CircleHelp, ChevronUp, ChevronDown, ListFilter, Trash2, RefreshCw, Mic, Square} from 'lucide'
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
createIcons({icons:{AudioLines,CircleHelp,ChevronUp,ChevronDown,ListFilter,Trash2,RefreshCw,Mic,Square}})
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
  const {row,older,total}=current(s)
  frame(s).forEach((text,i)=>$('h'+i).textContent=text)
  $('pair').textContent=(labels[s.mode==='demo'?s.rows[0]?.lang:s.hint]||'자동 감지')+' → 한국어'
  $('prev').disabled=!older
  $('next').disabled=$('latest').disabled=s.anchor==null
  $('focus').disabled=!s.focus&&(!row||row.speaker==='?')
  $('focus').textContent=s.focus?'전체로 돌아가기':row&&row.speaker!=='?'?speakerName(row.speaker)+'만 보기':'화자 미확인'
  $('language').disabled=!!session
  $('start').hidden=$('demo').hidden=!!session
  $('start').disabled=locked
  $('stop').hidden=!session
  $('clear').disabled=!s.rows.length||!!session
  $('summary').disabled=!total
  $('info').textContent=s.mode==='demo'?'가상 대화입니다. 안경을 한 번 탭하면 현재 화자만 볼 수 있어요.':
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
        render()
        $('speakers').querySelector('[aria-pressed=true]')?.focus({preventScroll:true})
      }
      return b
    }))
  }
  $('speakers').hidden=!s.rows.length&&!s.focus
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
  refresh()
}
function action(kind){
  act(s,kind)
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
$('latest').onclick=()=>{s.anchor=null;render()}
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
$('live').onsubmit=e=>{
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

