import { extractTweetsFromGraphQL } from "../core/graphqlParser";

const CHANNEL = "X_SIGNAL_FILTER_GRAPHQL";
const TARGET_ENDPOINTS = [
  "HomeTimeline",
  "HomeLatestTimeline",
  "TweetDetail",
  "SearchTimeline",
  "UserTweets",
  "ListLatestTweetsTimeline",
];

function isTargetGraphQLUrl(url: string): boolean {
  if (!url.includes("/i/api/graphql/")) return false;
  return TARGET_ENDPOINTS.some((name) => url.includes(`/${name}`));
}

function emitSignalsFromJson(jsonData: unknown): void {
  try {
    const tweets = extractTweetsFromGraphQL(jsonData);
    if (tweets.length > 0) {
      window.postMessage(
        {
          channel: CHANNEL,
          tweets,
        },
        window.location.origin
      );
    }
  } catch {
    // Never disrupt X's own runtime
  }
}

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
