# Voithos

Voithos is a Windows-first, voice-controlled assistant built around a mostly
local pipeline. It records microphone audio with FFmpeg, transcribes speech
with `whisper-cli`, generates an answer with Ollama, Gemini, OpenAI, or an
OpenAI-compatible service, and speaks the answer with Kokoro text-to-speech.

The assistant can also launch explicitly permitted applications. It does not
run arbitrary shell commands.

## How the voice loop works

1. Start Voithos and wait for the spoken greeting and idle prompt.
2. Press **Enter** to begin recording.
3. Press **Enter** again to stop recording and transcribe.
4. Voithos prints the transcript, asks the selected assistant provider for an
   answer, and speaks the response.
5. Press **Ctrl+C** to cancel and exit.

Microphone capture, transcription, and speech output run locally. Assistant
answers are local when Ollama is selected and use the internet with cloud
providers. Optional Tavily search can provide current web information to any
selected assistant provider.

## Requirements

- Windows and Node.js (npm included).
- FFmpeg available on `PATH`, or its executable path in `config.json`.
- A `whisper-cli.exe` build (not a `.cmd` command shim).
- The Whisper `base.en` model file, `ggml-base.en.bin`.
- A Kokoro ONNX model downloaded into the configured model directory.
- One assistant provider configured: Ollama, Gemini, OpenAI, or an
  OpenAI-compatible service.
- Optional Tavily key (`TAVILY_API_KEY`) for live web search. Without it,
  ordinary assistant questions still work, but live-search requests report
  that the key is missing.

## Install dependencies

Open PowerShell in the project directory and install the Node.js dependencies:

```powershell
npm install
```

Python is only needed if you use the Hugging Face CLI instructions below to
download the Kokoro model.

## Install FFmpeg

Install FFmpeg using your preferred Windows package manager or the official
download page: <https://ffmpeg.org/download.html>. Open a new terminal and
confirm that it is available:

```powershell
ffmpeg -version
```

If the command is not recognized, add the directory containing `ffmpeg.exe` to
`PATH`, or set `ffmpegPath` in `config.json` to the full path to the executable.

## Install Whisper

Set `whisperCliPath` to the full path to `whisper-cli.exe`. For a Shotcut
installation, it may be:

```text
C:\Program Files\Shotcut\whisper-cli.exe
```

Use the actual path on your computer. The configured file must be the
executable itself, not a `.cmd` shim.

Download the English base model from the project root:

```powershell
New-Item -ItemType Directory -Force models | Out-Null
Invoke-WebRequest `
  -Uri "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.en.bin" `
  -OutFile "models/ggml-base.en.bin"
```

The expected path is `models/ggml-base.en.bin`. Model files are not committed
to Git; the `models/` directory is ignored.

## Configure Voithos

Create the local configuration file from the example:

```powershell
Copy-Item config.example.json config.json
```

Find the exact microphone name recognized by FFmpeg:

```powershell
ffmpeg -hide_banner -list_devices true -f dshow -i dummy
```

FFmpeg may exit with an error because `dummy` is not a real input. Use the
listed audio device name exactly as printed, including any trailing spaces.
Put the name in `micDevice` without the `audio=` prefix.

Edit `config.json`. For example:

```json
{
  "ffmpegPath": "ffmpeg",
  "whisperCliPath": "C:\\Program Files\\Shotcut\\whisper-cli.exe",
  "whisperModelPath": "models/ggml-base.en.bin",
  "micDevice": "Microphone (REPLACE WITH EXACT DEVICE NAME)",
  "provider": "ollama",
  "ollamaBaseUrl": "http://127.0.0.1:11434",
  "ollamaModelTag": "qwen2.5:7b",
  "openaiModel": "gpt-4.1-mini",
  "compatibleBaseUrl": "https://api.example.com/v1",
  "compatibleModel": "your-model-name",
  "compatibleApiKeyEnv": "COMPATIBLE_API_KEY",
  "permittedApps": {
    "google chrome": {
      "executablePath": "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
      "args": []
    },
    "brave": {
      "executablePath": "C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe",
      "args": []
    },
    "firefox": {
      "executablePath": "C:\\Program Files\\Mozilla Firefox\\firefox.exe",
      "args": []
    }
  },
  "kokoroModelPath": "models/kokoro",
  "kokoroVoice": "bm_george"
}
```

