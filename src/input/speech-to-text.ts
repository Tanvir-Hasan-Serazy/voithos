import { access } from "node:fs/promises";
import type { AppConfig } from "../core/config.js";
import {
  runProcess,
  type ProcessResult,
  type RunProcessOptions,
} from "../platform/process.js";

const TRANSCRIPTION_TIMEOUT_MS = 60_000;

export type TranscriptionErrorKind =
  | "missing-executable"
  | "missing-model"
  | "failed"
  | "timeout"
  | "aborted";

export type TranscriptionError = Error & {
  name: "TranscriptionError";
  kind: TranscriptionErrorKind;
  stderr: string;
};

export function createTranscriptionError(
  kind: TranscriptionErrorKind,
  message: string,
  stderr = "",
  options?: ErrorOptions,
): TranscriptionError {
  return Object.assign(new Error(message, options), {
    name: "TranscriptionError" as const,
    kind,
    stderr,
  });
}

export function isTranscriptionError(
  error: unknown,
): error is TranscriptionError {
  return (
    error instanceof Error &&
    error.name === "TranscriptionError" &&
    "kind" in error &&
    (error.kind === "missing-executable" ||
      error.kind === "missing-model" ||
      error.kind === "failed" ||
      error.kind === "timeout" ||
      error.kind === "aborted") &&
    "stderr" in error &&
    typeof error.stderr === "string"
  );
}

export interface SpeechToTextOptions {
  runProcess?: (
    executable: string,
    args: readonly string[],
    options: RunProcessOptions,
  ) => Promise<ProcessResult>;
  fileExists?: (path: string) => Promise<boolean>;
  signal?: AbortSignal;
}

export async function transcribe(
  config: Pick<AppConfig, "whisperCliPath" | "whisperModelPath">,
  wavPath: string,
  options: SpeechToTextOptions = {},
): Promise<string> {
  const exists = options.fileExists ?? fileExists;
  if (!(await exists(config.whisperModelPath))) {
    throw createTranscriptionError(
      "missing-model",
      `Whisper model configured by whisperModelPath was not found: "${config.whisperModelPath}".`,
    );
  }

  const args = [
    "-m",
    config.whisperModelPath,
    "-f",
    wavPath,
    "-l",
    "en",
    "-nt",
    "-np",
  ];

  try {
    const result = await (options.runProcess ?? runProcess)(
      config.whisperCliPath,
      args,
      options.signal
        ? { timeoutMs: TRANSCRIPTION_TIMEOUT_MS, signal: options.signal }
        : { timeoutMs: TRANSCRIPTION_TIMEOUT_MS },
    );
    return cleanTranscript(result.stdout);
  } catch (error) {
    throw toTranscriptionError(error, config.whisperCliPath, config.whisperModelPath);
  }
}

export function cleanTranscript(stdout: string): string {
  return stdout.replace(/\[[^\]]*\]/g, "").replace(/\s+/g, " ").trim();
}

async function fileExists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

function toTranscriptionError(
  error: unknown,
  executable: string,
  modelPath: string,
): TranscriptionError {
  if (isTranscriptionError(error)) return error;

  const processError = asProcessError(error);
  if (processError?.kind === "spawn") {
    return createTranscriptionError(
      "missing-executable",
      `Unable to start whisper-cli configured by whisperCliPath ("${executable}"): ${messageOf(error)}`,
      processError.stderr,
      { cause: error },
    );
  }
  if (processError?.kind === "timeout") {
    return createTranscriptionError(
      "timeout",
      `Whisper transcription timed out while using whisperCliPath "${executable}".`,
      processError.stderr,
      { cause: error },
    );
  }
  if (processError?.kind === "aborted") {
    return createTranscriptionError(
      "aborted",
      "Whisper transcription was interrupted.",
      processError.stderr,
      { cause: error },
    );
  }
  if (processError?.kind === "exit") {
    const detail = processError.stderr ? ` ${processError.stderr}` : "";
    const modelHint = /model|file|open|read/i.test(processError.stderr)
      ? ` Check whisperModelPath "${modelPath}".`
      : "";
    return createTranscriptionError(
      "failed",
      `Whisper transcription failed using whisperCliPath "${executable}".${detail}${modelHint}`,
      processError.stderr,
      { cause: error },
    );
  }
  return createTranscriptionError(
    "failed",
    `Whisper transcription failed using whisperCliPath "${executable}": ${messageOf(error)}`,
    "",
    { cause: error },
  );
}

type ProcessErrorLike = {
  kind: "spawn" | "exit" | "timeout" | "aborted";
  stderr: string;
};

function asProcessError(error: unknown): ProcessErrorLike | undefined {
  if (typeof error !== "object" || error === null || !("kind" in error)) {
    return undefined;
  }
  if (
    (error.kind === "spawn" ||
      error.kind === "exit" ||
      error.kind === "timeout" ||
      error.kind === "aborted") &&
    "stderr" in error &&
    typeof error.stderr === "string"
  ) {
    return { kind: error.kind, stderr: error.stderr };
  }
  return undefined;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
