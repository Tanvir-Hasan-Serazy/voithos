import { spawn, type ChildProcess } from "node:child_process";
import type { Writable } from "node:stream";

const DEFAULT_STDERR_LIMIT_BYTES = 8 * 1024;

export type ProcessErrorKind = "spawn" | "exit" | "timeout" | "aborted";

interface ProcessErrorFields {
  executable: string;
  args: readonly string[];
  stderr: string;
}

export type ProcessExecutionError = Error &
  ProcessErrorFields &
  (
    | { kind: "spawn" }
    | {
        kind: "exit";
        exitCode: number | null;
        signal: NodeJS.Signals | null;
      }
    | { kind: "timeout"; timeoutMs: number }
    | { kind: "aborted" }
  );

function createProcessError(
  kind: ProcessErrorKind,
  message: string,
  fields: ProcessErrorFields,
  details: Record<string, unknown> = {},
  cause?: Error,
): ProcessExecutionError {
  const error = new Error(message, cause ? { cause } : undefined);
  return Object.assign(error, fields, details, { kind }) as ProcessExecutionError;
}

function createSpawnError(
  executable: string,
  args: readonly string[],
  stderr: string,
  cause: Error,
): ProcessExecutionError {
  return createProcessError(
    "spawn",
    `Unable to start process "${executable}": ${cause.message}`,
    { executable, args, stderr },
    {},
    cause,
  );
}

function createExitError(
  executable: string,
  args: readonly string[],
  exitCode: number | null,
  signal: NodeJS.Signals | null,
  stderr: string,
): ProcessExecutionError {
  return createProcessError(
    "exit",
    `Process "${executable}" exited ${
      exitCode === null
        ? `after signal ${signal ?? "unknown"}`
        : `with code ${exitCode}`
    }.`,
    { executable, args, stderr },
    { exitCode, signal },
  );
}

function createTimeoutError(
  executable: string,
  args: readonly string[],
  timeoutMs: number,
  stderr: string,
): ProcessExecutionError {
  return createProcessError(
    "timeout",
    `Process "${executable}" timed out after ${timeoutMs} ms.`,
    { executable, args, stderr },
    { timeoutMs },
  );
}

function createAbortedError(
  executable: string,
  args: readonly string[],
  stderr: string,
): ProcessExecutionError {
  return createProcessError(
    "aborted",
    `Process "${executable}" was aborted.`,
    { executable, args, stderr },
  );
}

export interface ProcessResult {
  stdout: string;
  stderr: string;
  exitCode: number;
  signal: NodeJS.Signals | null;
}

export interface RunProcessOptions {
  timeoutMs: number;
  stderrLimitBytes?: number;
  signal?: AbortSignal;
}

export interface StartInteractiveProcessOptions {
  stderrLimitBytes?: number;
}

export interface InteractiveProcess {
  stdin: Writable;
  completion: Promise<ProcessResult>;
  kill(signal?: NodeJS.Signals): boolean;
}

function collectTail(limitBytes: number) {
  let tail: Buffer<ArrayBufferLike> = Buffer.alloc(0);

  return {
    push(chunk: Buffer | string): void {
      const next = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      if (next.length >= limitBytes) {
        tail = next.subarray(next.length - limitBytes);
        return;
      }

      const combined = Buffer.concat([tail, next]);
      tail =
        combined.length > limitBytes
          ? combined.subarray(combined.length - limitBytes)
          : combined;
    },
    read(): string {
      return tail.toString("utf8");
    },
  };
}

function startChild(
  executable: string,
  args: readonly string[],
  stdio: ["pipe", "pipe" | "ignore", "pipe"],
  stderrLimitBytes: number,
): {
  child: ChildProcess;
  stderr: ReturnType<typeof collectTail>;
} {
  const child = spawn(executable, [...args], {
    shell: false,
    windowsHide: true,
    stdio,
  });
  if (!child.stdin || !child.stderr) {
    throw new Error("Failed to create child process pipes.");
  }
  const stderr = collectTail(stderrLimitBytes);
  child.stderr.on("data", (chunk: Buffer | string) => stderr.push(chunk));
  return { child, stderr };
}

function completionFor(
  executable: string,
  args: readonly string[],
  child: ChildProcess,
  stderr: ReturnType<typeof collectTail>,
): Promise<ProcessResult> {
  return new Promise((resolve, reject) => {
    let settled = false;

    const fail = (error: ProcessExecutionError): void => {
      if (settled) return;
      settled = true;
      reject(error);
    };

    child.once("error", (error) => {
      fail(createSpawnError(executable, args, stderr.read(), error));
    });

    child.once("close", (code, signal) => {
      if (settled) return;
      settled = true;

      if (code !== 0) {
        reject(
          createExitError(
            executable,
            args,
            code,
            signal,
            stderr.read(),
          ),
        );
        return;
      }

      resolve({
        stdout: child.stdout?.read()?.toString() ?? "",
        stderr: stderr.read(),
        exitCode: 0,
        signal,
      });
    });
  });
}

export function startInteractiveProcess(
  executable: string,
  args: readonly string[],
  options: StartInteractiveProcessOptions = {},
): InteractiveProcess {
  const stderrLimitBytes =
    options.stderrLimitBytes ?? DEFAULT_STDERR_LIMIT_BYTES;
  const { child, stderr } = startChild(
    executable,
    args,
    ["pipe", "ignore", "pipe"],
    stderrLimitBytes,
  );

  const stdin = child.stdin;
  if (!stdin) {
    throw new Error("Failed to create child process stdin pipe.");
  }

  return {
    stdin,
    completion: completionFor(executable, args, child, stderr),
    kill: (signal = "SIGTERM") => child.kill(signal),
  };
}

export function runProcess(
  executable: string,
  args: readonly string[],
  options: RunProcessOptions,
): Promise<ProcessResult> {
  const stderrLimitBytes =
    options.stderrLimitBytes ?? DEFAULT_STDERR_LIMIT_BYTES;
  const { child, stderr } = startChild(
    executable,
    args,
    ["pipe", "pipe", "pipe"],
    stderrLimitBytes,
  );
  const completion = completionFor(executable, args, child, stderr);

  let stdout = "";
  const stdoutStream = child.stdout;
  if (!stdoutStream) {
    throw new Error("Failed to create child process stdout pipe.");
  }
  stdoutStream.on("data", (chunk: Buffer | string) => {
    stdout += chunk.toString();
  });

  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (callback: () => void): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      options.signal?.removeEventListener("abort", onAbort);
      callback();
    };

    const onAbort = (): void => {
      const error = createAbortedError(executable, args, stderr.read());
      finish(() => {
        child.kill();
        reject(error);
      });
    };

    const timer = setTimeout(() => {
      const error = createTimeoutError(
        executable,
        args,
        options.timeoutMs,
        stderr.read(),
      );
      finish(() => {
        child.kill();
        reject(error);
      });
    }, options.timeoutMs);

    if (options.signal?.aborted) {
      onAbort();
      return;
    }
    options.signal?.addEventListener("abort", onAbort, { once: true });

    completion.then(
      (result) => finish(() => resolve({ ...result, stdout })),
      (error: unknown) => finish(() => reject(error)),
    );
  });
}
