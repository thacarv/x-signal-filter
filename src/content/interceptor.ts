import { extractTweetsFromGraphQL } from "../core/graphqlParser";
import type { TweetSignal } from "../core/types";

const CHANNEL = "X_SIGNAL_FILTER_GRAPHQL";
const READY_CHANNEL = "X_SIGNAL_FILTER_READY";
const MAX_BUFFER_SIZE = 300;

const TARGET_ENDPOINTS = [
  "HomeTimeline",
  "HomeLatestTimeline",
  "TweetDetail",
  "SearchTimeline",
  "UserTweets",
  "ListLatestTweetsTimeline",
  "Bookmark",
];

// Keeps initial GraphQL payloads captured at document_start until the ISOLATED content script is ready
const bufferedTweets = new Map<string, TweetSignal>();

function isTargetGraphQLUrl(url: string): boolean {
  if (!url.includes("/graphql/")) return false;
  return TARGET_ENDPOINTS.some((name) => url.includes(`/${name}`) || url.includes(name));
}

function postTweets(tweets: TweetSignal[]): void {
  if (tweets.length === 0) return;
  window.postMessage(
    {
      channel: CHANNEL,
      tweets,
    },
    window.location.origin
  );
}

function emitSignalsFromJson(jsonData: unknown): void {
  try {
    const tweets = extractTweetsFromGraphQL(jsonData);
    if (tweets.length > 0) {
      for (const t of tweets) {
        bufferedTweets.set(t.tweetId, t);
      }
      // Trim oldest entries if buffer grows beyond cap
      if (bufferedTweets.size > MAX_BUFFER_SIZE) {
        const overflow = bufferedTweets.size - MAX_BUFFER_SIZE;
        let removed = 0;
        for (const key of bufferedTweets.keys()) {
          bufferedTweets.delete(key);
          removed++;
          if (removed >= overflow) break;
        }
      }
      postTweets(tweets);
    }
  } catch {
    // Never disrupt X's own runtime
  }
}

// Replay buffered tweets when content.ts announces it has attached its listener
window.addEventListener("message", (event: MessageEvent) => {
  if (event.origin !== window.location.origin) return;
  const data = event.data as { channel?: string } | null;
  if (data?.channel === READY_CHANNEL && bufferedTweets.size > 0) {
    postTweets(Array.from(bufferedTweets.values()));
  }
});

// 1. Passive fetch tap (MAIN world, document_start — zero extra requests)
const originalFetch = window.fetch.bind(window);
window.fetch = async function patchedFetch(
  input: RequestInfo | URL,
  init?: RequestInit
): Promise<Response> {
  const response = await originalFetch(input, init);
  try {
    const url =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.href
          : input.url;

    if (isTargetGraphQLUrl(url)) {
      const cloned = response.clone();
      cloned
        .json()
        .then((data) => emitSignalsFromJson(data))
        .catch(() => undefined);
    }
  } catch {
    // Pass-through silently
  }
  return response;
};

// 2. Passive XMLHttpRequest tap (covers legacy/fallback X requests)
const origOpen = XMLHttpRequest.prototype.open;
const origSend = XMLHttpRequest.prototype.send;

XMLHttpRequest.prototype.open = function patchedOpen(
  method: string,
  url: string | URL,
  async?: boolean,
  username?: string | null,
  password?: string | null
): void {
  (this as XMLHttpRequest & { __xsfUrl?: string }).__xsfUrl =
    typeof url === "string" ? url : url.href;
  return origOpen.call(this, method, url, async ?? true, username, password);
};

XMLHttpRequest.prototype.send = function patchedSend(
  body?: Document | XMLHttpRequestBodyInit | null
): void {
  const url = (this as XMLHttpRequest & { __xsfUrl?: string }).__xsfUrl ?? "";
  if (isTargetGraphQLUrl(url)) {
    this.addEventListener("load", () => {
      try {
        if (typeof this.responseText === "string" && this.responseText.startsWith("{")) {
          emitSignalsFromJson(JSON.parse(this.responseText));
        }
      } catch {
        // Ignore malformed chunks
      }
    });
  }
  return origSend.call(this, body);
};
