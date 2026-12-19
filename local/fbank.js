// sherpa-onnx General speaker extractor defaults for the 16 kHz CAM++ model.
// Float PCM, 25 ms Povey windows, 10 ms hop, snip_edges=false, no dither.
const N = 512, WIDTH = 400, HOP = 160, BINS = 80
const window = Float64Array.from({length: WIDTH}, (_, i) =>
  (0.5 - 0.5 * Math.cos(2 * Math.PI * i / (WIDTH - 1))) ** 0.85)
const reverse = new Uint16Array(N)
for (let i = 1; i < N; i++) reverse[i] = (reverse[i >>> 1] >>> 1) | ((i & 1) * N / 2)
const cos = Float64Array.from({length:N/2}, (_, i) => Math.cos(2 * Math.PI * i / N))
const sin = Float64Array.from({length:N/2}, (_, i) => -Math.sin(2 * Math.PI * i / N))

// Store just the nonzero part of each triangular filter. The sherpa
// high-frequency default is Nyquist minus 400 Hz.
const mel = hz => 1127 * Math.log1p(hz / 700)
const low = mel(20), spacing = (mel(7600) - low) / (BINS + 1)
const filters = Array.from({length:BINS}, (_, b) => {
  const weights = []
  let start = 0
  for (let k = 0; k < N / 2; k++) {
    const weight = 1 - Math.abs((mel(k * 16000 / N) - low) / spacing - b - 1)
    if (weight <= 0) continue
    if (!weights.length) start = k
    weights.push(weight)
  }
  return {start, weights}
})

// Iterative radix-2 FFT. Input samples are already in bit-reversed order.
function powerSpectrum(real, imag) {
  for (let half = 1; half < N; half *= 2) {
    const size = half * 2, stride = N / size
    for (let base = 0; base < N; base += size) {
      for (let i = base, k = 0; i < base + half; i++, k += stride) {
        const j = i + half
        const re = cos[k] * real[j] - sin[k] * imag[j]
        const im = sin[k] * real[j] + cos[k] * imag[j]
        real[j] = real[i] - re
        imag[j] = imag[i] - im
        real[i] += re
        imag[i] += im
      }
    }
  }
  for (let k = 0; k < N / 2; k++) real[k] = real[k] ** 2 + imag[k] ** 2
}

// Input: a complete utterance, mono Float32 PCM in [-1,1] at 16 kHz.
// Output: contiguous [frames,80] log mel powers with per-band time means removed.
export function fbank(samples) {
  if (!(samples instanceof Float32Array)) throw new TypeError('Expected mono Float32Array PCM')
  const length = samples.length
  const frames = Math.floor((length + HOP / 2) / HOP)
  const features = new Float32Array(frames * BINS)
  if (!frames) return features
  const real = new Float64Array(N), imag = new Float64Array(N)
  const frame = new Float64Array(WIDTH), sums = new Float64Array(BINS)
  for (let f = 0; f < frames; f++) {
    const start = f * HOP + (HOP - WIDTH) / 2
    let mean = 0
    for (let i = 0; i < WIDTH; i++) {
      let pos = start + i
      // Reflect both edges, including the boundary sample itself.
      while (pos < 0 || pos >= length) pos = pos < 0 ? -pos - 1 : 2 * length - 1 - pos
      const x = samples[pos]
      if (!Number.isFinite(x)) throw new RangeError('PCM contains non-finite values')
      frame[i] = x
      mean += x
    }
    mean /= WIDTH
    real.fill(0)
    imag.fill(0)
    let previous = frame[0] - mean
    for (let i = 0; i < WIDTH; i++) {
      const current = frame[i] - mean
      real[reverse[i]] = (current - 0.97 * previous) * window[i]
      previous = current
    }
    powerSpectrum(real, imag)
    for (let b = 0; b < BINS; b++) {
      const {start, weights} = filters[b]
      let energy = 0
      for (let i = 0; i < weights.length; i++) energy += weights[i] * real[start + i]
      const offset = f * BINS + b
      features[offset] = Math.log(Math.max(energy, 2 ** -23))
      sums[b] += features[offset]
    }
  }
  for (let b = 0; b < BINS; b++) sums[b] /= frames
  for (let i = 0; i < features.length; i++) features[i] -= sums[i % BINS]
  return features
}
