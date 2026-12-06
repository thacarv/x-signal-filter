import {
  DEFAULT_SETTINGS,
  DEFAULT_STATS,
  type CachedAIDecision,
  type FilterSettings,
  type FilterStats,
  type HandleOverride,
} from "./types";

const KEYS = {
  SETTINGS: "xsf_settings",
  OVERRIDES: "xsf_handle_overrides",
  STATS: "xsf_stats",
  AI_CACHE: "xsf_ai_cache",
} as const;

const MAX_AI_CACHE_ITEMS = 400;

export async function loadSettings(): Promise<FilterSettings> {
  const data = await chrome.storage.local.get(KEYS.SETTINGS);
  const saved = (data[KEYS.SETTINGS] as Partial<FilterSettings> | undefined) ?? {};
  return { ...DEFAULT_SETTINGS, ...saved };
}

export async function saveSettings(partial: Partial<FilterSettings>): Promise<FilterSettings> {
  const current = await loadSettings();
  const next: FilterSettings = { ...current, ...partial };
  await chrome.storage.local.set({ [KEYS.SETTINGS]: next });
  return next;
}

export async function loadOverrides(): Promise<Record<string, HandleOverride>> {
  const data = await chrome.storage.local.get(KEYS.OVERRIDES);
  return (data[KEYS.OVERRIDES] as Record<string, HandleOverride> | undefined) ?? {};
}

export async function setHandleOverride(
  handle: string,
  verdict: HandleOverride | null
): Promise<Record<string, HandleOverride>> {
  const normalized = handle.replace(/^@/, "").toLowerCase();
  const overrides = await loadOverrides();
  if (verdict === null) {
    delete overrides[normalized];
  } else {
    overrides[normalized] = verdict;
  }
  await chrome.storage.local.set({ [KEYS.OVERRIDES]: overrides });
  return overrides;
}

export async function loadStats(): Promise<FilterStats> {
  const data = await chrome.storage.local.get(KEYS.STATS);
  const saved = (data[KEYS.STATS] as Partial<FilterStats> | undefined) ?? {};
  return { ...DEFAULT_STATS, ...saved };
}

export async function bumpStats(delta: Partial<FilterStats>): Promise<FilterStats> {
  const current = await loadStats();
  const next: FilterStats = {
    totalScanned: current.totalScanned + (delta.totalScanned ?? 0),
    heuristicFiltered: current.heuristicFiltered + (delta.heuristicFiltered ?? 0),
    aiFiltered: current.aiFiltered + (delta.aiFiltered ?? 0),
    aiCleared: current.aiCleared + (delta.aiCleared ?? 0),
  };
  await chrome.storage.local.set({ [KEYS.STATS]: next });
  return next;
}

export async function resetStats(): Promise<void> {
  await chrome.storage.local.set({ [KEYS.STATS]: { ...DEFAULT_STATS } });
}

export async function getCachedAIDecisions(
  tweetIds: string[]
): Promise<Record<string, CachedAIDecision>> {
  const data = await chrome.storage.local.get(KEYS.AI_CACHE);
  const cache = (data[KEYS.AI_CACHE] as Record<string, CachedAIDecision> | undefined) ?? {};
  const found: Record<string, CachedAIDecision> = {};
  for (const id of tweetIds) {
    if (cache[id]) found[id] = cache[id];
  }
  return found;
}

export async function saveCachedAIDecisions(items: CachedAIDecision[]): Promise<void> {
  if (!items.length) return;
  const data = await chrome.storage.local.get(KEYS.AI_CACHE);
  const cache = (data[KEYS.AI_CACHE] as Record<string, CachedAIDecision> | undefined) ?? {};
  for (const item of items) {
    cache[item.tweetId] = item;
  }

  // Trim oldest entries to keep storage lean
  const entries = Object.values(cache);
  if (entries.length > MAX_AI_CACHE_ITEMS) {
    entries.sort((a, b) => b.cachedAt - a.cachedAt);
    const trimmed: Record<string, CachedAIDecision> = {};
    for (const e of entries.slice(0, MAX_AI_CACHE_ITEMS)) {
      trimmed[e.tweetId] = e;
    }
    await chrome.storage.local.set({ [KEYS.AI_CACHE]: trimmed });
    return;
  }

  await chrome.storage.local.set({ [KEYS.AI_CACHE]: cache });
}
