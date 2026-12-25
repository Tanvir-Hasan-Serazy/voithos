import { Writable } from "node:stream";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { InteractiveProcess } from "../../src/platform/process.js";
import {
  isRecordingError,
  startRecording,
} from "../../src/input/recorder.js";

const config = {
  ffmpegPath: "ffmpeg",
  micDevice: "Microphone with spaces ",
};

function fakeProcess() {
  let resolveCompletion!: (value: {
    stdout: string;
    stderr: string;
    exitCode: number;
    signal: NodeJS.Signals | null;
  }) => void;
  let rejectCompletion!: (error: unknown) => void;
  const completion = new Promise<{
    stdout: string;
    stderr: string;
    exitCode: number;
    signal: NodeJS.Signals | null;
  }>((resolve, reject) => {
    resolveCompletion = resolve;
    rejectCompletion = reject;
  });
  const writes: string[] = [];
  const stdin = new Writable({
    write(chunk, _encoding, callback) {
      writes.push(chunk.toString());
      callback();
    },
  });
  const kill = vi.fn(() => true);
  const handle: InteractiveProcess = { stdin, completion, kill };
  return { handle, resolveCompletion, rejectCompletion, writes, kill };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("startRecording", () => {
  it("stops gracefully by writing q and returns its unique WAV path", async () => {
    const child = fakeProcess();
    const session = await startRecording(config, {
      startProcess: () => child.handle,
      createId: () => "unique-one",
    });
    const stopping = session.stop();
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(child.writes).toEqual(["q"]);
    child.resolveCompletion({
      stdout: "",
      stderr: "",
      exitCode: 0,
      signal: null,
    });

    await expect(stopping).resolves.toBe(session.wavPath);
    expect(session.wavPath).toContain(`${"voithos"}${"\\"}recording-`);
  });

  it("kills FFmpeg when graceful stop times out", async () => {
    const child = fakeProcess();
    const session = await startRecording(config, {
      startProcess: () => child.handle,
      stopTimeoutMs: 10,
    });
    const stopping = session.stop();
    await new Promise<void>((resolve) => setImmediate(resolve));

    await expect(stopping).rejects.toMatchObject({ kind: "stop-timeout" });
    expect(child.kill).toHaveBeenCalledOnce();
  });

  it("reports an FFmpeg failure that happened before stop", async () => {
    const child = fakeProcess();
    const session = await startRecording(config, {
      startProcess: () => child.handle,
    });
    child.rejectCompletion(Object.assign(new Error("device unavailable"), {
      kind: "exit",
      stderr: "no matching device",
    }));

    await expect(session.stop()).rejects.toMatchObject({
      kind: "failed",
      stderr: "no matching device",
    });
  });

  it("wraps process startup errors as typed spawn failures", async () => {
    await expect(
      startRecording(config, {
        startProcess: () => {
          throw new Error("not found");
        },
      }),
    ).rejects.toSatisfy(
      (error: unknown) => isRecordingError(error) && error.kind === "spawn",
    );
  });

  it("creates a distinct temp WAV path for each session", async () => {
    const childA = fakeProcess();
    const childB = fakeProcess();
    const first = await startRecording(config, {
      startProcess: () => childA.handle,
      createId: () => "first",
    });
    const second = await startRecording(config, {
      startProcess: () => childB.handle,
      createId: () => "second",
    });

    expect(first.wavPath).not.toBe(second.wavPath);
    expect(first.wavPath).toContain("voithos");
    await first.abort();
    await second.abort();
  });
});
