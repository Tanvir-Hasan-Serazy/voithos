import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { env } from "@huggingface/transformers";
import { KokoroTTS } from "kokoro-js";
import { runProcess } from "../platform/process.js";

export interface SpeechOutput {
  speak(text: string, signal?: AbortSignal): Promise<void>;
}

export type KokoroVoice = keyof KokoroTTS["voices"];

export interface KokoroEngine {
  readonly voices: Readonly<Record<string, unknown>>;
  generate(text: string, options: { voice: KokoroVoice }): Promise<{
    toWav(): ArrayBuffer;
  }>;
}

export interface KokoroSpeechOptions {
  modelPath: string;
  voice: string;
  loadEngine?: (modelPath: string) => Promise<KokoroEngine>;
  playWav?: (audio: ArrayBuffer, signal?: AbortSignal) => Promise<void>;
}

const loadLocalKokoro = async (modelPath: string): Promise<KokoroEngine> => {
  // KokoroTTS does not expose Transformers.js's local_files_only option.
  // Disable remote model resolution before loading the configured local folder.
  env.allowRemoteModels = false;
  try {
    return await KokoroTTS.from_pretrained(modelPath, {
      dtype: "q8",
      device: "cpu",
    });
  } catch (error) {
    throw new Error(
      `Unable to load the local Kokoro model at "${modelPath}". Check the model files and setup instructions.`,
      { cause: error },
    );
  }
};

const cancellationError = (): Error => new Error("Speech output cancelled.");

export function splitSpeechChunks(text: string, maxLength = 280): string[] {
  const remaining = text.trim();
  if (!remaining) return [];
  const chunks: string[] = [];
  let rest = remaining;

  while (rest.length > maxLength) {
    let splitAt = -1;
    const window = rest.slice(0, maxLength + 1);
    const sentenceEnd = Math.max(
      window.lastIndexOf(". "),
      window.lastIndexOf("? "),
      window.lastIndexOf("! "),
      window.lastIndexOf("; "),
    );
    if (sentenceEnd > maxLength * 0.45) {
      splitAt = sentenceEnd + 1;
    } else {
      splitAt = window.lastIndexOf(" ");
    }
    if (splitAt <= 0) splitAt = maxLength;
    chunks.push(rest.slice(0, splitAt).trim());
    rest = rest.slice(splitAt).trim();
  }
  if (rest) chunks.push(rest);
  return chunks;
}

const raceWithAbort = <T>(
  work: Promise<T>,
  signal?: AbortSignal,
): Promise<T> => {
  if (!signal) return work;
  if (signal.aborted) return Promise.reject(cancellationError());

  return new Promise((resolve, reject) => {
    const onAbort = (): void => {
      signal.removeEventListener("abort", onAbort);
      reject(cancellationError());
    };
    signal.addEventListener("abort", onAbort, { once: true });
    work.then(
      (value) => {
        signal.removeEventListener("abort", onAbort);
        resolve(value);
      },
      (error: unknown) => {
        signal.removeEventListener("abort", onAbort);
        reject(error);
      },
    );
    if (signal.aborted) onAbort();
  });
};

const generateWithAbort = (
  engine: KokoroEngine,
  text: string,
  voice: KokoroVoice,
  signal?: AbortSignal,
): Promise<{ toWav(): ArrayBuffer }> =>
  raceWithAbort(engine.generate(text, { voice }), signal);

const playWavOnWindows = async (
  audio: ArrayBuffer,
  signal?: AbortSignal,
): Promise<void> => {
  const directory = await mkdtemp(join(tmpdir(), "voithos-kokoro-"));
  const audioPath = join(directory, "speech.wav");
  const scriptPath = join(directory, "play-audio.ps1");
  const script = [
    "param([Parameter(Mandatory=$true)][string]$AudioPath)",
    "$ErrorActionPreference = 'Stop'",
    "$player = [System.Media.SoundPlayer]::new($AudioPath)",
    "$player.PlaySync()",
  ].join("\n");

  try {
    await writeFile(audioPath, Buffer.from(audio));
    await writeFile(scriptPath, script, "utf8");
    await runProcess(
      "powershell.exe",
      [
        "-NoLogo",
        "-NoProfile",
        "-NonInteractive",
        "-File",
        scriptPath,
        audioPath,
      ],
      { timeoutMs: 180_000, ...(signal ? { signal } : {}) },
    );
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
};

export function createKokoroSpeechOutput(
  options: KokoroSpeechOptions,
): SpeechOutput {
  const loadEngine = options.loadEngine ?? loadLocalKokoro;
  const playWav = options.playWav ?? playWavOnWindows;
  let enginePromise: Promise<KokoroEngine> | undefined;

  const getEngine = (): Promise<KokoroEngine> => {
    if (!enginePromise) {
      enginePromise = loadEngine(options.modelPath).catch((error: unknown) => {
        enginePromise = undefined;
        throw error;
      });
    }
    return enginePromise;
  };

  return {
    async speak(text: string, signal?: AbortSignal): Promise<void> {
      if (signal?.aborted) throw cancellationError();
      const engine = await raceWithAbort(getEngine(), signal);
      if (signal?.aborted) throw cancellationError();
      if (!Object.hasOwn(engine.voices, options.voice)) {
        const available = Object.keys(engine.voices).join(", ");
        throw new Error(
          `Kokoro voice "${options.voice}" is not available. Available voices: ${available}.`,
        );
      }

      for (const chunk of splitSpeechChunks(text)) {
        if (signal?.aborted) throw cancellationError();
        let audio: { toWav(): ArrayBuffer };
        try {
          audio = await generateWithAbort(
            engine,
            chunk,
            options.voice as KokoroVoice,
            signal,
          );
        } catch (error) {
          if (signal?.aborted) throw cancellationError();
          throw new Error(
            `Kokoro failed to synthesize speech with voice "${options.voice}".`,
            { cause: error },
          );
        }

        try {
          await playWav(audio.toWav(), signal);
        } catch (error) {
          if (signal?.aborted) throw cancellationError();
          throw new Error("Kokoro synthesized speech, but Windows playback failed.", {
            cause: error,
          });
        }
      }
    },
  };
}
