# X Signal Filter — 3-Layer Anti-Slop & Engagement-Farm Shield

A **Chrome Extension (Manifest V3)** engineered with **TypeScript + Vite + Vitest** that detects and collapses (or hides) engagement-farming, AI-slop, and repurposed monetization-farm posts on X (Twitter) — **zero-config out of the box**, with an optional **BYOK (OpenAI / Groq / Gemini / OpenRouter)** or **Self-Hosted Ollama** semantic classification layer for ambiguous gray-zone posts.

---

## Table of Contents

1. [Problem Statement & Design Philosophy](#1-problem-statement--design-philosophy)
2. [System Architecture & Module Dependency Graph](#2-system-architecture--module-dependency-graph)
3. [Sequence Diagrams (End-to-End Runtime Flows)](#3-sequence-diagrams-end-to-end-runtime-flows)
4. [Tweet Lifecycle State Machine](#4-tweet-lifecycle-state-machine)
5. [Execution Contexts, Trust Boundaries & Service Matrix](#5-execution-contexts-trust-boundaries--service-matrix)
6. [Layer-by-Layer Engineering Specification](#6-layer-by-layer-engineering-specification)
7. [Worked Scoring Walkthroughs (Real-World Math)](#7-worked-scoring-walkthroughs-real-world-math)
8. [Data Contracts, IPC Messages & Storage Schemas](#8-data-contracts-ipc-messages--storage-schemas)
9. [Cost, Latency & Request-Reduction Math](#9-cost-latency--request-reduction-math)
10. [Security, Privacy & Failure-Mode Matrix](#10-security-privacy--failure-mode-matrix)
11. [Architecture Decision Records (ADRs)](#11-architecture-decision-records-adrs)
12. [Setup, Build, Ollama LAN Ops & Chrome Installation](#12-setup-build-ollama-lan-ops--chrome-installation)
13. [Testing Strategy & Extensibility Guide](#13-testing-strategy--extensibility-guide)
14. [Known Limitations & Roadmap](#14-known-limitations--roadmap)

---

## 1. Problem Statement & Design Philosophy

Modern X feeds (especially the *For You* tab) are heavily polluted by **monetization-driven engagement farms**: repurposed accounts with paid Blue checkmarks posting dozens of recycled movie-recap clips, clickbait hooks without sources, and comment-farming CTAs every day to farm Creator Revenue Sharing impressions.

Naive AI browser extensions fail in three predictable ways:
1. **Text-only LLM classification is noisy:** a single sentence like *"The gang never expected this old woman to be their best seller"* cannot be reliably judged without author telemetry (`31,100` posts, `6,560` followers, Blue badge, aggregator bio, video without external source).
2. **Per-tweet API calls destroy latency & budget:** calling an LLM for every scrolled tweet burns tokens on obvious posts and hits rate limits within minutes.
3. **Background profile scraping risks account locks:** firing extra `fetch()` calls against X's profile endpoints triggers rate limits.

**X Signal Filter** solves all three by combining **passive GraphQL telemetry (0 extra X requests)**, a **sub-millisecond deterministic scoring engine (Zero-Config)**, and a **batched, cached, pluggable Layer 3 LLM** reserved strictly for uncertain gray-zone posts.

---

## 2. System Architecture & Module Dependency Graph

### 2.1. 3-Layer Hybrid Decision Pipeline

```mermaid
flowchart LR
    A["X GraphQL Response (HomeTimeline / TweetDetail)"] --> B["Layer 1: Passive Interceptor (MAIN World)"]
    B --> C["Layer 2: Deterministic Heuristics (0-100, < 1ms)"]
    C -->|"Score < 35 (Clean)"| D["Render Normally"]
    C -->|"Score >= 65 (Slop)"| E["Collapse Bar or Hide Cell"]
    C -->|"Score 35-64 (Gray Zone)"| F{"Layer 3 AI Enabled?"}
    F -->|"No (Zero-Config Default)"| D
    F -->|"Yes (BYOK / Ollama)"| G["Service Worker Batcher + LRU Cache"]
    G -->|"isSlop = true"| E
    G -->|"isSlop = false"| D
```

### 2.2. Clean Architecture Module Boundaries

Notice that `src/core/` (domain types, GraphQL parser, heuristics engine, and AI providers) has **zero DOM dependency** and **zero Chrome extension API coupling** (except the thin `storage.ts` adapter), allowing every critical rule to be unit-tested deterministically in Node via Vitest:

```mermaid
flowchart TD
    subgraph Core["Pure Domain Core (src/core - Unit Tested in Node)"]
        Types["types.ts (Contracts & Defaults)"]
        Parser["graphqlParser.ts (Recursive Extractor)"]
        Heur["heuristics.ts (0-100 Scoring Engine)"]
        ProvTypes["providers/types.ts (AIProvider Strategy & JSON Parser)"]
        ProvOAI["providers/openaiCompatible.ts (Groq / OpenAI / Gemini / OpenRouter)"]
        ProvOll["providers/ollama.ts (Local / LAN Ollama)"]
        ProvIdx["providers/index.ts (Provider Factory)"]
        Store["storage.ts (chrome.storage.local + LRU Cache)"]
    end

    subgraph MainWorld["Browser Page Runtime (MAIN World)"]
        Inter["content/interceptor.ts (fetch & XHR Tap)"]
    end

    subgraph IsolatedWorld["Content Script Runtime (ISOLATED World)"]
        DomFB["content/domFallback.ts (data-testid Extractor)"]
        UI["content/ui.ts (Non-Destructive Collapse / Hide)"]
        Coord["content/index.ts (MutationObserver & Batch Queue)"]
    end

    subgraph Background["MV3 Service Worker"]
        SW["background/service-worker.ts (Cache-First Batch Runner)"]
    end

    subgraph PopupUI["Action Popup (User Gesture Context)"]
        Pop["popup/popup.ts + index.html (Settings, Presets & Test AI)"]
    end

    Inter --> Parser
    Inter -.->|"window.postMessage"| Coord
    Coord --> DomFB
    Coord --> Heur
    Coord --> UI
    Coord --> Store
    Coord -.->|"chrome.runtime.sendMessage"| SW
    SW --> Store
    SW --> ProvIdx
    ProvIdx --> ProvOAI
    ProvIdx --> ProvOll
    ProvOAI --> ProvTypes
    ProvOll --> ProvTypes
    Pop --> Store
    Pop -.->|"chrome.runtime.sendMessage"| SW
    Store -.->|"chrome.storage.onChanged"| Coord
```

---

## 3. Sequence Diagrams (End-to-End Runtime Flows)

### 3.1. Real-Time Feed Filtering & Layer 3 Batch Classification

```mermaid
sequenceDiagram
    autonumber
    participant X as X.com Frontend
    participant L1 as Layer 1: Interceptor (MAIN)
    participant L2 as Layer 2: Content Script (ISOLATED)
    participant Store as chrome.storage.local
    participant SW as Background Service Worker
    participant AI as Layer 3: AI Provider (BYOK / Ollama)

    X->>L1: fetch/XHR /i/api/graphql/HomeTimeline
    L1-->>X: Return original Response untouched
    L1->>L1: response.clone().json() + extractTweetsFromGraphQL()
    L1->>L2: window.postMessage({ channel, tweets }, origin)
    L2->>L2: Store TweetSignal in tweetSignals & AuthorMetadata in authorCache

    X->>L2: MutationObserver fires for article[data-testid="tweet"]
    L2->>L2: Lookup signal (GraphQL preferred; else domFallback.ts)
    L2->>L2: evaluateTweetHeuristic(signal, settings, overrides)

    alt Score < 35 (Clean) OR Followed OR User Whitelist
        L2-->>X: Render normally (plus optional debug pill)
    else Score >= 65 (Slop) OR User Blacklist
        L2->>X: Collapse into banner or Hide cellInnerDiv
        L2->>Store: bumpStats({ totalScanned: 1, heuristicFiltered: 1 })
    else Score 35-64 (Gray Zone)
        L2-->>X: Keep visible while AI evaluates (fail-open)
        opt settings.aiProvider != "none"
            L2->>L2: Enqueue in pendingAIQueue (650ms debounce, max 6)
            L2->>SW: chrome.runtime.sendMessage(CLASSIFY_GRAY_ZONE_BATCH)
            SW->>Store: getCachedAIDecisions(tweetIds)
            alt Cache miss exists
                SW->>AI: POST /chat/completions or /api/chat (JSON schema)
                AI-->>SW: Structured JSON { results: [...] }
                SW->>SW: parseClassifierResponse() + drop unknown tweetIds
                SW->>Store: saveCachedAIDecisions(fresh, LRU cap 400)
            end
            SW-->>L2: Return combined AIClassificationItem[]
            L2->>Store: bumpStats({ aiFiltered, aiCleared })
            L2->>X: Re-render affected articles (Collapse/Hide if isSlop)
        end
    end
```

### 3.2. Reactive Popup Control, On-Demand Host Permissions & User Whitelisting

```mermaid
sequenceDiagram
    autonumber
    participant User as User
    participant Popup as Popup UI
    participant Store as chrome.storage.local
    participant L2 as Content Script (All X Tabs)
    participant SW as Background Service Worker
    participant AI as AI Provider (BYOK / Ollama)

    rect rgb(22, 24, 28)
        note over User,L2: Flow A — Instant One-Click Human Whitelist
        User->>L2: Clicks [É humano] on a collapsed banner
        L2->>Store: setHandleOverride(@handle, "human")
        Store-->>L2: chrome.storage.onChanged(xsf_handle_overrides)
        L2->>L2: reprocessAllArticles() -> restores all posts from @handle
    end

    rect rgb(22, 24, 28)
        note over User,AI: Flow B — Mode Switch, Custom LAN Permission & Live AI Test
        User->>Popup: Toggles Collapse <-> Hide or configures BYOK / Ollama
        opt Custom origin (e.g. http://192.168.0.62:11434)
            Popup->>User: chrome.permissions.request({ origins })
            User-->>Popup: Grants host permission
        end
        Popup->>Store: saveSettings(nextSettings)
        Store-->>L2: chrome.storage.onChanged(xsf_settings)
        L2->>L2: reprocessAllArticles() without page reload
        User->>Popup: Clicks [Testar IA]
        Popup->>SW: chrome.runtime.sendMessage({ type: "TEST_AI_PROVIDER" })
        SW->>AI: Smoke test batch (1 engagement-farm sample tweet)
        AI-->>SW: JSON verdict { isSlop, confidence, reason }
        SW-->>Popup: Display live verification result
    end
```

---

## 4. Tweet Lifecycle State Machine

Every `article[data-testid="tweet"]` rendered in X's virtualized timeline moves through a deterministic, idempotent state machine keyed by `data-xsf-render-key` (preventing infinite MutationObserver loops):

```mermaid
stateDiagram-v2
    [*] --> Discovered: MutationObserver detects article
    Discovered --> EnrichedGraphQL: Found in tweetSignals map
    Discovered --> EnrichedDOM: Not in map -> domFallback.ts
    EnrichedGraphQL --> EvaluatedL2: evaluateTweetHeuristic()
    EnrichedDOM --> EvaluatedL2: evaluateTweetHeuristic()

    EvaluatedL2 --> Clean: score < grayZoneMin OR followed OR override=human
    EvaluatedL2 --> SlopCollapsed: score >= slopThreshold & mode=collapse
    EvaluatedL2 --> SlopHidden: score >= slopThreshold & mode=hide
    EvaluatedL2 --> GrayZone: grayZoneMin <= score < slopThreshold

    GrayZone --> Clean: AI disabled (fail-open)
    GrayZone --> QueuedForAI: AI enabled -> pendingAIQueue
    QueuedForAI --> InFlightAI: Batch flushed (650ms or 6 items)
    InFlightAI --> Clean: AI returns isSlop=false OR error
    InFlightAI --> SlopCollapsed: AI returns isSlop=true & mode=collapse
    InFlightAI --> SlopHidden: AI returns isSlop=true & mode=hide

    SlopCollapsed --> TemporarilyRevealed: User clicks [Mostrar]
    TemporarilyRevealed --> SlopCollapsed: User clicks [Recolher]
    SlopCollapsed --> Clean: User clicks [É humano]
    TemporarilyRevealed --> Clean: User clicks [É humano]
    SlopCollapsed --> SlopHidden: Popup switches mode to Hide
    SlopHidden --> SlopCollapsed: Popup switches mode to Collapse
```

---

## 5. Execution Contexts, Trust Boundaries & Service Matrix

Chrome Manifest V3 isolates scripts across distinct JavaScript realms and privilege levels. Each service in **X Signal Filter** is deliberately assigned to the least-privileged realm capable of doing its job:

| Service / Realm | Source Files | Privileges & Isolation | Inbound / Outbound Interfaces |
|---|---|---|---|
| **Layer 1: Passive Interceptor (`MAIN` World)** | `src/content/interceptor.ts`, `src/core/graphqlParser.ts` | Executes inside `x.com`'s JS realm at `document_start`. Has **zero access** to `chrome.*` APIs, API keys, or extension storage. | Taps `window.fetch` & `XMLHttpRequest` -> emits `window.postMessage` (`X_SIGNAL_FILTER_GRAPHQL`) strictly to `window.location.origin`. |
| **Layer 2: Orchestrator & Renderer (`ISOLATED` World)** | `src/content/index.ts`, `src/content/domFallback.ts`, `src/content/ui.ts`, `src/content/styles.css`, `src/core/heuristics.ts` | Isolated JS heap (X's scripts cannot inspect extension state), read/write access to DOM, `chrome.storage.local`, and `chrome.runtime`. | Receives `postMessage` from Layer 1 -> runs L2 scoring -> updates DOM -> sends gray-zone batches to Service Worker -> listens to `chrome.storage.onChanged`. |
| **Layer 3: AI Gateway (`Background Service Worker`)** | `src/background/service-worker.ts`, `src/core/providers/*` | Ephemeral MV3 background worker with cross-origin `fetch` granted by `host_permissions` / `optional_host_permissions` (immune to `x.com` CORS). | Handles `CLASSIFY_GRAY_ZONE_BATCH` and `TEST_AI_PROVIDER` -> reads/writes LRU cache in `chrome.storage.local` -> calls BYOK or Ollama HTTP APIs. |
| **Local State & Event Bus (`chrome.storage.local`)** | `src/core/storage.ts` | Local-only browser persistence (`xsf_*` keys). Data never touches any third-party backend. | Read/written by Popup, Content Script, and Service Worker; broadcasts changes via `chrome.storage.onChanged`. |
| **Control Surface (`Popup UI`)** | `src/popup/index.html`, `src/popup/popup.ts`, `src/popup/popup.css` | Extension page with user-gesture privilege (required by Chrome for `chrome.permissions.request()`). | Reads/writes settings, stats, and handle overrides; invokes `TEST_AI_PROVIDER` on Service Worker. |

---

## 6. Layer-by-Layer Engineering Specification

### 6.1. Layer 1 — Passive Metadata Ingestion (`MAIN` World)
- **Intercepted X GraphQL endpoints:** `HomeTimeline`, `HomeLatestTimeline`, `TweetDetail`, `SearchTimeline`, `UserTweets`, `ListLatestTweetsTimeline`.
- **Recursive parser (`graphqlParser.ts`):**
  - Traverses nested timeline instructions up to depth `28` with cycle protection (`visited: Set<object>`).
  - Transparently unwraps `TweetWithVisibilityResults` containers.
  - Supports long-form `note_tweet.note_tweet_results.result.text` before falling back to `legacy.full_text`.
  - Strips `https://t.co/...` trailing media shortlinks so caption-length heuristics measure actual written prose.
  - Detects external links (ignoring `x.com` / `twitter.com` self-links) and media types (`video`, `animated_gif`, `photo`).
- **DOM Fallback (`domFallback.ts`):**
  - Anchors exclusively on semantic test attributes (`article[data-testid="tweet"]`, `[data-testid="tweetText"]`, `[data-testid="icon-verified"]`, `[data-testid="videoPlayer"]`) rather than obfuscated CSS class names.
  - Enriches DOM-discovered tweets with previously seen `AuthorMetadata` from `authorCache` when available.

### 6.2. Layer 2 — Deterministic Heuristic Scoring Engine (`ISOLATED` World)
Runs synchronously in `< 1 ms` with zero network calls (**Zero-Config Default**).

#### Complete Signal Weights Table (`src/core/heuristics.ts`)

| Code | Trigger Condition | Points | Engineering Rationale |
|---|---|---:|---|
| `USER_WHITELIST` | `@handle` marked `"human"` in `xsf_handle_overrides` | `0` (short-circuit) | User ground truth always wins |
| `USER_BLACKLIST` | `@handle` marked `"farm"` in `xsf_handle_overrides` | `100` (short-circuit) | User ground truth always wins |
| `FOLLOWED_ACCOUNT` | `settings.protectFollowed && author.isFollowing` | `0` (short-circuit) | Never filter accounts the user explicitly follows |
| `BLUE_UNFOLLOWED` | `author.isBlueVerified && !author.isFollowing` | `+14` | Paid revenue-share incentive (insufficient alone to flag anyone) |
| `EXTREME_POST_VELOCITY` | `statusesCount >= 1000` & `postsPerDay >= 24` | `+24` | Industrial scheduler / bot posting cadence |
| `ELEVATED_POST_VELOCITY` | `statusesCount >= 500` & `12 <= postsPerDay < 24` | `+14` | Heavy aggregator cadence |
| `NEW_ACCOUNT_FLOOD` | `accountAgeDays < 90` & `statusesCount >= 1000` | `+20` | Freshly spun-up automation account |
| `HIGH_POST_TO_FOLLOWER_RATIO` | `statusesCount >= 5000` & `statuses / followers >= 3.0` | `+20` | High-output spam/repost profile with weak organic loyalty |
| `BAIT_TEXT_PATTERN` | EN/PT curiosity hooks, movie-recap templates, CTA farming | `+18` to `+34` (capped) | Catches clickbait templates while capping stackable text score |
| `SHORT_CLIP_HOOK` | `hasVideo && 0 < len <= 115 && !hasExternalLink && (bait > 0 \|\| Blue)` | `+12` | Recycled TikTok/Shorts movie-recap signature without source |
| `FARM_BIO_SIGNAL` | Generic aggregator/promo/clips bio patterns (EN + PT) | `+12` | Repurposed niche-aggregator identity signal |
| `VIRAL_FARM_REACH` | Blue unfollowed + `views >= 50,000` & `views / followers >= 15` | `+8` | Outsized algorithmic amplification typical of engagement farms |

- **Score Clamping & Bands:** `score = clamp(sum(points), 0, 100)`.
  - `score < grayZoneMin` (`< 35` default) → `clean`
  - `grayZoneMin <= score < slopThreshold` (`35–64` default) → `gray_zone`
  - `score >= slopThreshold` (`>= 65` default) → `slop`
- **Dynamic Threshold Sync:** Changing the sensitivity slider (`40..90`) in the Popup automatically sets `grayZoneMin = max(20, slopThreshold - 30)` and re-renders all visible tweets live.

### 6.3. Layer 3 — Pluggable AI Classification Service (`Background Service Worker`)
Implemented using the **Strategy Pattern** (`interface AIProvider`):

1. **`OpenAICompatibleProvider` (`BYOK`):**
   - Calls `POST {baseUrl}/chat/completions` with `temperature: 0.1` and `response_format: { type: "json_object" }`.
   - Built-in 1-click presets in the Popup:
     - **Groq (Free Tier):** `https://api.groq.com/openai/v1` · `llama-3.1-8b-instant`
     - **OpenAI:** `https://api.openai.com/v1` · `gpt-4o-mini`
     - **Google Gemini:** `https://generativelanguage.googleapis.com/v1beta/openai` · `gemini-2.0-flash-lite`
     - **OpenRouter:** `https://openrouter.ai/api/v1` · `meta-llama/llama-3.1-8b-instruct`
2. **`OllamaProvider` (Self-Hosted / Local):**
   - Calls `POST {baseUrl}/api/chat` with `stream: false`, `format: "json"`, `temperature: 0.1`, `num_predict: 500`.
   - Defaults to `http://localhost:11434` (`qwen2.5:7b`) and supports any LAN server (e.g., `http://192.168.0.62:11434`) via Chrome's `optional_host_permissions`.
3. **Conservative Classifier Prompt & Validation:**
   - Instructs the model: *"Be conservative: when in doubt, classify as NOT slop (`isSlop: false`) to avoid hiding genuine human content."*
   - `parseClassifierResponse()` strips optional Markdown code fences, falls back to outermost `{...}` extraction if prose leaks around JSON, rejects any hallucinated `tweetId` not in `expectedIds`, and clamps `confidence` to `[0, 1]`.

---

## 7. Worked Scoring Walkthroughs (Real-World Math)

All three cases below are codified as automated regression tests in [`tests/heuristics.test.ts`](./tests/heuristics.test.ts):

### Case 1 — Classic X Premium Movie-Recap Engagement Farm (Caught in Layer 2)
- **Input:** Non-followed Blue-verified account created Aug 2023 (`~1,222` days old), `31,100` posts, `6,560` followers, bio `"We live in a society.... Of Movies | Stories to the point |"`, video clip, `152,525` views, text `"The gang never expected this old woman to be their best seller."`
- **Score Breakdown:**
  - `BLUE_UNFOLLOWED`: `+14`
  - `EXTREME_POST_VELOCITY` (`31,100 / 1,222 = 25.4 posts/day >= 24`): `+24`
  - `HIGH_POST_TO_FOLLOWER_RATIO` (`31,100 / 6,560 = 4.74x >= 3.0x`): `+20`
  - `BAIT_TEXT_PATTERN` (`"never expected"` `+20` + `"their best seller"` `+18`, capped): `+34`
  - `SHORT_CLIP_HOOK` (`video` + 62 chars + no external link): `+12`
  - `FARM_BIO_SIGNAL` (`"Of Movies"`, `"Stories to the point"`): `+12`
  - `VIRAL_FARM_REACH` (`152,525 / 6,560 = 23.25x >= 15`): `+8`
- **Result:** Raw `124` → clamped to **`100/100 (slop)`** in `< 1 ms` with **$0 AI cost**.

### Case 2 — Genuine Human Developer Sharing Original Work (Zero False Positive)
- **Input:** Non-followed Blue-verified dev account created May 2019 (`~2,761` days old), `3,200` posts (`1.16 posts/day`), `12,000` followers, bio `"AI Systems Engineer · Hardware & LLM tooling"`, image + GitHub link, technical post.
- **Score Breakdown:** `BLUE_UNFOLLOWED` (`+14`) only. All velocity, ratio, bait, clip, and bio rules evaluate to `0`.
- **Result:** **`14/100 (clean)`** — rendered normally, Layer 3 AI never invoked.

### Case 3 — Ambiguous Tech Clip Account (Routed to Layer 3 Gray Zone)
- **Input:** Non-followed Blue-verified account created Jan 2024, `18,000` posts (`~16.8 posts/day`), `42,000` followers (`0.43x` ratio), normal bio, short video `"Check out what happened at the conference today."`
- **Score Breakdown:** `BLUE_UNFOLLOWED` (`+14`) + `ELEVATED_POST_VELOCITY` (`+14`) + `SHORT_CLIP_HOOK` (`+12`) = **`40/100 (gray_zone)`**.
- **Result:** If Layer 3 is off → remains visible (conservative default). If Layer 3 is on → batched to BYOK/Ollama for semantic judgment and cached by `tweetId`.

---

## 8. Data Contracts, IPC Messages & Storage Schemas

### 8.1. `MAIN` → `ISOLATED` (`window.postMessage`)
```json
{
  "channel": "X_SIGNAL_FILTER_GRAPHQL",
  "tweets": [
    {
      "tweetId": "2129181726543069215",
      "text": "The gang never expected this old woman to be their best seller.",
      "author": {
        "handle": "leezahere",
        "displayName": "syli",
        "isBlueVerified": true,
        "isFollowing": false,
        "followersCount": 6560,
        "followingCount": 2536,
        "statusesCount": 31100,
        "createdAt": "Tue Aug 01 12:00:00 +0000 2023",
        "bio": "We live in a society.... Of Movies | Stories to the point |"
      },
      "hasVideo": true,
      "hasImage": false,
      "hasExternalLink": false,
      "isReply": false,
      "isRetweet": false,
      "viewsCount": 152525,
      "likesCount": 1815,
      "repliesCount": 11,
      "source": "graphql"
    }
  ]
}
```

### 8.2. `ISOLATED` / `Popup` ↔ `Service Worker` (`chrome.runtime.sendMessage`)
```ts
// Request from content/index.ts
{ type: "CLASSIFY_GRAY_ZONE_BATCH", tweets: TweetSignal[] }
// Response
{ ok: true, results: Array<{ tweetId: string; isSlop: boolean; confidence: number; reason: string }> }

// Request from popup/popup.ts
{ type: "TEST_AI_PROVIDER" }
// Response
{ ok: true, info: 'OK (ollama): isSlop=true (95%) — "Recycled movie-recap clickbait without source"' }
```

### 8.3. Layer 3 LLM Structured Output Contract
```json
{
  "results": [
    {
      "tweetId": "555000222",
      "isSlop": false,
      "confidence": 0.84,
      "reason": "Genuine tech conference video update"
    }
  ]
}
```

### 8.4. `chrome.storage.local` Namespaces (`src/core/storage.ts`)
| Key | Type | Purpose |
|---|---|---|
| `xsf_settings` | `FilterSettings` | Active toggle, `displayMode`, thresholds, provider selection, BYOK/Ollama endpoints & local key |
| `xsf_handle_overrides` | `Record<string, "human" \| "farm">` | Manual per-handle whitelist/blacklist from `[É humano]` / Popup |
| `xsf_stats` | `FilterStats` | Cumulative counters (`totalScanned`, `heuristicFiltered`, `aiFiltered`, `aiCleared`) |
| `xsf_ai_cache` | `Record<string, CachedAIDecision>` | LRU-capped cache (max `400` entries by `cachedAt`) keyed by `tweetId` |

---

## 9. Cost, Latency & Request-Reduction Math

Assume a user scrolls through **100 posts** in a browsing session:

| Strategy | LLM HTTP Calls | Typical Latency / Post | Notes |
|---|---:|---:|---|
| Naive per-tweet LLM extension | **100 calls** | 400–1,500 ms every post | High cost, rate-limit errors, janky scroll |
| **X Signal Filter (Zero-Config L1+L2)** | **0 calls** | **< 1 ms** | Resolves ~75–85% of farms locally at `$0` |
| **X Signal Filter (3-Layer Hybrid)** | **~3–4 batched calls** | `< 1 ms` for ~80% of posts; async batch for ~20 gray-zone posts | **~96% fewer LLM requests** (20 gray-zone tweets / 6 per batch + LRU cache hits on re-scroll) |

---

## 10. Security, Privacy & Failure-Mode Matrix

### Privacy Guarantees
- **Zero Backend Architecture:** No telemetry, no analytics server, and no proxy.
- **Key Isolation:** BYOK API keys stay strictly inside `chrome.storage.local` and are sent only from the MV3 Service Worker directly to the endpoint configured by the user.
- **Origin Verification:** `content/index.ts` rejects any `window.postMessage` whose `event.origin !== window.location.origin` or whose `channel !== "X_SIGNAL_FILTER_GRAPHQL"`.

### Graceful Degradation (Failure Modes)
| Failure Scenario | System Behavior | User Impact |
|---|---|---|
| X changes GraphQL URL or schema | `interceptor.ts` silently skips unknown payloads; `domFallback.ts` classifies from `data-testid="tweet"` | Core text/clip/Blue filtering still operates |
| BYOK API key invalid / 429 rate-limit / Ollama offline | Service Worker catches error and returns `{ ok: false }`; Content Script keeps gray-zone tweet visible (**fail-open**) | Timeline never freezes or hides genuine posts on error |
| LLM returns Markdown fences or prose around JSON | `parseClassifierResponse()` strips fences and extracts outermost `{...}` | Resilient against minor model formatting drift |
| LLM hallucinates an unknown `tweetId` | Dropped via `expectedIds.has(tweetId)` check | Zero cross-tweet contamination |
| User scrolls rapidly back and forth | `data-xsf-render-key` prevents redundant DOM work; `countedStatsIds` deduplicates stats; `xsf_ai_cache` avoids repeat LLM calls | Smooth 60 FPS scroll & zero duplicate token spend |

---

## 11. Architecture Decision Records (ADRs)

1. **ADR-01 — Self-Contained IIFE Bundles per Entry (`scripts/build.mjs`):**
   - *Decision:* Compile `interceptor.js`, `content.js`, and `service-worker.js` as standalone IIFE bundles via Vite's JS API instead of shared ES chunks.
   - *Why:* Chrome MV3 content scripts fail with `SyntaxError: Cannot use import statement outside a module` if code-split into ESM chunks; standalone IIFEs avoid fragile third-party MV3 bundler plugins and keep total `dist/` size at ~42 KB.
2. **ADR-02 — `world: "MAIN"` Declarative Interceptor vs. `<script>` Tag Injection:**
   - *Decision:* Declare `interceptor.js` in `manifest.json` with `"world": "MAIN"` and `"run_at": "document_start"`.
   - *Why:* Official Chrome MV3 mechanism that bypasses strict page Content Security Policy (CSP) without inline script hacks, while keeping `chrome.*` APIs strictly sealed inside `ISOLATED`.
3. **ADR-03 — `optional_host_permissions` Instead of Wildcard LAN IPs / `<all_urls>`:**
   - *Decision:* Pre-authorize only major known API hosts + `localhost`/`127.0.0.1` in `host_permissions`, and request custom LAN/self-hosted origins on demand via `chrome.permissions.request()`.
   - *Why:* Chrome rejects invalid IP wildcards like `http://192.168.*/*`, and least-privilege permissions match Chrome Web Store security review requirements.
4. **ADR-04 — Non-Destructive `style.display` Toggling Instead of `.remove()`:**
   - *Decision:* Toggle `display: none` on `article` (Collapse mode) or `cellInnerDiv` (Hide mode) without removing React-managed DOM nodes.
   - *Why:* X uses a virtualized React timeline; deleting DOM nodes causes React reconciliation errors and scroll jumps. Non-destructive toggling also enables instant `Collapse` ↔ `Hide` switching and `[Mostrar]` reveal.

---

## 12. Setup, Build, Ollama LAN Ops & Chrome Installation

### Local Development
```bash
# 1. Install dependencies
npm install

# 2. Run unit tests (Vitest)
npm test

# 3. Typecheck, generate 16/48/128px PNG icons & build dist/
node scripts/generate-icons.mjs
npm run build
```

### Load Unpacked in Chrome / Edge / Brave
1. Open `chrome://extensions`
2. Enable **Developer mode** (top right)
3. Click **Load unpacked** and select the `dist/` folder
4. Open `https://x.com` (refresh if already open) — Layers 1 & 2 work immediately with zero configuration.
5. Click the extension icon to switch between **Collapse** / **Hide**, enable **Debug Badges**, or configure Layer 3 (**BYOK** or **Ollama**) and click **Testar IA**.

### Using Self-Hosted Ollama (Localhost or LAN Server)
When a Chrome extension calls Ollama from a Service Worker, Ollama checks the `Origin: chrome-extension://...` header and returns `HTTP 403` unless allowed. Configure these environment variables on your Ollama host (e.g., via `systemd` override on Linux or system env vars on Windows/macOS):

```ini
# /etc/systemd/system/ollama.service.d/override.conf (Linux)
[Service]
Environment="OLLAMA_HOST=0.0.0.0:11434"
Environment="OLLAMA_ORIGINS=chrome-extension://*,http://localhost:*"
```

Then reload Ollama (`sudo systemctl daemon-reload && sudo systemctl restart ollama`) and click **Testar IA** in the extension popup.

---

## 13. Testing Strategy & Extensibility Guide

### Automated Unit Tests (`npm test`)
- [`tests/heuristics.test.ts`](./tests/heuristics.test.ts) — 6 tests covering real-world movie-recap engagement farms, genuine Blue-verified developers, gray-zone routing, followed-account protection, user overrides, and Portuguese bait CTAs.
- [`tests/graphqlParser.test.ts`](./tests/graphqlParser.test.ts) — validates recursive extraction across nested `HomeTimeline` + `TweetWithVisibilityResults` payloads.
- [`tests/providers.test.ts`](./tests/providers.test.ts) — validates resilient JSON parsing (fenced/wrapped output, hallucinated ID filtering) and provider factory behavior.

### How to Extend
- **Add a new heuristic rule:** edit `src/core/heuristics.ts`, append a `{ code, label, points }` entry to `reasons`, and add a regression test in `tests/heuristics.test.ts`.
- **Add a new AI provider (e.g., Anthropic native or Chrome Built-in Gemini Nano):** implement `AIProvider` in `src/core/providers/<name>.ts`, register it in `createAIProvider()` (`src/core/providers/index.ts`), and add the option in `src/popup/index.html` + `popup.ts`.

---

## 14. Known Limitations & Roadmap

- **Browser-only:** Chrome/Edge/Brave desktop (and Firefox desktop/Android if adapted); cannot inject into the native iOS/Android X mobile app.
- **No 100% bot certainty:** Scores measure observable engagement-farming and automation signals; the conservative fail-open policy and `[Mostrar]` / `[É humano]` controls exist specifically to eliminate irreversible false positives.
- **Roadmap ideas:**
  - Export/import JSON backup of manual `human` / `farm` handle lists;
  - Experimental **Chrome Built-in AI (`LanguageModel` / Gemini Nano)** provider implementation behind `AIProvider`;
  - Reply-section spam filter (targeting generic one-line Blue reply-guys under viral posts).

---

## License

MIT
