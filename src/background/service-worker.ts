import { createAIProvider } from "../core/providers";
import {
  getCachedAIDecisions,
  loadSettings,
  saveCachedAIDecisions,
} from "../core/storage";
import type { AIClassificationItem, CachedAIDecision, TweetSignal } from "../core/types";

type BackgroundMessage =
  | { type: "CLASSIFY_GRAY_ZONE_BATCH"; tweets: TweetSignal[] }
  | { type: "TEST_AI_PROVIDER" };

chrome.runtime.onMessage.addListener((message: BackgroundMessage, _sender, sendResponse) => {
  if (message?.type === "CLASSIFY_GRAY_ZONE_BATCH") {
    void handleClassifyBatch(message.tweets)
      .then((results) => sendResponse({ ok: true, results }))
      .catch((err: unknown) =>
        sendResponse({ ok: false, error: err instanceof Error ? err.message : String(err) })
      );
    return true; // keep async message channel open
  }

  if (message?.type === "TEST_AI_PROVIDER") {
    void handleTestProvider()
      .then((info) => sendResponse({ ok: true, info }))
      .catch((err: unknown) =>
        sendResponse({ ok: false, error: err instanceof Error ? err.message : String(err) })
      );
    return true;
  }

  return false;
});

async function handleClassifyBatch(tweets: TweetSignal[]): Promise<AIClassificationItem[]> {
  if (!Array.isArray(tweets) || tweets.length === 0) return [];

  const settings = await loadSettings();
  const provider = createAIProvider(settings);
  if (!provider) return [];

  // 1. Reuse cached AI decisions first (0 extra tokens/latency)
  const ids = tweets.map((t) => t.tweetId);
  const cachedMap = await getCachedAIDecisions(ids);

  const combined: AIClassificationItem[] = [];
  const toClassify: TweetSignal[] = [];

  for (const t of tweets) {
    const hit = cachedMap[t.tweetId];
    if (hit) {
      combined.push({
        tweetId: hit.tweetId,
        isSlop: hit.isSlop,
        category: hit.category ?? (hit.isSlop ? "clickbait_spam" : "clean"),
        confidence: hit.confidence,
        reason: hit.reason,
      });
    } else {
      toClassify.push(t);
    }
  }

  if (toClassify.length === 0) return combined;

  // 2. Classify only uncached gray-zone tweets in a single compact batch
  const fresh = await provider.classifyBatch(toClassify);
  const now = Date.now();
  const toCache: CachedAIDecision[] = fresh.map((item) => ({
    ...item,
    cachedAt: now,
  }));
  await saveCachedAIDecisions(toCache);

  return [...combined, ...fresh];
}

async function handleTestProvider(): Promise<string> {
  const settings = await loadSettings();
  const provider = createAIProvider(settings);
  if (!provider) {
    throw new Error("Selecione BYOK ou Ollama e preencha endpoint, modelo e chave.");
  }

  const sample: TweetSignal = {
    tweetId: "smoke-test-1",
    text: "The gang never expected this old woman to be their best seller.",
    author: {
      handle: "example_movie_farm",
      displayName: "Movies",
      isBlueVerified: true,
      isFollowing: false,
      followersCount: 6500,
      followingCount: 2500,
      statusesCount: 31000,
      createdAt: "2023-08-01T00:00:00Z",
      bio: "We live in a society.... Of Movies | Stories to the point |",
    },
    hasVideo: true,
    hasImage: false,
    hasExternalLink: false,
    isReply: false,
    isRetweet: false,
    viewsCount: 150000,
    likesCount: 1800,
    repliesCount: 11,
    source: "graphql",
  };

  const results = await provider.classifyBatch([sample]);
  const first = results[0];
  if (!first) {
    throw new Error("O modelo respondeu sem resultados no schema esperado.");
  }
  return `OK (${provider.name}): isSlop=${first.isSlop} [${first.category}] (${Math.round(first.confidence * 100)}%) — "${first.reason}"`;
}
