# Voithos

Voithos is a local, Windows-first voice input application. The voice pipeline
uses FFmpeg for microphone capture and `whisper-cli` for local transcription.

## Prerequisites

- Windows with Node.js installed.
- FFmpeg available on `PATH`, or its executable path in the configuration.
- A `whisper-cli.exe` build. The configured path must point to the executable,
  not to a command shim.
- The Whisper `base.en` model file, `ggml-base.en.bin`.
- Ollama for local assistant responses (see [Local assistant model](#local-assistant-model)).

### Install or confirm FFmpeg

Install FFmpeg using your preferred Windows package manager or the official
FFmpeg download page: <https://ffmpeg.org/download.html>. Open a new terminal
after installation and confirm that FFmpeg is available:

```powershell
ffmpeg -version
```

If `ffmpeg` is not recognized, add the directory containing `ffmpeg.exe` to
`PATH`, or set `ffmpegPath` in `config.json` to the full path to `ffmpeg.exe`.

### Locate `whisper-cli.exe`

Set `whisperCliPath` to the full path to `whisper-cli.exe`. For the Shotcut
installation described by this project, the path is:

```text
C:\Program Files\Shotcut\whisper-cli.exe
```

If your copy is elsewhere, locate the executable and use its actual path. Do
not point this setting at a `.cmd` shim.

### Download the Whisper model

From the project root, create the model directory and download the English
base model:

```powershell
New-Item -ItemType Directory -Force models | Out-Null
Invoke-WebRequest `
  -Uri "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.en.bin" `
  -OutFile "models/ggml-base.en.bin"
```

The resulting file must be at `models/ggml-base.en.bin`. The `models/` directory
is git-ignored; the model is not committed to the repository.

## Configure the microphone and tools

From the project root, copy the example configuration:

```powershell
Copy-Item config.example.json config.json
```

Discover the exact DirectShow microphone device name with:

```powershell
ffmpeg -hide_banner -list_devices true -f dshow -i dummy
```

FFmpeg may print the device list and then exit with an error because `dummy` is
not a real input; use the listed audio device name. Copy it exactly into
`micDevice` in `config.json`, including any trailing spaces. Do not include
`audio=` in the setting; the recorder adds that prefix.

Edit `config.json` so its fields match your machine:

```json
{
  "ffmpegPath": "ffmpeg",
  "whisperCliPath": "C:\\Program Files\\Shotcut\\whisper-cli.exe",
  "whisperModelPath": "models/ggml-base.en.bin",
  "micDevice": "Microphone (REPLACE WITH EXACT DEVICE NAME)",
  "provider": "ollama",
  "ollamaBaseUrl": "http://127.0.0.1:11434",
  "ollamaModelTag": "qwen3.5:4b",
  "permittedApps": {
    "notepad": {
      "executablePath": "notepad.exe",
      "args": []
    }
  },
  "kokoroModelPath": "models/kokoro",
  "kokoroVoice": "bm_george"
}
```

`ffmpegPath` may be the bare command `ffmpeg` when it is on `PATH`. Paths that
contain a directory separator, such as the Whisper executable and model paths
above, are resolved relative to `config.json` when they are not absolute. The
four voice-input properties must be non-empty strings. Provider settings
must select `ollama` and include a valid HTTP(S) URL and non-empty model tag.
`permittedApps` is an optional map and defaults to empty; `config.example.json`
includes a Notepad example. `config.json` is git-ignored, so machine-specific
settings stay local.

## Local assistant model

Voithos uses Ollama's local HTTP API for assistant answers. Install Ollama for
Windows from <https://ollama.com/download/windows>, then open a new PowerShell
window and pull the example model:

```powershell
ollama pull qwen2.5:7b
ollama list
```

Keep Ollama running with its default local endpoint,
`http://127.0.0.1:11434`, or set `ollamaBaseUrl` in `config.json` to the HTTP(S)
base URL of your Ollama server. Set `ollamaModelTag` to the exact model tag
shown by `ollama list`; for the commands above, the value is `qwen2.5:7b`.
`provider` must be `ollama`. These are the same provider keys and values shown
in `config.example.json`.

Assistant requests are sent only to the configured Ollama endpoint. If Ollama
or the configured model is unavailable, Voithos reports an error; it does not
send prompts to a cloud provider or silently fall back to one. The model runs
locally, and no cloud account or API key is needed.

## Permitted application launches

Voithos recognizes only the narrow `open <alias>` and `launch <alias>` forms.
To allow another application, add an alias to `permittedApps` with its exact
executable path and a fixed argument array. For example:

```json
"permittedApps": {
  "notepad": {
    "executablePath": "notepad.exe",
    "args": []
  },
  "work editor": {
    "executablePath": "C:\\Tools\\Editor\\editor.exe",
    "args": ["--profile", "work"]
  }
}
```

The alias is the only user-selectable part of the launch request. Voithos starts
the configured executable with its configured arguments and does not use a
shell. Unlisted applications are declined, and arbitrary commands, command
arguments, or utterance text are never executed.

## Local Kokoro speech output

Install the ONNX model files locally. Python is only used here for the Hugging
Face download CLI; Voithos runs synthesis through its local `kokoro-js` and
ONNX Runtime dependencies:

```powershell
python -m pip install --upgrade huggingface_hub
New-Item -ItemType Directory -Force models/kokoro | Out-Null
hf download onnx-community/Kokoro-82M-v1.0-ONNX `
  --local-dir models/kokoro `
  --include config.json tokenizer.json tokenizer_config.json onnx/model_quantized.onnx
```

The quantized ONNX file is roughly 92 MB. Set `kokoroModelPath` to the local
folder containing `config.json` and `onnx/model_quantized.onnx`; by default it
is `models/kokoro`. The loader is local-only and reports an error instead of
downloading a model at runtime. Kokoro voice embeddings are included in the
installed `kokoro-js` package and are loaded from disk.

Set `kokoroVoice` to an included voice ID. The default, `bm_george`, is the
British male candidate. Other British voices include `bm_daniel`, `bm_fable`,
`bm_lewis`, `bf_alice`, `bf_emma`, `bf_isabella`, and `bf_lily`. To audition the
currently configured voice:

```powershell
npm run voice:preview
```

Change `kokoroVoice` in `config.json` and run the preview again to compare
voices. The preview and assistant speech use the same local model, voice, and
Windows playback path. If the preview reports a missing model, verify the
downloaded folder and configured path. If ONNX Runtime fails to load, run
`npm install` again and check that the `onnxruntime-node` native install step
completed; if playback fails, confirm Windows audio output is available.

The Kokoro-82M model and `kokoro-js` are Apache-2.0 licensed. Review the model
card and dependency licenses when redistributing model files or the app. Speech
generation and playback do not require a cloud speech service.

## Run

After configuring `config.json` and placing the model at the configured path,
start the interactive voice input loop from the project root:

```powershell
npm run dev
```

At startup, Voithos gives a time-appropriate spoken greeting using the selected
Kokoro voice, then displays the idle prompt. Press Enter to begin recording and
press Enter again to stop and transcribe.
Voithos prints the transcript and stop-to-transcript delay, then handles the
question or permitted app request before returning to the idle prompt. Press
Ctrl+C to cancel the active turn and stop.
