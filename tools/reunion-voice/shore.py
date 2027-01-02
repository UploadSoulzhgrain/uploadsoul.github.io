"""Isolated speech cleanup. No network, audio files, or trained weights in self-test.
For a manual local trial pass two 24 kHz mono PCM16 files, target and noise only.
Install torch and numpy in a separate environment. Never overwrite an input.
"""
import json
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
import wave
import sys

import numpy as np
import torch

RATE = 24000


def reduce_noise(clip, ambience, strength):
    """Estimate a per-bin noise floor from a nearby speech-free interval."""
    window = torch.hann_window(960, device=clip.device)
    spec = dict(n_fft=960, hop_length=240, window=window)
    x = torch.stft(clip, **spec, return_complex=True)
    noise = torch.stft(ambience, **spec, return_complex=True)
    floor = noise.abs().square().mean(dim=-1, keepdim=True).clamp_min(1e-11)
    power = torch.nn.functional.avg_pool1d(
        x.abs().square().unsqueeze(0), 5, stride=1, padding=2, count_include_pad=False
    ).squeeze(0)
    # Soft floor, no hard gating of quiet syllables. A low-frequency rolloff
    # attenuates mechanical rumble to protect lower male vocal registers.
    gain = (power / (power + strength * floor)).clamp_min(.20)
    hz = torch.arange(x.shape[0], device=x.device) * (RATE / 960)
    gain *= (hz.square() / (hz.square() + 58**2)).unsqueeze(-1)
    return torch.istft(x * gain, **spec, length=clip.numel())


def read_pcm(filename, min_duration):
    with wave.open(filename, 'rb') as f:
        if (f.getnchannels(), f.getframerate(), f.getsampwidth()) != (1, RATE, 2):
            raise ValueError("Use mono, 24000 Hz, PCM16 WAV.")
        if not min_duration * RATE <= f.getnframes() <= 60 * RATE:
            raise ValueError("Check duration, maximum 60 seconds.")
        samples = np.frombuffer(f.readframes(f.getnframes()), dtype='<i2')
        return torch.from_numpy(samples.astype('float32') / 32768)


def test_signal():
    # An amplitude-modulated harmonic test sweep with gaps, not human speech.
    t = torch.arange(8 * RATE, dtype=torch.float32) / RATE
    phase = 2 * torch.pi * (112 * t + 8 * t**2)
    amp = .095 * torch.relu(torch.sin(9 * t)) ** .35
    clean = amp * (torch.sin(phase) + .7 * torch.sin(3 * phase) + .28 * torch.sin(11 * phase))
    gen = torch.Generator().manual_seed(881)
    def noise():
        return .055 * torch.sin(2 * torch.pi * 40 * t) + .021 * torch.randn(t.shape, generator=gen)
    return clean, clean + noise(), noise()[:RATE]


def run():
    manual = len(sys.argv) == 4 and sys.argv[1] == '--local'
    if manual:
        clean = None
        x, room = read_pcm(sys.argv[2], .25), read_pcm(sys.argv[3], .2)
    else:
        clean, x, room = test_signal()
    count = torch.cuda.device_count()

    def trial(index):
        device = torch.device('cuda:' + str(index % count) if count else 'cpu')
        strength = [1.0, 3.2][index]
        y = reduce_noise(x.to(device), room.to(device), strength).cpu()
        assert y.numel() == x.numel() and torch.isfinite(y).all()
        report = dict(device=str(device), strength=strength, samples=y.numel())
        if count:
            report.update(model=torch.cuda.get_device_name(device),
                          memory_mib=torch.cuda.get_device_properties(device).total_memory // 1048576)
        if clean is not None:
            improvement = 10 * torch.log10((x - clean).square().mean() / (y - clean).square().mean())
            report['synthetic_noise_improvement_db'] = round(improvement.item(), 2)
        else:
            path = Path('voice-' + ('light' if index == 0 else 'medium') + '.wav')
            with path.open('xb') as out, wave.open(out, 'wb') as f:
                f.setparams((1, 2, RATE, 0, 'NONE', 'not compressed'))
                f.writeframes((32767 * y.clamp(-1, 1).numpy()).astype('<i2').tobytes())
        return report

    with ThreadPoolExecutor(max_workers=2) as pool:
        report = dict(mode='local' if manual else 'synthetic', gpu_count=count,
                      trials=list(pool.map(trial, range(2))))
    print(json.dumps(report))
    if not manual:
        Path('shore-check.json').write_text(json.dumps(report, indent=2), encoding='utf8')


if __name__ == '__main__':
    run()
