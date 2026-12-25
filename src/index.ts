import { createInterface } from "node:readline";
import { loadConfig, loadLocalEnv, type AppConfig } from "./core/config.js";
import { createAppLauncher } from "./assistant/app-launch.js";
import {
  createGeminiProvider,
  createOpenAICompatibleProvider,
  createOllamaProvider,
} from "./assistant/provider.js";
import { createWebSearchProvider } from "./assistant/web-search.js";
import { createAssistantTurn } from "./assistant/turn.js";
import { createVoiceInput } from "./input/voice-input.js";
import { createGreeting } from "./output/greeting.js";
import { createKokoroSpeechOutput } from "./speech/kokoro.js";
import {
  printIdlePrompt,
  printStartupError,
  printVoiceEvent,
} from "./output/console.js";

async function main(): Promise<void> {
  try {
    loadLocalEnv();
  } catch (error) {
    printStartupError(error);
    process.exitCode = 1;
    return;
  }

  let config: AppConfig;
  try {
    config = loadConfig();
  } catch (error) {
    printStartupError(error);
    process.exitCode = 1;
    return;
  }

  const readline = createInterface({
    input: process.stdin,
    output: process.stdout,
    terminal: Boolean(process.stdin.isTTY),
  });
  const speech = createKokoroSpeechOutput({
    modelPath: config.kokoroModelPath,
    voice: config.kokoroVoice,
  });
  const assistantTurn = createAssistantTurn({
    provider: createWebSearchProvider((() => {
      switch (config.provider) {
        case "gemini":
          return createGeminiProvider();
        case "openai":
          return createOpenAICompatibleProvider({
            providerName: "OpenAI",
            apiKeyEnv: "OPENAI_API_KEY",
            model: config.openaiModel ?? "gpt-4.1-mini",
          });
        case "openai-compatible":
          return createOpenAICompatibleProvider({
            providerName: "OpenAI-compatible provider",
            apiKeyEnv: config.compatibleApiKeyEnv ?? "COMPATIBLE_API_KEY",
            model: config.compatibleModel ?? "your-model-name",
            baseUrl: config.compatibleBaseUrl ?? "https://api.example.com/v1",
          });
        case "ollama":
          return createOllamaProvider({
            baseUrl: config.ollamaBaseUrl,
            modelTag: config.ollamaModelTag,
          });
      }
    })()),
    launchApp: createAppLauncher(config.permittedApps),
    speech,
    emit: printVoiceEvent,
  });
  const voiceInput = createVoiceInput(config, printVoiceEvent, {
    handleUtterance: assistantTurn,
  });
  let shuttingDown: Promise<void> | undefined;
  let shutdownStarted = false;
  let greetingComplete = false;
  const greetingController = new AbortController();
  let greetingTask: Promise<void> | undefined;

  const shutdown = (): Promise<void> => {
    if (shuttingDown) return shuttingDown;
    shutdownStarted = true;
    shuttingDown = (async () => {
      readline.close();
      greetingController.abort();
      await voiceInput.shutdown();
      await greetingTask;
      console.log("Voithos stopped.");
    })();
    return shuttingDown;
  };

  readline.on("line", () => {
    if (greetingComplete) void voiceInput.pressEnter();
  });
  readline.on("SIGINT", () => {
    void shutdown();
  });
  process.once("SIGINT", () => {
    void shutdown();
  });
  readline.on("close", () => {
    if (!shutdownStarted) void shutdown();
  });

  const greeting = createGreeting();
  console.log(greeting);
  greetingTask = (async () => {
    try {
      await speech.speak(greeting, greetingController.signal);
    } catch (error) {
      if (!greetingController.signal.aborted) {
        const detail = error instanceof Error ? error.message : String(error);
        printVoiceEvent({
          type: "error",
          text: `Speech output failed: ${detail}`,
        });
      }
    } finally {
      greetingComplete = true;
      if (!shutdownStarted) printIdlePrompt();
    }
  })();
}

void main();
