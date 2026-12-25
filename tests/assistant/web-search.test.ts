import { describe, expect, it, vi } from "vitest";
import {
  createWebSearchProvider,
  isWebSearchRequest,
} from "../../src/assistant/web-search.js";
import type { AssistantProvider } from "../../src/assistant/provider.js";

describe("web search", () => {
  it("detects common live-information requests", () => {
    expect(isWebSearchRequest("What is the weather in Dhaka today?")).toBe(true);
    expect(isWebSearchRequest("Search for the latest news")).toBe(true);
    expect(isWebSearchRequest("Tell me a joke")).toBe(false);
  });

  it("searches Tavily and supplies results to the selected assistant provider", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          answer: "It is sunny.",
          results: [
            {
              title: "Weather",
              url: "https://weather.example/today",
              content: "Sunny and warm in Dhaka.",
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );
    const answer = vi.fn<AssistantProvider["answer"]>().mockResolvedValue(
      "It is sunny. https://weather.example/today",
    );
    const provider = createWebSearchProvider({ answer }, {
      apiKey: "test-key",
      fetchImpl,
    });

    await expect(
      provider.answer("What is the weather in Dhaka today?"),
    ).resolves.toContain("weather.example");
    expect(fetchImpl).toHaveBeenCalledWith(
      "https://api.tavily.com/search",
      expect.objectContaining({
        method: "POST",
        body: expect.stringContaining('"api_key":"test-key"'),
      }),
    );
    expect(answer).toHaveBeenCalledWith(
      expect.stringContaining("Sunny and warm in Dhaka."),
      undefined,
    );
  });

  it("does not search for ordinary questions", async () => {
    const answer = vi.fn<AssistantProvider["answer"]>().mockResolvedValue("Fine.");
    const fetchImpl = vi.fn<typeof fetch>();
    const provider = createWebSearchProvider({ answer }, {
      apiKey: "test-key",
      fetchImpl,
    });

    await expect(provider.answer("Tell me a joke")).resolves.toBe("Fine.");
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("returns search information if the assistant gives an empty answer", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          answer: "It is mild today.",
          results: [
            {
              title: "Dhaka weather",
              url: "https://weather.example/dhaka",
              content: "The temperature is 24 C with a light breeze.",
            },
          ],
        }),
        { status: 200 },
      ),
    );
    const provider: AssistantProvider = {
      answer: vi.fn().mockResolvedValue("   "),
    };
    const search = createWebSearchProvider(provider, {
      apiKey: "test-key",
      fetchImpl,
    });

    await expect(search.answer("Weather in Dhaka today")).resolves.toContain(
      "It is mild today.",
    );
  });

  it("does not count assistant generation time against the Tavily timeout", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          results: [
            {
              title: "Weather",
              url: "https://weather.example",
              content: "Mild conditions.",
            },
          ],
        }),
        { status: 200 },
      ),
    );
    const provider: AssistantProvider = {
      answer: vi.fn<AssistantProvider["answer"]>(
        () =>
          new Promise<string>((resolve) => {
            setTimeout(() => resolve("It is mild."), 20);
          }),
      ),
    };
    const search = createWebSearchProvider(provider, {
      apiKey: "test-key",
      timeoutMs: 5,
      fetchImpl,
    });

    await expect(search.answer("Weather in Dhaka today")).resolves.toBe(
      "It is mild.",
    );
  });

  it("requires a key only when the utterance needs live search", async () => {
    const provider = createWebSearchProvider(
      { answer: vi.fn().mockResolvedValue("ok") },
      { apiKey: "" },
    );
    await expect(
      provider.answer("Search for today's weather in Dhaka"),
    ).rejects.toThrow(/TAVILY_API_KEY is not set/);
  });
});
