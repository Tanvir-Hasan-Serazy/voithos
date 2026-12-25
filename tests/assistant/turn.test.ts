import { describe, expect, it, vi } from "vitest";
import type { AppLaunchResult } from "../../src/assistant/app-launch.js";
import {
  createAssistantTurn,
  toSpeechText,
  type AssistantTurnEvent,
} from "../../src/assistant/turn.js";

function fixture(launchResult: AppLaunchResult = { status: "not-request" }) {
  const events: AssistantTurnEvent[] = [];
  const provider = {
    answer: vi.fn(async () => "Hello there."),
  };
  const launchApp = vi.fn(async () => launchResult);
  const speech = {
    speak: vi.fn(async () => undefined),
  };
  const turn = createAssistantTurn({
    provider,
    launchApp,
    speech,
    emit: (event) => events.push(event),
  });
  return { turn, events, provider, launchApp, speech };
}

describe("createAssistantTurn", () => {
  it("answers questions, displays the answer, and speaks non-empty text", async () => {
    const { turn, events, provider, speech } = fixture();

    await turn("What is a nebula?", new AbortController().signal);

    expect(provider.answer).toHaveBeenCalledWith(
      "What is a nebula?",
      expect.any(AbortSignal),
    );
    expect(events).toContainEqual({
      type: "message",
      text: "Answer: Hello there.",
    });
    expect(speech.speak).toHaveBeenCalledWith(
      "Hello there.",
      expect.any(AbortSignal),
    );
  });

  it("strips Markdown formatting from speech but keeps the visible answer", async () => {
    const { turn, events, speech, provider } = fixture();
    provider.answer.mockResolvedValueOnce(
      "**Current Conditions:**\n* Mild today\n* Feels warmer in the sun",
    );

    await turn("Weather today?", new AbortController().signal);

    expect(events).toContainEqual({
      type: "message",
      text: "Answer: **Current Conditions:**\n* Mild today\n* Feels warmer in the sun",
    });
    expect(speech.speak).toHaveBeenCalledWith(
      "Current Conditions: Mild today Feels warmer in the sun",
      expect.any(AbortSignal),
    );
  });

  it("reports an allowlisted app launch without calling the provider", async () => {
    const { turn, events, provider, speech } = fixture({
      status: "launched",
      alias: "notepad",
    });

    await turn("open notepad", new AbortController().signal);

    expect(events).toContainEqual({
      type: "message",
      text: "Opened notepad.",
    });
    expect(provider.answer).not.toHaveBeenCalled();
    expect(speech.speak).not.toHaveBeenCalled();
  });

  it("declines unknown and malformed launch requests", async () => {
    const unknown = fixture({ status: "not-permitted", alias: "terminal" });
    await unknown.turn("open terminal", new AbortController().signal);
    expect(unknown.events).toContainEqual({
      type: "message",
      text: 'I can\'t open "terminal" because it isn\'t in permittedApps.',
    });

    const malformed = fixture({ status: "malformed" });
    await malformed.turn("open", new AbortController().signal);
    expect(malformed.events).toContainEqual({
      type: "message",
      text: 'Please say "open <app name>" or "launch <app name>".',
    });
    expect(unknown.provider.answer).not.toHaveBeenCalled();
    expect(malformed.provider.answer).not.toHaveBeenCalled();
  });

  it("does not speak empty provider responses", async () => {
    const { turn, events, speech, provider } = fixture();
    provider.answer.mockResolvedValueOnce(" \n ");

    await turn("Tell me something", new AbortController().signal);

    expect(events).toContainEqual({
      type: "message",
      text: "The assistant returned an empty response.",
    });
    expect(speech.speak).not.toHaveBeenCalled();
  });

  it("reports provider failures and remains resolved for the next turn", async () => {
    const { turn, events, provider } = fixture();
    provider.answer.mockRejectedValueOnce(new Error("Ollama is unavailable"));

    await expect(
      turn("First question", new AbortController().signal),
    ).resolves.toBeUndefined();
    await expect(
      turn("Second question", new AbortController().signal),
    ).resolves.toBeUndefined();

    expect(events).toContainEqual({
      type: "error",
      text: "Assistant error: Ollama is unavailable",
    });
    expect(provider.answer).toHaveBeenCalledTimes(2);
  });

  it("preserves the visible answer when speech output fails", async () => {
    const { turn, events, speech } = fixture();
    speech.speak.mockRejectedValueOnce(new Error("speaker unavailable"));

    await turn("Question", new AbortController().signal);

    expect(events).toContainEqual({
      type: "message",
      text: "Answer: Hello there.",
    });
    expect(events).toContainEqual({
      type: "error",
      text: "Speech output failed: speaker unavailable",
    });
  });

  it("suppresses work and errors after shutdown aborts the turn", async () => {
    const { turn, events, provider, speech } = fixture();
    const controller = new AbortController();
    controller.abort();

    await turn("Question", controller.signal);

    expect(provider.answer).not.toHaveBeenCalled();
    expect(speech.speak).not.toHaveBeenCalled();
    expect(events).toEqual([]);
  });
});
