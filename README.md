# Voithos

Voithos is a local, Windows-first voice input application. The voice pipeline
uses FFmpeg for microphone capture and `whisper-cli` for local transcription.

## Prerequisites

- Windows with Node.js installed.
- FFmpeg available on `PATH`, or its executable path in the configuration.
- A `whisper-cli.exe` build. The configured path must point to the executable,
  not to a command shim.
- The Whisper `base.en` model file, `ggml-base.en.bin`.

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
  "micDevice": "Microphone (REPLACE WITH EXACT DEVICE NAME)"
}
```

`ffmpegPath` may be the bare command `ffmpeg` when it is on `PATH`. Paths that
contain a directory separator, such as the Whisper executable and model paths
above, are resolved relative to `config.json` when they are not absolute. Keep
all four properties; each must be a non-empty string. `config.json` is
git-ignored, so machine-specific settings stay local.

## Run

After configuring `config.json` and placing the model at the configured path,
start the interactive voice input loop from the project root:

```powershell
npm run dev
```

Press Enter to begin recording and press Enter again to stop and transcribe.
Voithos prints the transcript and stop-to-transcript delay, then returns to the
idle prompt. Press Ctrl+C to stop the active process and exit.
