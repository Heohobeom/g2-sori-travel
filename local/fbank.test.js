import test from 'node:test'
import assert from 'node:assert/strict'
import {fbank} from './fbank.js'

test('10 ms frame count with reflected boundaries and CMN of constant PCM', () => {
  for (const [n, frames] of [[0,0],[79,0],[80,1],[239,1],[240,2],[16000,100]]) {
    const features = fbank(new Float32Array(n).fill(0.125))
    assert.ok(features instanceof Float32Array)
    assert.equal(features.length, frames * 80)
    assert.ok(features.every(x => x === 0))
  }
})

test('first, middle and last frames match independent NumPy rfft reference', () => {
  const x = Float32Array.from({length:1097}, (_,i) => ((i*37 + i*i*13) % 257 - 128) / 256)
  const original = x.slice()
  const features = fbank(x)
  assert.deepEqual(x, original)
  assert.equal(features.length, 7*80)
  // NumPy symmetric padding (120 left), hanning(400)**0.85, rfft(n=512),
  // triangular filters on 82 mel edges from 20 to 7600 Hz, log and CMN.
  const bands = [0,1,5,10,20,40,60,78,79]
  const expected = [
    [0, [-0.27678867,-0.57292828,0.77147778,-0.41230689,-0.24601642,-0.29130199,0.08466111,-0.15388168,-0.19093238]],
    [3, [0.18029922,0.30594235,-2.36114502,0.17307164,-0.99226956,-0.52812344,0.19672259,-0.13716110,-0.82966142]],
    [6, [0.97160977,1.05585536,-0.49805737,0.19743527,-0.20710552,-0.20532469,-0.13254975,0.26465447,0.53795970]]
  ]
  for (const [frame, values] of expected) {
    bands.forEach((band, i) => {
      assert.ok(Math.abs(features[80*frame + band] - values[i]) < 1e-6, 'frame ' + frame + ', band ' + band)
    })
  }
})

test('silence and speech share finite per-band centering over the utterance', () => {
  const x = new Float32Array(16000)
  for (let i = 4000; i < 12000; i++) x[i] = 0.5 * Math.sin(2 * Math.PI * 440 * i / 16000)
  const y = fbank(x)
  assert.ok(y.every(Number.isFinite))
  assert.ok(Math.max(...y) > 5)
  for (let band = 0; band < 80; band++) {
    let sum = 0
    for (let i = band; i < y.length; i += 80) sum += y[i]
    assert.ok(Math.abs(sum / 100) < 1e-6)
  }
})

test('rejects raw Int16 and non-finite PCM', () => {
  assert.throws(() => fbank(new Int16Array(1600)), TypeError)
  const invalid = new Float32Array(1600)
  invalid[1599] = NaN
  assert.throws(() => fbank(invalid), RangeError)
})
