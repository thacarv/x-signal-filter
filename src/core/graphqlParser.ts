import type { TweetSignal } from "./types";

/**
 * Passively extracts TweetSignal objects from X's GraphQL JSON responses
 * (HomeTimeline, HomeLatestTimeline, TweetDetail, SearchTimeline, UserTweets).
 * Zero extra HTTP requests — inspects only payloads the browser already fetched.
 */
export function extractTweetsFromGraphQL(payload: unknown): TweetSignal[] {
  const results = new Map<string, TweetSignal>();
  const visited = new Set<object>();

  function walk(node: unknown, depth: number): void {
    if (!node || typeof node !== "object" || depth > 28) return;
    if (visited.has(node as object)) return;
    visited.add(node as object);

    if (Array.isArray(node)) {
      for (const item of node) walk(item, depth + 1);
      return;
    }

    const obj = node as Record<string, unknown>;

    // Handle TweetWithVisibilityResults wrapper transparently
    const candidate =
      obj.__typename === "TweetWithVisibilityResults" && obj.tweet && typeof obj.tweet === "object"
        ? (obj.tweet as Record<string, unknown>)
        : obj;

    if (typeof candidate.rest_id === "string" && candidate.legacy && typeof candidate.legacy === "object") {
      const parsed = parseTweetNode(candidate);
      if (parsed && !results.has(parsed.tweetId)) {
        results.set(parsed.tweetId, parsed);
      }
    }

    for (const value of Object.values(obj)) {
      if (value && typeof value === "object") {
        walk(value, depth + 1);
      }
    }
  }

  walk(payload, 0);
  return Array.from(results.values());
}

