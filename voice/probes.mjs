// Run after preparing the hash-pinned public samples. The browser uses
// this same JS feature extraction, segmentation and WebAssembly runtime.
import * as ort from 'onnxruntime-web/wasm'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {wave,segment,twoSpeakers,identify} from './turns.js'
import {fbank} from '../local/fbank.js'
const files=JSON.parse(readFileSync('local/checksums.json','utf8'))
function get(name){
 const bytes=readFileSync('local/cache.local/'+name)
 if(createHash('sha256').update(bytes).digest('hex')!==files[name])throw Error('Unexpected sample')
 return bytes
}
ort.env.wasm.numThreads=1
ort.env.wasm.wasmBinary=readFileSync('node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm')
const net=await ort.InferenceSession.create(get(Object.keys(files).find(k=>k.endsWith('.onnx'))))
const samples=Object.keys(files).filter(k=>k.endsWith('.wav')).map(k=>({
 name:k.split('-')[0],audio:Buffer.from(wave(Uint8Array.from(get(k)).buffer))
}))
let calls=[]
async function embed(pcm){
 const start=performance.now()
 const x=fbank(pcm)
 const input=new ort.Tensor('float32',x,[1,x.length/80,80])
 const out=(await net.run({[net.inputNames[0]]:input}))[net.outputNames[0]]
 const data=out.data.slice()
 input.dispose()
 out.dispose()
 calls.push(performance.now()-start)
 return data
}
async function analyze(audio){
 const segments=[]
 const detector=segment(turn=>segments.push(turn))
 detector.push(audio)
 detector.flush()
 const guess=twoSpeakers(),labels=[]
 for(const turn of segments)labels.push(...await identify(turn,embed,guess))
 return labels
}
let split=0,unknown=0,same=0,different=0,ok=0,falseSplit=0,near=0
for(const row of samples){
 const labels=await analyze(row.audio)
 if(labels.some(l=>l.who==='B'))split++
 if(labels.some(l=>l.who==='?'))unknown++
}
for(const [i,a] of samples.entries())for(const b of samples.slice(i+1)){
 const limit=3*32000
 const first=a.audio.subarray(0,limit)
 const result=await analyze(Buffer.concat([first,b.audio.subarray(0,limit)]))
 const labels=result.map(r=>r.who).join('')
 if(a.name===b.name){
  same++
  if(labels.includes('B'))falseSplit++
 }else{
  different++
  if(labels==='AB'){
   ok++
   if(Math.abs(result[0].end-first.length/32000)<=.5)near++
  }
 }
}
calls.sort((a,b)=>a-b)
console.log({single:samples.length,split,unknown,same,falseSplit,different,ok,near,inferences:calls.length,medianMs:calls[Math.floor(calls.length/2)]})
await net.release()
