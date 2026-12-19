import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readTranslation} from './import.js'

test('selects Hangul text without assigning a language or guessing a speaker',()=>{
  const sample='\uFEFFWhere is the station?\r\n역은 어디인가요?\n\n出口在哪？\r출구는 2층입니다.'
  assert.deepEqual(readTranslation(sample),{total:2,truncated:false,names:{},rows:[
    {id:1,speaker:'?',lang:'',text:'역은 어디인가요?',partial:false},
    {id:2,speaker:'?',lang:'',text:'출구는 2층입니다.',partial:false}
  ]})
})

test('speaker tags are opt-in and numeric and alphabetic identifiers never collide',()=>{
  const sample='[화자 1] 첫 번째\n화자 A: 두 번째\nSpeaker 2: 세 번째\n[Speaker B] 네 번째\n화자 1：다시 처음'
  const unmarked=readTranslation(sample)
  assert.ok(unmarked.rows.every(r=>r.speaker==='?'))
  assert.equal(unmarked.rows[0].text,'[화자 1] 첫 번째')
  assert.deepEqual(unmarked.names,{})
  const {rows,names}=readTranslation(sample,{labels:true})
  assert.deepEqual(names,{1:'화자 1',2:'화자 A',3:'Speaker 2',4:'Speaker B'})
  assert.deepEqual(rows.map(r=>r.speaker),['1','2','3','4','1'])
  assert.deepEqual(rows.map(r=>r.text),['첫 번째','두 번째','세 번째','네 번째','다시 처음'])
})

test('never infers a person from sequence, language, time, bare initials or inline tags',()=>{
  const lines=['[화자 A] 안내입니다.','이어지는 번역입니다.','12:30 화자 A: 설명','[한국어] 한국어 안내',
    'B: 예약','1. 금액','문장 중간에 [Speaker B]가 나옵니다.','[Speaker C]','새 줄']
  const {rows,names}=readTranslation(lines.join('\n'),{labels:true})
  assert.equal(rows[0].speaker,'1')
  assert.ok(rows.slice(1).every(r=>r.speaker==='?'))
  assert.equal(rows.at(-1).text,'새 줄')
  assert.deepEqual(names,{1:'화자 A'})
})

test('wrapped lines keep their own explicit label and every new import resets the mapping',()=>{
  const sample='[Speaker B] '+ '가'.repeat(72)+'\n[화자 1] 17:30\n[화자 A] Hello\n[speaker b]: 다시\n번역문: 귀가'
  const {rows,names}=readTranslation(sample,{labels:true,all:true})
  assert.deepEqual(names,{1:'Speaker B',2:'화자 1',3:'화자 A'})
  assert.deepEqual(rows.map(r=>r.speaker),['1','1','2','3','1','?'])
  const filtered=readTranslation(sample,{labels:true})
  assert.deepEqual(filtered.names,{1:'Speaker B'})
  assert.deepEqual(filtered.rows.map(r=>r.speaker),['1','1','1','?'])
  assert.deepEqual(readTranslation('화자 1: 다시 시작',{labels:true}).names,{1:'화자 1'})
})

test('separates common side-by-side columns and retains nearby numbers',()=>{
  const sample=[
    '원문: How much?', '번역: 얼마예요?', '你好\t안녕하세요.',
    '乗り換え → 환승', '출구 | Exit', '도착 시간 / 14:35',
    '[한국어] 입장료 | ¥1,230', '탑승구 | A23'
  ].join('\n')
  assert.deepEqual(readTranslation(sample).rows.map(r=>r.text),[
    '얼마예요?', '안녕하세요.', '환승', '출구', '도착 시간 14:35', '입장료 ¥1,230', '탑승구 A23'
  ])
})

test('all mode preserves foreign text, numeric-only records, labels and literal markers',()=>{
  const sample='こんにちは。\r\nExit A4\n14:35\n120,000\n<end>'
  assert.throws(()=>readTranslation(sample),/한글.*모든 줄/)
  assert.deepEqual(readTranslation(sample,{all:true}).rows.map(r=>r.text),sample.split(/\r?\n/))
  assert.equal(readTranslation('원문: Hi → 번역: 안녕',{all:true}).rows[0].text,'원문: Hi → 번역: 안녕')
})

test('counts wrapped display rows before truncation and keeps only the latest 50',()=>{
  const result=readTranslation('한'.repeat(36*52)+'\n마지막 안내')
  assert.equal(result.total,53)
  assert.equal(result.truncated,true)
  assert.equal(result.rows.length,50)
  assert.equal(result.rows[0].id,1)
  assert.equal(result.rows.at(-1).id,50)
  assert.equal(result.rows.at(-1).text,'마지막 안내')
  assert.ok(result.rows.every(r=>[...r.text].length<=36))
  const exact=readTranslation('안내\n'.repeat(50))
  assert.equal(exact.total,50)
  assert.equal(exact.truncated,false)
})

test('rejects empty and incorrectly decoded input instead of replacing captions',()=>{
  for(const value of [null,undefined,'\uFEFF \n'])assert.throws(()=>readTranslation(value),/TXT/)
  for(const text of ['\u0000글자','읽기\uFFFD'])assert.throws(()=>readTranslation(text),/UTF-8/)
  assert.throws(()=>readTranslation('\u200b',{all:true}),/글자/)
})
