import { existsSync, readFileSync } from "node:fs";
import { dirname, isAbsolute, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";

const configSchema = z.object({
  ffmpegPath: z.string().trim().min(1),
  whisperCliPath: z.string().trim().min(1),
  whisperModelPath: z.string().trim().min(1),
  micDevice: z.string().trim().min(1),
  provider: z.enum(["ollama", "gemini", "openai", "openai-compatible"]),
  ollamaBaseUrl: z
    .string()
    .url()
    .refine(
      (value) => value.startsWith("http://") || value.startsWith("https://"),
      { message: "must use HTTP or HTTPS" },
    ),
  ollamaModelTag: z.string().trim().min(1),
  openaiModel: z.string().trim().min(1).optional(),
  compatibleBaseUrl: z.string().url().optional(),
  compatibleModel: z.string().trim().min(1).optional(),
  compatibleApiKeyEnv: z.string().trim().min(1).optional(),
  permittedApps: z
    .record(
      z.string().trim().min(1),
      z.object({
        executablePath: z.string().trim().min(1),
        args: z.array(z.string()),
      }),
    )
    .default({}),
  kokoroModelPath: z.string().trim().min(1).default("models/kokoro"),
  kokoroVoice: z.string().trim().min(1).default("bm_lewis"),
});

export type AppConfig = z.infer<typeof configSchema>;

export type ConfigError = Error & { name: "ConfigError" };

export function createConfigError(
  message: string,
  options?: ErrorOptions,
): ConfigError {
  return Object.assign(new Error(message, options), {
    name: "ConfigError" as const,
  });
}

export function isConfigError(error: unknown): error is ConfigError {
  return error instanceof Error && error.name === "ConfigError";
}

const projectConfigPath = fileURLToPath(
  new URL("../../config.json", import.meta.url),
);
const projectEnvPath = fileURLToPath(new URL("../../.env", import.meta.url));

export function loadLocalEnv(envPath = projectEnvPath): void {
  if (!existsSync(envPath)) return;
  const contents = readFileSync(envPath, "utf8");
  for (const rawLine of contents.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const match = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (!match) continue;
    const key = match[1]!;
    let value = match[2]!.trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    } else {
      value = value.replace(/\s+#.*$/, "").trim();
    }
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

function resolveConfiguredPath(value: string, configDirectory: string): string {
  if (isAbsolute(value)) {
    return value;
  }

  if (value.includes("/") || value.includes("\\")) {
    return resolve(configDirectory, value);
  }

  // Bare command names are intentionally passed through for OS PATH lookup.
  return value;
}

export function loadConfig(configPath = projectConfigPath): AppConfig {
  const absoluteConfigPath = resolve(configPath);
  let contents: string;

  try {
    contents = readFileSync(absoluteConfigPath, "utf8");
  } catch (error) {
    const detail =
      error instanceof Error ? error.message : "unknown filesystem error";
    throw createConfigError(
      `Unable to read config file "${absoluteConfigPath}": ${detail}`,
      { cause: error },
    );
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(contents);
  } catch (error) {
    throw createConfigError(
      `Config file "${absoluteConfigPath}" contains malformed JSON.`,
      { cause: error },
    );
  }

  const result = configSchema.safeParse(parsedJson);
  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `${issue.path.join(".") || "config"}: ${issue.message}`)
      .join("; ");
    throw createConfigError(
      `Config file "${absoluteConfigPath}" is invalid: ${details}`,
    );
  }

  const configDirectory = dirname(absoluteConfigPath);
  return {
    ...result.data,
    ffmpegPath: resolveConfiguredPath(result.data.ffmpegPath, configDirectory),
    whisperCliPath: resolveConfiguredPath(
      result.data.whisperCliPath,
      configDirectory,
    ),
    whisperModelPath: resolveConfiguredPath(
      result.data.whisperModelPath,
      configDirectory,
    ),
    permittedApps: Object.fromEntries(
      Object.entries(result.data.permittedApps).map(([alias, app]) => [
        alias.trim(),
        {
          ...app,
          executablePath: resolveConfiguredPath(
            app.executablePath,
            configDirectory,
          ),
        },
      ]),
    ),
    kokoroModelPath: resolveConfiguredPath(
      result.data.kokoroModelPath,
      configDirectory,
    ),
  };
}
