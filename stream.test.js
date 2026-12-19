import test from 'node:test'
import assert from 'node:assert/strict'
import {setImmediate as flush} from 'node:timers/promises'
import {createStream} from './stream.js'

// No native bridge, network, API key or microphone is used.
function fixture(t, options = {}) {
  const calls = [], statuses = [], messages = [], ends = [], sent = []
  let listener, socket
  class MockSocket {
    constructor(url, protocols) {
      socket = this
      Object.assign(this, {url, protocols, readyState: 0, bufferedAmount: 0})
    }
    open() { this.readyState = 1; this.onopen?.() }
    send(value) { sent.push(value) }
    data(value) { this.onmessage?.({data:JSON.stringify(value)}) }
    close() { this.readyState = 3 }
  }
  const bridge = {
    onEvenHubEvent(fn) { listener = fn; return () => { listener = null } },
    audioControl(...args) {
      calls.push(args)
      return options.control ? options.control(...args) : true
    }
  }
  const stream = createStream({
    bridge, key:' mock-temp ', hint:options.hint, WebSocket:MockSocket,
    onEnd:value => ends.push(value), onMessage:value => messages.push(value),
    onStatus:value => statuses.push(value)
  })
  const open = async () => {
    const started = stream.start()
    socket.open()
    return started
  }
  const pcm = (source = 'glasses') => listener?.({audioEvent:{source, audioPcm:Uint8Array.of(0, 0)}})
  const exit = eventType => listener?.({sysEvent:{eventType}})
  t.after(() => { exit(5) })
  return {...stream, open, pcm, exit, calls, statuses, messages, ends, sent,
    get ws() { return socket }, get listening() { return !!listener }}
}

test('subprotocol auth only, G2 signed PCM, language detection, speakers and one-way Korean', async t => {
  const r = fixture(t, {hint:'ja'})
  assert.equal(await r.open(), true)
  assert.equal(await r.start(), false)
  assert.equal(r.ws.url, 'wss://stt-rt.soniox.com/transcribe-websocket')
  assert.deepEqual(r.ws.protocols, ['soniox-api-key','mock-temp'])
  assert.deepEqual(JSON.parse(r.sent[0]), {
    model:'stt-rt-v6', audio_format:'pcm_s16le', sample_rate:16000, num_channels:1,
    language_hints:['ja','ko'], enable_language_identification:true,
    enable_speaker_diarization:true, enable_endpoint_detection:true, max_endpoint_delay_ms:1000,
    translation:{type:'one_way',target_language:'ko'}
  })
  r.pcm('phone')
  assert.equal(r.sent.length, 1)
  r.pcm()
  r.pcm()
  assert.deepEqual(r.sent[1], Uint8Array.of(0,0))
  assert.deepEqual(r.statuses, ['connecting','waiting','live'])
  const first = {tokens:[{text:'はい',speaker:'1',is_final:true}]}
  const last = {tokens:[{text:'예',speaker:'1',translation_status:'translation'}],finished:true}
  r.ws.data(first)
  const stopped = r.stop()
  assert.deepEqual(r.calls.at(-1), [false])
  r.pcm()
  await flush()
  assert.deepEqual(r.calls, [[true,'glasses'],[false]])
  assert.equal(r.sent.length, 4)
  assert.equal(r.sent.at(-1), '')
  assert.deepEqual(r.ends, [])
  r.ws.data(last)
  await Promise.all([stopped, r.stop()])
  assert.deepEqual(r.messages, [first, last])
  assert.deepEqual(r.ends, [''])
  assert.equal(r.listening, false)
  assert.equal(r.ws.readyState, 3)
})

for (const [hint, expected] of [['auto',['ko']], ['yue',['zh','ko']], ['en',['en','ko']]]) {
  test('non-strict language hint ' + hint, async t => {
    const r = fixture(t, {hint})
    await r.open()
    const config = JSON.parse(r.sent[0])
    assert.deepEqual(config.language_hints, expected)
    assert.ok(!config.language_hints_strict)
    await r.stop()
    assert.equal(r.sent.length, 1)
    assert.deepEqual(r.ends, [''])
  })
}

test('late grant after stop is closed before ending and never sends audio', async t => {
  const grant = Promise.withResolvers()
  const r = fixture(t, {control:open => open ? grant.promise : true})
  const started = r.open()
  await flush()
  const stop = r.stop()
  grant.resolve(true)
  assert.equal(await started, false)
  await stop
  assert.deepEqual(r.calls, [[true,'glasses'],[false]])
  assert.deepEqual(r.sent, [])
  assert.deepEqual(r.ends, [''])
})

test('denied microphone never streams', async t => {
  const r = fixture(t, {control:() => false})
  assert.equal(await r.open(), false)
  assert.match(r.ends[0], /권한/)
  assert.deepEqual(r.sent, [])
  assert.equal(r.listening, false)
})

