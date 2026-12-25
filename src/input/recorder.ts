import { mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import type { AppConfig } from "../core/config.js";
import {
  startInteractiveProcess,
  type InteractiveProcess,
} from "../platform/process.js";
import { buildDirectShowCaptureArgs } from "../platform/windows.js";

const DEFAULT_STOP_TIMEOUT_MS = 3_000;

export type RecordingErrorKind = "spawn" | "failed" | "stop-timeout";

export type RecordingError = Error & {
  name: "RecordingError";
  kind: RecordingErrorKind;
  stderr: string;
};

export function createRecordingError(
  kind: RecordingErrorKind,
  message: string,
  stderr = "",
  options?: ErrorOptions,
): RecordingError {
  return Object.assign(new Error(message, options), {
    name: "RecordingError" as const,
    kind,
    stderr,
  });
}

export function isRecordingError(error: unknown): error is RecordingError {
  return (
    error instanceof Error &&
    error.name === "RecordingError" &&
    "kind" in error &&
    (error.kind === "spawn" ||
      error.kind === "failed" ||
      error.kind === "stop-timeout") &&
    "stderr" in error &&
    typeof error.stderr === "string"
  );
}

export interface RecordingSession {
  readonly wavPath: string;
  stop(): Promise<string>;
  abort(): Promise<void>;
}

export interface RecorderOptions {
  stopTimeoutMs?: number;
  startProcess?: (
    executable: string,
    args: readonly string[],
  ) => InteractiveProcess;
  createId?: () => string;
}

type Completion =
  | { ok: true }
  | { ok: false; error: unknown };

export async function startRecording(
  config: Pick<AppConfig, "ffmpegPath" | "micDevice">,
  options: RecorderOptions = {},
): Promise<RecordingSession> {
  const directory = join(tmpdir(), "voithos");
  await mkdir(directory, { recursive: true });
  const wavPath = join(
    directory,
    `recording-${Date.now()}-${(options.createId ?? randomUUID)()}.wav`,
  );
  const args = buildDirectShowCaptureArgs(config.micDevice, wavPath);
  const launch = options.startProcess ?? startInteractiveProcess;

  let processHandle: InteractiveProcess;
  try {
    processHandle = launch(config.ffmpegPath, args);
  } catch (error) {
    throw createRecordingError(
      "spawn",
      `Unable to start FFmpeg using ffmpegPath: ${errorMessage(error)}`,
      "",
      { cause: error },
    );
  }

  let completionOutcome: Completion | undefined;
  const completion: Promise<Completion> = processHandle.completion.then(
    () => {
      const result: Completion = { ok: true };
      completionOutcome = result;
      return result;
    },
    (error: unknown) => {
      const result: Completion = { ok: false, error };
      completionOutcome = result;
      return result;
    },
  );
  let stopped = false;

  return {
    wavPath,
    async stop(): Promise<string> {
      if (stopped) {
        throw createRecordingError("failed", "Recording has already been stopped.");
      }
      stopped = true;

      if (completionOutcome && !completionOutcome.ok) {
        throw asRecordingFailure(completionOutcome.error);
      }
      if (completionOutcome?.ok) {
        throw createRecordingError("failed", "FFmpeg stopped before recording was requested to stop.");
      }

      try {
        processHandle.stdin.write("q");
      } catch (error) {
        processHandle.kill();
        throw createRecordingError(
          "failed",
          `Unable to stop FFmpeg cleanly: ${errorMessage(error)}`,
          "",
          { cause: error },
        );
      }

      const timeoutMs = options.stopTimeoutMs ?? DEFAULT_STOP_TIMEOUT_MS;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const result = await Promise.race([
        completion,
        new Promise<null>((resolve) => {
          timer = setTimeout(() => resolve(null), timeoutMs);
        }),
      ]);
      if (timer) clearTimeout(timer);

      if (!result) {
        processHandle.kill();
        throw createRecordingError(
          "stop-timeout",
          `FFmpeg did not stop within ${timeoutMs} ms and was terminated.`,
        );
      }
      if (!result.ok) throw asRecordingFailure(result.error);
      return wavPath;
    },
    async abort(): Promise<void> {
      processHandle.kill();
      let timer: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([
        completion,
        new Promise<null>((resolve) => {
          timer = setTimeout(() => resolve(null), 1_000);
        }),
      ]);
      if (timer) clearTimeout(timer);
    },
  };
}

function asRecordingFailure(error: unknown): RecordingError {
  if (isRecordingError(error)) return error;
  const detail = errorMessage(error);
  const stderr =
    typeof error === "object" && error !== null && "stderr" in error &&
    typeof error.stderr === "string"
      ? error.stderr
      : "";
  const kind =
    typeof error === "object" && error !== null && "kind" in error &&
    error.kind === "spawn"
      ? "spawn"
      : "failed";
  return createRecordingError(
    kind,
    `FFmpeg recording failed: ${detail}${stderr ? ` ${stderr}` : ""}`,
    stderr,
    { cause: error },
  );
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
