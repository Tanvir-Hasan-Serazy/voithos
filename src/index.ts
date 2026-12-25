import { createInterface } from "node:readline";
import { loadConfig, type AppConfig } from "./core/config.js";
import { createVoiceInput } from "./input/voice-input.js";
import {
  printIdlePrompt,
  printStartupError,
  printVoiceEvent,
} from "./output/console.js";

async function main(): Promise<void> {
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
  const voiceInput = createVoiceInput(config, printVoiceEvent);
  let shuttingDown: Promise<void> | undefined;
  let shutdownStarted = false;

  const shutdown = (): Promise<void> => {
    if (shuttingDown) return shuttingDown;
    shutdownStarted = true;
    shuttingDown = (async () => {
      readline.close();
      await voiceInput.shutdown();
      console.log("Voithos stopped.");
    })();
    return shuttingDown;
  };

  readline.on("line", () => {
    void voiceInput.pressEnter();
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

  printIdlePrompt();
}

void main();
