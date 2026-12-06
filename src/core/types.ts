export type DisplayMode = "collapse" | "hide";

export type AIProviderKind = "none" | "openai_compatible" | "ollama";

export type HandleOverride = "human" | "farm";

export type FilterVerdict = "clean" | "gray_zone" | "slop";

export type VerifiedBadgeType = "none" | "blue" | "business" | "government";

export interface AuthorMetadata {
  handle: string; // normalized lowercase without '@'
  displayName: string;
  isBlueVerified: boolean;
  verifiedType?: VerifiedBadgeType;
  isAutomatedLabel?: boolean;
  isParodyLabel?: boolean;
  isFollowing: boolean;
  followersCount: number | null;
  followingCount: number | null;
  statusesCount: number | null;
  createdAt: string | null; // ISO or X date string
  bio: string;
}

export interface TweetSignal {
  tweetId: string;
  text: string;
  author: AuthorMetadata;
  hasVideo: boolean;
  hasImage: boolean;
  hasExternalLink: boolean;
  isReply: boolean;
  isRetweet: boolean;
  isSelfQuote?: boolean;
  lang?: string | null;
  isAutoTranslated?: boolean;
  videoDurationMs?: number | null;
  viewsCount: number | null;
  likesCount: number | null;
  repliesCount: number | null;
  source: "graphql" | "dom";
}

export interface ScoreReason {
  code: string;
  label: string;
  points: number;
}

export interface ScoreResult {
  score: number; // 0..100
  verdict: FilterVerdict;
  reasons: ScoreReason[];
  classifiedBy: "override" | "heuristic" | "ai";
  aiSummary?: string;
}

export interface FilterSettings {
  enabled: boolean;
  displayMode: DisplayMode;
  slopThreshold: number; // >= this => slop (default 65)
  grayZoneMin: number; // >= this && < slopThreshold => gray_zone (default 35)
  protectFollowed: boolean;
  filterAutomatedAccounts: boolean;
  filterParodyAccounts: boolean;
  showDebugBadges: boolean;
  aiProvider: AIProviderKind;
  // BYOK (OpenAI / Groq / Gemini OpenAI-compat / OpenRouter)
  byokBaseUrl: string;
  byokApiKey: string;
  byokModel: string;
  // Ollama Local / Self-Hosted
  ollamaBaseUrl: string;
  ollamaModel: string;
}

export const DEFAULT_SETTINGS: FilterSettings = {
  enabled: true,
  displayMode: "collapse",
  slopThreshold: 65,
  grayZoneMin: 35,
  protectFollowed: true,
  filterAutomatedAccounts: true,
  filterParodyAccounts: false,
  showDebugBadges: false,
  aiProvider: "none",
  byokBaseUrl: "https://api.groq.com/openai/v1",
  byokApiKey: "",
  byokModel: "llama-3.1-8b-instant",
  ollamaBaseUrl: "http://localhost:11434",
  ollamaModel: "qwen2.5:7b",
};

export type AISlopCategory =
  | "rage_bait"
  | "empty_prompt"
  | "clickbait_spam"
  | "artificial_inflation"
  | "clean";

export interface AIClassificationItem {
  tweetId: string;
  isSlop: boolean;
  category: AISlopCategory;
  confidence: number; // 0..1
  reason: string;
}

export interface FilterStats {
  totalScanned: number;
  heuristicFiltered: number;
  aiFiltered: number;
  aiCleared: number;
}

export const DEFAULT_STATS: FilterStats = {
  totalScanned: 0,
  heuristicFiltered: 0,
  aiFiltered: 0,
  aiCleared: 0,
};

export interface CachedAIDecision {
  tweetId: string;
  isSlop: boolean;
  category?: AISlopCategory;
  confidence: number;
  reason: string;
  cachedAt: number;
}
