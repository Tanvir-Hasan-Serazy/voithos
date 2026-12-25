import { spawn, type ChildProcess, type SpawnOptions } from "node:child_process";
import type { AppConfig } from "../core/config.js";

export type AppLaunchResult =
  | { status: "not-request" }
  | { status: "malformed" }
  | { status: "not-permitted"; alias: string }
  | { status: "launched"; alias: string }
  | { status: "failed"; alias: string; error: Error };

export type AppSpawn = (
  executable: string,
  args: string[],
  options: SpawnOptions,
) => ChildProcess;

const normalizeAlias = (alias: string): string =>
  alias.trim().replace(/\s+/g, " ").toLocaleLowerCase("en-US");

function parseLaunchAlias(utterance: string):
  | { kind: "not-request" }
  | { kind: "malformed" }
  | { kind: "request"; alias: string } {
  const input = utterance.trim();
  const command = /^(open|launch)(?:\s|$)/i.exec(input);
  if (!command) return { kind: "not-request" };

  const alias = input.slice(command[0].length).trim().replace(/[.!?]+$/, "").trim();
  return alias ? { kind: "request", alias } : { kind: "malformed" };
}

export function createAppLauncher(
  permittedApps: AppConfig["permittedApps"],
  spawnProcess: AppSpawn = spawn,
): (utterance: string) => Promise<AppLaunchResult> {
  const appsByAlias = new Map(
    Object.entries(permittedApps).map(([alias, app]) => [
      normalizeAlias(alias),
      { alias, ...app },
    ]),
  );

  return async (utterance) => {
    const parsed = parseLaunchAlias(utterance);
    if (parsed.kind === "not-request") return { status: "not-request" };
    if (parsed.kind === "malformed") return { status: "malformed" };

    const app = appsByAlias.get(normalizeAlias(parsed.alias));
    if (!app) return { status: "not-permitted", alias: parsed.alias };

    try {
      await new Promise<void>((resolve, reject) => {
        let child: ChildProcess;
        try {
          child = spawnProcess(app.executablePath, [...app.args], {
            shell: false,
            windowsHide: true,
            detached: true,
            stdio: "ignore",
          });
        } catch (error) {
          reject(error);
          return;
        }

        child.once("spawn", () => {
          child.unref();
          resolve();
        });
        child.once("error", reject);
      });
      return { status: "launched", alias: app.alias };
    } catch (error) {
      return {
        status: "failed",
        alias: app.alias,
        error: error instanceof Error ? error : new Error(String(error)),
      };
    }
  };
}
