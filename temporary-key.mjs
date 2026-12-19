// Desktop only. Run "node travel/temporary-key.mjs" in a private terminal.
// https://docs.soniox.com/api-reference/auth/create_temporary_api_key
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const endpoint = 'https://api.soniox.com/v1/auth/temporary-api-key'
const policy = {
  usage_type: 'transcribe_websocket',
  expires_in_seconds: 300,
  single_use: true,
  max_session_duration_seconds: 600
}

// Collect one line without echoing it, including on Windows Terminal.
function hiddenInput(input, output) {
  return new Promise(resolve => {
    const raw = input.isRaw
    let value = ''
    function finish(result) {
      input.off('data', receive)
      input.off('end', cancel)
      input.off('error', cancel)
      input.pause()
      input.setRawMode(raw)
      output.write('\n')
      resolve(result)
    }
    function cancel() { finish(null) }
    function receive(buffer) {
      for (const char of buffer.toString()) {
        if (char === '\r' || char === '\n') return finish(value.trim())
        if (char === '\u0003' || char === '\u0004') return cancel()
        if (char === '\b' || char === '\u007f') value = value.slice(0, -1)
        else if (/[!-~]/.test(char) && value.length < 4096) value += char
        else return cancel()
      }
    }
    input.setRawMode(true)
    input.once('end', cancel)
    input.once('error', cancel)
    input.on('data', receive)
    output.write('Soniox API 키를 입력하고 Enter를 누르세요. 입력 내용은 표시되지 않습니다.\n')
    input.resume()
  })
}

export async function run({ input = process.stdin, output = process.stdout,
  env = process.env, request = fetch } = {}) {
  // Refuse pipes and redirection even when the key comes from the environment.
  if (!output.isTTY) return 1
  function fail(message) {
    output.write(message + '\n')
    return 1
  }
  try {
    let key = env.SONIOX_API_KEY?.trim()
    if (!key) {
      if (!input.isTTY || !input.setRawMode) return fail('개인 터미널에서 직접 실행하세요.')
      key = await hiddenInput(input, output)
    }
    if (!key) return fail('키 발급을 취소했습니다.')
    if (!/^[!-~]{1,4096}$/.test(key) || /^(snx_temp_|temp:)/.test(key))
      return fail('임시 키를 발급할 권한이 있는 Soniox 원본 키가 필요합니다.')
    const response = await request(endpoint, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15000),
      headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      body: JSON.stringify(policy)
    })
    if (!response.ok) return fail('발급 실패. Soniox 키와 임시 키 발급 및 실시간 전사 권한을 확인하세요.')
    const { api_key: temporary, expires_at: expires } = await response.json()
    if (typeof temporary !== 'string' || !/^snx_temp_[A-Za-z0-9._-]+$/.test(temporary) ||
        !(Date.parse(expires) > Date.now())) return fail('사용 가능한 브라우저용 임시 키를 받지 못했습니다.')
    output.write('휴대폰에 아래 임시 키만 입력하세요. 발급 후 5분 이내에 한 번 연결할 수 있습니다.\n')
    output.write('번역은 최대 10분이며 사용료가 발생할 수 있습니다. 화면을 공유하지 마세요.\n')
    output.write(temporary + '\n')
    return 0
  } catch {
    // Never log upstream error bodies, request headers or exception details.
    return fail('키를 발급하지 못했습니다. 터미널과 네트워크 상태를 확인하세요.')
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.length !== 2 || !process.stdout.isTTY) {
    process.stderr.write('개인 터미널에서 인수나 출력 리디렉션 없이 실행하세요.\n')
    process.exitCode = 1
  } else {
    process.exitCode = await run()
  }
}
