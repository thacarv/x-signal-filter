import type { AuthorMetadata, TweetSignal } from "../core/types";

/**
 * Extracts a tweet ID and fallback signal directly from an <article data-testid="tweet">
 * when the tweet rendered before GraphQL interception or came from an untracked endpoint.
 */
export function extractTweetIdFromArticle(article: HTMLElement): string | null {
  const links = article.querySelectorAll<HTMLAnchorElement>('a[href*="/status/"]');
  for (const link of links) {
    const match = link.getAttribute("href")?.match(/\/status\/(\d+)/);
    if (match?.[1]) return match[1];
  }
  return null;
}

export function extractFallbackFromArticle(
  article: HTMLElement,
  knownAuthors: Map<string, AuthorMetadata>
): TweetSignal | null {
  const tweetId = extractTweetIdFromArticle(article);
  if (!tweetId) return null;

  // Locate author handle from status URL or User-Name block
  let handle = "";
  const statusLinks = article.querySelectorAll<HTMLAnchorElement>('a[href*="/status/"]');
  for (const link of statusLinks) {
    const match = link.getAttribute("href")?.match(/^\/([^/]+)\/status\/\d+/);
    if (match?.[1] && match[1] !== "i") {
      handle = match[1].toLowerCase();
      break;
    }
  }
  if (!handle) return null;

  const textEl = article.querySelector<HTMLElement>('[data-testid="tweetText"]');
  const text = textEl?.innerText?.trim() ?? "";

  const verifiedIcon = article.querySelector(
    '[data-testid="icon-verified"], svg[aria-label*="Verified"], svg[aria-label*="verificada"]'
  );
  const hasVideo = Boolean(
    article.querySelector('video, [data-testid="videoPlayer"], [data-testid="videoComponent"]')
  );
  const hasImage = Boolean(article.querySelector('[data-testid="tweetPhoto"]'));

  const extLinks = Array.from(article.querySelectorAll<HTMLAnchorElement>("a[href]")).some(
    (a) => {
      const href = a.href || "";
      return href.startsWith("http") && !href.includes("x.com") && !href.includes("twitter.com");
    }
  );

  const articleText = article.innerText ?? "";
  const isAutoTranslated = /\b(Traduzido do|Translated from)\b/i.test(articleText);
  const domAutomated = /\b(Automatizado por|Automated by|Conta automatizada|Automated account)\b/i.test(
    articleText
  );
  const domParody = /\b(Conta de par[oó]dia|Parody account)\b/i.test(articleText);

  const cachedAuthor = knownAuthors.get(handle);
  const author: AuthorMetadata = cachedAuthor
    ? {
        ...cachedAuthor,
        isAutomatedLabel: cachedAuthor.isAutomatedLabel || domAutomated,
        isParodyLabel: cachedAuthor.isParodyLabel || domParody,
      }
    : {
        handle,
        displayName: handle,
        isBlueVerified: Boolean(verifiedIcon),
        verifiedType: verifiedIcon ? "blue" : "none",
        isAutomatedLabel: domAutomated,
        isParodyLabel: domParody,
        isFollowing: false,
        followersCount: null,
        followingCount: null,
        statusesCount: null,
        createdAt: null,
        bio: "",
      };

  // Detect self-quote in DOM: same @handle appears inside a nested quote container
  const escapedHandle = handle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const handleMatches = articleText.match(new RegExp(`@${escapedHandle}\\b`, "gi"));
  const isSelfQuote = Boolean(handleMatches && handleMatches.length >= 2);

  // Detect micro-loop duration badge (e.g., "0:03" .. "0:08") in DOM video player
  let videoDurationMs: number | null = null;
  if (hasVideo) {
    const durMatch = articleText.match(/\b0:0([1-9])\b/);
    if (durMatch?.[1]) {
      videoDurationMs = Number(durMatch[1]) * 1000;
    }
  }

  return {
    tweetId,
    text,
    author,
    hasVideo,
    hasImage,
    hasExternalLink: extLinks,
    isReply: false,
    isRetweet: false,
    isSelfQuote,
    lang: null,
    isAutoTranslated,
    videoDurationMs,
    viewsCount: null,
    likesCount: null,
    repliesCount: null,
    source: "dom",
  };
}
