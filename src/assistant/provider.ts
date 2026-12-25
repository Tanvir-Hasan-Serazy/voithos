export interface AssistantProvider {
  answer(utterance: string, signal?: AbortSignal): Promise<string>;
}

export const ASSISTANT_SYSTEM_PROMPT =
  "You are Voithos, a concise and helpful local voice assistant. Answer informational questions. You cannot run commands, modify files, or perform actions. The only supported action is opening an explicitly permitted application, which is handled separately. Never claim to have performed an action.";

export interface OllamaProviderOptions {
  baseUrl: string;
  modelTag: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

type OllamaResponse = {
  response?: unknown;
  error?: unknown;
};

export function createOllamaProvider(
  options: OllamaProviderOptions,
): AssistantProvider {
  const baseUrl = options.baseUrl.replace(/\/+$/, "");
  const modelTag = options.modelTag;
  const timeoutMs = options.timeoutMs ?? 30_000;
  const fetchImpl = options.fetchImpl ?? fetch;

  return {
    async answer(utterance: string, signal?: AbortSignal): Promise<string> {
      const controller = new AbortController();
      const onAbort = (): void => controller.abort();
      if (signal?.aborted) controller.abort();
      else signal?.addEventListener("abort", onAbort, { once: true });
      const timeout = setTimeout(() => controller.abort(), timeoutMs);

      try {
        const response = await fetchImpl(`${baseUrl}/api/generate`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            model: modelTag,
            system: ASSISTANT_SYSTEM_PROMPT,
            prompt: utterance,
            stream: false,
          }),
          signal: controller.signal,
        });

        if (!response.ok) {
          const detail = await response.text().catch(() => "");
          throw new Error(
            `Ollama request failed (${response.status})${detail ? `: ${detail}` : ""}`,
          );
        }

        let data: OllamaResponse;
        try {
          data = (await response.json()) as OllamaResponse;
        } catch (error) {
          throw new Error("Ollama returned an invalid JSON response.", {
            cause: error,
          });
        }

        if (typeof data.error === "string" && data.error.length > 0) {
          throw new Error(`Ollama error: ${data.error}`);
        }
        if (typeof data.response !== "string") {
          throw new Error("Ollama returned an invalid response: missing text.");
        }
        return data.response;
      } catch (error) {
        if (signal?.aborted) throw new Error("Assistant request cancelled.", { cause: error });
        if (controller.signal.aborted) {
          throw new Error(`Ollama request timed out after ${timeoutMs} ms.`, {
            cause: error,
          });
        }
        if (error instanceof Error && error.message.startsWith("Ollama")) {
          throw error;
        }
        throw new Error(
          `Unable to reach Ollama at ${baseUrl}. Make sure Ollama is running and model "${modelTag}" is available.`,
          { cause: error },
        );
      } finally {
        clearTimeout(timeout);
        signal?.removeEventListener("abort", onAbort);
      }
    },
  };
}
