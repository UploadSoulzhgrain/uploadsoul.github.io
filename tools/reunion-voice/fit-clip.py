"""Fit a face track from the selected region of a private clip. No network access."""
import argparse
import json
import math
import os
from pathlib import Path
import statistics
import subprocess

import mediapipe as mp
from mediapipe.tasks.python import vision, BaseOptions
import numpy as np

root = Path(__file__).resolve().parents[3]
runtime = Path(os.getenv("REUNION_VOICE", root / "tmp/voice-runtime"))
parser = argparse.ArgumentParser()
parser.add_argument("file", type=Path)
parser.add_argument("--region", nargs=4, type=int, metavar=("LEFT", "TOP", "WIDTH", "HEIGHT"), required=True)
parser.add_argument("--start", type=float, default=0.0)
parser.add_argument("--seconds", type=float, default=5.0)
parser.add_argument("--frame", type=int)
parser.add_argument("--name", default="视频形象")
parser.add_argument("--output", type=Path, default=root / "family-local/active.json")
args = parser.parse_args()
x, y, w, h = args.region
if min(x, y, args.start) < 0 or min(w, h) < 80 or w*h > 4000000 or not 0 < args.seconds <= 15:
    parser.error("Choose a valid face region and a 1–15 second sample.")
fps = 8
cmd = ["ffmpeg", "-loglevel", "error", "-nostdin", "-ss", str(args.start), "-i", str(args.file),
       "-t", str(args.seconds), "-an", "-vf", f"fps={fps},crop={w}:{h}:{x}:{y}:exact=1",
       "-pix_fmt", "rgb24", "-f", "rawvideo", "pipe:1"]
opts = vision.FaceLandmarkerOptions(base_options=BaseOptions(model_asset_path=str(runtime/"face.task")),
                                    num_faces=2, output_facial_transformation_matrixes=True)
track, best, selected = [], math.inf, None
with vision.FaceLandmarker.create_from_options(opts) as model, subprocess.Popen(cmd, stdout=subprocess.PIPE) as video:
    for idx in range(math.ceil(args.seconds*fps)+1):
        raw = video.stdout.read(w*h*3)
        if len(raw) != w*h*3:
            break
        pixels = np.frombuffer(raw, np.uint8).reshape((h,w,3))
        result = model.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=pixels.copy()))
        if len(result.face_landmarks) != 1:
            continue
        pts = result.face_landmarks[0]
        r = result.facial_transformation_matrixes[0]
        yaw = math.atan2(r[0,2], r[2,2])
        pitch = math.atan2(r[1,2], r[2,2])
        roll = math.atan2(r[1,0], r[0,0])
        width = max(.001, pts[454].x - pts[234].x)
        opening = abs(pts[14].y-pts[13].y)*h/(width*w)
        track.append([idx, yaw, pitch, roll])
        score = abs(yaw)+.5*abs(roll)+2*opening
        if (args.frame is None and score < best) or args.frame == idx:
            best, selected = score, idx
    if video.wait() != 0:
        raise SystemExit("Could not read the requested clip.")
if selected is None:
    raise SystemExit("No single face found. Check the region or frame.")
# Only retain smooth, relative movement. Do not infer a person's habits from a single clip.
motion = []
for k in (1,2,3):
    values = np.interp(np.arange(track[-1][0]+1), [s[0] for s in track], [s[k] for s in track])
    samples = np.convolve(np.pad(values, 2, "edge"), [.1,.2,.4,.2,.1], mode="valid")
    motion.append([round(float(v - statistics.median(samples)), 5) for v in samples])
print("Fitted",len(track),"frames. Selected",selected,"of",track[-1][0]+1,"(8 fps).")
# Reuse the live photo pipeline on the original frame, with no generative enhancement.
os.environ["REUNION_VOICE"] = str(runtime)
from server import portrait
frame = subprocess.check_output(cmd[:cmd.index("-vf")]+["-vf",cmd[cmd.index("-vf")+1]+f",select=eq(n\\,{selected})",
    "-frames:v","1","-c:v","png","-f","image2pipe","pipe:1"])
asset = portrait(frame)
asset.update({"name":args.name[:18],"track":list(zip(*motion)), "fps":fps, "frame":selected})
args.output.parent.mkdir(parents=True, exist_ok=True)
with args.output.open("x",encoding="utf-8") as out:
    json.dump(asset, out, ensure_ascii=False, separators=(",",":"))
print("Saved outside web assets:",args.output)
