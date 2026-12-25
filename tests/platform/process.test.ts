import { describe, expect, it } from "vitest";
import {
  runProcess,
  startInteractiveProcess,
} from "../../src/platform/process.js";

describe("process helpers", () => {
  it("captures successful process output", async () => {
    const result = await runProcess(
      process.execPath,
      ["-e", 'process.stdout.write("done")'],
      { timeoutMs: 2_000 },
    );

    expect(result.stdout).toBe("done");
    expect(result.exitCode).toBe(0);
  });

  it("reports a non-zero exit with stderr diagnostics", async () => {
    await expect(
      runProcess(
        process.execPath,
        ["-e", 'process.stderr.write("bad input"); process.exit(7)'],
        { timeoutMs: 2_000 },
      ),
    ).rejects.toMatchObject({
      kind: "exit",
      exitCode: 7,
      stderr: "bad input",
    });
  });

  it("preserves an argument containing spaces as one argv value", async () => {
    const argument = "value with embedded spaces";
    const result = await runProcess(
      process.execPath,
      [
        "-e",
        'process.stdout.write(JSON.stringify(process.argv.slice(1)))',
        argument,
      ],
      { timeoutMs: 2_000 },
    );

    expect(JSON.parse(result.stdout)).toEqual([argument]);
  });

  it("reports a missing executable instead of waiting for close", async () => {
    await expect(
      runProcess(
        "voithos-executable-that-does-not-exist",
        [],
        { timeoutMs: 2_000 },
      ),
    ).rejects.toMatchObject({ kind: "spawn" });
  });

  it("kills and reports a process that exceeds its timeout", async () => {
    await expect(
      runProcess(
        process.execPath,
        ["-e", "setTimeout(() => {}, 10_000)"],
        { timeoutMs: 50 },
      ),
    ).rejects.toMatchObject({ kind: "timeout", timeoutMs: 50 });
  });

  it("kills and reports a process when its abort signal fires", async () => {
    const controller = new AbortController();
    const pending = runProcess(
      process.execPath,
      ["-e", "setTimeout(() => {}, 10_000)"],
      { timeoutMs: 10_000, signal: controller.signal },
    );

    controller.abort();

    await expect(pending).rejects.toMatchObject({ kind: "aborted" });
  });

  it("provides stdin control for interactive child processes", async () => {
    const processHandle = startInteractiveProcess(process.execPath, [
      "-e",
      'process.stdin.once("data", () => process.exit(0))',
    ]);
    const completion = processHandle.completion;

    processHandle.stdin.write("q");
    await expect(completion).resolves.toMatchObject({ exitCode: 0 });
  });
});
