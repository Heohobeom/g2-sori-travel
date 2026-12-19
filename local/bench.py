"""CPU-only streaming-by-turn experiment. No microphone or network access."""
from itertools import combinations
import os
import random
from time import perf_counter
import wave

import numpy as np
import sherpa_onnx
from fetch_samples import ASSETS, CACHE, ROOT, check

MODEL = "3dspeaker_speech_campplus_sv_zh-cn_16k-common.onnx"
SEED = 20261220
SHUFFLES = 50
RATE = 16000


def unit(vector):
    norm = np.linalg.norm(vector)
    if not np.isfinite(norm) or norm <= 0:
        raise ValueError("Invalid embedding")
    return vector / norm


def pcm(name):
    with wave.open(str(CACHE / name), "rb") as source:
        if (source.getsampwidth(), source.getframerate(), source.getnchannels()) != (2, RATE, 1):
            raise ValueError("Expected signed 16-bit 16 kHz mono")
        audio = source.readframes(source.getnframes())
    return np.frombuffer(audio, dtype="<i2").astype(np.float32) / 32768


def embed(model, samples):
    stream = model.create_stream()
    # Simulate transport in 20 ms frames. No inference until end of utterance.
    for pos in range(0, len(samples), 320):
        stream.accept_waveform(RATE, samples[pos:pos + 320])
    stream.input_finished()
    if not model.is_ready(stream):
        raise ValueError("Not enough samples")
    return unit(np.asarray(model.compute(stream), dtype=np.float32))


class TwoSpeakers:
    """No training, enrollment, future frames, speaker IDs or filenames."""

    def __init__(self, threshold):
        self.centers = []
        self.threshold = threshold

    def accept(self, vector):
        scores = [float(unit(center) @ vector) for center in self.centers]
        if not scores or len(scores) == 1 and scores[0] < self.threshold:
            self.centers.append(vector.copy())
            return len(self.centers) - 1
        winner = int(np.argmax(scores))
        self.centers[winner] += vector
        return winner


def aligned_correct(predictions, reference):
    # A/B labels are arbitrary. Only a single global inversion is allowed.
    correct = sum(x == y for x, y in zip(predictions, reference, strict=True))
    return max(correct, len(reference) - correct)


def trials(vectors, threshold):
    speaker = {name: name.split("-", 1)[0] for name in vectors}
    result = []
    for a, b in combinations(sorted(set(speaker.values())), 2):
        names = [name for name in sorted(speaker) if speaker[name] in (a, b)]
        counts = []
        for run in range(SHUFFLES):
            order = names.copy()
            random.Random(SEED + run).shuffle(order)
            tracker = TwoSpeakers(threshold)
            guesses = [tracker.accept(vectors[name]) for name in order]
            expected = [int(speaker[name] == b) for name in order]
            counts.append(aligned_correct(guesses, expected))
        result.append((len(names), counts))
    return result


def single_person_splits(vectors):
    # Negative control: one speaker per session. A second ID is a false split.
    splits = 0
    groups = sorted({name.split("-", 1)[0] for name in vectors})
    for group in groups:
        for run in range(SHUFFLES):
            order = sorted(name for name in vectors if name.startswith(group + "-"))
            random.Random(SEED + run).shuffle(order)
            tracker = TwoSpeakers(0.60)
            splits += any(tracker.accept(vectors[name]) == 1 for name in order)
    return splits, SHUFFLES * len(groups)


def add_noise(samples, rng):
    # 10 dB SNR over the entire clip. This is not a real outdoor recording.
    noise = rng.standard_normal(len(samples)).astype(np.float32)
    amplitude = np.linalg.norm(samples) / np.linalg.norm(noise) / np.sqrt(10)
    return np.clip(samples + noise * np.float32(amplitude), -1, 1)


def main():
    os.chdir(ROOT)
    if not all(check(name) for name in ASSETS):
        raise SystemExit("Run fetch_samples.py first")
    recordings = {name: pcm(name) for name in sorted(ASSETS) if name.endswith(".wav")}
    duration = sum(map(len, recordings.values())) / RATE
    started = perf_counter()
    config = sherpa_onnx.SpeakerEmbeddingExtractorConfig(
        model=f"cache.local/{MODEL}", num_threads=1, provider="cpu")
    model = sherpa_onnx.SpeakerEmbeddingExtractor(config)
    print(f"{len(recordings)} clips, {duration:.2f}s, dim={model.dim}, model init {(perf_counter()-started)*1000:.1f}ms")
    print("clip  threshold   pair scores (pooled, worst run)   pooled correct / total")
    for label, seconds in (("full", None), ("2s", 2), ("1s", 1), ("2s+N", 2)):
        vectors, times = {}, []
        rng = np.random.default_rng(SEED)
        for name, audio in recordings.items():
            samples = audio if seconds is None else audio[:seconds * RATE]
            if label == "2s+N":
                samples = add_noise(samples, rng)
            started = perf_counter()
            vectors[name] = embed(model, samples)
            times.append(1000 * (perf_counter() - started))
        # Reuse only the audio features across permutations. Each tracker sees
        # exactly one new vector per turn and never updates past assignments.
        for threshold in (0.60, 0.45, 0.30):
            pairs = trials(vectors, threshold)
            total = sum(n * SHUFFLES for n, _ in pairs)
            correct = sum(sum(counts) for _, counts in pairs)
            detail = " ".join(f"{np.mean(counts)/n:6.1%}({min(counts)/n:5.1%})" for n,counts in pairs)
            print(f"{label:>4} {threshold:10.2f}  {detail}  {correct}/{total} {correct/total:.1%}")
        split, runs = single_person_splits(vectors)
        print(f"single-person false splits at 0.60: {split}/{runs} sessions")
        print(f"CPU ms per embedding median={np.median(times):.1f}, max={max(times):.1f}, n={len(times)}")


if __name__ == "__main__":
    main()
