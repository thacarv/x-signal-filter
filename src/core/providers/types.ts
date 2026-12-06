import type { AIClassificationItem, AISlopCategory, TweetSignal } from "../types";

export interface AIProvider {
  readonly name: string;
  classifyBatch(tweets: TweetSignal[]): Promise<AIClassificationItem[]>;
}

const VALID_CATEGORIES = new Set<AISlopCategory>([
  "rage_bait",
  "empty_prompt",
  "clickbait_spam",
  "artificial_inflation",
  "clean",
]);

export const CLASSIFIER_SYSTEM_PROMPT = `You are a precision feed-quality classifier for X (Twitter).
Separate genuine human posts (real news, thoughtful opinions, dev logs, art, humor, authentic discussion) from low-value engagement-farming posts.

Classify a post as slop (isSlop: true) ONLY if it clearly fits one of these 4 categories:
1. "rage_bait": Extreme hot takes, intentional false claims, or obvious misconceptions engineered purely to spark angry arguments in replies (often visible via high replies vs. likes).
2. "empty_prompt": Obvious or pointless engagement prompts ("Which one are you picking?", "One has to go", intentionally wrong answers/typos) solely to farm comments.
3. "clickbait_spam": Hollow curiosity hooks, recycled movie-recap/viral clips without source, or sensational teasers/threads that deliver no real value.
4. "artificial_inflation": Bot/aggregator repost loops, self-quoting own viral clips for extra impressions, pod-group boosting, or mass-tagging/hashtag stuffing to hijack trends.

Be conservative: legitimate debate, sarcasm, or genuine news/personal posts must be classified as isSlop: false ("clean").
Return ONLY valid JSON matching this exact schema:
{
  "results": [
    {
      "tweetId": "<exact id>",
      "isSlop": true | false,
      "category": "rage_bait" | "empty_prompt" | "clickbait_spam" | "artificial_inflation" | "clean",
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
    videoDurationSec:
      t.videoDurationMs != null ? Math.round(t.videoDurationMs / 1000) : null,
    hasExternalLink: t.hasExternalLink,
    isSelfQuote: Boolean(t.isSelfQuote),
    isReply: t.isReply,
    views: t.viewsCount,
    likes: t.likesCount,
    replies: t.repliesCount,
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
    const rawCat = String(rec.category ?? "").trim().toLowerCase() as AISlopCategory;
    const category: AISlopCategory = !isSlop
      ? "clean"
      : VALID_CATEGORIES.has(rawCat) && rawCat !== "clean"
        ? rawCat
        : "clickbait_spam";
    const rawConf = Number(rec.confidence ?? 0.5);
    const confidence = Number.isFinite(rawConf) ? Math.max(0, Math.min(1, rawConf)) : 0.5;
    const reason = String(rec.reason ?? (isSlop ? "Engagement-farm pattern" : "Genuine post"))
      .trim()
      .slice(0, 120);
    output.push({ tweetId, isSlop, category, confidence, reason });
  }
  return output;
}
