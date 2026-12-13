"""Speaks lines.json with Kokoro-82M (local, Apache-2.0) into <key>.wav next to this file. Delete a wav to re-speak it.
    python make_vo.py MODEL_DIR [VOICE]   # MODEL_DIR holds kokoro-v1.0.onnx and voices-v1.0.bin
    VO_SET=v3 python make_vo.py ...     # speaks lines-v3.json into v3/<key>.wav"""
import json, os, sys
import soundfile as sf
from kokoro_onnx import Kokoro

here = os.path.dirname(os.path.abspath(__file__))
vo_set = os.environ.get("VO_SET", "")
lines_file = os.path.join(here, f"lines-{vo_set}.json" if vo_set else "lines.json")
out_dir = os.path.join(here, vo_set)
os.makedirs(out_dir, exist_ok=True)
k = Kokoro(os.path.join(sys.argv[1], "kokoro-v1.0.onnx"), os.path.join(sys.argv[1], "voices-v1.0.bin"))
voice = sys.argv[2] if len(sys.argv) > 2 else "af_heart"
for key, text in json.load(open(lines_file)).items():
    out = os.path.join(out_dir, f"{key}.wav")
    if os.path.exists(out):
        continue
    samples, rate = k.create(text, voice=voice, speed=1.05, lang="en-us")
    sf.write(out, samples, rate)
    print(f"{key}: {len(samples) / rate:.2f} s", flush=True)
