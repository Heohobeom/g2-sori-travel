export const samples = [
  ['zh','1','두 분이세요?'],
  ['zh','2','네, 창가 자리가 있을까요?'],
  ['zh','1','창가 자리는 15분 정도 기다리셔야 해요.'],
  ['zh','2','테라스는 바로 앉을 수 있나요?'],
  ['zh','1','네, 바깥쪽에 두 자리 있어요.'],
  ['zh','2','그럼 테라스로 부탁드릴게요.']
]
export const labels={zh:'중국어',ja:'일본어',en:'영어',es:'스페인어',fr:'프랑스어',th:'태국어',vi:'베트남어',auto:'자동 감지'}
export function languages(rows){
  return [...new Set(rows.map(r=>labels[r.lang]||r.lang).filter(Boolean))]
}
export function speakerName(s){
  if(!s||s==='?')return '?'
  const n=Number(s)
  return Number.isInteger(n)&&n>=1&&n<=26 ? String.fromCharCode(64+n):String(s).slice(0,4)
}
export function initial(){
  return {rows:[],focus:null,anchor:null,mode:'demo',status:'',hint:'auto'}
}
export function visible(s){
  return s.focus?s.rows.filter(r=>r.speaker===s.focus):s.rows
}
export function reconcile(s){
  if(s.anchor!=null&&!visible(s).some(r=>r.id===s.anchor))s.anchor=null
}
export function act(s,kind){
  const rows=visible(s)
  if(!rows.length){
    if(kind==='tap')s.focus=null
    return
  }
  const last=rows.length-1
  if(kind==='prev'&&s.screen?.idle&&s.anchor==null){s.anchor=rows[last].id;return}
  const i=s.anchor==null?last:rows.findIndex(r=>r.id===s.anchor)
  if(kind==='tap'){
    if(s.focus)s.focus=null
    else if(rows[i]?.speaker&&rows[i].speaker!=='?')s.focus=rows[i].speaker
    s.anchor=null
  }else if(kind==='prev'&&i>0)s.anchor=rows[i-1].id
  else if(kind==='next')s.anchor=i<last-1?rows[i+1].id:null
}
export function current(s){
  const rows=visible(s)
  const i=s.anchor==null?rows.length-1:rows.findIndex(r=>r.id===s.anchor)
  return {row:rows[i],older:rows[i-1],i,total:rows.length}
}
function split(text){
  const line=text.replace(/\s+/gu,' ').trim()
  const chars=Array.from(line)
  if(chars.length<=19)return line
  // Captions are at most 36 code points. Compare all feasible breaks so a
  // price, departure time or gate stays together whenever the display allows.
  const measures=[...line.matchAll(/(?:(?:오전|오후|[₩¥￥$€£±+-])\s*)?\d+(?:[.,:/~-]\d+)*(?:\s*(?:년|월|시)\s*\d+)*(?:\s*[천만억])?(?:\s*(?:달러|위안|유로|파운드|원|엔|일|시간|시|분|초|번|호|층|명|개|%|㎞|km|m|kg))?/giu)]
  let best,penalty=Infinity
  for(let i=Math.min(21,chars.length-1);i>0;i--){
    const a=chars.slice(0,i).join('').trimEnd()
    const b=chars.slice(i).join('').trimStart()
    const width=Math.max(Array.from(a).length,Array.from(b).length)
    if(width>21)break
    if(!b)continue
    const inNumber=measures.some(m=>m.index<a.length&&a.length<m.index+m[0].length)
    const punctuation=/^[.,:!?。！？、，%”’」)]/u.test(b)||/[(“‘「]$/u.test(a)
    const wordBreak=chars[i]===' '||chars[i-1]===' '
    // Only relax 19 to 20–21 when every standard cut breaks a number.
    const score=(inNumber?1000:0)+(width>19?500:0)+(punctuation?100:0)+(wordBreak?0:30)+
      Math.max(0,12-i)*4+Math.max(0,6-Array.from(b).length)*4
    if(score<penalty){
      best=a+'\n'+b
      penalty=score
    }
  }
  return best??'휴대폰에서 자막을 확인하세요.'
}
export function frame(s){
  const {i,total}=current(s)
  const screen=s.anchor==null?s.screen:null
  const {row,older}=screen||current(s)
  const head=s.mode==='demo'?'예시':s.mode==='import'?'기록':s.mode==='replay'?'재생':s.mode==='ended'?'종료':s.status||'번역 중'
  const info=s.focus?speakerName(s.focus)+'만 보기':'전체'
  const lang=s.mode==='import'||(s.mode==='replay'&&s.rows[0]?.lang==='')?'번역문':labels[row?.lang]||row?.lang||labels[s.hint]
  const pos=s.anchor!=null?(i+1)+' / '+total:row?.partial?'인식 중':screen?.gap?'+'+screen.gap:' '
  return [
    [head,lang,info].filter(Boolean).join(' · '),pos,
    older?speakerName(older.speaker):' ',older?split(older.text):' ',
    row?speakerName(row.speaker):' ',
    row?split(row.text):screen?.idle?' ':s.focus?'선택한 화자 대기 중':s.mode==='ended'?'표시할 자막이 없습니다.':'외국어를 기다리고 있어요.'
  ]
}
// Keep two fixed rows with space for two 19-character lines per speaker.
export const layout=[
  [20,12,410,32,3],[438,12,116,32,2],
  [20,61,44,40,2],[68,61,488,85,2],
  [20,161,44,40,4],[68,161,488,85,4]
].map(([xPosition,yPosition,width,height,textColor],i)=>({xPosition,yPosition,width,height,textColor,isEventCapture:i===5?1:0}))

export function recap(rows){
  const final=rows.filter(r=>!r.partial)
  // Extract useful lines verbatim. Do not turn a suggestion into a commitment.
  const keys=final.filter(r=>/\d|시각|분 후|왼쪽|오른쪽|출구|방향|입구|카드|현금|예약|매진|마감|취소|불가|불가능|변경/.test(r.text))
  const unique=new Map()
  for(const r of [...keys.slice(-4),...final.slice(-2)])unique.set(r.text,r)
  return [...unique.values()]
}
