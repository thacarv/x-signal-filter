import type {
  FilterSettings,
  HandleOverride,
  ScoreReason,
  ScoreResult,
  TweetSignal,
} from "./types";

// High-signal engagement-bait & movie-recap hooks (EN + PT)
const BAIT_HOOK_PATTERNS: Array<{ pattern: RegExp; label: string; points: number }> = [
  {
    pattern:
      /\b(never expected|didn['’]t expect|wait (until|till) the end|watch (until|till) the end|you won['’]t believe|what happened next|instant regret|goes wrong|went wrong)\b/i,
    label: "Clickbait curiosity hook",
    points: 20,
  },
  {
    pattern:
      /\b(n[aã]o esperava|espera at[eé] o final|assista at[eé] o final|voc[eê] n[aã]o vai acreditar|o que aconteceu depois|olha o final)\b/i,
    label: "Gancho clickbait (PT)",
    points: 20,
  },
  {
    pattern:
      /\b(comment\s+["'“]?[a-z0-9]+|reply\s+["'“]?[a-z0-9]+|drop a\s+|only\s+1%|99%\s+(fail|can['’]t)|who else remembers|unpopular opinion:|agree or disagree\??|rt if you|like if you)\b/i,
    label: "Explicit engagement-bait CTA",
    points: 22,
  },
  {
    pattern:
      /\b(comente\s+["'“]?[a-z0-9]+|digite\s+["'“]?[a-z0-9]+|s[oó]\s+1%|99%\s+erram|concorda ou discorda|curta se voc[eê]|rt se voc[eê]|qual o nome d[eo] filme)\b/i,
    label: "CTA explícito de engajamento (PT)",
    points: 22,
  },
  {
    pattern: /\b(their best seller|this (old|poor|rich|homeless) (woman|man|guy|girl|kid) (just|was|became|turned out))\b/i,
    label: "Movie-recap / viral story template",
    points: 18,
  },
  {
    pattern:
      /\b(which one are you picking|which one would you|pick one|only one can stay|one (has|gotta) to go|wrong answers only|name a better|change my mind|hot take:|qual voc[eê] escolhe|s[oó] um pode ficar|um tem que sair|respostas erradas|mude minha opini[aã]o)\b/i,
    label: "Empty prompt / hot-take bait",
    points: 22,
  },
];

// Generic viral-aggregator / repurposed-account bio cues
const FARM_BIO_PATTERNS =
  /\b(of movies|stories to the point|daily clips|viral videos|best clips|memes? daily|dm for (promo|credit|removal)|no copyright intended|all rights reserved to|parody account|clipes|cortes di[aá]rios|entretenimento|videos virais)\b/i;

export interface EvaluateOptions {
  settings: FilterSettings;
  userOverride?: HandleOverride;
  now?: Date;
}

/**
 * Layer 2 — Pure, deterministic, explainable scoring engine (0-100).
 * Runs in < 1ms with zero network requests.
 */
export function evaluateTweetHeuristic(
  tweet: TweetSignal,
  options: EvaluateOptions
): ScoreResult {
  const { settings, userOverride, now = new Date() } = options;

  // 1. Explicit user feedback overrides everything
  if (userOverride === "human") {
    return {
      score: 0,
      verdict: "clean",
      reasons: [{ code: "USER_WHITELIST", label: "Marked as human by you", points: 0 }],
      classifiedBy: "override",
    };
  }
  if (userOverride === "farm") {
    return {
      score: 100,
      verdict: "slop",
      reasons: [{ code: "USER_BLACKLIST", label: "Marked as farm by you", points: 100 }],
      classifiedBy: "override",
    };
  }

  // 2. Protect accounts the user deliberately follows
  if (settings.protectFollowed && tweet.author.isFollowing) {
    return {
      score: 0,
      verdict: "clean",
      reasons: [{ code: "FOLLOWED_ACCOUNT", label: "Account you follow", points: 0 }],
      classifiedBy: "heuristic",
    };
  }

  const reasons: ScoreReason[] = [];
  const { author } = tweet;
  const isOfficialOrg =
    author.verifiedType === "business" || author.verifiedType === "government";
  const isPaidBlueUnfollowed =
    author.isBlueVerified && !isOfficialOrg && !author.isFollowing;

  // 2b. Official X account disclosure labels (user-toggleable in Popup)
  if (settings.filterAutomatedAccounts && author.isAutomatedLabel && !author.isFollowing) {
    reasons.push({
      code: "X_AUTOMATED_LABEL",
      label: "Official X 'Automated' (bot) label",
      points: 70,
    });
  }
  if (settings.filterParodyAccounts && author.isParodyLabel && !author.isFollowing) {
    reasons.push({
      code: "X_PARODY_LABEL",
      label: "Official X 'Parody / Fan' label",
      points: 20,
    });
  }

  // 3. Revenue-share incentive: Paid Blue Checkmark on non-followed individual account
  // (Gold Business and Grey Government badges are excluded)
  if (isPaidBlueUnfollowed) {
    reasons.push({
      code: "BLUE_UNFOLLOWED",
      label: "Paid Blue badge (not followed)",
      points: 14,
    });
  }

  // 4. Account velocity & output-to-follower ratio (GraphQL metadata)
  const ageDays = computeAccountAgeDays(author.createdAt, now);
  if (author.statusesCount !== null && ageDays !== null) {
    const postsPerDay = author.statusesCount / Math.max(1, ageDays);
    if (postsPerDay >= 24 && author.statusesCount >= 1000) {
      reasons.push({
        code: "EXTREME_POST_VELOCITY",
        label: `High posting volume (~${Math.round(postsPerDay)} posts/day)`,
        points: 24,
      });
    } else if (postsPerDay >= 12 && author.statusesCount >= 500) {
      reasons.push({
        code: "ELEVATED_POST_VELOCITY",
        label: `Elevated volume (~${Math.round(postsPerDay)} posts/day)`,
        points: 14,
      });
    }

    if (ageDays < 90 && author.statusesCount >= 1000) {
      reasons.push({
        code: "NEW_ACCOUNT_FLOOD",
        label: `Young account (${Math.round(ageDays)}d) with ${author.statusesCount.toLocaleString()} posts`,
        points: 20,
      });
    }
  }

  if (
    author.statusesCount !== null &&
    author.followersCount !== null &&
    author.statusesCount >= 5000
  ) {
    const postsPerFollower = author.statusesCount / Math.max(1, author.followersCount);
    if (postsPerFollower >= 3.0) {
      reasons.push({
        code: "HIGH_POST_TO_FOLLOWER_RATIO",
        label: `High posts/follower ratio (${postsPerFollower.toFixed(1)}x)`,
        points: 20,
      });
    }
  }

  // 5. Text engagement-bait patterns (cap at 34 pts to avoid runaway stacking)
  let baitPoints = 0;
  for (const rule of BAIT_HOOK_PATTERNS) {
    if (rule.pattern.test(tweet.text) && baitPoints < 34) {
      const add = Math.min(rule.points, 34 - baitPoints);
      baitPoints += add;
      reasons.push({
        code: "BAIT_TEXT_PATTERN",
        label: rule.label,
        points: add,
      });
    }
  }

  // 6. Clip/Video without context (classic TikTok/Shorts movie-recap or generic quote repost)
  const trimmedText = tweet.text.trim();
  const wordCount = countWords(trimmedText);
  if (tweet.hasVideo && wordCount > 0 && !tweet.hasExternalLink) {
    const hasBaitOrBlue = baitPoints > 0 || author.isBlueVerified;
    if (wordCount <= 7 && hasBaitOrBlue) {
      reasons.push({
        code: "ULTRA_SHORT_VIDEO_HOOK",
        label: `Brief video caption (${wordCount} words, no source)`,
        points: 18,
      });
    } else if (trimmedText.length <= 115 && hasBaitOrBlue) {
      reasons.push({
        code: "SHORT_CLIP_HOOK",
        label: "Short hook caption + video clip without source",
        points: 12,
      });
    }
  }

  // 6b. Small unfollowed Blue account posting video clips (high-frequency monetization farm profile)
  if (
    isPaidBlueUnfollowed &&
    tweet.hasVideo &&
    author.followersCount !== null &&
    author.followersCount < 25_000
  ) {
    reasons.push({
      code: "SMALL_BLUE_VIDEO_FARM",
      label: `Small Blue account (${Math.round(author.followersCount / 100) / 10}k followers) posting clip`,
      points: 16,
    });
  }

  // 6c. Self-quote loop (quoting own prior post to double-dip algorithmic reach)
  if (tweet.isSelfQuote && author.isBlueVerified && !author.isFollowing) {
    reasons.push({
      code: "SELF_QUOTE_FARM",
      label: "Self-quoting own post for extra reach",
      points: 20,
    });
  }

  // 6d. Ultra-short looping video clip (<= 8s Douyin/TikTok loop-farming without source)
  if (
    tweet.hasVideo &&
    tweet.videoDurationMs != null &&
    tweet.videoDurationMs > 0 &&
    tweet.videoDurationMs <= 8000 &&
    author.isBlueVerified &&
    !author.isFollowing &&
    !tweet.hasExternalLink
  ) {
    reasons.push({
      code: "MICRO_LOOP_VIDEO",
      label: `Micro-loop clip (${Math.round(tweet.videoDurationMs / 1000)}s) without source`,
      points: 12,
    });
  }

  // 6e. Auto-generated / numeric-tail handle pattern on unfollowed Blue accounts
  if (author.isBlueVerified && !author.isFollowing) {
    if (/\d{5,}$/.test(author.handle)) {
      reasons.push({
        code: "RANDOM_NUMERIC_HANDLE",
        label: "Auto-generated numeric-tail handle",
        points: 14,
      });
    } else if (/\d{3,4}$/.test(author.handle) && (tweet.hasVideo || tweet.isSelfQuote)) {
      reasons.push({
        code: "NUMERIC_HANDLE_TAIL",
        label: "Numeric-suffix handle on viral clip",
        points: 8,
      });
    }
  }

  // 6f. High reply-to-like ratio (classic rage-bait / empty comment-prompt "ratio" signal)
  // Pushes text-only rage-bait into gray_zone (>= 35 with Blue) so Layer 3 AI inspects it semantically
  if (
    author.isBlueVerified &&
    !author.isFollowing &&
    tweet.repliesCount !== null &&
    tweet.likesCount !== null &&
    tweet.repliesCount >= 40 &&
    tweet.repliesCount >= Math.max(1, tweet.likesCount) * 0.45
  ) {
    reasons.push({
      code: "RAGE_BAIT_RATIO",
      label: `High reply-to-like ratio (${tweet.repliesCount} replies vs ${tweet.likesCount} likes)`,
      points: 22,
    });
  }

  // 6g. Mass hashtag or @mention stuffing (artificial inflation / trend hijacking)
  if (author.isBlueVerified && !author.isFollowing && !tweet.isReply) {
    const hashtagCount = (tweet.text.match(/#[\p{L}\p{N}_]+/gu) ?? []).length;
    const mentionCount = (tweet.text.match(/@[A-Za-z0-9_]+/g) ?? []).length;
    if (hashtagCount >= 5 || mentionCount >= 4) {
      reasons.push({
        code: "ARTIFICIAL_TAG_STUFFING",
        label: `Trend hijacking (${hashtagCount} hashtags / ${mentionCount} mentions)`,
        points: 21,
      });
    }
  }

  // 7. Generic aggregator / viral farm bio
  if (author.bio && FARM_BIO_PATTERNS.test(author.bio)) {
    reasons.push({
      code: "FARM_BIO_SIGNAL",
      label: "Viral/aggregator niche bio",
      points: 12,
    });
  }

  // 8. Viral views mismatch (huge views on low-follower non-followed Blue account)
  if (
    author.isBlueVerified &&
    !author.isFollowing &&
    tweet.viewsCount !== null &&
    author.followersCount !== null &&
    author.followersCount > 0 &&
    tweet.viewsCount >= 50_000
  ) {
    const viewsPerFollower = tweet.viewsCount / author.followersCount;
    if (author.followersCount < 25_000 && viewsPerFollower >= 10) {
      reasons.push({
        code: "VIRAL_FARM_REACH",
        label: `Outsized viral reach (${Math.round(viewsPerFollower)}x followers)`,
        points: 14,
      });
    } else if (viewsPerFollower >= 15) {
      reasons.push({
        code: "VIRAL_FARM_REACH",
        label: "Outsized viral reach vs. follower count",
        points: 8,
      });
    }
  }

  // 9. Established audience credibility damping (large news/media outlets & creators)
  if (author.followersCount !== null) {
    if (author.followersCount >= 200_000) {
      reasons.push({
        code: "ESTABLISHED_AUDIENCE",
        label: "Large established outlet/account (200k+ followers)",
        points: -22,
      });
    } else if (
      author.followersCount >= 50_000 &&
      (author.statusesCount === null || author.statusesCount / author.followersCount < 1.5)
    ) {
      reasons.push({
        code: "ESTABLISHED_AUDIENCE",
        label: "Established organic audience (50k+ followers)",
        points: -12,
      });
    }
  }

  const rawScore = reasons.reduce((sum, r) => sum + r.points, 0);
  const score = Math.max(0, Math.min(100, rawScore));

  let verdict: ScoreResult["verdict"] = "clean";
  if (score >= settings.slopThreshold) {
    verdict = "slop";
  } else if (score >= settings.grayZoneMin) {
    verdict = "gray_zone";
  }

  return {
    score,
    verdict,
    reasons,
    classifiedBy: "heuristic",
  };
}

export function computeAccountAgeDays(createdAt: string | null, now: Date): number | null {
  if (!createdAt) return null;
  const parsed = Date.parse(createdAt);
  if (Number.isNaN(parsed)) return null;
  const diffMs = now.getTime() - parsed;
  if (diffMs < 0) return 1;
  return Math.max(1, diffMs / (1000 * 60 * 60 * 24));
}

export function countWords(text: string): number {
  const cleaned = text.replace(/[^\p{L}\p{N}\s']/gu, " ").trim();
  if (!cleaned) return 0;
  return cleaned.split(/\s+/).filter(Boolean).length;
}

export function formatReasonsSummary(result: ScoreResult, maxItems = 3): string {
  if (result.aiSummary) return result.aiSummary;
  if (!result.reasons.length) return "Clean signal";
  const positives = result.reasons.filter((r) => r.points > 0);
  const pool =
    result.verdict === "clean" || positives.length === 0 ? result.reasons : positives;
  return [...pool]
    .sort((a, b) => Math.abs(b.points) - Math.abs(a.points))
    .slice(0, maxItems)
    .map((r) => r.label)
    .join(" · ");
}
