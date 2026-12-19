import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createCaptions} from './captions.js'

const ko = (text, fields={}) => ({text, speaker:'1', source_language:'en', language:'ko',
  translation_status:'translation', is_final:true, ...fields})
const interim = (text, fields) => ko(text, {...fields, is_final:false})
const original = (text, language) => ({text, language, speaker:'2', is_final:true, translation_status:'original'})
const mark = text => ({text, is_final:true})
const texts = c => c.rows().map(row=>row.text)

test('keeps Korean translations, excludes Korean speech, untranslated originals and other targets',()=>{
  const c=createCaptions()
  c.push({tokens:[
    original('Hi', 'en'),ko('안녕'),ko('하세요.'),
    original('네', 'ko'),ko('한국어 원문',{translation_status:'none'}),
    ko('한국어 원문',{source_language:'ko-KR'}),ko('Bonjour',{language:'fr'}),
    original('こんにちは','ja'),ko('반갑습니다.',{speaker:2,source_language:'ja'}),
    original('你好','zh'),ko('니하오!',{speaker:'3',source_language:'zh-Hans'})
  ]})
  assert.deepEqual(c.rows().map(({id,...rest})=>rest),[
    {speaker:'1',lang:'en',text:'안녕하세요.',partial:false},
    {speaker:'2',lang:'ja',text:'반갑습니다.',partial:false},
    {speaker:'3',lang:'zh',text:'니하오!',partial:false}
  ])
})

test('unknown speaker and missing language are not inferred from adjacent originals',()=>{
  const c=createCaptions()
  c.push({tokens:[original('Where?', 'en'),ko('어디죠?',{speaker:undefined,source_language:undefined,language:undefined})]})
  assert.deepEqual(c.rows()[0],{id:1,speaker:'?',lang:'',text:'어디죠?',partial:false})
})

test('replaces repeated hypotheses and keeps the line id when final tokens arrive',()=>{
  const c=createCaptions()
  const first=c.push({tokens:[interim('빈 방')]})
  c.push({tokens:[interim('빈 방')]})
  assert.deepEqual(c.rows(),first)
  c.push({tokens:[ko('빈'),interim('방이'),interim(' 없나요?')]})
  assert.deepEqual(texts(c),['빈방이 없나요?'])
  assert.equal(c.rows()[0].partial,true)
  c.push({tokens:[ko('방이'),ko(' 있나요?')]})
  assert.deepEqual(texts(c),['빈방이 있나요?'])
  assert.equal(c.rows()[0].id,first[0].id)
  assert.equal(c.rows()[0].partial,false)
  assert.equal(first[0].text,'빈 방')
})

test('preserves actual repeated final words, speaker changes and consecutive sentences',()=>{
  const c=createCaptions()
  c.push({tokens:[ko('네'),ko(' '),ko('네'),ko(' 여기에'),ko('서요?! 잠깐만요. 다음은'),
    ko('어디',{speaker:'2'}),ko('죠?',{speaker:'2'}),ko('호텔', {source_language:'ja'}),ko('버스')]})
  assert.deepEqual(texts(c),['네 네 여기에서요?!','잠깐만요.','다음은','어디죠?','호텔','버스'])
  assert.equal(new Set(c.rows().map(r=>r.id)).size,6)
})

test('endpoint and finalize markers separate same-speaker rows without producing captions',()=>{
  const c=createCaptions()
  c.push({tokens:[ko('호텔'),mark('<end>'),mark('<end>'),ko('공항'),mark('<fin>'),ko('역'),interim('일까요?')]})
  assert.deepEqual(texts(c),['호텔','공항','역일까요?'])
  c.push({})
  assert.deepEqual(texts(c),['호텔','공항','역일까요?'])
  c.push({finished:true})
  assert.deepEqual(texts(c),['호텔','공항','역'])
  c.push({tokens:[ko('거리')]})
  assert.deepEqual(texts(c),['호텔','공항','역','거리'])
})

test('long Korean, CJK, emoji, numeric sequences and identifiers split without data loss',()=>{
  const c=createCaptions()
  for(const text of ['호텔까지 함께 걸어서 이동하면 됩니다 '.repeat(12), '東京駅'.repeat(45),
    '표🚄'.repeat(45),'ABCDEFG'.repeat(17),'1234567890'.repeat(16)]){
    c.clear()
    c.push({tokens:[ko(text)]})
    assert.ok(texts(c).length>1)
    assert.ok(texts(c).every(s=>Array.from(s).length<=36&&s.length>0&&s.isWellFormed()))
    assert.equal(texts(c).join('').replaceAll(' ',''),text.replaceAll(' ',''))
  }
  c.clear()
  c.push({tokens:[ko('가'.repeat(30)+' 1,200만 원입니다. 3.'),ko('5km 이동하세요。다음은？') ]})
  assert.deepEqual(texts(c),['가'.repeat(30),'1,200만 원입니다.','3.5km 이동하세요。','다음은？'])
})

test('only the latest 50 remain, interim replacement does not evict committed rows, clear drops all state',()=>{
  const c=createCaptions()
  for(let n=0;n<65;n++)c.push({tokens:[ko('행 '+n),mark('<end>')]})
  const snapshot=c.rows()
  assert.equal(snapshot.length,50)
  assert.equal(snapshot[0].text,'행 15')
  assert.equal(snapshot.at(-1).text,'행 64')
  c.push({tokens:[interim('새 자막')]})
  assert.equal(c.rows().length,50)
  assert.equal(c.rows()[0].text,'행 16')
  c.push({tokens:[]})
  assert.deepEqual(c.rows(),snapshot)
  c.clear()
  assert.deepEqual(c.rows(),[])
  c.push({tokens:[ko('새 회의입니다.')]})
  assert.ok(c.rows()[0].id>snapshot.at(-1).id)
})

test('a provisional overflow keeps the completed line final and revises the new line in place',()=>{
  const c=createCaptions()
  c.push({tokens:[ko('가'.repeat(36)),interim(' 나')]})
  const [{id:first,partial},{id:second}]=c.rows()
  assert.equal(partial,false)
  c.push({tokens:[ko(' 다')]})
  assert.deepEqual(c.rows().map(r=>r.id),[first,second])
  assert.deepEqual(texts(c),['가'.repeat(36),'다'])
  assert.equal(c.rows().at(-1).partial,false)
})
