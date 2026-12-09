# Say these words in this voice: reads {"text", "voice_file", "out_file"} as JSON on stdin, writes a 48 kHz wav with
# LuxTTS (https://github.com/ysharma3501/LuxTTS, unchanged), prints {"out_file", "seconds_of_audio", "load_s", "speak_s"}.
import contextlib, json, os, sys, time

# Where LuxTTS and its downloaded model are on this computer; a run may start with another home folder and no PYTHONPATH.
sys.path.insert(0, os.environ.get('LUXTTS_HOME', '/Users/brianakhtar/dev/LuxTTS'))
os.environ.setdefault('HF_HOME', '/Users/brianakhtar/.cache/huggingface')
os.environ.setdefault('HF_HUB_OFFLINE', '1')

ask = json.load(sys.stdin)
with contextlib.redirect_stdout(sys.stderr):  # LuxTTS prints progress; keep stdout for the answer
    # transformers imports torchcodec only to test whether an input is its decoder; LuxTTS hands it an array. On this Mac
    # the torchcodec it finds (Anaconda's 0.14.0) loads with neither torch 2.8 nor FFmpeg 8, so tell transformers it is absent.
    import transformers.utils.import_utils as import_utils
    import_utils._torchcodec_available = False
    import soundfile
    from zipvoice.luxvoice import LuxTTS

    started = time.time()
    lux = LuxTTS('YatharthS/LuxTTS', device='mps')
    loaded = time.time()
    voice = lux.encode_prompt(ask['voice_file'], rms=0.01)
    wav = lux.generate_speech(ask['text'], voice, num_steps=4).numpy().squeeze()
    soundfile.write(ask['out_file'], wav, 48000)
    spoken = time.time()

print(json.dumps({"out_file": ask['out_file'], "seconds_of_audio": round(len(wav) / 48000, 2),
                  "load_s": round(loaded - started, 2), "speak_s": round(spoken - loaded, 2)}))
