// https://docs.soniox.com/api-reference/stt/websocket-api
// https://docs.soniox.com/guides/authentication/websocket-authentication
const endpoint = 'wss://stt-rt.soniox.com/transcribe-websocket'
const owners = new WeakSet()
const micError = 'G2 연결과 마이크 권한을 확인하세요.'
const closeError = '마이크 종료 미확인 · Even 앱을 종료하세요.'
const socketError = 'Soniox 연결이 끊겼습니다. 인터넷과 키를 확인하세요.'
const tailError = '마지막 번역을 받지 못했습니다.'

function config(hint) {
  // Soniox lists zh but not a separate yue model or language code.
  const language = hint === 'yue' ? 'zh' : hint
  return {
    model: 'stt-rt-v6',
    audio_format: 'pcm_s16le', sample_rate: 16000, num_channels: 1,
    language_hints: language === 'auto' || language === 'ko' ? ['ko'] : [language, 'ko'],
    enable_language_identification: true,
    enable_speaker_diarization: true,
    enable_endpoint_detection: true,
    max_endpoint_delay_ms: 1000,
    translation: {type: 'one_way', target_language: 'ko'}
  }
}

function serverError(code) {
  if (code === 401 || code === 403) return 'Soniox 키의 권한과 만료 여부를 확인하세요.'
  if (code === 429) return 'Soniox 사용 한도를 확인하세요.'
  if (code === 400) return 'Soniox 언어와 음성 설정을 확인하세요.'
  return 'Soniox에서 번역을 중단했습니다. 잠시 후 다시 시도하세요.'
}