test('hidden WebView, host exit and late callbacks terminate once, without drain', async t => {
  globalThis.document = new EventTarget()
  globalThis.window = new EventTarget()
  t.after(() => { delete globalThis.document; delete globalThis.window })
  const r = fixture(t)
  await r.open()
  r.pcm()
  const stale = r.ws.onmessage
  document.hidden = true
  document.dispatchEvent(new Event('visibilitychange'))
  window.dispatchEvent(new Event('pagehide'))
  r.exit(5)
  stale({data:'{"tokens":[{"text":"late"}]}'})
  await r.stop()
  assert.equal(r.ends.length, 1)
  assert.match(r.ends[0], /화면/)
  assert.equal(r.sent.length, 2)
  assert.deepEqual(r.messages, [])
  assert.deepEqual(r.calls, [[true,'glasses'],[false]])
  const hidden = fixture(t)
  assert.equal(await hidden.start(), false)
  assert.equal(hidden.ws, undefined)
})

test('SDK exit interrupts finalization immediately', async t => {
  const r = fixture(t)
  await r.open()
  r.pcm()
  const done = r.stop()
  r.exit(7)
  await done
  assert.match(r.ends[0], /화면/)
  assert.equal(r.ws.readyState, 3)
})

test('server errors are sanitized and not delivered as transcripts', async t => {
  const r = fixture(t)
  await r.open()
  const staleClose = r.ws.onclose
  r.ws.data({error_code:401, error_message:'mock-temp'})
  staleClose()
  await r.stop()
  assert.equal(r.ends.length, 1)
  assert.match(r.ends[0], /권한/)
  assert.doesNotMatch(r.ends[0], /mock-temp/)
  assert.deepEqual(r.messages, [])
})

test('socket loss before open closes without requesting microphone', async t => {
  const r = fixture(t)
  const started = r.start()
  r.ws.onerror()
  assert.equal(await started, false)
  assert.equal(r.calls.length, 0)
  assert.equal(r.ends.length, 1)
  assert.match(r.ends[0], /연결/)
})

test('opening, pending permission, and completion all have bounded waits', async t => {
  t.mock.timers.enable({apis:['setTimeout']})
  const blocked = fixture(t)
  const pending = blocked.start()
  t.mock.timers.tick(10000)
  assert.equal(await pending, false)
  const grant = Promise.withResolvers()
  const slow = fixture(t, {control:open => open ? grant.promise : true})
  const started = slow.open()
  await flush()
  t.mock.timers.tick(12000)
  t.mock.timers.tick(4000)
  assert.equal(await started, false)
  assert.match(slow.ends[0], /종료 미확인/)
  grant.resolve(true)
  await flush()
  assert.deepEqual(slow.calls, [[true,'glasses'],[false]])
  assert.equal(slow.ends.length, 1)
  const tail = fixture(t)
  await tail.open()
  tail.pcm()
  const done = tail.stop()
  await flush()
  t.mock.timers.tick(6000)
  await done
  assert.match(tail.ends[0], /마지막/)
})

test('stalled PCM recovers on valid input and extended loss shuts down', async t => {
  t.mock.timers.enable({apis:['setInterval','Date']})
  const r = fixture(t)
  await r.open()
  t.mock.timers.tick(3000)
  r.pcm()
  t.mock.timers.tick(12000)
  await r.stop()
  assert.deepEqual(r.statuses, ['connecting','waiting','stalled','live'])
  assert.match(r.ends[0], /중단/)
  assert.deepEqual(r.calls, [[true,'glasses'],[false]])
})

test('ping on long silences, delayed signal, then recover or stop transmission', async t => {
  t.mock.timers.enable({apis:['setInterval','Date']})
  const r=fixture(t)
  await r.open()
  const advance=n=>{for(let i=0;i<n;i++){r.pcm();t.mock.timers.tick(1000)}}
  advance(8)
  assert.equal(r.sent.filter(m=>m==='{"type":"ping"}').length,1)
  assert.equal(r.statuses.at(-1),'delayed')
  r.ws.data({type:'pong'})
  assert.equal(r.statuses.at(-1),'live')
  assert.equal(r.messages.length,0)
  advance(15)
  await r.stop()
  assert.match(r.ends[0],/응답이 없어/)
  assert.equal(r.listening,false)
})
test('unconfirmed microphone shutdown overrides ordinary errors', async t => {
  const r = fixture(t, {control:open => open})
  await r.open()
  r.ws.bufferedAmount = 100000
  r.pcm()
  await r.stop()
  assert.match(r.ends[0], /종료 미확인/)
  assert.equal(r.sent.length, 1)
})
