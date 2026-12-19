import {test} from 'node:test'
import assert from 'node:assert/strict'
import {frame,initial} from './view.js'

function caption(text,limit=19){
  const row={text,lang:'zh',speaker:'1',partial:false}
  const fields=frame({...initial(),rows:[{...row,id:1},{...row,id:2}]})
  assert.equal(fields[3],fields[5])
  const lines=fields[5].split('\n')
  assert.ok(lines.length<=2)
  assert.ok(lines.every(s=>s.trim()===s&&s.length>0&&Array.from(s).length<=limit))
  assert.equal(lines.join('').replaceAll(' ',''),text.replace(/\s/gu,''))
  return fields[5]
}

test('both G2 rows keep a price, number and unit together when they fit',()=>{
  for(const [text,measure] of [
    ['오늘 두 분 입장료는 모두 1,250 원입니다.','1,250 원'],
    ['출발하는 시간은 오늘 오후 2시 30분입니다.','오후 2시 30분'],
    ['이 열차의 출발 시각은 14:35입니다.','14:35'],
    ['여기 계산하실 금액은 ₩ 25,000원입니다.','₩ 25,000원'],
    ['안내드린 다음 열차는 12월 31일 출발합니다.','12월 31일'],
    ['이 길로 계속 걸어가시면 3.5 km 남았습니다.','3.5 km'],
    ['화장실은 개찰구 옆에서 12번 출구 쪽입니다.','12번'],
    ['가'.repeat(17)+'1,000원','1,000원'],
    ['🚆'.repeat(16)+'15:30 출발입니다.','15:30']
  ]){
    const shown=caption(text)
    assert.ok(shown.includes(measure),shown)
  }
})

test('normalizes input breaks and avoids leading punctuation',()=>{
  assert.equal(caption('  역 앞\r\n버스 정류장입니다.  '),'역 앞 버스 정류장입니다.')
  const text='가'.repeat(19)+'! 바로 탑승하세요.'
  assert.doesNotMatch(caption(text),/\n!/)
})

test('extends only for numeric expressions when no 19-character cut works',()=>{
  const fare='현금으로 결제하시면 통행료는 128,500원입니다. 환불은 안돼요'
  assert.equal(caption(fare,20),'현금으로 결제하시면 통행료는\n128,500원입니다. 환불은 안돼요')
  const date='가'.repeat(15)+'12월 31일'+'나'.repeat(14)
  assert.ok(caption(date,21).includes('12월 31일'))
  assert.equal(caption('가'.repeat(16)+'나'.repeat(20)).split('\n').length,2)
})

test('keeps every digit and final qualifier even if no two-line cut can fit a whole number',()=>{
  for(const text of ['가'.repeat(14)+'12,345,678원'+'나'.repeat(11),'1'.repeat(36),
    '도'.repeat(17)+'🚄'.repeat(12)+'불가능합니다.']){
    assert.equal(Array.from(text).length,36)
    assert.equal(caption(text).replace('\n',''),text)
  }
})

test('does not drop the last character when a space sits just outside the preferred cut',()=>{
  for(let size=20;size<=36;size++){
    for(let cut=1;cut<size-1;cut++){
      const text='가'.repeat(cut)+' '+'나'.repeat(size-cut-2)+'끝'
      assert.ok(caption(text).endsWith('끝'))
    }
  }
})