Important configuration notes:

- `provider` must be `"ollama"`, `"gemini"`, `"openai"`, or
  `"openai-compatible"`.
- `ffmpegPath`, `whisperCliPath`, `whisperModelPath`, and `micDevice` must be
  non-empty strings.
- A path containing a directory separator is resolved relative to
  `config.json` unless it is already absolute. Bare command names such as
  `ffmpeg` are passed through for Windows `PATH` lookup.
- Ollama settings are `ollamaBaseUrl` and `ollamaModelTag`.
- Gemini uses the `GEMINI_API_KEY` environment variable and the default
  `gemini-3.8-flash` model.
- Optional web search uses `TAVILY_API_KEY`, independently of the selected
  assistant provider.
- OpenAI uses `OPENAI_API_KEY` and defaults to `gpt-4.1-mini`.
- `openai-compatible` accepts a custom API base URL, model name, and
  environment-variable name for the key.
- `permittedApps` is optional and defaults to an empty map.
- Kokoro settings default to `models/kokoro` and `bm_lewis` if omitted.
- `config.json` is Git-ignored, so local machine settings are not committed.

## Choose the assistant model

The provider is selected by the single `provider` value in `config.json`.
Changing this setting and restarting Voithos is the simple way to switch
between local and cloud answers. There is no automatic fallback: if the
selected provider is unavailable, Voithos reports an error instead of silently
sending your prompt to the other provider.

### Option A: Local Ollama

Install Ollama for Windows from <https://ollama.com/download/windows>. In
PowerShell, download a model:

```powershell
ollama pull qwen2.5:7b
ollama list
```

Set the two Ollama settings and provider in `config.json`:

```json
"provider": "ollama",
"ollamaBaseUrl": "http://127.0.0.1:11434",
"ollamaModelTag": "qwen2.5:7b"
```

Use the exact model tag shown by `ollama list`. The base URL above is Ollama's
default local endpoint; change it if your Ollama server uses another HTTP(S)
URL. Ollama must be running and the selected model must be installed. With
Ollama selected, prompts are sent to that configured Ollama endpoint, not to
Gemini. No Gemini API key is needed.

### Option B: Google Gemini

Create an API key through Google AI Studio. Voithos loads a project-root `.env`
file at startup, so the easiest option is to add this line to `.env`:

```dotenv
GEMINI_API_KEY=put-your-key-here
```

Do not add quotes unless they are part of the key. The repository ignores
`.env` files in Git. Alternatively, save the key as a Windows user environment
variable in PowerShell:

```powershell
[Environment]::SetEnvironmentVariable("GEMINI_API_KEY", "paste-your-key-here", "User")
```

For the Windows environment-variable method, close and reopen PowerShell (and
any terminal or editor that launches Voithos) so the variable is available.
You can confirm that it is set without printing the secret:

```powershell
if ($env:GEMINI_API_KEY) { "Gemini key is available" } else { "Gemini key is missing in this terminal" }
```

Then change the provider in `config.json`:

```json
"provider": "gemini"
```

Restart Voithos. It uses Google's `gemini-3.8-flash` model by default. The key
is read from the process environment; it should not be placed in
`config.json`, committed to Git, or shared in logs or screenshots. Gemini
requests require an internet connection and are subject to Google's API terms,
availability, quotas, and possible billing.

### Option C: OpenAI

Create an API key in your OpenAI account. API usage is separate from ChatGPT
subscriptions and may incur usage-based charges; check OpenAI's current API
pricing and configure billing/usage limits before use. Add the key to the
project-root `.env` file:

```dotenv
OPENAI_API_KEY=put-your-key-here
```

Select OpenAI and, optionally, choose a model in `config.json`:

```json
"provider": "openai",
"openaiModel": "gpt-4.1-mini"
```

The model value must be available to your API account. The default is
`gpt-4.1-mini`. Restart Voithos after editing the config or key. The key is
sent only to OpenAI when this provider is selected, and must not be committed
or shared.

