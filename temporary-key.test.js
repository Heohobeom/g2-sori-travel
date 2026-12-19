import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { run } from './temporary-key.mjs'

const secret = 'mock-long-lived-secret'
const temporary = 'snx_temp_mock.123_45-6'
const expiry = () => new Date(Date.now() + 300000).toISOString()

// No real environment variables, network calls or terminal input.
function fixture() {
  const calls = []
  const input = Object.assign(new EventEmitter(), {
    isTTY: true, isRaw: false,
    setRawMode(value) { this.isRaw = value },
    resume() {}, pause() {}
  })
  const output = { isTTY: true, text: '', write(text) { this.text += text } }
  const options = {
    input, output, env: { SONIOX_API_KEY: secret },
    request: async (url, init) => {
      calls.push({ url, ...init })
      return Response.json({ api_key: temporary, expires_at: expiry() }, { status: 201 })
    }
  }
  return { calls, input, output, options }
}

test('temporary travel key uses the fixed Soniox endpoint with single-use limits', async () => {
  const { calls, options, output } = fixture()
  assert.equal(await run(options), 0)
  assert.equal(calls.length, 1)
  const [call] = calls
  assert.equal(call.url, 'https://api.soniox.com/v1/auth/temporary-api-key')
  assert.equal(call.method, 'POST')
  assert.equal(call.redirect, 'error')
  assert.ok(call.signal instanceof AbortSignal)
  assert.equal(call.headers.Authorization, 'Bearer ' + secret)
  assert.equal(call.headers['Content-Type'], 'application/json')
  assert.deepEqual(JSON.parse(call.body), {
    usage_type: 'transcribe_websocket', expires_in_seconds: 300,
    single_use: true, max_session_duration_seconds: 600
  })
  assert.ok(output.text.includes(temporary))
  assert.ok(!output.text.includes(secret))
})

test('non-echoing terminal input supports paste and backspace, then restores input mode', async () => {
  const { options, calls, input, output } = fixture()
  options.env = {}
  const result = run(options)
  assert.equal(input.isRaw, true)
  input.emit('data', Buffer.from(secret + 'q\b\r\n'))
  assert.equal(await result, 0)
  assert.equal(input.isRaw, false)
  assert.equal(input.listenerCount('data'), 0)
  assert.equal(calls[0].headers.Authorization, 'Bearer ' + secret)
  assert.ok(!output.text.includes(secret))
})

test('no issuance on cancellation, invalid credentials or redirected output', async () => {
  for (const key of ['cancel', 'with\nnewline', temporary, 'temp:old', 'redirect']) {
    const { input, output, options, calls } = fixture()
    if (key === 'redirect') output.isTTY = false
    else options.env.SONIOX_API_KEY = key === 'cancel' ? '' : key
    const result = run(options)
    if (key === 'cancel') input.emit('data', Buffer.from(secret + '\x03'))
    assert.equal(await result, 1)
    assert.equal(input.isRaw, false)
    assert.equal(calls.length, 0)
    assert.ok(!output.text.includes(secret))
    if (key === 'redirect') assert.equal(output.text, '')
  }
})

test('upstream errors, invalid protocols and expired keys are never printed', async () => {
  for (const request of [
    async () => { throw Error(secret) },
    async () => new Response(secret, { status: 403 }),
    async () => new Response(secret),
    async () => Response.json({ api_key: secret, expires_at: expiry() }),
    async () => Response.json({ api_key: 'temp:' + secret, expires_at: expiry() }),
    async () => Response.json({ api_key: temporary + '\n' + secret, expires_at: expiry() }),
    async () => Response.json({ api_key: temporary, expires_at: '2000-01-01T00:00:00Z' })
  ]) {
    const { options, output } = fixture()
    assert.equal(await run({ ...options, request }), 1)
    assert.ok(!output.text.includes(secret))
    assert.ok(!output.text.includes(temporary))
  }
})
