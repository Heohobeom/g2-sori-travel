// Soniox WebSocket messages combine original speech with one-way translation.
// Only translated tokens carry the metadata used below. Their positions and
// word boundaries need not correspond to those of the original speech.
// https://docs.soniox.com/translation/stt-translation/rt-translation
const historyLimit = 50
const lineLimit = 36
const language = value => typeof value === 'string' ? value.trim().toLowerCase().split(/[-_]/)[0] : ''
const marker = token => token.text === '<end>' || token.text === '<fin>'
const blank = () => ({items: [], open: false})

function wrapAt(chars) {
  // Keep compact money, date and time expressions together where possible.
  for (let i = lineLimit; i > 0; i--) {
    if (chars[i] !== ' ') continue
    const left = chars.slice(0,i).join('')
    const right = chars.slice(i+1).join('')
    if (/\d(?:년|월|시|천|만|억)?$/u.test(left) && /^(?:\d|원|엔|달러|만원|%)/u.test(right)) continue
    return i
  }
  // CJK and long identifiers may have no spaces. Prefer a break just before
  // a numeric suffix, otherwise split by code point, never a UTF-16 surrogate.
  const number = chars.slice(0,lineLimit+1).join('').match(/\d[\d,.:/]*$/u)?.[0]
  return number && number.length < lineLimit ? lineLimit+1-number.length : lineLimit
}

function startsSentence(before, char) {
  if (/^[.!?。！？…」』”’"')\]]$/u.test(char)) return false
  if (/\d\.$/u.test(before) && /\d/u.test(char)) return false
  return /[.!?。！？…][」』”’"')\]]* ?$/u.test(before)
}

function append(buffer, token, allocate) {
  if (marker(token)) {
    buffer.open = false
    return
  }
  const target = language(token.language)
  const lang = language(token.source_language)
  if (token.translation_status !== 'translation') {
    if (target === 'ko') buffer.open = false
    return
  }
  if ((target && target !== 'ko') || lang === 'ko') {
    buffer.open = false
    return
  }
  const speaker = typeof token.speaker === 'string' || Number.isInteger(token.speaker)
    ? String(token.speaker).trim() || '?' : '?'
  const partial = !token.is_final
  const text = token.text.normalize('NFC').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u200b\u202a-\u202e\u2066-\u2069]/gu, '')
  const items = buffer.items
  function start(value) {
    const row = {id: allocate(), speaker, lang, text: value, partial}
    items.push(row)
    if (items.length > historyLimit) items.shift()
    buffer.open = true
    return row
  }
  for (const char of text) {
    if (char === '\r' || char === '\n') {
      buffer.open = false
      continue
    }
    const row = buffer.open && items.at(-1)
    if (/\s/u.test(char)) {
      // Spaces can be separate tokens. Keep a pending separator internally.
      if (row && !row.text.endsWith(' ')) row.text += ' '
      continue
    }
    if (!row || row.speaker !== speaker || row.lang !== lang || startsSentence(row.text, char)) {
      start(char)
      continue
    }
    const chars = Array.from(row.text + char)
    if (chars.length <= lineLimit) {
      row.text += char
      row.partial ||= partial
      continue
    }
    const cut = wrapAt(chars)
    const first = chars.slice(0,cut).join('').trimEnd()
    row.partial ||= partial && first !== row.text.trimEnd()
    row.text = first
    start(chars.slice(cut).join('').trimStart())
  }
}

export function createCaptions() {
  let sequence = 0
  let confirmed = blank()
  let visible = confirmed
  function rows() {
    return visible.items.map(row => ({...row, text: row.text.trimEnd()}))
  }
  function push(msg) {
    if (!Array.isArray(msg?.tokens) && !msg?.finished) return rows()
    const tokens = Array.isArray(msg.tokens) ? msg.tokens.filter(t => typeof t?.text === 'string') : []
    // A final token is delivered once. Rebuild the provisional suffix on each
    // response and reuse its screen positions as the recognizer revises it.
    // https://docs.soniox.com/stt/rt/real-time-transcription
    const last = confirmed.items.at(-1)?.id ?? 0
    const ids = visible.items.filter(r => r.id > last).map(r => r.id)
    const allocate = () => ids.shift() ?? ++sequence
    for (const token of tokens) {
      if (token.is_final === true) append(confirmed, token, allocate)
    }
    visible = confirmed
    if (msg.finished) {
      confirmed.open = false
    } else {
      for (const token of tokens) {
        if (token.is_final !== false) continue
        if (visible === confirmed) {
          visible = {items: confirmed.items.map(row => ({...row})), open: confirmed.open}
        }
        append(visible, token, allocate)
      }
    }
    return rows()
  }
  function clear() {
    confirmed = blank()
    visible = confirmed
  }
  return {push, rows, clear}
}
