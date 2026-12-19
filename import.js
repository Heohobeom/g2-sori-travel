import {createCaptions} from './captions.js'

// Even documents TXT export but does not prescribe its layout. These are
// optional reading aids, not assumptions about a fixed file format.
const hangul=/\p{Script=Hangul}/u
const label=/^(?:\[(?:한국어|번역|번역문|원문|한글|ko|Korean)\]|(?:한국어|번역문?|원문|한글|ko|Korean)\s*[:：])\s*/iu
// Only an explicit tag at the start of this physical line is evidence.
// Never propagate it to a following line, even if that looks like a translation.
const speakerTag=/^(?:\[\s*((?:화자|speaker)\s*(?:\d{1,4}|[a-z]))\s*\](?:\s*[:：])?|((?:화자|speaker)\s*(?:\d{1,4}|[a-z]))\s*[:：])\s*/iu

function koreanLine(line){
  const parts=line.split(/\t+|[|→⇒↔]|(?<=\s)(?:\/|->|=>)(?=\s)/u)
    .map(part=>part.trim().replace(label,'')).filter(Boolean)
  if(!parts.some(part=>hangul.test(part)))return ''
  // Retain a separate price, gate code or time next to Korean text.
  return parts.filter(part=>hangul.test(part)||/^[\d\s.,:/+-]+$/u.test(part)||
    /^(?:[₩¥￥$€£]|[a-z]{1,3})\s*\d[\d.,:/-]*$/iu.test(part)).join(' ')
}

export function readTranslation(text,{all=false,labels=false}={}){
  if(typeof text!=='string'||!text.trim())throw Error('번역한 내용을 붙여 넣거나 TXT 파일을 선택하세요.')
  if(/[\u0000\uFFFD]/u.test(text))throw Error('UTF-8로 저장한 TXT 파일을 선택하세요.')
  const ids=new Map(), names={}, tokens=[]
  for(const raw of text.normalize('NFC').split(/[\r\n\u2028\u2029]+/u)){
    const line=raw.trim()
    const match=labels===true&&line.match(speakerTag)
    const body=match?line.slice(match[0].length):line
    const value=all?body:koreanLine(body)
    if(!value)continue
    let speaker='?'
    if(match){
      const name=(match[1]||match[2]).replace(/\s+/gu,' ')
      const key=name.toLowerCase().replaceAll(' ','')
      if(!ids.has(key)){
        const id=String(ids.size+1)
        ids.set(key,id)
        names[id]=name
      }
      speaker=ids.get(key)
    }
    tokens.push({text:value+'\n',speaker,translation_status:'translation',is_final:true})
  }
  if(!tokens.length&&!all)throw Error('한글을 찾지 못했습니다. 모든 줄을 포함해 다시 시도하세요.')

  // Reuse the local line breaker. A fresh instance starts numbering at one,
  // so its last ID counts all display rows before the 50-row history limit.
  const captions=createCaptions()
  const visible=captions.push({tokens})
  if(!visible.length)throw Error('표시할 수 있는 글자가 없습니다.')
  const total=visible.at(-1).id
  const rows=visible.map((row,i)=>({...row,id:i+1}))
  return {rows,total,truncated:total>rows.length,names}
}
