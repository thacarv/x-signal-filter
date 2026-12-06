import { evaluateTweetHeuristic } from "../core/heuristics";
import { bumpStats, loadOverrides, loadSettings, setHandleOverride } from "../core/storage";
import {
  DEFAULT_SETTINGS,
  type AIClassificationItem,
  type AuthorMetadata,
  type FilterSettings,
  type HandleOverride,
  type ScoreResult,
  type TweetSignal,
} from "../core/types";
import { extractFallbackFromArticle, extractTweetIdFromArticle } from "./domFallback";
import { applyDecisionToArticle, clearDecisionFromArticle } from "./ui";

const GRAPHQL_CHANNEL = "X_SIGNAL_FILTER_GRAPHQL";
const READY_CHANNEL = "X_SIGNAL_FILTER_READY";
const AI_BATCH_DEBOUNCE_MS = 650;
const AI_BATCH_MAX_SIZE = 6;

let settings: FilterSettings = { ...DEFAULT_SETTINGS };
let overrides: Record<string, HandleOverride> = {};
let isInitialized = false;
let domObserver: MutationObserver | null = null;

function isExtensionContextValid(): boolean {
  try {
    return typeof chrome !== "undefined" && Boolean(chrome.runtime?.id);
  } catch {
    return false;
  }
}

function teardownIfInvalidated(): boolean {
  if (isExtensionContextValid()) return false;
  if (domObserver) {
    domObserver.disconnect();
    domObserver = null;
  }
  if (aiBatchTimer !== null) {
    window.clearTimeout(aiBatchTimer);
    aiBatchTimer = null;
  }
  return true;
}

// Passive metadata cache built from X's own GraphQL payloads
const tweetSignals = new Map<string, TweetSignal>();
const authorCache = new Map<string, AuthorMetadata>();
const aiDecisions = new Map<string, AIClassificationItem>();
const countedStatsIds = new Set<string>();

// Gray-zone AI batch queue
const pendingAIQueue = new Map<string, TweetSignal>();
const inFlightAIIds = new Set<string>();
let aiBatchTimer: number | null = null;

// Attach GraphQL listener synchronously BEFORE async storage load so no early messages are missed
window.addEventListener("message", (event: MessageEvent) => {
  if (event.origin !== window.location.origin) return;
  const data = event.data as { channel?: string; tweets?: TweetSignal[] } | null;
  if (!data || data.channel !== GRAPHQL_CHANNEL || !Array.isArray(data.tweets)) return;

  for (const tweet of data.tweets) {
    tweetSignals.set(tweet.tweetId, tweet);
    authorCache.set(tweet.author.handle, tweet.author);
  }
  if (isInitialized) {
    scanVisibleArticles();
  }
});

async function init(): Promise<void> {
  if (!isExtensionContextValid()) return;
  try {
    [settings, overrides] = await Promise.all([loadSettings(), loadOverrides()]);
  } catch {
    return;
  }
  if (teardownIfInvalidated()) return;
  isInitialized = true;

  // Ask interceptor.ts (MAIN world) to replay any payloads captured during document_start
  window.postMessage({ channel: READY_CHANNEL }, window.location.origin);

  // React instantly when user changes settings or overrides in popup
  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== "local" || teardownIfInvalidated()) return;
    if (changes.xsf_settings?.newValue) {
      settings = { ...DEFAULT_SETTINGS, ...(changes.xsf_settings.newValue as Partial<FilterSettings>) };
      reprocessAllArticles();
    }
    if (changes.xsf_handle_overrides?.newValue) {
      overrides = changes.xsf_handle_overrides.newValue as Record<string, HandleOverride>;
      reprocessAllArticles();
    }
  });

  // Watch X's virtualized timeline DOM
  domObserver = new MutationObserver(() => {
    if (teardownIfInvalidated()) return;
    scheduleScan();
  });
  domObserver.observe(document.documentElement, {
    childList: true,
    subtree: true,
  });

  scanVisibleArticles();
}

let scanRaf: number | null = null;
function scheduleScan(): void {
  if (scanRaf !== null) return;
  scanRaf = window.requestAnimationFrame(() => {
    scanRaf = null;
    scanVisibleArticles();
  });
}

function scanVisibleArticles(): void {
  if (teardownIfInvalidated()) return;
  const articles = document.querySelectorAll<HTMLElement>('article[data-testid="tweet"]');
  for (const article of articles) {
    processArticle(article);
  }
}

function reprocessAllArticles(): void {
  if (teardownIfInvalidated()) return;
  const articles = document.querySelectorAll<HTMLElement>('article[data-testid="tweet"]');
  for (const article of articles) {
    if (!settings.enabled) {
      clearDecisionFromArticle(article);
    } else {
      processArticle(article, true);
    }
  }
}

