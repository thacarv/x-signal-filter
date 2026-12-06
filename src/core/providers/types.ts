import type { AIClassificationItem, TweetSignal } from "../types";

export interface AIProvider {
  readonly name: string;
  classifyBatch(tweets: TweetSignal[]): Promise<AIClassificationItem[]>;
}

export const CLASSIFIER_SYSTEM_PROMPT = `You are a precision feed-quality classifier for X (Twitter).
Your job is to separate genuine human posts (opinions, news, dev logs, humor, art, discussion) from engagement-farming / AI-slop / repurposed monetization-farm posts (movie-recap bait clips without source, rage-bait templates, "comment X" farming, bot/aggregator reposts designed purely to farm impressions).

Be conservative: when in doubt, classify as NOT slop (isSlop: false) to avoid hiding genuine human content.
Return ONLY valid JSON matching this exact schema:
{
  "results": [
    {
      "tweetId": "<exact id>",
      "isSlop": true | false,
      "confidence": 0.0 to 1.0,
      "reason": "short 5-10 word explanation"
    }
  ]
}`;

export function buildBatchUserPrompt(tweets: TweetSignal[]): string {
  const compact = tweets.map((t) => ({
    tweetId: t.tweetId,
    handle: `@${t.author.handle}`,
    blueVerified: t.author.isBlueVerified,
    followers: t.author.followersCount,
    totalPosts: t.author.statusesCount,
    accountCreated: t.author.createdAt,
    bio: t.author.bio.slice(0, 140),
    hasVideo: t.hasVideo,
    hasExternalLink: t.hasExternalLink,
    views: t.viewsCount,
    text: t.text.slice(0, 320),
  }));

  return `Classify these ${compact.length} gray-zone posts:\n${JSON.stringify(compact)}`;
}

export function parseClassifierResponse(
  rawText: string,
  expectedIds: Set<string>
): AIClassificationItem[] {
  const cleaned = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    // Fallback: extract outermost JSON object if model wrapped text around it
    const firstBrace = cleaned.indexOf("{");
    const lastBrace = cleaned.lastIndexOf("}");
    if (firstBrace === -1 || lastBrace <= firstBrace) {
      throw new Error("Model did not return parseable JSON");
    }
    parsed = JSON.parse(cleaned.slice(firstBrace, lastBrace + 1));
  }

  const rawList = Array.isArray(parsed)
    ? parsed
    : Array.isArray((parsed as Record<string, unknown>)?.results)
      ? ((parsed as Record<string, unknown>).results as unknown[])
      : [];

  const output: AIClassificationItem[] = [];
  for (const item of rawList) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const tweetId = String(rec.tweetId ?? "").trim();
    if (!tweetId || !expectedIds.has(tweetId)) continue;
    const isSlop = Boolean(rec.isSlop);
    const rawConf = Number(rec.confidence ?? 0.5);
    const confidence = Number.isFinite(rawConf) ? Math.max(0, Math.min(1, rawConf)) : 0.5;
    const reason = String(rec.reason ?? (isSlop ? "Engagement-farm pattern" : "Genuine post"))
      .trim()
      .slice(0, 120);
    output.push({ tweetId, isSlop, confidence, reason });
  }
  return output;
}
