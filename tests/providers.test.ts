import { describe, expect, it } from "vitest";
import {
  buildBatchUserPrompt,
  CLASSIFIER_SYSTEM_PROMPT,
  createAIProvider,
  parseClassifierResponse,
} from "../src/core/providers";
import { DEFAULT_SETTINGS, type TweetSignal } from "../src/core/types";

describe("Layer 3 Pluggable AI Providers", () => {
  it("parses JSON wrapped in markdown fences, validates category, and filters unknown IDs", () => {
    const raw = `\`\`\`json
{
  "results": [
    { "tweetId": "101", "isSlop": true, "category": "rage_bait", "confidence": 0.92, "reason": "Intentional false claim to spark arguments" },
    { "tweetId": "102", "isSlop": false, "category": "rage_bait", "confidence": 0.88, "reason": "Genuine debate" },
    { "tweetId": "999", "isSlop": true, "category": "empty_prompt", "confidence": 1.0, "reason": "Hallucinated ID should be dropped" }
  ]
}
\`\`\``;

    const parsed = parseClassifierResponse(raw, new Set(["101", "102"]));
    expect(parsed).toHaveLength(2);
    expect(parsed[0]).toEqual({
      tweetId: "101",
      isSlop: true,
      category: "rage_bait",
      confidence: 0.92,
      reason: "Intentional false claim to spark arguments",
    });
    // Non-slop items always normalize category to "clean"
    expect(parsed[1].category).toBe("clean");
  });

  it("includes all 4 slop taxonomy categories in prompt and passes reply/like ratio in batch payload", () => {
    expect(CLASSIFIER_SYSTEM_PROMPT).toContain('"rage_bait"');
    expect(CLASSIFIER_SYSTEM_PROMPT).toContain('"empty_prompt"');
    expect(CLASSIFIER_SYSTEM_PROMPT).toContain('"clickbait_spam"');
    expect(CLASSIFIER_SYSTEM_PROMPT).toContain('"artificial_inflation"');

    const sample: TweetSignal = {
      tweetId: "301",
      text: "Which one are you picking? A or B?",
      author: {
        handle: "engage_account",
        displayName: "Engage",
        isBlueVerified: true,
        isFollowing: false,
        followersCount: 15000,
        followingCount: 500,
        statusesCount: 4000,
        createdAt: "2024-01-01T00:00:00Z",
        bio: "",
      },
      hasVideo: false,
      hasImage: true,
      hasExternalLink: false,
      isReply: false,
      isRetweet: false,
      isSelfQuote: true,
      videoDurationMs: 4000,
      viewsCount: 90000,
      likesCount: 120,
      repliesCount: 450,
      source: "graphql",
    };

    const prompt = buildBatchUserPrompt([sample]);
    expect(prompt).toContain('"replies":450');
    expect(prompt).toContain('"likes":120');
    expect(prompt).toContain('"isSelfQuote":true');
    expect(prompt).toContain('"videoDurationSec":4');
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