### Option D: Other OpenAI-compatible services

Many hosted and self-hosted AI services implement the OpenAI Chat Completions
API. For those services, choose `"openai-compatible"` and provide their API
base URL, model identifier, and the name of the environment variable that
contains the key:

```json
"provider": "openai-compatible",
"compatibleBaseUrl": "https://api.example.com/v1",
"compatibleModel": "provider-model-id",
"compatibleApiKeyEnv": "EXAMPLE_AI_API_KEY"
```

Then put the matching key variable in `.env`:

```dotenv
EXAMPLE_AI_API_KEY=put-your-provider-key-here
```

Use the base URL and model name specified by that provider. The base URL should
normally be the API's `/v1` root; Voithos appends `/chat/completions`. This
option works only with services that accept standard chat-completions requests
and return the standard `choices[0].message.content` response. Services using
different APIs or authentication schemes need a dedicated adapter and are not
automatically supported just by changing the URL.

### Switch between providers

Set the matching API key in `.env`, select the provider in `config.json`, and
restart Voithos. For example, switch from Ollama to Gemini by changing
`"provider": "ollama"` to `"provider": "gemini"`. For OpenAI, use
`"provider": "openai"`; for a compatible service, use
`"provider": "openai-compatible"` and configure its endpoint/model/key variable.

Switch back to local inference with `"provider": "ollama"`. Ollama's URL and
model tag remain in the config, so they are ready when you switch back. The
active provider is chosen at startup. Voithos does not silently fall back to a
different provider if a request fails.

## Live web search with Tavily

Web search is an optional tool that works with every assistant provider. If
you have already added `TAVILY_API_KEY` to the project-root `.env`, no extra
configuration is needed. Otherwise, create a Tavily API key and add:

```dotenv
TAVILY_API_KEY=put-your-key-here
```

Restart Voithos after changing `.env`. Questions containing live-search cues
such as “search,” “look up,” “latest,” “today,” “news,” “weather,” or
“forecast” are sent to Tavily first. Voithos then gives the search summary and
result snippets to the currently selected assistant provider to produce the
answer. Ordinary questions continue directly to the assistant without a
search request.

For example, ask “Search for today’s weather in Mirpur, Dhaka.” Search results
come from the internet and may be incomplete or out of date; confirm important
details with the cited source. Tavily usage is subject to its API terms and
limits. Search is not a browser-control feature: it retrieves information for
the assistant rather than opening Chrome, Brave, or Firefox.

The Tavily request has a 30-second timeout. That timeout applies only to
Tavily, not to the time the selected AI needs to generate an answer. If the AI
returns an empty response, Voithos falls back to Tavily's summary and a few
source snippets. If Tavily itself times out, check network access and Tavily
request activity; a charged request does not necessarily mean its response
reached Voithos.

## Permitted application launches

Voithos recognizes only the narrow `open <alias>` and `launch <alias>` forms.
The example config permits Google Chrome, Brave, and Firefox. For example, say
“open Google Chrome” or “launch Firefox.” Their executable paths in
`config.example.json` are the standard machine-wide Windows install locations.
If an app is installed per-user or somewhere else, change its path in
`config.json` to the actual executable location.

To permit another application, add its alias, exact executable path, and fixed
argument list under `permittedApps`:

```json
"permittedApps": {
  "notepad": {
    "executablePath": "notepad.exe",
    "args": []
  },
  "work editor": {
    "executablePath": "C:\\Tools\\Editor\\editor.exe",
    "args": ["--profile", "work profile"]
  }
}
```

The assistant can choose only an alias already listed in this configuration.
Voithos starts the configured executable with its configured arguments and
does not invoke a shell. Unlisted apps, arbitrary commands, and arguments
invented from the utterance are not executed. Keep this list limited to
applications you trust.

## Local Kokoro speech output

Voithos uses `kokoro-js` and ONNX Runtime for local speech synthesis. Download
one of the model variants below. Python is used only for the Hugging Face
download CLI; Voithos itself runs on Node.js.

### Quantized Q8 model (recommended)

The Q8 model is the smaller, lower-memory option and matches the current
runtime configuration:

