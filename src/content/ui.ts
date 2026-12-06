import { formatReasonsSummary } from "../core/heuristics";
import type { DisplayMode, HandleOverride, ScoreResult, TweetSignal } from "../core/types";

const BANNER_CLASS = "xsf-banner";
const DEBUG_CLASS = "xsf-debug-pill";
const HIDDEN_ATTR = "data-xsf-hidden";
const REVEALED_ATTR = "data-xsf-revealed";

export interface RenderCallbacks {
  onMarkHandle: (handle: string, verdict: HandleOverride) => void;
}

/**
 * Applies the current filter decision to a tweet DOM article without destroying X's React tree.
 */
export function applyDecisionToArticle(
  article: HTMLElement,
  tweet: TweetSignal,
  result: ScoreResult,
  displayMode: DisplayMode,
  showDebugBadges: boolean,
  callbacks: RenderCallbacks
): void {
  const cell = (article.closest('[data-testid="cellInnerDiv"]') as HTMLElement | null) ?? article;

  // Clean previous visual artifacts before re-rendering
  cell.querySelector(`:scope > .${BANNER_CLASS}`)?.remove();
  cell.querySelector(`:scope > .${DEBUG_CLASS}`)?.remove();
  article.querySelector(`:scope > .${DEBUG_CLASS}`)?.remove();
  article.removeAttribute(HIDDEN_ATTR);
  cell.style.display = "";
  article.style.display = "";

  // Optional debug bar rendered cleanly ABOVE <article> inside cellInnerDiv
  // (never inside <article>, because X styles <article> as a horizontal flex row)
  if (showDebugBadges && !(result.verdict === "slop" && displayMode === "hide")) {
    const pill = document.createElement("div");
    pill.className = `${DEBUG_CLASS} xsf-debug-${result.verdict}`;
    const srcTag = tweet.source === "graphql" ? "GQL" : "DOM";
    const layerTag =
      result.classifiedBy === "ai"
        ? "AI"
        : result.classifiedBy === "override"
          ? "USER"
          : `L2·${srcTag}`;
    const followersTag =
      tweet.author.followersCount !== null
        ? ` · ${formatCompactCount(tweet.author.followersCount)} seg`
        : "";
    const reasonSummary = formatReasonsSummary(result, 2);
    pill.textContent = `SignalFilter [${layerTag}] ${result.score}/100 · ${result.verdict}${followersTag} · ${reasonSummary}`;
    pill.title = result.reasons.map((r) => `${r.label} (${r.points >= 0 ? "+" : ""}${r.points})`).join("\n");
    cell.prepend(pill);
  }

  if (result.verdict !== "slop") {
    article.removeAttribute(REVEALED_ATTR);
    return;
  }

  // Respect user's temporary "Show" click on this specific tweet
  if (article.getAttribute(REVEALED_ATTR) === "true") {
    const miniBar = createRevealedBanner(tweet, result, () => {
      article.removeAttribute(REVEALED_ATTR);
      applyDecisionToArticle(article, tweet, result, displayMode, showDebugBadges, callbacks);
    }, callbacks);
    cell.prepend(miniBar);
    return;
  }

  if (displayMode === "hide") {
    cell.style.display = "none";
    article.setAttribute(HIDDEN_ATTR, "hide");
    return;
  }

  // Default: "collapse" mode — non-destructive bar with score, reason, and feedback buttons
  article.style.display = "none";
  article.setAttribute(HIDDEN_ATTR, "collapse");

  const banner = createCollapsedBanner(
    tweet,
    result,
    () => {
      article.setAttribute(REVEALED_ATTR, "true");
      applyDecisionToArticle(article, tweet, result, displayMode, showDebugBadges, callbacks);
    },
    callbacks
  );
  cell.prepend(banner);
}

export function clearDecisionFromArticle(article: HTMLElement): void {
  const cell = (article.closest('[data-testid="cellInnerDiv"]') as HTMLElement | null) ?? article;
  cell.querySelector(`:scope > .${BANNER_CLASS}`)?.remove();
  cell.querySelector(`:scope > .${DEBUG_CLASS}`)?.remove();
  article.querySelector(`:scope > .${DEBUG_CLASS}`)?.remove();
  article.removeAttribute(HIDDEN_ATTR);
  article.removeAttribute(REVEALED_ATTR);
  cell.style.display = "";
  article.style.display = "";
}

function formatCompactCount(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(n);
}

function createCollapsedBanner(
  tweet: TweetSignal,
  result: ScoreResult,
  onShow: () => void,
  callbacks: RenderCallbacks
): HTMLElement {
  const bar = document.createElement("div");
  bar.className = BANNER_CLASS;

  const info = document.createElement("div");
  info.className = "xsf-banner-info";

  const badge = document.createElement("span");
  badge.className = "xsf-score-chip";
  const srcLabel = result.classifiedBy === "ai" ? "AI" : "Score";
  badge.textContent = `🛡️ ${srcLabel} ${result.score}`;

  const text = document.createElement("span");
  text.className = "xsf-banner-text";
  const summary = formatReasonsSummary(result, 2);
  text.textContent = `@${tweet.author.handle} · ${summary}`;
  text.title = result.reasons.map((r) => `${r.label} (+${r.points})`).join("\n");

  info.append(badge, text);

  const actions = document.createElement("div");
  actions.className = "xsf-banner-actions";

  const showBtn = document.createElement("button");
  showBtn.type = "button";
  showBtn.className = "xsf-btn";
  showBtn.textContent = "Mostrar";
  showBtn.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    onShow();
  });

  const humanBtn = document.createElement("button");
  humanBtn.type = "button";
  humanBtn.className = "xsf-btn xsf-btn-human";
  humanBtn.textContent = "É humano";
  humanBtn.title = `Sempre permitir posts de @${tweet.author.handle}`;
  humanBtn.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    callbacks.onMarkHandle(tweet.author.handle, "human");
  });

  actions.append(showBtn, humanBtn);
  bar.append(info, actions);
  return bar;
}

function createRevealedBanner(
  tweet: TweetSignal,
  result: ScoreResult,
  onReCollapse: () => void,
  callbacks: RenderCallbacks
): HTMLElement {
  const bar = document.createElement("div");
  bar.className = `${BANNER_CLASS} xsf-banner-revealed`;

  const text = document.createElement("span");
  text.className = "xsf-banner-text";
  text.textContent = `🛡️ Exibindo post filtrado (@${tweet.author.handle} · Score ${result.score})`;

  const actions = document.createElement("div");
  actions.className = "xsf-banner-actions";

  const hideBtn = document.createElement("button");
  hideBtn.type = "button";
  hideBtn.className = "xsf-btn";
  hideBtn.textContent = "Recolher";
  hideBtn.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    onReCollapse();
  });

  const humanBtn = document.createElement("button");
  humanBtn.type = "button";
  humanBtn.className = "xsf-btn xsf-btn-human";
  humanBtn.textContent = "É humano";
  humanBtn.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    callbacks.onMarkHandle(tweet.author.handle, "human");
  });

  actions.append(hideBtn, humanBtn);
  bar.append(text, actions);
  return bar;
}
