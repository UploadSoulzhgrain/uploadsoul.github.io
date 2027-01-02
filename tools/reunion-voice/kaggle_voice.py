"""Prepare a private dual T4 job for a synthetic or individually approved public clip."""
import argparse
import base64
import hashlib
import io
import json
import wave
from pathlib import Path
import re

# Default benchmark is a generated AISHELL3 test.
FIXTURE = "fbdad9b3e56460059f311e721a3af797c5646859f57ba84b10a8c7f6f6175493"
REFERENCE = "你好，今天是星期天，我们一起回家吃饭吧。"

CHECK = """
import torch, json
from pathlib import Path
if torch.cuda.device_count() != 2:
    raise RuntimeError("Need two GPUs. Check phone verification, accelerator and quota.")
cards = []
for i in range(2):
    name = torch.cuda.get_device_name(i)
    x = torch.ones((128, 128), device=f'cuda:{i}')
    if 'T4' not in name or (x @ x).mean().item() != 128:
        raise RuntimeError("Dual T4 validation failed")
    cards.append(dict(device=i, model=name, matmul=True))
print(cards)
Path("devices.json").write_text(json.dumps(cards))
"""

TRANSCRIBE = """
import base64, hashlib, io, wave
from transformers import WhisperProcessor, WhisperForConditionalGeneration
raw = base64.b64decode(fixture)
with wave.open(io.BytesIO(raw)) as stream:
    audio = np.frombuffer(stream.readframes(stream.getnframes()), '<i2').astype('float32') / 32768
model_id = "openai/whisper-small"
rev = "973afd24965f72e36ca33b3055d56a652f456b4d"
processor = WhisperProcessor.from_pretrained(model_id, revision=rev)
model = WhisperForConditionalGeneration.from_pretrained(
    model_id, revision=rev, use_safetensors=True).to("cuda:0").eval()
with torch.inference_mode():
    features = processor(audio, sampling_rate=16000, return_tensors='pt').input_features
    tokens = model.generate(features.to("cuda:0"), language="zh", task="transcribe", max_new_tokens=96)
text = processor.batch_decode(tokens, skip_special_tokens=True)[0].strip()
print(text)
Path("asr.json").write_text(json.dumps(dict(sha256=hashlib.sha256(raw).hexdigest(),
    text=text, cards=cards, model=model_id, review_required=True)))
"""


def build(raw, owner, output, public_hash=None):
    key = hashlib.sha256(raw).hexdigest()
    if key != (public_hash or FIXTURE):
        raise ValueError("Public benchmark fingerprint mismatch")
    # Only canonical 16k PCM. Reject hidden metadata and oversized payloads.
    with wave.open(io.BytesIO(raw)) as f:
        if f.getparams()[:3] != (1, 2, 16000) or not 4000 <= f.getnframes() <= 16000 * 30:
            raise ValueError("Use 16 kHz mono PCM16 for 0.25 to 30 seconds")
        pcm = f.readframes(f.getnframes())
    buf = io.BytesIO()
    with wave.open(buf, "wb") as stream:
        stream.setparams((1, 2, 16000, 0, "NONE", "NONE"))
        stream.writeframes(pcm)
    if raw != buf.getvalue():
        raise ValueError("Use a clean WAV without metadata")
    if not re.fullmatch(r"[a-zA-Z0-9_-]+", owner):
        raise ValueError("Invalid Kaggle username")
    if output.resolve().is_relative_to(Path(__file__).resolve().parents[2]):
        raise ValueError("Use a fresh directory outside the repository")
    shore = Path(__file__).with_name("shore.py").read_text(encoding="utf8")
    source = [CHECK, shore.split("if __name__ ==")[0] + "\nrun()\n",
              "fixture = " + repr(base64.b64encode(raw).decode()) + "\n" + TRANSCRIBE]
    cells = [dict(cell_type="code", execution_count=None, metadata={}, outputs=[],
                  source=s.splitlines(True)) for s in source]
    notebook = dict(cells=cells, nbformat=4, nbformat_minor=4, metadata={})
    meta = dict(id=owner + "/uploadsoul-voice-benchmark", title="UploadSoul Voice Benchmark",
                code_file="benchmark.ipynb", language="python", kernel_type="notebook",
                enable_gpu=True, machine_shape="NvidiaTeslaT4", is_private=True,
                enable_internet=True, docker_image_pinning_type="latest")
    output.mkdir(parents=True, exist_ok=False)
    for filename, data in [("benchmark.ipynb", notebook), ("kernel-metadata.json", meta)]:
        (output / filename).write_text(json.dumps(data), encoding="utf8")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("fixture", type=Path)
    parser.add_argument("owner")
    parser.add_argument("output", type=Path)
    parser.add_argument("--public-audio-sha256", type=str.lower,
                        help="Bind the job to one approved public WAV. Never use family media.")
    args = parser.parse_args()
    with args.fixture.open("rb") as f:
        build(f.read(1_000_000), args.owner, args.output, args.public_audio_sha256)
