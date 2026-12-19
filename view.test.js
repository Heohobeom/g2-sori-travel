import test from 'node:test'
import assert from 'node:assert/strict'
import {act,current,frame,initial,layout,visible,recap,reconcile,samples} from './view.js'
const demo=()=>({...initial(),rows:samples.map(([lang,speaker,text],id)=>({lang,speaker,text,id}))})
test('tap filters current speaker, next tap returns to latest of everyone',()=>{
 const s=demo()
 act(s,'prev')
 assert.equal(current(s).row.speaker,'1')
 act(s,'tap')
 assert.deepEqual(visible(s).map(r=>r.speaker),['1','1','1'])
 assert.match(frame(s)[0],/A만 보기/)
 act(s,'tap')
 assert.equal(current(s).row.id,5)
 assert.equal(s.focus,null)
})
test('past captions remain fixed during updates and resume at the live edge',()=>{
 const s=demo()
 act(s,'prev')
 s.rows.push({...s.rows[0],id:6})
 assert.equal(current(s).row.id,4)
 act(s,'next')
 assert.equal(s.anchor,5)
 act(s,'next')
 assert.equal(s.anchor,null)
 assert.equal(current(s).row.id,6)
 act(s,'prev')
 s.rows=s.rows.slice(-1)
 reconcile(s)
 assert.equal(s.anchor,null)
})
test('speaker filter holds even after the last matching line expires',()=>{
 const s=demo()
 s.focus='1'
 s.rows=s.rows.filter(r=>r.speaker!=='1')
 reconcile(s)
 assert.equal(visible(s).length,0)
 assert.match(frame(s)[5],/대기/)
 act(s,'tap')
 assert.equal(visible(s).length,3)
})
test('unknown voice is not presented as a reliable identity',()=>{
 const s=demo()
 s.rows.at(-1).speaker='?'
 act(s,'tap')
 assert.equal(s.focus,null)
 assert.equal(frame(s)[4],'?')
})
test('two rows fit G2 and no voice attribution is clipped',()=>{
 const s=demo()
 s.rows.at(-1).text='가'.repeat(36)
 const fields=frame(s)
 assert.equal(layout.length,fields.length)
 assert.equal(layout.filter(e=>e.isEventCapture).length,1)
 for(const e of layout){
  assert.ok(e.xPosition+e.width<=576)
  assert.ok(e.yPosition+e.height<=288)
 }
 assert.ok(fields[5].split('\n').every(line=>line.length<=19))
 assert.equal(fields[5].replace('\n',''),s.rows.at(-1).text)
})
test('extract highlights only from visible stable lines',()=>{
 const s=demo()
 s.rows.at(-1).partial=true
 s.focus='1'
 const result=recap(visible(s))
 assert.ok(result.some(r=>r.text.includes('15분')))
 assert.ok(result.every(r=>r.speaker==='1'&&!r.partial))
})
