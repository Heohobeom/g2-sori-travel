import test from 'node:test'
import assert from 'node:assert/strict'
import {createPace,readingTime,modes,exercise} from './pace.js'

const row=(id,text='네.',partial=false)=>({id,speaker:String(id%2+1),lang:'zh',text,partial})

test('short translations have a minimum, dense Korean takes longer, and mixed symbols are weighted',()=>{
  for(const [mode,p] of Object.entries(modes)){
    assert.equal(readingTime('네.',mode),p.min)
    assert.equal(readingTime('가'.repeat(36),mode),Math.ceil(36000/p.cps)+350)
    assert.equal(readingTime('12:30 A!'.repeat(4),mode),Math.max(p.min,Math.ceil(16000/p.cps)+350))
  }
})

test('three consecutive turns keep the unfinished first line and immediately show the third',()=>{
  const pace=createPace()
  const first=row(1,'다'.repeat(36)), second=row(2), third=row(3)
  pace.update([first],0)
  pace.update([first,second],300)
  const rows=[first,second,third]
  const burst=pace.update(rows,600)
  assert.equal(burst.older,first)
  assert.equal(burst.row,third)
  assert.equal(burst.gap,1)
  assert.equal(burst.wake,readingTime(first.text))
  const next=pace.update(rows,burst.wake)
  assert.equal(next.older,second)
  assert.equal(next.gap,0)
  assert.ok(next.wake>burst.wake)
})

test('a burst can skip intermediate lines but cannot overwrite the protected line or delay the newest',()=>{
  const p=createPace()
  const rows=[]
  for(let id=1;id<=5;id++){
    rows.push(row(id))
    const view=p.update(rows,id*100)
    if(id>1)assert.equal(view.older.id,1)
    assert.equal(view.row.id,id)
    assert.equal(view.gap,Math.max(0,id-2))
  }
  assert.equal(p.update(rows,1600).older.id,4)
  assert.equal(rows.length,5)
})

test('repeated partials and hidden input never restart the timer; corrected text reappears',()=>{
  const p=createPace()
  const partial=row(1,'입구',true)
  const deadline=p.update([partial],100).wake
  for(const t of [500,1000,deadline-1])assert.equal(p.update([{...partial}],t).wake,deadline)
  assert.deepEqual(p.update([partial],deadline),{idle:true})
  assert.deepEqual(p.update([{...partial,partial:false}],deadline+10),{idle:true})
  const correction=p.update([row(1,'출구')],deadline+20)
  assert.equal(correction.row.text,'출구')
  assert.equal(correction.older,null)
})

test('withdrawn partials are never pinned above a new speaker',()=>{
  const p=createPace()
  const first=row(1,'열차',true), second=row(2), third=row(3)
  p.update([first],0)
  p.update([first,second],100)
  assert.equal(p.update([first,second,third],300).older,second)
  assert.equal(p.update([third],310).older,null)
  assert.deepEqual(p.update([],320),{})
})

test('when five translations arrive in one frame only the final pair is initially visible',()=>{
  const p=createPace()
  const rows=[1,2,3,4,5].map(n=>row(n))
  const screen=p.update(rows,0)
  assert.equal(screen.row.id,5)
  assert.equal(screen.older.id,4)
  assert.equal(rows[0].id,1)
})

test('the upper line expires independently while the latest line remains visible',()=>{
  const p=createPace()
  const rows=[row(1)]
  p.update(rows,0)
  rows.push(row(2))
  assert.equal(p.update(rows,3200).wake,4600)
  assert.equal(p.update(rows,4600).older,null)
  assert.equal(p.update(rows,7500).row.id,2)
  assert.deepEqual(p.update(rows,7800),{idle:true})
})

test('after silence no old caption revives, with or without a punctual timer callback',()=>{
  for(const [mode,{idle}] of Object.entries(modes))for(const wakeDuringSilence of [true,false]){
    const p=createPace()
    const rows=[row(1),row(2)]
    p.update(rows,0,mode)
    if(wakeDuringSilence)assert.deepEqual(p.update(rows,idle,mode),{idle:true})
    const first=row(3), second=row(4)
    rows.push(first)
    const result=p.update(rows,idle+200,mode)
    assert.equal(result.row,first)
    assert.equal(result.older,null)
    rows.push(second)
    assert.equal(p.update(rows,idle+300,mode).older,first)
    p.reset()
    assert.equal(p.update(rows,idle+400,mode).older,first)
  }
})

test('the nine-turn sample always displays the latest line immediately and reaches idle',()=>{
  for(const mode of Object.keys(modes)){
    const p=createPace()
    const rows=[]
    let screen={}
    for(const [t,speaker,text] of exercise){
      while(screen.wake<t){
        const at=screen.wake
        screen=p.update(rows,at,mode)
        assert.ok(screen.idle||screen.wake>at)
      }
      rows.push({...row(rows.length+1,text),speaker})
      screen=p.update(rows,t,mode)
      assert.equal(screen.row,rows.at(-1))
    }
    assert.equal(p.update(rows,exercise.at(-1)[0]+modes[mode].idle,mode).idle,true)
  }
})

test('a briefly displaced long line cannot starve the next turn in slow mode',()=>{
  const pace=createPace()
  const rows=exercise.map(([,speaker,text],i)=>({...row(i+1,text),speaker}))
  const show=(count,at)=>pace.update(rows.slice(0,count),at,'slow')
  show(1,0)
  show(2,1150)
  show(3,1560)
  show(3,2000)
  assert.equal(show(4,3950).row.id,4)
  assert.equal(show(4,4000).older.id,3)
  assert.equal(show(5,4410).older.id,4)
  const now=show(6,4930)
  assert.equal(now.older.id,4)
  assert.equal(now.row.id,6)
  assert.equal(now.wake,3950+modes.slow.min)
  assert.equal(show(6,now.wake).older.id,5)
})
