"""Generate a synthetic Mandarin benchmark using existing local VITS assets only."""
import argparse
from pathlib import Path
import wave

import numpy as np
import sherpa_onnx as so

from kaggle_voice import REFERENCE
from review_voice import REPO, ROOT, digest


def generate(dest):
    if dest.resolve().is_relative_to(REPO):
        raise ValueError("Choose a private folder outside the repository")
    zh = ROOT / "vits-icefall-zh-aishell3"
    model = so.OfflineTtsVitsModelConfig(model=str(zh / "model.onnx"),
                                         lexicon=str(zh / "lexicon.txt"),
                                         tokens=str(zh / "tokens.txt"))
    voice = so.OfflineTts(so.OfflineTtsConfig(
        model=so.OfflineTtsModelConfig(vits=model, num_threads=2)))
    audio = voice.generate(REFERENCE, sid=5, speed=.90)
    pcm = np.asarray(audio.samples)
    signal = np.pad(np.interp(np.arange(0, len(pcm), audio.sample_rate / 16000),
                              np.arange(len(pcm)), pcm), (4000, 8000))
    with dest.open("xb") as out, wave.open(out, "wb") as f:
        f.setparams((1, 2, 16000, 0, "NONE", "NONE"))
        f.writeframes((np.clip(signal, -1, 1) * 32767).astype("<i2").tobytes())
    print(digest(dest.read_bytes()))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("dest", type=Path)
    generate(parser.parse_args().dest)
