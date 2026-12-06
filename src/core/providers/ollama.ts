import type { AIClassificationItem, TweetSignal } from "../types";
import {
  buildBatchUserPrompt,
  CLASSIFIER_SYSTEM_PROMPT,
  parseClassifierResponse,
  type AIProvider,
} from "./types";

export interface OllamaConfig {
  baseUrl: string;
  model: string;
}

/**
 * Self-hosted / local Ollama provider (e.g., http://localhost:11434 or a LAN server).
 * Zero API cost and 100% private.
 */
export class OllamaProvider implements AIProvider {
  readonly name = "ollama";
  private readonly baseUrl: string;
  private readonly model: string;

  constructor(config: OllamaConfig) {
    this.baseUrl = config.baseUrl.replace(/\/+$/, "");
    this.model = config.model.trim();
  }

  async classifyBatch(tweets: TweetSignal[]): Promise<AIClassificationItem[]> {
    if (!tweets.length) return [];

    const endpoint = `${this.baseUrl}/api/chat`;
    const resp = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: this.model,
        stream: false,
        format: "json",
        options: { temperature: 0.1, num_predict: 500 },
        messages: [
          { role: "system", content: CLASSIFIER_SYSTEM_PROMPT },
          { role: "user", content: buildBatchUserPrompt(tweets) },
        ],
      }),
    });

    if (!resp.ok) {
      const errBody = await resp.text().catch(() => "");
      throw new Error(`Ollama HTTP ${resp.status}: ${errBody.slice(0, 180)}`);
    }

    const data = (await resp.json()) as {
      message?: { content?: string };
    };
    const content = data.message?.content ?? "";
    const expectedIds = new Set(tweets.map((t) => t.tweetId));
    return parseClassifierResponse(content, expectedIds);
  }
}
