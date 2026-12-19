// Fixed RMS gate, 20 ms frames. Finalize after 640 ms quiet or 7 s.
const rate=16000
export function segment(accept,db=-55){
 const block=new Float32Array(320), samples=new Float32Array(rate*7)
 let pos=0,n=0,end=0,voiced=0,cursor=0
 function emit(){
  if(voiced>=1600)accept({start:(cursor-n)/rate,end:(cursor-n+end)/rate,
    samples:voiced>=24000&&end>=32000?samples.slice(0,end):null})
  samples.fill(0,0,n)
  n=end=voiced=0
 }
 function frame(){
  let power=0
  for(let i=0;i<pos;i++)power+=block[i]*block[i]
  const active=power>=pos*10**(db/10)
  if(active||n){
   samples.set(block.subarray(0,pos),n)
   n+=pos
   if(active){end=n;voiced+=pos}
  }
  cursor+=pos
  pos=0
  if(n===samples.length||n-end>=10240)emit()
 }
 return {
  push(bytes){
   if(bytes.length%2)throw Error('16비트 PCM이 필요합니다.')
   const data=new DataView(bytes.buffer,bytes.byteOffset,bytes.length)
   for(let i=0;i<bytes.length;i+=2){
    block[pos++]=data.getInt16(i,true)/32768
    if(pos===320)frame()
   }
  },
  flush(){if(pos)frame();emit()},
  clear(){block.fill(0);samples.fill(0);pos=n=end=voiced=cursor=0}
 }
}

// A long, uninterrupted turn can contain two speakers. Compare independent
// ends first, then look for a boundary near a dip in energy. Check both
// resulting spans again before updating any speaker profiles.
export async function identify({samples,start,end},embed,guess){
 if(!samples)return [{start,end,who:'?'}]
 const w=rate*2
 if(samples.length>=2*w){
  const left=await embed(samples.subarray(0,w))
  const right=await embed(samples.subarray(-w))
  if(cosine(left,right)<.35){
   let cut=w, minimum=Infinity
   const mid=Math.floor(samples.length/2)
   // A long pause inside the second sentence may be quieter than the
   // speaker change itself. Use the middle voice to select the search half.
   let bias=0
   if(samples.length>=rate*5.4){
    const center=await embed(samples.subarray(mid-rate,mid+rate))
    bias=cosine(center,left)-cosine(center,right)
   }
   for(let i=w;i<=samples.length-w;i+=320){
    if((bias<-.27&&i>mid)||(bias>.27&&i<mid))continue
    let energy=0
    for(let j=i-320;j<i+320;j++)energy+=samples[j]**2
    if(energy<minimum){cut=i;minimum=energy}
   }
   const a=cut===w?left:await embed(samples.subarray(0,cut))
   const b=samples.length-cut===w?right:await embed(samples.subarray(cut))
   if(cosine(a,b)<.45){
    const at=start+cut/rate
    return [{start,end:at,who:guess(a)},{start:at,end,who:guess(b)}]
   }
   return [{start,end,who:'?'}]
  }
 }
 return [{start,end,who:guess(await embed(samples))}]
}

function cosine(a,b){
 const dot=(x,y)=>x.reduce((s,n,i)=>s+n*y[i],0)
 return dot(a,b)/Math.sqrt(dot(a,a)*dot(b,b))
}

export function twoSpeakers(){
 const centers=[]
 const dot=(a,b)=>a.reduce((sum,x,i)=>sum+x*b[i],0)
 const norm=a=>Math.sqrt(dot(a,a))
 return vector=>{
  const magnitude=norm(vector)
  if(!Number.isFinite(magnitude)||!magnitude)return '?'
  const v=vector.map(x=>x/magnitude)
  const scores=centers.map(c=>dot(c,v)/norm(c))
  if(!centers.length||centers.length===1&&scores[0]<.50){
    centers.push(v)
    return centers.length===1?'A':'B'
  }
  const i=scores[1]>scores[0]?1:0
  if(scores[i]<.60||Math.abs(scores[0]-scores[1])<.10)return '?'
  centers[i]=centers[i].map((x,k)=>x+v[k])
  return i?'B':'A'
 }
}

export function wave(buffer){
 const d=new DataView(buffer)
 const tag=p=>String.fromCharCode(...new Uint8Array(buffer,p,4))
 if(d.byteLength<44||tag(0)!=='RIFF'||tag(8)!=='WAVE')return
 let ok=false
 for(let p=12;p+8<=buffer.byteLength;){
  const len=d.getUint32(p+4,true)
  if(p+8+len>buffer.byteLength)return
  if(tag(p)==='fmt '&&len>=16)ok=d.getUint16(p+8,true)===1&&d.getUint16(p+10,true)===1&&d.getUint32(p+12,true)===16000&&d.getUint16(p+22,true)===16
  if(tag(p)==='data'&&ok&&len&&len%2===0)return new Uint8Array(buffer,p+8,len)
  p+=8+len+(len%2)
 }
}
