// Product tuning values. Timings begin when translated text arrives, not at speech onset.
export const modes={
 fast:{name:'빠르게',cps:14,min:1100,idle:3100},
 normal:{name:'보통',cps:12,min:1500,idle:4600},
 slow:{name:'여유 있게',cps:9,min:2000,idle:6600}
}
export function readingTime(text,mode='normal'){
 const p=modes[mode]
 const units=Array.from(text).reduce((n,ch)=>n+(/[\u0020-\u007e\p{P}]/u.test(ch)?.5:1),0)
 return Math.max(p.min,Math.ceil(units/p.cps*1000)+350)
}

// The lower slot follows the last translation without a presentation queue.
// The upper slot protects one unfinished read during bursts. Timers do not
// restart on blank provider frames, a hidden language, or repeated partials.
export function createPace(){
 let start=new Map(), last, older, updated, lastMode
 let known=new Map(), retired=new Map(), deadline
 const signature=r=>JSON.stringify([r.speaker,r.lang,r.text])
 function reset(){
  start.clear()
  known.clear()
  retired.clear()
  last=older=updated=lastMode=deadline=undefined
 }
 function update(history,now,mode='normal'){
  if(!history.length){reset();return {}}
  // Retire the previous snapshot before consuming new input. A delayed timer
  // may never have fired during the silence. Keep history available for rewind.
  if(deadline!==undefined&&now>=deadline){
   retired=known
   start.clear()
   last=older=deadline=undefined
  }
  known=new Map(history.map(r=>[r.id,signature(r)]))
  for(const [id,value] of retired)if(known.get(id)!==value)retired.delete(id)
  const rows=history.filter(r=>!retired.has(r.id))
  const row=rows.at(-1)
  if(!row)return {idle:true}
  const changed=!last||last.id!==row.id||last.text!==row.text||last.speaker!==row.speaker||last.lang!==row.lang
  if(changed||lastMode!==mode)updated=now
  lastMode=mode
  const p=modes[mode]
  deadline=updated+Math.max(p.idle,readingTime(row.text,mode))
  const before=rows.at(-2)
  if(!last||last.id!==row.id||last.speaker!==row.speaker)start.set(row.id,now)
  else if(last.text!==row.text && !row.partial)start.set(row.id,now)
  const kept=older&&rows.find(r=>r.id===older.id&&r.speaker===older.speaker)
  const until=kept?start.get(kept.id)+readingTime(kept.text,mode):0
  // Never pin an unconfirmed phrase against a corrected or removed token.
  const preserve=kept && !kept.partial && kept.id!==row.id && now<until
  older=preserve?kept:before
  if(older&&!start.has(older.id))start.set(older.id,now)
  if(last&&last.id!==row.id&&now-updated===0&&older?.id===last.id&&last.text!==older.text)start.set(older.id,now)
  const expiry=older?start.get(older.id)+Math.max(p.idle,readingTime(older.text,mode)):0
  const shown=older&&now<expiry?older:null
  const gap=shown?Math.max(0,rows.length-2-rows.indexOf(shown)):0
  const wake=Math.min(deadline,shown?expiry:Infinity,gap?until:Infinity)
  // A nearly read line can be displaced briefly by the protected slot. If
  // it already had the mode's minimum, don't grant it a second full hold.
  // A genuinely brief glimpse still earns a fresh hold on its first return.
  for(const [id,since] of start){
   if(id===row.id||id===older?.id)continue
   if(id===before?.id&&now-since>=p.min)continue
   start.delete(id)
  }
  last=row
  return {row,older:shown,gap,wake}
 }
 return {reset,update}
}

export const exercise=[
 [0,'1','두 분이세요?'],
 [1150,'2','네.'],
 [1560,'1','창가 자리는 15분 정도 기다리셔야 해요.'],
 [3950,'2','테라스는요?'],
 [4410,'1','네, 테라스는 바로 앉을 수 있어요.'],
 [4930,'2','그럼 테라스로 부탁드릴게요.'],
 [8000,'1','주문은 오후 8시 30분까지 가능합니다.'],
 [10700,'2','계산은 어디서 하죠?'],
 [12100,'1','출구 옆 계산대에서 해 주세요.']
]

