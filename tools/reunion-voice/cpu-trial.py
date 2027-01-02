"""Offline ONLY. Synthetic prompt, non-commercial ZipVoice comparison. No network."""
import os
import time
import wave
from pathlib import Path
import numpy as np
import sherpa_onnx as so

root = Path(os.getenv("REUNION_VOICE", Path(__file__).resolve().parents[3] / "tmp" / "voice-runtime"))
out = root.parent.parent / "outputs" / "cpu-trial"
out.mkdir(exist_ok=True, parents=True)
zh = root / "vits-icefall-zh-aishell3"
z = root / "sherpa-onnx-zipvoice-distill-int8-zh-en-emilia"
prompt = "今天外头风大，你出门的时候，记着多穿一件衣服。"
line = "来，坐这儿。茶还热着呢，咱俩慢慢聊。"

def save(name, audio):
    pcm = np.asarray(audio.samples)
    if not pcm.size or not np.isfinite(pcm).all():
        raise ValueError("no audio")
    with wave.open(str(out / (name + ".wav")), "wb") as f:
        f.setparams((1, 2, audio.sample_rate, 0, "NONE", "NONE"))
        f.writeframes((np.clip(pcm,-1,1)*32767).astype("<i2").tobytes())
    print(name, "sample rate", audio.sample_rate, "duration", round(len(pcm)/audio.sample_rate,2), flush=True)

def tts(**model):
    return so.OfflineTts(so.OfflineTtsConfig(model=so.OfflineTtsModelConfig(
        **model, num_threads=3, provider="cpu")))

base = tts(vits=so.OfflineTtsVitsModelConfig(model=str(zh/"model.onnx"),
        lexicon=str(zh/"lexicon.txt"), tokens=str(zh/"tokens.txt")))
ref = base.generate(prompt, sid=124, speed=.97)
save("01-reference",ref)
save("02-neutral",base.generate(line,sid=46))
del base
start = time.perf_counter()
clone = tts(zipvoice=so.OfflineTtsZipvoiceModelConfig(
    tokens=str(z/"tokens.txt"), encoder=str(z/"encoder.int8.onnx"),
    decoder=str(z/"decoder.int8.onnx"), vocoder=str(root/"vocos_24khz.onnx"),
    data_dir=str(z/"espeak-ng-data"),lexicon=str(z/"lexicon.txt")))
print("cold init",round(time.perf_counter()-start,2), flush=True)
for steps in (4,8):
    start = time.perf_counter()
    audio=clone.generate(line,prompt_text=prompt,prompt_samples=ref.samples,
                         sample_rate=ref.sample_rate,speed=1.,num_steps=steps)
    print("cpu seconds",round(time.perf_counter()-start,2),flush=True)
    save("03-zipvoice-"+str(steps),audio)
