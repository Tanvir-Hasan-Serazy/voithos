import { describe, expect, it, vi } from "vitest";
import { createOllamaProvider } from "../../src/assistant/provider.js";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

describe("OllamaProvider", () => {
  it("sends the utterance to Ollama and returns its response", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValue(jsonResponse({ response: "Hello there." }));
    const provider = createOllamaProvider({
      baseUrl: "http://127.0.0.1:11434/",
      modelTag: "qwen3.5:4b",
      fetchImpl,
    });

    await expect(provider.answer("Hi")).resolves.toBe("Hello there.");
    expect(fetchImpl).toHaveBeenCalledWith(
      "http://127.0.0.1:11434/api/generate",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          model: "qwen3.5:4b",
          system:
            "You are Voithos, a concise and helpful local voice assistant. Answer informational questions. You cannot run commands, modify files, or perform actions. The only supported action is opening an explicitly permitted application, which is handled separately. Never claim to have performed an action.",
          prompt: "Hi",
          stream: false,
        }),
      }),
    );
  });

  it("reports an unavailable runtime with setup guidance", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockRejectedValue(new TypeError("fetch failed"));
    const provider = createOllamaProvider({
      baseUrl: "http://127.0.0.1:11434",
      modelTag: "qwen3.5:4b",
      fetchImpl,
    });

    await expect(provider.answer("Hi")).rejects.toThrow(
      /Unable to reach Ollama.*model "qwen3.5:4b"/,
    );
  });

  it("rejects invalid provider responses and model errors", async () => {
    const invalid = createOllamaProvider({
      baseUrl: "http://127.0.0.1:11434",
      modelTag: "missing-model",
      fetchImpl: vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({})),
    });
    await expect(invalid.answer("Hi")).rejects.toThrow(/invalid response/);

    const missingModel = createOllamaProvider({
      baseUrl: "http://127.0.0.1:11434",
      modelTag: "missing-model",
      fetchImpl: vi
        .fn<typeof fetch>()
        .mockResolvedValue(jsonResponse({ error: "model not found" })),
    });
    await expect(missingModel.answer("Hi")).rejects.toThrow(
      /Ollama error: model not found/,
    );
  });

  it("bounds the request and reports timeout", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockImplementation(
      (_input, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () =>
            reject(new DOMException("Aborted", "AbortError")),
          );
        }),
    );
    const provider = createOllamaProvider({
      baseUrl: "http://127.0.0.1:11434",
      modelTag: "qwen3.5:4b",
      timeoutMs: 5,
      fetchImpl,
    });

    await expect(provider.answer("Hi")).rejects.toThrow(/timed out after 5 ms/);
  });

  it("cancels the HTTP request when its turn is aborted", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockImplementation(
      (_input, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () =>
            reject(new DOMException("Aborted", "AbortError")),
          );
        }),
    );
    const provider = createOllamaProvider({
      baseUrl: "http://127.0.0.1:11434",
      modelTag: "qwen3.5:4b",
      fetchImpl,
    });
    const controller = new AbortController();
    const answer = provider.answer("Hi", controller.signal);

    controller.abort();

    await expect(answer).rejects.toThrow(/request cancelled/);
  });
});
