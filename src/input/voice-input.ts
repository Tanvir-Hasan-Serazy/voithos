import { stat, rm } from "node:fs/promises";
import type { AppConfig } from "../core/config.js";
import {
  startRecording,
  isRecordingError,
  type RecordingSession,
} from "./recorder.js";
import {
  transcribe,
  isTranscriptionError,
} from "./speech-to-text.js";

const MINIMUM_WAV_BYTES = 44 + 0.3 * 16_000 * 2;

export type VoiceInputEvent =
  | { type: "recording" }
  | { type: "idle" }
  | { type: "transcript"; text: string; elapsedMs: number }
  | { type: "message"; text: string }
  | { type: "error"; text: string };

export interface VoiceInputDependencies {
  startRecording: (config: AppConfig) => Promise<RecordingSession>;
  transcribe: (config: AppConfig, wavPath: string, signal: AbortSignal) => Promise<string>;
  fileSize: (path: string) => Promise<number>;
  removeFile: (path: string) => Promise<void>;
  now: () => number;
  handleUtterance?: (text: string, signal: AbortSignal) => Promise<void>;
}

const defaultDependencies: VoiceInputDependencies = {
  startRecording,
  transcribe: (config, wavPath, signal) =>
    transcribe(config, wavPath, { signal }),
  fileSize: async (path) => (await stat(path)).size,
  removeFile: async (path) => {
    await rm(path, { force: true });
  },
  now: () => performance.now(),
};

type VoicePhase = "idle" | "starting" | "recording" | "transcribing";

interface VoiceState {
  phase: VoicePhase;
  session: RecordingSession | null;
  wavPath: string | null;
  task: Promise<void> | null;
  abortController: AbortController | null;
  closing: boolean;
}

export interface VoiceInputController {
  pressEnter(): Promise<void>;
  shutdown(): Promise<void>;
}

export function createVoiceInput(
  config: AppConfig,
  emit: (event: VoiceInputEvent) => void,
  dependencyOverrides: Partial<VoiceInputDependencies> = {},
): VoiceInputController {
  const dependencies = { ...defaultDependencies, ...dependencyOverrides };
  let state: VoiceState = {
    phase: "idle",
    session: null,
    wavPath: null,
    task: null,
    abortController: null,
    closing: false,
  };

  const removeTemporaryFile = async (path: string): Promise<void> => {
    try {
      await dependencies.removeFile(path);
    } catch (error) {
      emit({
        type: "error",
        text: `Could not remove temporary recording "${path}": ${errorMessage(error)}`,
      });
    }
  };

  const beginRecording = async (): Promise<void> => {
    try {
      const session = await dependencies.startRecording(config);
      state = { ...state, session, wavPath: session.wavPath };
      if (state.closing) {
        await session.abort();
        await removeTemporaryFile(session.wavPath);
        return;
      }
      state = { ...state, phase: "recording" };
      emit({ type: "recording" });
    } catch (error) {
      state = { ...state, phase: "idle" };
      emit({ type: "error", text: userMessage(error) });
      emit({ type: "idle" });
    }
  };

  const finishRecording = async (session: RecordingSession): Promise<void> => {
    const stoppedAt = dependencies.now();
    state = { ...state, wavPath: session.wavPath };
    try {
      const wavPath = await session.stop();
      state = { ...state, session: null };
      const size = await dependencies.fileSize(wavPath);
      if (size < MINIMUM_WAV_BYTES) {
        emit({
          type: "message",
          text: "Nothing recorded; the utterance was too short.",
        });
        return;
      }
      if (state.closing) return;

      const abortController = new AbortController();
      state = { ...state, abortController };
      const text = await dependencies.transcribe(
        config,
        wavPath,
        abortController.signal,
      );
      if (state.closing) return;

      const elapsedMs = Math.max(0, dependencies.now() - stoppedAt);
      const transcript = text.trim();
      if (transcript) {
        emit({ type: "transcript", text: transcript, elapsedMs });
        await dependencies.handleUtterance?.(
          transcript,
          abortController.signal,
        );
      } else {
        emit({ type: "message", text: "No speech detected." });
      }
    } catch (error) {
      if (!state.closing) emit({ type: "error", text: userMessage(error) });
    } finally {
      state = { ...state, abortController: null, session: null };
      await removeTemporaryFile(session.wavPath);
      state = { ...state, wavPath: null, phase: "idle" };
      if (!state.closing) emit({ type: "idle" });
    }
  };

  const track = async (work: Promise<void>): Promise<void> => {
    state = { ...state, task: work };
    await work;
    if (state.task === work) state = { ...state, task: null };
  };

  const pressEnter = async (): Promise<void> => {
    if (state.closing || state.phase === "starting" || state.phase === "transcribing") {
      return;
    }
    if (state.phase === "recording") {
      if (!state.session) return;
      const session = state.session;
      state = { ...state, phase: "transcribing" };
      await track(finishRecording(session));
      return;
    }

    state = { ...state, phase: "starting" };
    await track(beginRecording());
  };

  const shutdown = async (): Promise<void> => {
    state = { ...state, closing: true };
    state.abortController?.abort();
    if (state.session) await state.session.abort();
    if (state.wavPath) await removeTemporaryFile(state.wavPath);
    await state.task;
    if (state.wavPath) await removeTemporaryFile(state.wavPath);
    state = {
      ...state,
      phase: "idle",
      session: null,
      wavPath: null,
      task: null,
      abortController: null,
    };
  };

  return { pressEnter, shutdown };
}

function userMessage(error: unknown): string {
  if (isRecordingError(error)) {
    const detail = error.stderr ? ` ${error.stderr}` : "";
    if (error.kind === "spawn") {
      return `Recording setup failed: check ffmpegPath. ${error.message}${detail}`;
    }
    return `Recording failed; check micDevice and ffmpegPath. ${error.message}${detail}`;
  }
  if (isTranscriptionError(error)) {
    const detail = error.stderr ? ` ${error.stderr}` : "";
    if (error.kind === "missing-model") {
      return `Transcription setup failed: check whisperModelPath. ${error.message}`;
    }
    if (error.kind === "missing-executable") {
      return `Transcription setup failed: check whisperCliPath. ${error.message}${detail}`;
    }
    if (error.kind === "timeout") {
      return `Transcription timed out. ${error.message}${detail}`;
    }
    return `Transcription failed. ${error.message}${detail}`;
  }
  return `Voice input failed: ${errorMessage(error)}`;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
