import { EventEmitter } from "node:events";
import type { ChildProcess } from "node:child_process";
import { describe, expect, it, vi } from "vitest";
import {
  createAppLauncher,
  type AppSpawn,
} from "../../src/assistant/app-launch.js";

function fakeChild(): ChildProcess & { unref: ReturnType<typeof vi.fn> } {
  return Object.assign(new EventEmitter(), {
    unref: vi.fn(),
  }) as unknown as ChildProcess & { unref: ReturnType<typeof vi.fn> };
}

const permittedApps = {
  notepad: {
    executablePath: "C:\\Windows\\System32\\notepad.exe",
    args: ["notes file.txt"],
  },
};

describe("createAppLauncher", () => {
  it("launches only the configured executable with its fixed argv", async () => {
    const child = fakeChild();
    const spawnProcess = vi.fn<AppSpawn>(() => child);
    const launch = createAppLauncher(permittedApps, spawnProcess);

    const result = launch("Launch NOTEPAD!");
    child.emit("spawn");

    await expect(result).resolves.toEqual({
      status: "launched",
      alias: "notepad",
    });
    expect(spawnProcess).toHaveBeenCalledWith(
      "C:\\Windows\\System32\\notepad.exe",
      ["notes file.txt"],
      expect.objectContaining({
        shell: false,
        detached: true,
        windowsHide: true,
      }),
    );
    expect(child.unref).toHaveBeenCalledOnce();
  });

  it("declines unknown aliases without spawning a process", async () => {
    const spawnProcess = vi.fn<AppSpawn>();
    const launch = createAppLauncher(permittedApps, spawnProcess);

    await expect(launch("open powershell")).resolves.toEqual({
      status: "not-permitted",
      alias: "powershell",
    });
    expect(spawnProcess).not.toHaveBeenCalled();
  });

  it("does not treat other utterances as launch commands and catches malformed forms", async () => {
    const spawnProcess = vi.fn<AppSpawn>();
    const launch = createAppLauncher(permittedApps, spawnProcess);

    await expect(launch("please open notepad")).resolves.toEqual({
      status: "not-request",
    });
    await expect(launch("open")).resolves.toEqual({ status: "malformed" });
    expect(spawnProcess).not.toHaveBeenCalled();
  });

  it("reports process start failures without executing utterance text", async () => {
    const child = fakeChild();
    const spawnProcess = vi.fn<AppSpawn>(() => child);
    const launch = createAppLauncher(permittedApps, spawnProcess);

    const result = launch("open notepad");
    child.emit("error", new Error("access denied"));

    await expect(result).resolves.toMatchObject({
      status: "failed",
      alias: "notepad",
      error: new Error("access denied"),
    });
    expect(spawnProcess).toHaveBeenCalledWith(
      "C:\\Windows\\System32\\notepad.exe",
      ["notes file.txt"],
      expect.objectContaining({ shell: false }),
    );
  });
});