// One instance per conversation. Never retain audio or retry after stop.
export function createStream({
  bridge, key, hint = 'auto', onMessage, onStatus, onEnd,
  WebSocket = globalThis.WebSocket
}) {
  let phase = 'new', status, socket, unsubscribe, deadline, watchdog
  let lastResponse, pingPending=false
  let opening, micClosed, started, ended, lastFrame, sentAudio = false, micOpen = false
  const ready = new Promise(resolve => { started = resolve })
  const done = new Promise(resolve => { ended = resolve })

  function report(next) {
    if (next === status) return
    status = next
    try { onStatus(next) } catch { finish('통역 상태를 표시할 수 없습니다.') }
  }

  function closeMic() {
    if (!opening) return Promise.resolve(true)
    if (micClosed) return micClosed
    // A pending native prompt can still grant access after cancellation.
    // Keep the bridge reserved until that grant has been closed, even if
    // the UI timeout has already elapsed.
    async function shutDown(result) {
      if (result === false) return true
      try { return !!await bridge.audioControl(false) } catch { return false }
    }
    const closed = micOpen ? shutDown(true) : opening.then(shutDown)
    closed.then(ok => { if (ok) owners.delete(bridge) })
    micClosed = new Promise(resolve => {
      const timer = setTimeout(() => resolve(false), 4000)
      closed.then(ok => { clearTimeout(timer); resolve(ok) })
    })
    return micClosed
  }

  function finish(message = '') {
    if (phase === 'ended') return
    phase = 'ended'
    key = ''
    clearTimeout(deadline)
    clearInterval(watchdog)
    globalThis.document?.removeEventListener('visibilitychange', visibility)
    globalThis.window?.removeEventListener('pagehide', hide)
    try { unsubscribe?.() } catch { /* still shut down the microphone */ }
    if (socket) {
      socket.onopen = socket.onclose = socket.onerror = socket.onmessage = null
      try { socket.close() } catch { /* already closed */ }
      socket = null
    }
    closeMic().then(ok => {
      started(false)
      ended()
      onEnd(ok ? message : closeError)
    })
  }

  function hide() { finish('화면을 벗어나 통역을 종료했습니다.') }
  function visibility() { if (globalThis.document?.hidden) hide() }

  function receive(event) {
    if ([5, 6, 7].includes(event.sysEvent?.eventType)) return hide()
    if (phase !== 'listening') return
    const frame = event.audioEvent
    if (!frame || (frame.source != null && frame.source !== 'glasses')) return
    const bytes = frame.audioPcm
    if (!(bytes instanceof Uint8Array) || !bytes.length) return
    if (bytes.length % 2) return finish('G2 음성 형식이 올바르지 않습니다.')
    if (socket.readyState !== 1) return finish(socketError)
    // Bound queued audio to roughly three seconds instead of drifting behind.
    if (socket.bufferedAmount > 96000) return finish('인터넷이 느려 통역을 중단했습니다.')
    try { socket.send(bytes) } catch { return finish(socketError) }
    sentAudio = true
    lastFrame = Date.now()
    if(status!=='delayed')report('live')
  }

  function message(event) {
    if (phase === 'ended') return
    let data
    try { data = JSON.parse(event.data) } catch { return finish(socketError) }
    if (!data || typeof data !== 'object') return finish(socketError)
    if (data.error_code || data.error_type) return finish(serverError(data.error_code))
    if (phase !== 'listening' && phase !== 'finishing') return
    lastResponse=Date.now()
    pingPending=false
    if(phase==='listening'&&status==='delayed')report('live')
    if(data.type==='pong')return
    try { onMessage(data) } catch { return finish('번역 결과를 표시할 수 없습니다.') }
    if (data.finished) finish()
  }

  async function openMic() {
    if (phase !== 'connecting') return
    if (owners.has(bridge)) return finish('이전 마이크 종료를 확인하세요.')
    phase = 'opening'
    owners.add(bridge)
    clearTimeout(deadline)
    deadline = setTimeout(() => finish(micError), 12000)
    // A thrown bridge call leaves the native state uncertain. Close it too.
    opening = Promise.resolve().then(() => phase === 'opening' && bridge.audioControl(true, 'glasses'))
      .catch(() => null)
    const granted = await opening
    if (phase !== 'opening') return
    if (!granted) return finish(micError)
    micOpen = true
    clearTimeout(deadline)
    try { socket.send(JSON.stringify(config(hint))) } catch { return finish(socketError) }
    phase = 'listening'
    lastFrame = lastResponse = Date.now()
    watchdog = setInterval(() => {
      const gap = Date.now() - lastFrame
      const silence = Date.now()-lastResponse
      if (gap >= 12000) return finish('G2 음성 수신이 중단됐습니다. 연결을 확인하세요.')
      if (silence>=15000) return finish('Soniox 응답이 없어 음성 전송을 중단했습니다.')
      if (sentAudio && silence>=5000 && !pingPending && gap<3000) {
        try {socket.send(JSON.stringify({type:'ping'}));pingPending=true}
        catch {return finish(socketError)}
      }
      if (sentAudio && silence>=8000 && gap<3000) report('delayed')
      else if (gap >= 3000) report('stalled')
    }, 1000)
    report('waiting')
    started(true)
  }

  async function start() {
    if (phase !== 'new') return false
    if (!bridge?.onEvenHubEvent || !bridge.audioControl) finish(micError)
    else if (globalThis.document?.hidden) hide()
    else if (typeof key !== 'string' || !key.trim()) finish('Soniox 키를 입력하세요.')
    else {
      phase = 'connecting'
      report('connecting')
      if (phase !== 'connecting') return ready
      globalThis.document?.addEventListener('visibilitychange', visibility)
      globalThis.window?.addEventListener('pagehide', hide)
      try {
        unsubscribe = bridge.onEvenHubEvent(receive)
        socket = new WebSocket(endpoint, ['soniox-api-key', key.trim()])
        socket.onopen = openMic
        socket.onmessage = message
        socket.onerror = socket.onclose = () => finish(phase === 'finishing' ? tailError : socketError)
        deadline = setTimeout(() => finish(socketError), 10000)
      } catch { finish(socketError) }
      finally { key = '' }
    }
    return ready
  }

  async function stop() {
    if (phase === 'finishing' || phase === 'ended') return done
    if (phase !== 'listening' || !sentAudio) finish()
    else {
      phase = 'finishing'
      clearInterval(watchdog)
      closeMic()
      deadline = setTimeout(() => finish(tailError), 6000)
      // An empty *text* frame ends the stream. Continue reading through finished.
      try { socket.send('') } catch { finish(tailError) }
    }
    return done
  }

  return {start, stop}
}
