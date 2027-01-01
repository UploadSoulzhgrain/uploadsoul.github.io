"""Offline audition of short, mostly non-overlapping conversations. Does not guess identities."""
import argparse
import json
import math
from pathlib import Path
import subprocess
import wave
import numpy as np

RATE = 24000
STEP = RATE // 50


def read_clip(file):
    # A single short clip per run keeps peak working memory bounded.
    cmd = ["ffmpeg", "-v", "error", "-nostdin", "-i", str(file), "-map", "0:a:0",
           "-t", "181", "-vn", "-ac", "1", "-ar", str(RATE), "-f", "s16le", "-"]
    data = np.frombuffer(subprocess.check_output(cmd), dtype="<i2")
    if len(data) > RATE*180:
        raise SystemExit("Use a source clip no longer than three minutes.")
    return data


def segments(data):
    n = len(data)//STEP
    if n < 10:
        return []
    blocks = data[:n*STEP].astype(np.float32).reshape(-1,STEP)/32768
    levels = 10*np.log10(1e-12+np.mean(blocks**2,axis=1))
    if levels.max() < -65:
        return []
    # A quiet, distant voice can sit far below the near speaker. Prefer noise-relative gating.
    gate = max(-64, min(np.percentile(levels, 18)+5, np.percentile(levels, 97)-5))
    hot = np.flatnonzero(levels > gate)
    if not len(hot):
        return []
    groups = np.split(hot, np.flatnonzero(np.diff(hot)>15)+1)
    return [(max(0,int(g[0])-6)*STEP,min(n,int(g[-1])+8)*STEP)
            for g in groups if len(g)>=6 and g[-1]-g[0]>=8]


def save_audio(name,data):
    with wave.open(str(name),"wb") as out:
        out.setparams((1,2,RATE,0,"NONE","NONE"))
        out.writeframes(data.astype("<i2").tobytes())


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source",type=Path)
    parser.add_argument("output",type=Path,help="New private directory, outside the website")
    parser.add_argument("--ranges",type=Path,help="Optional reviewed time ranges, e.g. [[0.15,1.42],[2.2,4.6]] in seconds")
    args=parser.parse_args()
    dest=args.output.resolve()
    if dest.is_relative_to(Path(__file__).resolve().parents[2]):
        parser.error("Choose a private output folder outside the repository.")
    data=read_clip(args.source.resolve())
    if args.ranges:
        ranges=json.loads(args.ranges.read_text(encoding="utf-8-sig"))
        if not all(0 <= a < b <= len(data)/RATE for a,b in ranges):
            parser.error("Invalid time selection.")
        spans=[(round(a*RATE),round(b*RATE)) for a,b in ranges]
    else:
        spans=segments(data)
    if not spans:
        print("No usable segments detected. No samples written.")
        return
    dest.mkdir(parents=True, exist_ok=False)
    notes=[]
    parts=['<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>原声试听</title>',
           '<style>body{font:16px system-ui;margin:40px auto;width:min(90%,820px);color:#153f38;background:#f8f8f3}section{padding:18px 0;border-bottom:1px solid #cbd5d2}label{display:inline-grid;gap:8px;margin:12px 12px 0 0}audio{max-width:100%}</style>',
           '<h1>原声试听</h1><p>按时间排列。请逐段分辨说话人，跳过重叠、风声遮盖或身份不确定的片段。右侧只调整音量和低频，便于听清远处的声音。</p>']
    for i,(a,b) in enumerate(spans,1):
        name=f"{i:03d}"
        dry=dest/(name+"-dry.wav")
        wet=dest/(name+"-listen.wav")
        chunk=data[a:b]
        save_audio(dry,chunk)
        peak=max(1,int(np.abs(chunk.astype(np.int32)).max()))
        gain=max(0,min(20,20*math.log10(24000/peak)))
        subprocess.run(["ffmpeg","-nostdin","-v","error","-i",str(dry),"-af",
                        f"highpass=f=75,volume={gain:.3f}dB,alimiter=limit=0.95:level=false:latency=1",
                        "-c:a","pcm_s16le",str(wet)],check=True)
        notes.append({"id":name,"start":a/RATE,"end":b/RATE,"speaker":None,"reviewed":False})
        parts.append(f'<section><b>{name}　{a/RATE:.2f} – {b/RATE:.2f} 秒</b><br>'
                     f'<label>原声转码<audio preload="none" controls src="{dry.name}"></audio></label>'
                     f'<label>辅助试听<audio preload="none" controls src="{wet.name}"></audio></label></section>')
    (dest/"index.html").write_text(''.join(parts)+'</html>',encoding="utf-8")
    (dest/"cuts.json").write_text(json.dumps(notes,indent=2),encoding="utf-8")
    print("Unlabeled segments:",len(spans),"Review:",dest/"index.html")


if __name__=="__main__":
    main()