```powershell
python -m pip install --upgrade huggingface_hub
New-Item -ItemType Directory -Force models/kokoro | Out-Null
hf download onnx-community/Kokoro-82M-v1.0-ONNX `
  --local-dir models/kokoro `
  --include config.json tokenizer.json tokenizer_config.json onnx/model_quantized.onnx
```

The quantized ONNX file is approximately 92 MB. The default
`kokoroModelPath` is `models/kokoro`.

### FP32 model (larger)

The full-precision model uses more disk space and memory. Download it to a
separate directory:

```powershell
New-Item -ItemType Directory -Force models/kokoro-fp32 | Out-Null
hf download onnx-community/Kokoro-82M-v1.0-ONNX `
  --local-dir models/kokoro-fp32 `
  --include config.json tokenizer.json tokenizer_config.json onnx/model.onnx
```

The FP32 ONNX file is approximately 326 MB. To use it, set
`kokoroModelPath` to `models/kokoro-fp32` and change the `dtype` setting in
`src/speech/kokoro.ts` from `"q8"` to `"fp32"`. Downloading the FP32 files does
not by itself change the runtime.

Both variants load from disk; Voithos does not download the speech model at
runtime. Voice embeddings are provided by the installed `kokoro-js` package.

Set `kokoroVoice` to an included voice ID. Examples include `bm_george`,
`bm_lewis`, `bm_daniel`, `bm_fable`, `bf_alice`, `bf_emma`, `bf_isabella`, and
`bf_lily`. To preview the configured voice:

```powershell
npm run voice:preview
```

Change `kokoroVoice` in `config.json` and run the preview again to compare
voices. The preview and assistant use the same local model and playback path.
If the model cannot be found, verify `kokoroModelPath` and the downloaded
files. If ONNX Runtime fails to load, run `npm install` again and check that
its native install completed. If playback fails, check Windows audio output.

The Kokoro-82M model and `kokoro-js` are Apache-2.0 licensed. Review the model
card and dependency licenses before redistributing model files or the app.
Speech generation and playback do not require a cloud speech service.
Answers retain Markdown formatting in the console, but speech removes
formatting markers so Kokoro does not read characters such as asterisks aloud.
Long responses are synthesized and played in smaller chunks to help prevent
truncation.

## Start Voithos

After installing dependencies, configuring `config.json`, and downloading the
Whisper and Kokoro files, run:

```powershell
npm run dev
```

Voithos speaks a time-appropriate greeting, then shows an idle prompt. Press
Enter to start a recording and press Enter again to stop and transcribe it.
After processing the transcript, Voithos returns to the idle prompt. Press
Ctrl+C to cancel the active turn and shut down.

## Development checks

Run the automated tests and TypeScript type check with:

```powershell
npm test
npm run typecheck
```

## Privacy and troubleshooting

- **No microphone detected:** verify the exact DirectShow name in `micDevice`
  and that another application is not exclusively using the microphone.
- **FFmpeg or Whisper not found:** check the configured executable paths and
  confirm FFmpeg is on `PATH`.
- **Transcription/model error:** verify the Whisper model file exists at
  `whisperModelPath`.
- **Ollama request error:** check that Ollama is running, the base URL is
  correct, and `ollama list` contains the configured model tag.
- **Gemini key error:** make sure `GEMINI_API_KEY` is set in the environment
  inherited by the terminal, then restart that terminal and Voithos. Never
  paste the key into an issue or public chat.
- **Gemini network/API error:** check internet access and the Google API
  project's key, quota, and model availability.
- **Tavily search error:** confirm `TAVILY_API_KEY` is present in the project
  `.env` or inherited environment and that the machine can reach
  `https://api.tavily.com`. Tavily is optional: ordinary assistant questions
  still work without the key, but live-search requests will not.
- **Speech output error:** check the Kokoro model files, `kokoroModelPath`,
  ONNX Runtime installation, selected voice, and Windows audio output.

When Gemini is selected, the transcribed utterance is sent to Google's API to
generate the answer. With Ollama selected, it is sent only to the configured
Ollama server. Voice capture, Whisper transcription, Kokoro synthesis, and
playback are local in either mode.
