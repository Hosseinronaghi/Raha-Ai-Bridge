"""Optional offline speech process. Audio and transcripts use anonymous pipes."""
import io
import os
import sys
os.environ["HF_HUB_DISABLE_TELEMETRY"] = "1"
if len(sys.argv) > 1 and sys.argv[1] != "install":
    os.environ["HF_HUB_OFFLINE"] = "1"


def synth(text):
    import av
    import ctypes as c
    import espeakng_loader as engine
    import numpy as np

    lib = engine.load_library()
    rate = lib.espeak_Initialize(2, 0, os.fsencode(os.path.dirname(engine.get_data_path())), 0)
    if rate <= 0 or lib.espeak_SetVoiceByName(b"fa") != 0:
        raise RuntimeError("Persian voice is unavailable")
    lib.espeak_SetParameter(1, int(os.getenv("RAHA_SPEECH_SPEED", "155")), 0)
    parts = []

    @c.CFUNCTYPE(c.c_int, c.POINTER(c.c_short), c.c_int, c.c_void_p)
    def copy(samples, count, events):
        if samples and count:
            parts.append(c.string_at(samples, count * 2))
        return 0

    lib.espeak_SetSynthCallback(copy)
    import re
    text = re.sub(r"https?://\S+", " پیوند ", text)
    text = text.translate(str.maketrans("يك۰۱۲۳۴۵۶۷۸۹", "یک0123456789"))
    data = text[:1800].encode() + b"\0"
    if lib.espeak_Synth(data, c.c_size_t(len(data)), 0, 1, 0, 1, None, None):
        raise RuntimeError("Speech synthesis failed")
    lib.espeak_Synchronize()
    lib.espeak_Terminate()
    if not parts:
        raise RuntimeError("No audio")
    pcm = np.frombuffer(b"".join(parts), dtype=np.int16).reshape(1, -1)
    output = io.BytesIO()
    with av.open(output, mode="w", format="mp3") as file:
        stream = file.add_stream("libmp3lame", rate=rate)
        stream.layout = "mono"
        frame = av.AudioFrame.from_ndarray(pcm, format="s16", layout="mono")
        frame.sample_rate = rate
        for packet in stream.encode(frame):
            file.mux(packet)
        for packet in stream.encode():
            file.mux(packet)
    return output.getvalue()


def transcribe(data):
    import av
    import numpy as np
    from faster_whisper import WhisperModel
    chunks = []
    size = 0
    with av.open(io.BytesIO(data), format="ogg", mode="r") as src:
        converter = av.AudioResampler(format="s16", layout="mono", rate=16000)
        for frame in src.decode(audio=0):
            for part in converter.resample(frame):
                size += part.samples
                if size > 300 * 16000:
                    raise ValueError("Voice too long")
                chunks.append(part.to_ndarray().ravel())
    pcm = np.concatenate(chunks).astype(np.float32) / 32768.0
    peak = np.max(np.abs(pcm))
    if peak < 0.0008:
        return b""
    pcm = np.clip(pcm * min(6.0, 0.90 / peak), -1, 1)
    model = WhisperModel(os.environ.get("RAHA_WHISPER", "small"), device="cpu", compute_type="int8", local_files_only=True)
    segments, info = model.transcribe(pcm, language="fa", beam_size=5, vad_filter=False, initial_prompt=os.getenv("RAHA_SPEECH_WORDS") or None, condition_on_previous_text=False, temperature=0.0)
    if info.duration > 300:
        raise ValueError("Voice too long")
    return " ".join(s.text.strip() for s in segments if s.no_speech_prob < 0.8 or s.avg_logprob > -0.7).strip().replace("ي","ی").replace("ك","ک").encode()


if __name__ == "__main__":
    if sys.argv[1] == "install":
        from faster_whisper import WhisperModel
        WhisperModel(os.environ.get("RAHA_WHISPER", "small"), device="cpu", compute_type="int8")
    elif sys.argv[1] == "tts":
        sys.stdout.buffer.write(synth(sys.stdin.buffer.read().decode()))
    elif sys.argv[1] == "stt":
        output = os.dup(1)
        os.dup2(2, 1)
        os.write(output, transcribe(sys.stdin.buffer.read()))
        os.close(output)
