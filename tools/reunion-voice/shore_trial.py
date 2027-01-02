"""Synthetic, noncommercial comparison. Run after cpu-trial.py. No network."""
import json
import time
import wave
from pathlib import Path
import numpy as np
import sherpa_onnx as so

root = Path(__file__).resolve().parents[3]
models = root / "tmp/voice-runtime"
out = root / "outputs/shore-trial"
rate = 24000


def read(name):
    with wave.open(str(root / "outputs/cpu-trial" / name)) as f:
        x = np.frombuffer(f.readframes(f.getnframes()), "<i2") / 32768
        return np.interp(np.arange(0, len(x), f.getframerate()/rate), np.arange(len(x)), x)


def save(name, x):
    with wave.open(str(out / (name + ".wav")), "wb") as f:
        f.setparams((1, 2, rate, 0, "NONE", "NONE"))
        f.writeframes((np.clip(x, -1, 1)*32767).astype("<i2").tobytes())


def clean(x, noise):
    win = np.sqrt(np.hanning(960))
    def spectrum(y):
        frames = np.lib.stride_tricks.sliding_window_view(np.pad(y, 960), 960)[::240]
        return np.fft.rfft(frames * win)
    s = spectrum(x)
    floor = np.mean(abs(spectrum(noise))**2, axis=0)
    power = np.mean(np.lib.stride_tricks.sliding_window_view(
        np.pad(abs(s)**2, ((2, 2), (0, 0)), mode="edge"), 5, axis=0), axis=-1)
    gain = np.maximum(.22, power / (power + floor*2 + 1e-12))
    hz = np.fft.rfftfreq(960, 1/rate)
    gain *= hz**2 / (hz**2 + 58**2)
    y = np.zeros(len(x)+1920)
    for i, frame in enumerate(np.fft.irfft(s * gain)):
        y[i*240:i*240+960] += frame * win / 2
    return y[960:-960]


def split_turns(mix):
    """Find a long pause between two turns. Return candidates, never identities."""
    n = rate // 50
    blocks = mix[:len(mix)//n*n].reshape(-1, n)
    # Ignore wind rumble and the highest noise bands for activity decisions.
    bins = abs(np.fft.rfft(blocks * np.hanning(n)))[:, 3:68]
    score = np.max(bins, axis=1)
    active = np.flatnonzero(score > 2.2 * np.percentile(score, 15))
    if len(active) < 2:
        raise ValueError("No reliable speech")
    i = np.argmax(np.diff(active))
    a, b = active[i], active[i+1]
    if b-a < 25 or i < 5 or len(active)-i < 6:
        raise ValueError("Review manually: no clear turn boundary")
    return (a+1)*n, b*n


def listening_page():
    groups = [
        ("01　两人轮流说话", [("conversation", "模拟对话"), ("turn-1", "自动切分 · 前一人"),
                            ("turn-2", "自动切分 · 后一人")]),
        ("02　同一句参考音", [("noisy", "带噪"), ("restored", "降噪后"), ("original", "无噪声对照")]),
        ("03　用三种参考音克隆同一句话", [("clone-noisy", "带噪参考"), ("clone-restored", "降噪参考"),
                                          ("clone-original", "无噪声参考")])]
    html = """<!doctype html><html lang="zh"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>UploadSoul · 声音试听</title><style>
body{margin:40px auto;padding:0 18px;max-width:920px;background:#f4f2ec;color:#163c37;font:16px/1.65 system-ui}
section{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(245px,100%),1fr));gap:12px}
label{background:white;padding:16px;border-radius:16px}audio{width:100%;display:block;margin-top:14px}
h2{font-size:19px;margin:32px 0 12px}small{color:#536d69}</style>
<b>UploadSoul　/　语音实验</b><h1>听听参考音如何影响克隆</h1>
<p>全部为合成素材。先听两人轮流说话，再比较同一段声音降噪前后的区别。最后三条均使用 ZipVoice 8 步合成。</p>
<small>自动切分只找停顿。为保证公平，降噪和克隆使用同一个已知区间。没有使用家人录音。</small>"""
    for title, rows in groups:
        html += f"<h2>{title}</h2><section>"
        for filename, label in rows:
            html += f'<label>{label}<audio controls preload="metadata" src="{filename}.wav"></audio></label>'
        html += "</section>"
    (out / "index.html").write_text(html + "</html>", encoding="utf8")


def run():
    out.mkdir(exist_ok=True)
    a = read("02-neutral.wav")
    b = read("01-reference.wav")
    b *= .22 / max(abs(b))
    a *= .7 / max(abs(a))
    # Ground truth is only used for the controlled noise comparison.
    start = len(a) + rate
    mix = np.concatenate([a, np.zeros(rate), b])
    t = np.arange(len(mix))/rate
    mix += .03*np.sin(2*np.pi*42*t) + np.random.default_rng(18).normal(0, .012, len(t))
    pause_start, pause_end = split_turns(mix)
    cut = (pause_start + pause_end)//2
    save("turn-1", mix[:cut])
    save("turn-2", mix[cut:])
    print("split", round(cut/rate, 3), "in expected gap", len(a) < cut < start)
    raw = mix[start:]
    restored = clean(raw, mix[len(a):start])
    report = {}
    save("conversation", mix)
    for name, x in [("original", b), ("noisy", raw), ("restored", restored)]:
        save(name, x)
        if name != "original":
            report[name+"_snr_db"] = round(float(10*np.log10(np.sum(b*b)/np.sum((x-b)**2))), 2)
    print(report, flush=True)
    z = models / "sherpa-onnx-zipvoice-distill-int8-zh-en-emilia"
    model = so.OfflineTtsZipvoiceModelConfig(
        tokens=str(z/"tokens.txt"), encoder=str(z/"encoder.int8.onnx"),
        decoder=str(z/"decoder.int8.onnx"), vocoder=str(models/"vocos_24khz.onnx"),
        data_dir=str(z/"espeak-ng-data"), lexicon=str(z/"lexicon.txt"))
    engine = so.OfflineTts(so.OfflineTtsConfig(model=so.OfflineTtsModelConfig(
        zipvoice=model, num_threads=3, provider="cpu")))
    for name, x in [("noisy", raw), ("restored", restored), ("original", b)]:
        start_time = time.monotonic()
        result = engine.generate("来，坐这儿。茶还热着呢，咱俩慢慢聊。",
            prompt_text="今天外头风大，你出门的时候，记着多穿一件衣服。",
            prompt_samples=x.astype("float32"), sample_rate=rate, speed=1., num_steps=8)
        seconds = time.monotonic()-start_time
        assert result.sample_rate == rate and np.isfinite(result.samples).all() and len(result.samples)
        save("clone-"+name, result.samples)
        report[name] = dict(seconds=round(seconds, 2), duration=round(len(result.samples)/rate, 2))
        print(name, report[name], flush=True)
    (out/"metrics.json").write_text(json.dumps(report, indent=2))
    listening_page()


if __name__ == "__main__":
    run()