function parseTweetNode(node: Record<string, unknown>): TweetSignal | null {
  const tweetId = typeof node.rest_id === "string" ? node.rest_id : "";
  const legacy = node.legacy as Record<string, unknown> | undefined;
  if (!tweetId || !legacy) return null;

  // Locate user_results -> result
  const core = node.core as Record<string, unknown> | undefined;
  const userResults = core?.user_results as Record<string, unknown> | undefined;
  const userResult = userResults?.result as Record<string, unknown> | undefined;
  if (!userResult) return null;

  const userLegacy = (userResult.legacy as Record<string, unknown> | undefined) ?? {};
  const userCore = (userResult.core as Record<string, unknown> | undefined) ?? {};

  const rawHandle =
    (typeof userLegacy.screen_name === "string" && userLegacy.screen_name) ||
    (typeof userCore.screen_name === "string" && userCore.screen_name) ||
    "";
  if (!rawHandle) return null;

  const displayName =
    (typeof userLegacy.name === "string" && userLegacy.name) ||
    (typeof userCore.name === "string" && userCore.name) ||
    rawHandle;

  const isBlueVerified = Boolean(userResult.is_blue_verified || userLegacy.verified);
  const rawVerifiedType = String(
    userLegacy.verified_type ??
      (userResult.verification as Record<string, unknown> | undefined)?.verified_type ??
      ""
  ).toLowerCase();
  const verifiedType =
    rawVerifiedType === "business"
      ? "business"
      : rawVerifiedType === "government"
        ? "government"
        : isBlueVerified
          ? "blue"
          : "none";

  // Official X profile labels: AutomatedLabel (bot) & Parody/Commentary/Fan label
  const affiliateLabel = (
    userResult.affiliates_highlighted_label as Record<string, unknown> | undefined
  )?.label as Record<string, unknown> | undefined;
  const userLabelType = String(affiliateLabel?.userLabelType ?? "").toLowerCase();
  const isAutomatedLabel = userLabelType === "automatedlabel" || userLabelType.includes("automated");

  const rawParodyField = String(userResult.parody_commentary_fan_label ?? "").toLowerCase();
  const isParodyLabel =
    userLabelType === "parodylabel" ||
    userLabelType.includes("parody") ||
    (Boolean(rawParodyField) && rawParodyField !== "none");

  const relationshipPerspectives = userResult.relationship_perspectives as
    | Record<string, unknown>
    | undefined;
  const isFollowing = Boolean(
    userLegacy.following || relationshipPerspectives?.following
  );

  // Extract full text (supporting note_tweet for long posts)
  const noteTweet = (node.note_tweet as Record<string, unknown> | undefined)?.note_tweet_results as
    | Record<string, unknown>
    | undefined;
  const noteText = (noteTweet?.result as Record<string, unknown> | undefined)?.text;
  const fullText =
    (typeof noteText === "string" && noteText) ||
    (typeof legacy.full_text === "string" && legacy.full_text) ||
    "";

  // Media & URLs
  const extendedEntities = (legacy.extended_entities as Record<string, unknown> | undefined) ?? {};
  const entities = (legacy.entities as Record<string, unknown> | undefined) ?? {};
  const mediaList = Array.isArray(extendedEntities.media)
    ? extendedEntities.media
    : Array.isArray(entities.media)
      ? entities.media
      : [];

  let hasVideo = false;
  let hasImage = false;
  let videoDurationMs: number | null = null;
  for (const m of mediaList) {
    if (!m || typeof m !== "object") continue;
    const mediaRec = m as Record<string, unknown>;
    const mType = String(mediaRec.type ?? "");
    if (mType === "video" || mType === "animated_gif") {
      hasVideo = true;
      const videoInfo = mediaRec.video_info as Record<string, unknown> | undefined;
      const dur = toSafeNumber(videoInfo?.duration_millis);
      if (dur !== null && (videoDurationMs === null || dur < videoDurationMs)) {
        videoDurationMs = dur;
      }
    }
    if (mType === "photo") hasImage = true;
  }

  // Detect self-quote loop (quoting one's own prior post to double-dip algorithmic reach)
  const quotedHandle = extractQuotedAuthorHandle(node);
  const normalizedHandle = rawHandle.toLowerCase();
  const isSelfQuote = Boolean(quotedHandle && quotedHandle === normalizedHandle);
  const lang = typeof legacy.lang === "string" && legacy.lang ? legacy.lang.toLowerCase() : null;

  const urls = Array.isArray(entities.urls) ? entities.urls : [];
  const hasExternalLink = urls.some((u) => {
    if (!u || typeof u !== "object") return false;
    const expanded = String((u as Record<string, unknown>).expanded_url ?? "");
    return Boolean(expanded && !expanded.includes("x.com/") && !expanded.includes("twitter.com/"));
  });

  const viewsObj = node.views as Record<string, unknown> | undefined;
  const viewsCount = toSafeNumber(viewsObj?.count);

  const createdAt =
    (typeof userLegacy.created_at === "string" && userLegacy.created_at) ||
    (typeof userCore.created_at === "string" && userCore.created_at) ||
    null;

  return {
    tweetId,
    text: fullText.replace(/https:\/\/t\.co\/\w+/g, "").trim(),
    author: {
      handle: normalizedHandle,
      displayName,
      isBlueVerified,
      verifiedType,
      isAutomatedLabel,
      isParodyLabel,
      isFollowing,
      followersCount: toSafeNumber(userLegacy.followers_count ?? userResult.followers_count),
      followingCount: toSafeNumber(userLegacy.friends_count),
      statusesCount: toSafeNumber(userLegacy.statuses_count),
      createdAt,
      bio: typeof userLegacy.description === "string" ? userLegacy.description : "",
    },
    hasVideo,
    hasImage,
    hasExternalLink,
    isReply: Boolean(legacy.in_reply_to_status_id_str),
    isRetweet: Boolean(legacy.retweeted_status_result),
    isSelfQuote,
    lang,
    isAutoTranslated: false,
    videoDurationMs,
    viewsCount,
    likesCount: toSafeNumber(legacy.favorite_count),
    repliesCount: toSafeNumber(legacy.reply_count),
    source: "graphql",
  };
}

function extractQuotedAuthorHandle(node: Record<string, unknown>): string | null {
  const quotedWrapper = node.quoted_status_result as Record<string, unknown> | undefined;
  let quoted = quotedWrapper?.result as Record<string, unknown> | undefined;
  if (!quoted) return null;
  if (quoted.__typename === "TweetWithVisibilityResults" && quoted.tweet && typeof quoted.tweet === "object") {
    quoted = quoted.tweet as Record<string, unknown>;
  }
  const core = quoted.core as Record<string, unknown> | undefined;
  const userResults = core?.user_results as Record<string, unknown> | undefined;
  const userResult = userResults?.result as Record<string, unknown> | undefined;
  if (!userResult) return null;
  const userLegacy = (userResult.legacy as Record<string, unknown> | undefined) ?? {};
  const userCore = (userResult.core as Record<string, unknown> | undefined) ?? {};
  const screenName =
    (typeof userLegacy.screen_name === "string" && userLegacy.screen_name) ||
    (typeof userCore.screen_name === "string" && userCore.screen_name) ||
    "";
  return screenName ? screenName.toLowerCase() : null;
}

function toSafeNumber(val: unknown): number | null {
  if (typeof val === "number" && Number.isFinite(val)) return val;
  if (typeof val === "string" && val.trim() !== "") {
    const parsed = Number(val);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}
