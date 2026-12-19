import {writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {createPace,exercise,modes,readingTime} from '../pace.js'

// Virtual arrival times in ms. Advance on both translated rows and the
// pacer's requested wake-ups, including updates with no incoming text.
function measure(events,mode){
  const end=events.at(-1)[0]+8500
  const data=events.map(([at,speaker,text],index)=>({at,id:index+1,speaker,text,lang:'zh',partial:false}))
  const intervals=data.map(()=>[])
  const pacer=createPace()
  const rows=[]
  let now=0, idle, peakGap=0
  while(now<end){
    while(data[rows.length]?.at===now)rows.push(data[rows.length])
    const screen=mode?pacer.update(rows,now,mode):{row:rows.at(-1),older:rows.at(-2)}
    if(screen.idle)idle=now
    peakGap=Math.max(peakGap,screen.gap??0)
    const next=Math.min(end,data[rows.length]?.at??Infinity,screen.wake??Infinity)
    assert.ok(next>now)
    for(const row of [screen.row,screen.older]){
      if(!row)continue
      const spans=intervals[row.id-1]
      if(spans.at(-1)?.end===now)spans.at(-1).end=next
      else spans.push({start:now,end:next})
    }
    now=next
  }
  const stats=intervals.map((spans,i)=>{
    const lengths=spans.map(s=>s.end-s.start)
    const goal=readingTime(data[i].text,mode??'normal')
    return {spans,longest:Math.max(0,...lengths),total:lengths.reduce((n,t)=>n+t,0),goal}
  })
  return {stats,idle,peakGap}
}

const runs=[null,...Object.keys(modes)].map(mode=>({
  mode,name:modes[mode]?.name??'0.1 재현',...measure(exercise,mode)
}))
const cells=items=>'| '+items.join(' | ')+' |'
const table=rows=>rows.map(cells).join('\n')
const header=['문장','도착 시각',...runs.map(r=>r.name)]
const report=[
  '# Sori 자막 표시 시간 검증',
  '',
  '측정 단위는 밀리초다. [가상 식당 대화 9문장과 실제 표시 코드](../pace.js)를 가상 시계로 실행했다. 번역 도착과 예약 갱신 시점에 안경의 두 자막 칸에 어떤 문장이 남는지 기록했다. 0.1은 가장 최근 두 문장을 계속 표시하는 동작을 같은 입력으로 재현했다. 마지막 문장이 들어온 뒤 8,500ms까지 관찰했다.',
  '',
  '아래 값은 **가장 긴 연속 노출 시간 / 해당 모드의 목표 시간**이다. 윗칸으로 옮겨도 화면에서 사라지지 않으면 같은 구간으로 센다. 중간에 끊겼다가 다시 나타난 시간은 합산하지 않는다. 0.1은 보통 모드의 목표로 비교했다.',
  '',
  table([header,header.map(()=>'---'),...exercise.map(([at,,text],i)=>[
    (i+1)+'. '+text,at,...runs.map(({stats})=>stats[i].longest+' / '+stats[i].goal)
  ])]),
  '',
  '## 연속 발화와 침묵',
  '',
  '4번째 문장 ‘테라스는요?’의 연속 노출 시간은 0.1에서 '+runs[0].stats[3].longest+'ms, 보통에서 '+runs[2].stats[3].longest+'ms, 여유 있게 모드에서 '+runs[3].stats[3].longest+'ms였다. 이미 최소 시간을 채운 직전 문장이 윗칸에 다시 나타날 때는 최초 표시 시각을 유지한다. 이 변경 전 여유 있게 모드에서 4번은 460ms만 보였다.',
  '',
  '여유 있게 모드에서 3번은 '+runs[3].stats[2].spans.map(x=>x.start+'–'+x.end+'ms').join(', ')+'에 표시됐다. 가장 긴 연속 노출은 목표보다 '+(runs[3].stats[2].goal-runs[3].stats[2].longest)+'ms 짧았다. 최신 번역은 도착하면 바로 표시하므로 모든 문장의 연속 노출 시간을 보장할 수는 없다.',
  '',
  table([['방식','목표 충족','미달 번호','한 번도 안 보인 번호','중단 후 재등장 번호','최대 건너뜀','마지막 번역 이후 두 칸이 비는 시점'],
    ['---','---','---','---','---','---','---'],...runs.map(({name,stats,idle,peakGap})=>{
    const ids=test=>stats.flatMap((s,i)=>test(s)?[i+1]:[]).join(', ')||'없음'
    const count=stats.filter(s=>s.longest>=s.goal).length
    return [name,count+'/9',ids(s=>s.longest<s.goal),ids(s=>!s.total),ids(s=>s.spans.length>1),peakGap,idle?(idle-exercise.at(-1)[0])+'ms':'관찰 종료까지 유지']
  })]),
  '',
  '## 더 빠른 대화에서 확인한 한계',
  '',
  '다섯 문장이 각각 100ms 간격으로 들어오는 조건을 추가했다. 아래는 보통 모드에서 화면을 차지한 실제 구간이다. 최신 문장을 즉시 표시하고 윗칸에 먼저 읽던 한 문장을 보호하므로 중간 문장은 짧게 지나갈 수 있다.',
  '',
  table([['번호','도착 시각','노출 구간','가장 긴 연속 노출','목표'],['---','---','---','---','---'],
    ...measure(exercise.slice(0,5).map(([,speaker,text],i)=>[i*100,speaker,text]),'normal').stats.map((s,i)=>[
      i+1,i*100,s.spans.map(x=>x.start+'–'+x.end).join(', '),s.longest,s.goal
    ])]),
  '',
  '같은 응답에서 5개가 동시에 완성되면 첫 화면에는 마지막 두 개만 표시된다. 이 경우 앞 세 개는 기록을 다시 열어야 한다. 목표 미달은 읽을 기회가 짧았다는 신호다. 사용자가 실제로 놓쳤는지는 별도 확인해야 한다.',
  '',
  '## 범위와 재현',
  '',
  '목표는 가중 글자 수를 초당 글자 수로 나눈 뒤 350ms를 더하고 모드별 하한을 적용한다. ASCII 인쇄 문자와 문장부호는 0.5자, 나머지는 1자로 센다. 번역 도착 전 지연, 휴대폰 타이머 오차, 화면 전송, 안경 렌더링, 사람의 이해도는 측정하지 않았다. 저장소 루트에서 `node qa/pace.mjs`로 이 문서를 다시 만들 수 있다.',
  ''
]
writeFileSync(new URL('./pace.md',import.meta.url),report.join('\n'))
