"""Only GET public, hash-pinned example assets. No inference or uploads."""
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
import json
from pathlib import Path
import subprocess

BASE = "https://github.com/k2-fsa/sherpa-onnx/releases/download/speaker-recongition-models/"
ROOT = Path(__file__).resolve().parent
CACHE = ROOT / "cache.local"
ASSETS = json.loads((ROOT / "checksums.json").read_text(encoding="utf8"))


def check(name):
    path = CACHE / name
    if path.parent != CACHE or not path.is_file():
        return False
    return sha256(path.read_bytes()).hexdigest() == ASSETS[name]


def download(name):
    if check(name):
        return
    if Path(name).name != name or not name.endswith((".onnx", ".wav")):
        raise ValueError(name)
    limit = 30_000_000 if name.endswith(".onnx") else 500_000
    data = subprocess.check_output([
        "curl", "--disable", "--fail", "--location", "--silent", "--show-error",
        "--proto", "=https", "--max-filesize", str(limit), "--max-time", "100",
        "--retry", "2", BASE + name,
    ])
    if sha256(data).hexdigest() != ASSETS[name]:
        raise ValueError(f"Checksum mismatch for {name}")
    (CACHE / name).write_bytes(data)
    print("verified", name, len(data), flush=True)


if __name__ == "__main__":
    CACHE.mkdir(exist_ok=True)
    with ThreadPoolExecutor(4) as pool:
        list(pool.map(download, ASSETS))
    print(f"{len(ASSETS)} assets ready")
