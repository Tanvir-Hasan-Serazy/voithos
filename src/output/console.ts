import type { VoiceInputEvent } from "../input/voice-input.js";

export function printIdlePrompt(): void {
  console.log("Idle — press Enter to start recording.");
}

export function printVoiceEvent(event: VoiceInputEvent): void {
  switch (event.type) {
    case "recording":
      console.log("Recording… press Enter to stop.");
      break;
    case "idle":
      printIdlePrompt();
      break;
    case "transcript":
      console.log(`Transcript: ${event.text}`);
      console.log(`Stop-to-transcript: ${event.elapsedMs} ms`);
      break;
    case "message":
      console.log(event.text);
      break;
    case "error":
      console.error(event.text);
      break;
  }
}

export function printStartupError(error: unknown): void {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`Unable to start Voithos: ${message}`);
}
