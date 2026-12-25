import type { AppLaunchResult } from "./app-launch.js";
import type { AssistantProvider } from "./provider.js";
import type { SpeechOutput } from "../speech/kokoro.js";

export type AssistantTurnEvent =
  | { type: "message"; text: string }
  | { type: "error"; text: string };

export interface AssistantTurnOptions {
  provider: AssistantProvider;
  launchApp: (utterance: string) => Promise<AppLaunchResult>;
  speech: SpeechOutput;
  emit: (event: AssistantTurnEvent) => void;
}

const message = (
  emit: AssistantTurnOptions["emit"],
  text: string,
): void => emit({ type: "message", text });

const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

export function toSpeechText(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, (block) => block.replace(/```[^\n]*\n?|```/g, ""))
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/^\s{0,3}#{1,6}\s+/gm, "")
    .replace(/^\s*>\s?/gm, "")
    .replace(/^\s*[-*+]\s+/gm, "")
    .replace(/^\s*\d+[.)]\s+/gm, "")
    .replace(/(\*\*|__)(.*?)\1/g, "$2")
    .replace(/([*_~])/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function createAssistantTurn(
  options: AssistantTurnOptions,
): (utterance: string, signal: AbortSignal) => Promise<void> {
  return async (utterance, signal) => {
    if (signal.aborted) return;

    let launchResult: AppLaunchResult;
    try {
      launchResult = await options.launchApp(utterance);
    } catch (error) {
      if (!signal.aborted) {
        options.emit({
          type: "error",
          text: `Application launch failed: ${errorMessage(error)}`,
        });
      }
      return;
    }
    if (signal.aborted) return;

    switch (launchResult.status) {
      case "malformed":
        message(
          options.emit,
          'Please say "open <app name>" or "launch <app name>".',
        );
        return;
      case "not-permitted":
        message(
          options.emit,
          `I can't open "${launchResult.alias}" because it isn't in permittedApps.`,
        );
        return;
      case "launched":
        message(options.emit, `Opened ${launchResult.alias}.`);
        return;
      case "failed":
        options.emit({
          type: "error",
          text: `Could not launch ${launchResult.alias}: ${launchResult.error.message}`,
        });
        return;
      case "not-request":
        break;
    }

    let answer: string;
    try {
      answer = await options.provider.answer(utterance, signal);
    } catch (error) {
      if (!signal.aborted) {
        options.emit({
          type: "error",
          text: `Assistant error: ${errorMessage(error)}`,
        });
      }
      return;
    }

    if (signal.aborted) return;
    const visibleAnswer = answer.trim();
    if (!visibleAnswer) {
      message(options.emit, "The assistant returned an empty response.");
      return;
    }

    message(options.emit, `Answer: ${visibleAnswer}`);
    try {
      await options.speech.speak(toSpeechText(visibleAnswer), signal);
    } catch (error) {
      if (!signal.aborted) {
        options.emit({
          type: "error",
          text: `Speech output failed: ${errorMessage(error)}`,
        });
      }
    }
  };
}
