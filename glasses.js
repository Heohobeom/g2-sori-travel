import {waitForEvenAppBridge, CreateStartUpPageContainer, RebuildPageContainer, TextContainerProperty,
  TextContainerUpgrade, OsEventTypeList as E} from '@evenrealities/even_hub_sdk'

export async function connect(read, action, status, bounds={},ready) {
  return attachBridge(await waitForEvenAppBridge(),read,action,status,bounds,ready)
}

export async function attachBridge(bridge,read,action,status,bounds={},ready) {
  const fields=Array.isArray(bounds)?bounds:[{xPosition:0,yPosition:0,width:576,height:288,...bounds,isEventCapture:1}]
  const ids=fields.map((_,i)=>({containerID:i+1,containerName:'glance'+i}))
  const values=()=>[read()].flat()
  let last=values()
  const layout=content=>({containerTotalNum:fields.length,
    textObject:fields.map((field,i)=>new TextContainerProperty({...ids[i],...field,content:content[i]}))})
  const page = new CreateStartUpPageContainer(layout(last))
  if (await bridge.createStartUpPageContainer(page) !== 0) throw Error('G2 초기화 실패')
  let queue = Promise.resolve()
  const refresh = (force=false) => {
    queue = queue.then(async () => {
      if(last && !force){
        const next=values()
        // Switching speakers and text separately can temporarily attribute
        // a sentence to the wrong person. Commit a changed pair together.
        if(next.filter((value,i)=>value!==last[i]).length>1)last=null
        for(let i=0;last&&i<next.length;i++){
          if(last[i]===next[i])continue
          const update=new TextContainerUpgrade({...ids[i],content:next[i]})
          let sent
          try { sent=await bridge.textContainerUpgrade(update) }
          catch { sent=false }
          if(!sent){last=null;break}
        }
        if(last)last=next
      }
      if(!last || force){
        // A failed write leaves the device state unknown. Read the newest card again.
        last=null
        const latest=values()
        if(!await bridge.rebuildPageContainer(new RebuildPageContainer(layout(latest)))){
          status('G2 갱신 실패')
          return
        }
        last=latest
      }
      status('G2 연결됨')
    }).catch(()=>{last=null;status('G2 연결 확인 필요')})
    return queue
  }
  bridge.onEvenHubEvent(event=>{
    const payload = event.sysEvent ?? event.textEvent
    if (!payload) return
    const type = payload.eventType ?? E.CLICK_EVENT
    if(type === E.FOREGROUND_ENTER_EVENT)return refresh(true)
    if(type === E.DOUBLE_CLICK_EVENT)return bridge.shutDownPageContainer(1).catch(()=>status('G2 연결 확인 필요'))
    if(type === E.CLICK_EVENT) action('tap')
    if(type === E.SCROLL_TOP_EVENT) action('prev')
    if(type === E.SCROLL_BOTTOM_EVENT) action('next')
  })
  ready?.(bridge)
  status('G2 연결됨')
  refresh()
  return refresh
}
