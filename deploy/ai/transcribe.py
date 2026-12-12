"""One local, bounded transcription. Input is a stream, never a path from the browser."""
import io
import os
import sys
from typing import BinaryIO


def decode(raw):
    import av
    import numpy as np

    if raw.startswith(b"\x1aE\xdf\xa3"):
        fmt = "matroska"
    elif raw[4:8] == b"ftyp":
        fmt = "mov"
    elif raw.startswith(b"OggS"):
        fmt = "ogg"
    elif raw.startswith(b"RIFF") and raw[8:12] == b"WAVE":
        fmt = "wav"
    elif raw.startswith(b"ID3") or raw[:1] == b"\xff":
        fmt = "mp3"
    else:
        raise ValueError("format")
    # Не даём демультиплексору открывать внешние файлы и сетевые источники.
    with av.open(io.BytesIO(raw), format=fmt, options={"protocol_whitelist": "pipe"}) as src:
        resample = av.AudioResampler(format="s16", layout="mono", rate=16000)
        pcm = bytearray()

        def append(frame):
            for chunk in resample.resample(frame):
                pcm.extend(chunk.to_ndarray().tobytes())
                if len(pcm) > 2 * 3600 * 16000 * 2:
                    raise ValueError("duration")

        for frame in src.decode(audio=0):
            frame.pts = None
            append(frame)
        append(None)
        return np.frombuffer(pcm, np.int16).astype(np.float32) / 32768.0


def main(output: BinaryIO):
    from faster_whisper import WhisperModel

    directory = sys.argv[1]
    if not os.path.isdir(directory):
        raise ValueError("local model directory required")
    raw = sys.stdin.buffer.read(96 * 1024 * 1024 + 1)
    if len(raw) > 96 * 1024 * 1024:
        raise ValueError("size")
    audio = decode(raw)
    del raw
    if sys.argv[3:] == ["--measure"]:
        output.write(f"duration={len(audio) / 16000}\n".encode("ascii"))
    device = sys.argv[2]
    precision = "int8_float16" if device == "cuda" else "int8"
    model = WhisperModel(directory, device=device, compute_type=precision,
                         cpu_threads=4, local_files_only=True)
    segments, _ = model.transcribe(audio, language="ru", beam_size=3,
                                    vad_filter=True, condition_on_previous_text=False)
    for s in segments:
        if s.text.strip():
            minute, second = divmod(int(s.start), 60)
            line = f"[{minute:02d}:{second:02d}] {s.text.strip()}\n"
            output.write(line.encode("utf-8"))


if __name__ == "__main__":
    # Native libraries can print diagnostics directly to stdout.
    # Retain the original descriptor for the transcript only.
    with os.fdopen(os.dup(sys.stdout.fileno()), "wb") as output:
        os.dup2(sys.stderr.fileno(), sys.stdout.fileno())
        main(output)