function processArticle(article: HTMLElement, force = false): void {
  if (!settings.enabled) {
    clearDecisionFromArticle(article);
    return;
  }

  const tweetId = extractTweetIdFromArticle(article);
  if (!tweetId) return;

  // Prefer rich GraphQL signal; if only DOM fallback existed earlier, enrich from authorCache when available
  let signal = tweetSignals.get(tweetId);
  if (!signal) {
    const domSignal = extractFallbackFromArticle(article, authorCache);
    if (!domSignal) return;
    signal = domSignal;
    tweetSignals.set(tweetId, signal);
  } else if (signal.source === "dom" && authorCache.has(signal.author.handle)) {
    signal = {
      ...signal,
      author: authorCache.get(signal.author.handle)!,
      source: "graphql",
    };
    tweetSignals.set(tweetId, signal);
  }

  const renderKey = `${tweetId}:${signal.source}:${settings.displayMode}:${settings.slopThreshold}:${settings.filterAutomatedAccounts}:${settings.filterParodyAccounts}:${settings.showDebugBadges}:${overrides[signal.author.handle] ?? ""}:${aiDecisions.has(tweetId) ? "ai" : "l2"}`;
  if (!force && article.dataset.xsfRenderKey === renderKey) return;
  article.dataset.xsfRenderKey = renderKey;

  const heuristic = evaluateTweetHeuristic(signal, {
    settings,
    userOverride: overrides[signal.author.handle],
  });

  let finalResult: ScoreResult = heuristic;

  // Apply Layer 3 AI classification if already available for this tweet
  const aiItem = aiDecisions.get(tweetId);
  if (aiItem && heuristic.classifiedBy !== "override") {
    const catPrefix = aiItem.isSlop ? `[${aiItem.category}] ` : "";
    finalResult = {
      score: aiItem.isSlop
        ? Math.max(settings.slopThreshold, Math.round(aiItem.confidence * 100))
        : Math.min(settings.grayZoneMin - 1, Math.round((1 - aiItem.confidence) * 30)),
      verdict: aiItem.isSlop ? "slop" : "clean",
      reasons: heuristic.reasons,
      classifiedBy: "ai",
      aiSummary: `${catPrefix}${aiItem.reason}`,
    };
  } else if (
    heuristic.verdict === "gray_zone" &&
    settings.aiProvider !== "none" &&
    !inFlightAIIds.has(tweetId) &&
    !pendingAIQueue.has(tweetId)
  ) {
    enqueueForAIClassification(signal);
  }

  // Record stats once per unique tweetId
  if (!countedStatsIds.has(tweetId) && isExtensionContextValid()) {
    countedStatsIds.add(tweetId);
    void bumpStats({
      totalScanned: 1,
      heuristicFiltered: finalResult.verdict === "slop" && finalResult.classifiedBy === "heuristic" ? 1 : 0,
    }).catch(() => undefined);
  }

  applyDecisionToArticle(
    article,
    signal,
    finalResult,
    settings.displayMode,
    settings.showDebugBadges,
    {
      onMarkHandle: (handle, verdict) => {
        if (teardownIfInvalidated()) return;
        void setHandleOverride(handle, verdict)
          .then((updated) => {
            overrides = updated;
            reprocessAllArticles();
          })
          .catch(() => undefined);
      },
    }
  );
}

function enqueueForAIClassification(signal: TweetSignal): void {
  if (teardownIfInvalidated()) return;
  pendingAIQueue.set(signal.tweetId, signal);
  if (pendingAIQueue.size >= AI_BATCH_MAX_SIZE) {
    flushAIBatch();
    return;
  }
  if (aiBatchTimer === null) {
    aiBatchTimer = window.setTimeout(() => {
      aiBatchTimer = null;
      flushAIBatch();
    }, AI_BATCH_DEBOUNCE_MS);
  }
}

function flushAIBatch(): void {
  if (pendingAIQueue.size === 0 || teardownIfInvalidated()) return;
  const batch = Array.from(pendingAIQueue.values()).slice(0, AI_BATCH_MAX_SIZE);
  for (const item of batch) {
    pendingAIQueue.delete(item.tweetId);
    inFlightAIIds.add(item.tweetId);
  }

  try {
    chrome.runtime.sendMessage(
      { type: "CLASSIFY_GRAY_ZONE_BATCH", tweets: batch },
      (response?: { ok?: boolean; results?: AIClassificationItem[]; error?: string }) => {
        for (const item of batch) inFlightAIIds.delete(item.tweetId);

        if (
          teardownIfInvalidated() ||
          chrome.runtime.lastError ||
          !response?.ok ||
          !Array.isArray(response.results)
        ) {
          return;
        }

        let aiFiltered = 0;
        let aiCleared = 0;
        for (const res of response.results) {
          aiDecisions.set(res.tweetId, res);
          if (res.isSlop) aiFiltered++;
          else aiCleared++;
        }

        if ((aiFiltered > 0 || aiCleared > 0) && isExtensionContextValid()) {
          void bumpStats({ aiFiltered, aiCleared }).catch(() => undefined);
        }
        reprocessAllArticles();
      }
    );
  } catch {
    for (const item of batch) inFlightAIIds.delete(item.tweetId);
    teardownIfInvalidated();
  }
}

void init().catch(() => undefined);
