import { readFileSync } from "node:fs";
import { dirname, isAbsolute, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";

const configSchema = z.object({
  ffmpegPath: z.string().trim().min(1),
  whisperCliPath: z.string().trim().min(1),
  whisperModelPath: z.string().trim().min(1),
  micDevice: z.string().trim().min(1),
  provider: z.literal("ollama"),
  ollamaBaseUrl: z
    .string()
    .url()
    .refine(
      (value) => value.startsWith("http://") || value.startsWith("https://"),
      { message: "must use HTTP or HTTPS" },
    ),
  ollamaModelTag: z.string().trim().min(1),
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
  kokoroVoice: z.string().trim().min(1).default("bm_george"),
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
