"""Local 16 kHz PCM WAV -> time ranges and anonymous A/B labels."""
import argparse
import math
from pathlib import Path
import sys
import wave

import numpy as np
import sherpa_onnx
from bench import MODEL, RATE, TwoSpeakers, embed
from fetch_samples import CACHE, check

FRAME = RATE // 50  # 20 ms


def make_demo():
    """Create a single WAV, with no markers, reference labels or text tracks."""
    path = CACHE / "demo.wav"
    sources = [
        ("fangjun-sr-1.wav", None),
        ("leijun-sr-1.wav", None),
        ("fangjun-sr-3.wav", RATE * 8 // 10),
        ("fangjun-sr-2.wav", None),
        ("leijun-sr-2.wav", None),
    ]
    with wave.open(str(path), "wb") as output:
        output.setparams((1, 2, RATE, 0, "NONE", "not compressed"))
        for i, (name, limit) in enumerate(sources):
            if not check(name):
                raise ValueError("Run fetch_samples.py first")
            if i:
                output.writeframes(bytes(2 * RATE * 7 // 10))
            with wave.open(str(CACHE / name), "rb") as source:
                output.writeframes(source.readframes(limit or source.getnframes()))
    return path


def detect(source, *, db, silence_ms):
    """Yield end-of-turn events without peeking at any later speech."""
    if (source.getsampwidth(), source.getframerate(), source.getnchannels()) != (2, RATE, 1):
        raise ValueError("Expected mono 16-bit 16 kHz PCM WAV")
    power = 10 ** (db / 10)
    gap_frames = math.ceil(silence_ms / 20)
    start = end = voiced = quiet = cursor = 0
    chunks = []
    while True:
        data = source.readframes(FRAME)
        if data:
            chunk = np.frombuffer(data, dtype="<i2").astype(np.float32) / 32768
            active = (chunk @ chunk) >= len(chunk) * power
            if active:
                if not chunks:
                    start = cursor
                end = cursor + len(chunk)
                voiced += len(chunk)
                quiet = 0
            else:
                quiet += 1
            if active or chunks:
                chunks.append(chunk)
            cursor += len(chunk)
        # Bound memory even for music or unbroken background speech.
        if chunks and (not data or quiet >= gap_frames or len(chunks) >= 1000):
            if voiced >= RATE // 10:
                yield start, end, voiced, np.concatenate(chunks)[:end - start]
            chunks = []
            voiced = quiet = 0
        if not data:
            break


def analyze(path, *, db, silence_ms):
    if not check(MODEL):
        raise ValueError("Run fetch_samples.py first")
    config = sherpa_onnx.SpeakerEmbeddingExtractorConfig(
        model=str(CACHE / MODEL), num_threads=1, provider="cpu")
    model = sherpa_onnx.SpeakerEmbeddingExtractor(config)
    tracker = TwoSpeakers(0.60)
    with wave.open(str(path), "rb") as source:
        for start, end, voiced, audio in detect(source, db=db, silence_ms=silence_ms):
            # Do not let brief interjections alter later speaker assignments.
            label = "?"
            if voiced >= RATE * 1.5 and len(audio) >= RATE * 2:
                label = "AB"[tracker.accept(embed(model, audio))]
            yield start / RATE, end / RATE, label


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("wav", type=Path, nargs="?", help="mono s16le 16000 Hz PCM WAV")
    mode.add_argument("--demo", action="store_true", help="build and analyze cache.local/demo.wav")
    parser.add_argument("--db", type=float, default=-55, help="RMS threshold in dBFS")
    parser.add_argument("--silence-ms", type=int, default=640, help="silence required for turn end")
    args = parser.parse_args()
    if not -95 <= args.db <= 0 or not 20 <= args.silence_ms <= 5000:
        parser.error("Expected -95 <= db <= 0 and 20 <= silence-ms <= 5000")
    path = make_demo() if args.demo else args.wav
    print("start_s\tend_s\tspeaker")
    for start, end, label in analyze(path, db=args.db, silence_ms=args.silence_ms):
        print(f"{start:.2f}\t{end:.2f}\t{label}", flush=True)


if __name__ == "__main__":
    try:
        main()
    except (OSError, wave.Error, EOFError, ValueError) as exc:
        sys.exit(f"Cannot analyze WAV: {exc}")
