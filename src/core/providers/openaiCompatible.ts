import type { AIClassificationItem, TweetSignal } from "../types";
import {
  buildBatchUserPrompt,
  CLASSIFIER_SYSTEM_PROMPT,
  parseClassifierResponse,
  type AIProvider,
} from "./types";

export interface OpenAICompatibleConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
}

/**
 * BYOK provider compatible with OpenAI, Groq, Gemini (OpenAI endpoint), and OpenRouter.
 * API key stays strictly in local browser storage and calls the provider directly from the Service Worker.
 */
export class OpenAICompatibleProvider implements AIProvider {
  readonly name = "openai_compatible";
  private readonly baseUrl: string;
  private readonly apiKey: string;
  private readonly model: string;

  constructor(config: OpenAICompatibleConfig) {
    this.baseUrl = config.baseUrl.replace(/\/+$/, "");
    this.apiKey = config.apiKey.trim();
    this.model = config.model.trim();
  }

  async classifyBatch(tweets: TweetSignal[]): Promise<AIClassificationItem[]> {
    if (!tweets.length) return [];
    if (!this.apiKey) {
      throw new Error("Missing BYOK API key");
    }

    const endpoint = `${this.baseUrl}/chat/completions`;
    const resp = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify({
        model: this.model,
        temperature: 0.1,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: CLASSIFIER_SYSTEM_PROMPT },
          { role: "user", content: buildBatchUserPrompt(tweets) },
        ],
      }),
    });

    if (!resp.ok) {
      const errBody = await resp.text().catch(() => "");
      throw new Error(`BYOK HTTP ${resp.status}: ${errBody.slice(0, 180)}`);
    }

    const data = (await resp.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const content = data.choices?.[0]?.message?.content ?? "";
    const expectedIds = new Set(tweets.map((t) => t.tweetId));
    return parseClassifierResponse(content, expectedIds);
  }
}
