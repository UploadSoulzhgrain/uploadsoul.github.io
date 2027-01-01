"""Loopback-only inference helpers for the UploadSoul family preview. No uploads or request logs."""
import base64
import io
import json
import os
import threading
import wave
from pathlib import Path
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import numpy as np
import sherpa_onnx as so

ROOT = Path(os.getenv("REUNION_VOICE", "C:/UploadSoul/tmp/voice-runtime"))
STT = ROOT / "sherpa-onnx-sense-voice-zh-en-ja-ko-yue-int8-2024-07-17"
TTS = ROOT / "vits-icefall-zh-aishell3"
asr = so.OfflineRecognizer.from_sense_voice(
    model=str(STT/"model.int8.onnx"), tokens=str(STT/"tokens.txt"),
    num_threads=3, language="zh", use_itn=True)
tts = so.OfflineTts(so.OfflineTtsConfig(model=so.OfflineTtsModelConfig(
    vits=so.OfflineTtsVitsModelConfig(model=str(TTS/"model.onnx"),
        lexicon=str(TTS/"lexicon.txt"), tokens=str(TTS/"tokens.txt")),
    num_threads=3), rule_fsts=",".join(str(TTS / f"{k}.fst") for k in ["phone", "date", "number"])))
vision_ready = (ROOT / "face.task").is_file() and (ROOT / "person.tflite").is_file()
tts_lock, asr_lock, photo_lock = threading.Lock(), threading.Lock(), threading.Lock()


def transcribe(raw):
    with wave.open(io.BytesIO(raw)) as wav:
        if wav.getsampwidth() != 2 or wav.getnchannels() != 1 or wav.getframerate() != 16000:
            raise ValueError("16kHz mono PCM required")
        audio = np.frombuffer(wav.readframes(16000 * 35), dtype="<i2").astype(np.float32) / 32768
    if len(audio) < 1600 or np.max(abs(audio)) < .009:
        return {"text": ""}
    stream = asr.create_stream()
    stream.accept_waveform(16000, audio)
    with asr_lock:
        asr.decode_stream(stream)
    return {"text": stream.result.text.strip()}


def speak(payload):
    text = str(payload["text"]).strip()[:260].replace("AI", "诶爱")
    rate = max(.7, min(1.35, float(payload.get("rate", 1))))
    speed = rate * {"happy": 1.05, "thoughtful": .92, "calm": .95}.get(payload.get("emotion"), 1)
    sid = int(payload.get("speaker", 0))
    if not 0 <= sid < tts.num_speakers or not text:
        raise ValueError("invalid voice")
    with tts_lock:
        result = tts.generate(text, sid=sid, speed=speed)
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wav:
        wav.setparams((1, 2, result.sample_rate, 0, "NONE", "NONE"))
        wav.writeframes((np.clip(result.samples, -1, 1)*32767).astype("<i2").tobytes())
    return buf.getvalue()


def portrait(raw):
    import mediapipe as mp
    from PIL import Image, ImageOps
    from mediapipe.tasks.python import vision, BaseOptions
    with Image.open(io.BytesIO(raw)) as src:
        if src.width*src.height > 32000000:
            raise ValueError("too large")
        src.thumbnail((1300, 1500))
        rgba = ImageOps.exif_transpose(src).convert("RGBA")
    inp = mp.Image(image_format=mp.ImageFormat.SRGB, data=np.array(rgba.convert("RGB")))
    with vision.FaceLandmarker.create_from_options(vision.FaceLandmarkerOptions(
            base_options=BaseOptions(model_asset_path=str(ROOT/"face.task")), num_faces=2)) as engine:
        faces = engine.detect(inp).face_landmarks
    if len(faces) != 1:
        raise ValueError("need a single face")
    if rgba.getchannel("A").getextrema()[0] >= 250:
        with vision.ImageSegmenter.create_from_options(vision.ImageSegmenterOptions(
                base_options=BaseOptions(model_asset_path=str(ROOT/"person.tflite")),
                output_confidence_masks=True)) as segmenter:
            mask = segmenter.segment(inp).confidence_masks[0].numpy_view().copy().squeeze()
        rgba.putalpha(Image.fromarray((np.clip((mask-.2)*1.6, 0, 1)*255).astype("uint8")).resize(rgba.size))
    out = io.BytesIO()
    rgba.save(out, format="WEBP", quality=93)
    return {"src": "data:image/webp;base64," + base64.b64encode(out.getvalue()).decode(),
            "points": [[round(p.x, 6), round(p.y, 6), round(p.z, 6)] for p in faces[0]]}


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def send(self, body, code=200):
        audio = isinstance(body, bytes)
        data = body if audio else json.dumps(body, ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Type", "audio/wav" if audio else "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        if self.path == "/health":
            self.send({"asr": True, "tts": True, "portrait": vision_ready, "speakers": tts.num_speakers})
        else:
            self.send({}, 404)

    def do_POST(self):
        if self.headers.get("Origin") or self.headers.get("Host") != "127.0.0.1:8765":
            return self.send({}, 403)
        size = int(self.headers.get("Content-Length", "0"))
        limit = {"/portrait": 13000000, "/tts": 4096, "/asr": 1200000}.get(self.path, 0)
        if not 0 < size <= limit:
            return self.send({}, 413)
        try:
            raw = self.rfile.read(size)
            if self.path == "/portrait":
                with photo_lock:
                    result = portrait(raw)
            elif self.path == "/asr":
                result = transcribe(raw)
            else:
                result = speak(json.loads(raw))
            self.send(result)
        except (BrokenPipeError, ConnectionResetError):
            pass
        except Exception as exc:
            print(self.path, type(exc).__name__, flush=True)
            self.send({"error": "invalid input or unavailable model"}, 422)


if __name__ == "__main__":
    ThreadingHTTPServer(("127.0.0.1", 8765), Handler).serve_forever()
