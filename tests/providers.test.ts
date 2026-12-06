import { describe, expect, it } from "vitest";
import { createAIProvider, parseClassifierResponse } from "../src/core/providers";
import { DEFAULT_SETTINGS } from "../src/core/types";

describe("Layer 3 Pluggable AI Providers", () => {
  it("parses JSON wrapped in markdown fences and filters unknown IDs", () => {
    const raw = `\`\`\`json
{
  "results": [
    { "tweetId": "101", "isSlop": true, "confidence": 0.92, "reason": "Movie recap clickbait without source" },
    { "tweetId": "999", "isSlop": true, "confidence": 1.0, "reason": "Hallucinated ID should be dropped" }
  ]
}
\`\`\``;

    const parsed = parseClassifierResponse(raw, new Set(["101"]));
    expect(parsed).toHaveLength(1);
    expect(parsed[0]).toEqual({
      tweetId: "101",
      isSlop: true,
      confidence: 0.92,
      reason: "Movie recap clickbait without source",
    });
  });

  it("returns null in Zero-Config mode and instantiates BYOK / Ollama cleanly", () => {
    expect(createAIProvider({ ...DEFAULT_SETTINGS, aiProvider: "none" })).toBeNull();

    expect(
      createAIProvider({
        ...DEFAULT_SETTINGS,
        aiProvider: "openai_compatible",
        byokApiKey: "",
      })
    ).toBeNull();

    const byok = createAIProvider({
      ...DEFAULT_SETTINGS,
      aiProvider: "openai_compatible",
      byokApiKey: "gsk_test_123",
      byokBaseUrl: "https://api.groq.com/openai/v1",
      byokModel: "llama-3.1-8b-instant",
    });
    expect(byok?.name).toBe("openai_compatible");

    const ollama = createAIProvider({
      ...DEFAULT_SETTINGS,
      aiProvider: "ollama",
      ollamaBaseUrl: "http://192.168.0.62:11434",
      ollamaModel: "qwen2.5:7b",
    });
    expect(ollama?.name).toBe("ollama");
  });
});
