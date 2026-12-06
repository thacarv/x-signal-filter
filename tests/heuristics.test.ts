import { describe, expect, it } from "vitest";
import { evaluateTweetHeuristic, formatReasonsSummary } from "../src/core/heuristics";
import { DEFAULT_SETTINGS, type TweetSignal } from "../src/core/types";

const FIXED_NOW = new Date("2026-12-05T16:00:00Z");

describe("Layer 2 Heuristic Engine", () => {
  it("flags classic X Premium movie-recap engagement farm (real-world calibration)", () => {
    const farmTweet: TweetSignal = {
      tweetId: "2129181726543069215",
      text: "The gang never expected this old woman to be their best seller.",
      author: {
        handle: "leezahere",
        displayName: "syli",
        isBlueVerified: true,
        isFollowing: false,
        followersCount: 6560,
        followingCount: 2536,
        statusesCount: 31100,
        createdAt: "Tue Aug 01 12:00:00 +0000 2023",
        bio: "We live in a society.... Of Movies | Stories to the point |",
      },
      hasVideo: true,
      hasImage: false,
      hasExternalLink: false,
      isReply: false,
      isRetweet: false,
      viewsCount: 152525,
      likesCount: 1815,
      repliesCount: 11,
      source: "graphql",
    };

    const res = evaluateTweetHeuristic(farmTweet, {
      settings: DEFAULT_SETTINGS,
      now: FIXED_NOW,
    });

    expect(res.verdict).toBe("slop");
    expect(res.score).toBeGreaterThanOrEqual(80);
    expect(res.classifiedBy).toBe("heuristic");
    expect(formatReasonsSummary(res)).toContain("High posting volume");
  });

  it("never false-positives on a genuine human developer sharing original work", () => {
    const humanDevTweet: TweetSignal = {
      tweetId: "999000111",
      text: "Just open-sourced our 4-layer prompt architecture skill for WhatsApp AI agents. Keeps KV-Cache warm and stops mini models from leaking instructions.",
      author: {
        handle: "thacarv",
        displayName: "Thiago",
        isBlueVerified: true,
        isFollowing: false,
        followersCount: 12000,
        followingCount: 450,
        statusesCount: 3200,
        createdAt: "Wed May 15 10:00:00 +0000 2019",
        bio: "AI Systems Engineer · Hardware & LLM tooling",
      },
      hasVideo: false,
      hasImage: true,
      hasExternalLink: true,
      isReply: false,
      isRetweet: false,
      viewsCount: 4800,
      likesCount: 190,
      repliesCount: 18,
      source: "graphql",
    };

    const res = evaluateTweetHeuristic(humanDevTweet, {
      settings: DEFAULT_SETTINGS,
      now: FIXED_NOW,
    });

    expect(res.verdict).toBe("clean");
    expect(res.score).toBeLessThan(DEFAULT_SETTINGS.grayZoneMin);
  });

  it("routes ambiguous posts into the gray zone for optional Layer 3 AI", () => {
    const ambiguousTweet: TweetSignal = {
      tweetId: "555000222",
      text: "Check out what happened at the conference today.",
      author: {
        handle: "tech_news_clip",
        displayName: "Tech News",
        isBlueVerified: true,
        isFollowing: false,
        followersCount: 42000,
        followingCount: 300,
        statusesCount: 18000,
        createdAt: "Mon Jan 01 00:00:00 +0000 2024",
        bio: "Sharing tech updates every day.",
      },
      hasVideo: true,
      hasImage: false,
      hasExternalLink: false,
      isReply: false,
      isRetweet: false,
      viewsCount: 22000,
      likesCount: 310,
      repliesCount: 14,
      source: "graphql",
    };

    const res = evaluateTweetHeuristic(ambiguousTweet, {
      settings: DEFAULT_SETTINGS,
      now: FIXED_NOW,
    });

    expect(res.verdict).toBe("gray_zone");
    expect(res.score).toBeGreaterThanOrEqual(DEFAULT_SETTINGS.grayZoneMin);
    expect(res.score).toBeLessThan(DEFAULT_SETTINGS.slopThreshold);
  });

  it("protects followed accounts when protectFollowed is enabled", () => {
    const followedAccount: TweetSignal = {
      tweetId: "777",
      text: "Wait until the end! Comment YES if you agree!",
      author: {
        handle: "friend_account",
        displayName: "Friend",
        isBlueVerified: true,
        isFollowing: true,
        followersCount: 500,
        followingCount: 500,
        statusesCount: 40000,
        createdAt: "Tue Aug 01 12:00:00 +0000 2023",
        bio: "Viral videos daily",
      },
      hasVideo: true,
      hasImage: false,
      hasExternalLink: false,
      isReply: false,
      isRetweet: false,
      viewsCount: 90000,
      likesCount: 1000,
      repliesCount: 50,
      source: "graphql",
    };

    const res = evaluateTweetHeuristic(followedAccount, {
      settings: DEFAULT_SETTINGS,
      now: FIXED_NOW,
    });

    expect(res.verdict).toBe("clean");
    expect(res.score).toBe(0);
  });

  it("respects explicit user overrides (human whitelist & farm blacklist)", () => {
    const tweet: TweetSignal = {
      tweetId: "888",
      text: "Wait until the end! Comment NOW!",
      author: {
        handle: "custom_handle",
        displayName: "Custom",
        isBlueVerified: true,
        isFollowing: false,
        followersCount: 100,
        followingCount: 10,
        statusesCount: 9000,
        createdAt: "Fri Oct 10 00:00:00 +0000 2026",
        bio: "Daily clips",
      },
      hasVideo: true,
      hasImage: false,
      hasExternalLink: false,
      isReply: false,
      isRetweet: false,
      viewsCount: 200000,
      likesCount: 500,
      repliesCount: 20,
      source: "graphql",
    };

    const whitelisted = evaluateTweetHeuristic(tweet, {
      settings: DEFAULT_SETTINGS,
      userOverride: "human",
      now: FIXED_NOW,
    });
    expect(whitelisted.verdict).toBe("clean");
    expect(whitelisted.score).toBe(0);
    expect(whitelisted.classifiedBy).toBe("override");

    const blacklisted = evaluateTweetHeuristic(tweet, {
      settings: DEFAULT_SETTINGS,
      userOverride: "farm",
      now: FIXED_NOW,
    });
    expect(blacklisted.verdict).toBe("slop");
    expect(blacklisted.score).toBe(100);
    expect(blacklisted.classifiedBy).toBe("override");
  });

  it("detects Portuguese engagement-bait hooks accurately", () => {
    const ptBait: TweetSignal = {
      tweetId: "999",
      text: "Você não vai acreditar no final! Comente EU QUERO pra receber",
      author: {
        handle: "cortes_virais_br",
        displayName: "Cortes",
        isBlueVerified: true,
        isFollowing: false,
        followersCount: 1500,
        followingCount: 800,
        statusesCount: 12000,
        createdAt: "Thu Jan 01 00:00:00 +0000 2026",
        bio: "Cortes diários e videos virais",
      },
      hasVideo: true,
      hasImage: false,
      hasExternalLink: false,
      isReply: false,
      isRetweet: false,
      viewsCount: 80000,
      likesCount: 900,
      repliesCount: 400,
      source: "graphql",
    };

    const res = evaluateTweetHeuristic(ptBait, {
      settings: DEFAULT_SETTINGS,
      now: FIXED_NOW,
    });

    expect(res.verdict).toBe("slop");
    expect(res.score).toBeGreaterThanOrEqual(80);
  });

  it("flags small Blue video-clip farm with <=7 word quote (SkyLe / 9k followers pattern)", () => {
    const smallClipFarm: TweetSignal = {
      tweetId: "2129990001",
      text: "Villains aren't born, they are created .",
      author: {
        handle: "hotmealdmai",
        displayName: "SkyLe...",
        isBlueVerified: true,
        isFollowing: false,
        followersCount: 9000,
        followingCount: 1200,
        statusesCount: 8500,
        createdAt: "Mon Jun 01 00:00:00 +0000 2025",
        bio: "",
      },
      hasVideo: true,
      hasImage: false,
      hasExternalLink: false,
      isReply: false,
      isRetweet: false,
      viewsCount: 140000,
      likesCount: 2100,
      repliesCount: 18,
      source: "graphql",
    };

    const res = evaluateTweetHeuristic(smallClipFarm, {
      settings: DEFAULT_SETTINGS,
      now: FIXED_NOW,
    });

    expect(res.verdict).toBe("slop");
    expect(res.score).toBeGreaterThanOrEqual(DEFAULT_SETTINGS.slopThreshold);
    expect(res.reasons.some((r) => r.code === "ULTRA_SHORT_VIDEO_HOOK")).toBe(true);
    expect(res.reasons.some((r) => r.code === "SMALL_BLUE_VIDEO_FARM")).toBe(true);
  });

  it("keeps large established news outlets clean despite video clips (CHOQUEI pattern)", () => {
    const largeNewsOutlet: TweetSignal = {
      tweetId: "2129990002",
      text: "🚨VEJA: Jogador rouba o banco no GTA 6, mas se esconde no banheiro para não ser capturado.",
      author: {
        handle: "choquei",
        displayName: "CHOQUEI",
        isBlueVerified: true,
        isFollowing: false,
        followersCount: 6_500_000,
        followingCount: 400,
        statusesCount: 95_000,
        createdAt: "Fri Jan 01 00:00:00 +0000 2016",
        bio: "Notícias e entretenimento em tempo real.",
      },
      hasVideo: true,
      hasImage: false,
      hasExternalLink: false,
      isReply: false,
      isRetweet: false,
      viewsCount: 1_000_000,
      likesCount: 10_000,
      repliesCount: 19,
      source: "graphql",
    };

    const res = evaluateTweetHeuristic(largeNewsOutlet, {
      settings: DEFAULT_SETTINGS,
      now: FIXED_NOW,
    });

    expect(res.verdict).toBe("clean");
    expect(res.score).toBeLessThan(DEFAULT_SETTINGS.grayZoneMin);
    expect(res.reasons.some((r) => r.code === "ESTABLISHED_AUDIENCE")).toBe(true);
  });

  it("flags foreign auto-translated self-quote micro-loop clip farm (@qixioxio213 pattern)", () => {
    const selfQuoteLoopFarm: TweetSignal = {
      tweetId: "2129990003",
      text: "Se houver uma próxima vida, vamos virar gatinhos, tá?",
      author: {
        handle: "qixioxio213",
        displayName: "十三娘/Thirteen",
        isBlueVerified: true,
        isFollowing: false,
        followersCount: 18000,
        followingCount: 900,
        statusesCount: 4500,
        createdAt: "Wed Jan 15 00:00:00 +0000 2025",
        bio: "",
      },
      hasVideo: true,
      hasImage: false,
      hasExternalLink: false,
      isReply: false,
      isRetweet: false,
      isSelfQuote: true,
      lang: "zh",
      isAutoTranslated: true,
      videoDurationMs: 3000,
      viewsCount: 202000,
      likesCount: 11000,
      repliesCount: 46,
      source: "graphql",
    };

    const res = evaluateTweetHeuristic(selfQuoteLoopFarm, {
      settings: DEFAULT_SETTINGS,
      now: FIXED_NOW,
    });

    expect(res.verdict).toBe("slop");
    expect(res.score).toBeGreaterThanOrEqual(80);
    expect(res.reasons.some((r) => r.code === "SELF_QUOTE_FARM")).toBe(true);
    expect(res.reasons.some((r) => r.code === "MICRO_LOOP_VIDEO")).toBe(true);
    expect(res.reasons.some((r) => r.code === "NUMERIC_HANDLE_TAIL")).toBe(true);
    expect(res.reasons.some((r) => r.code === "FOREIGN_VIRAL_PUSH")).toBe(false);
  });

  it("never false-positives on genuine foreign researchers sharing links or text", () => {
    const foreignResearcher: TweetSignal = {
      tweetId: "2129990004",
      text: "We just released our new open-source paper and code for efficient KV-cache compression.",
      author: {
        handle: "kenji_ml",
        displayName: "Kenji",
        isBlueVerified: true,
        isFollowing: false,
        followersCount: 8500,
        followingCount: 300,
        statusesCount: 900,
        createdAt: "Fri Mar 10 00:00:00 +0000 2021",
        bio: "ML Systems Researcher",
      },
      hasVideo: false,
      hasImage: true,
      hasExternalLink: true,
      isReply: false,
      isRetweet: false,
      isSelfQuote: false,
      lang: "ja",
      isAutoTranslated: true,
      videoDurationMs: null,
      viewsCount: 12000,
      likesCount: 420,
      repliesCount: 15,
      source: "graphql",
    };

    const res = evaluateTweetHeuristic(foreignResearcher, {
      settings: DEFAULT_SETTINGS,
      now: FIXED_NOW,
    });

    expect(res.verdict).toBe("clean");
    expect(res.score).toBeLessThan(DEFAULT_SETTINGS.grayZoneMin);
  });

  it("routes text-only rage-bait ratio, empty prompts, and hashtag stuffing into gray_zone for Layer 3 AI", () => {
    const emptyPromptTweet: TweetSignal = {
      tweetId: "401",
      text: "Which one are you picking? Only one can stay!",
      author: {
        handle: "pop_polls",
        displayName: "Pop Polls",
        isBlueVerified: true,
        isFollowing: false,
        followersCount: 30000,
        followingCount: 200,
        statusesCount: 3000,
        createdAt: "Wed Jan 01 00:00:00 +0000 2024",
        bio: "Fun polls",
      },
      hasVideo: false,
      hasImage: true,
      hasExternalLink: false,
      isReply: false,
      isRetweet: false,
      viewsCount: 25000,
      likesCount: 200,
      repliesCount: 180,
      source: "graphql",
    };

    const resEmpty = evaluateTweetHeuristic(emptyPromptTweet, {
      settings: DEFAULT_SETTINGS,
      now: FIXED_NOW,
    });
    expect(resEmpty.verdict).toBe("gray_zone");
    expect(resEmpty.reasons.some((r) => r.code === "RAGE_BAIT_RATIO")).toBe(true);

    const tagStuffingTweet: TweetSignal = {
      ...emptyPromptTweet,
      tweetId: "402",
      text: "Breaking update! #AI #Tech #Crypto #Viral #News #Trending",
      likesCount: 150,
      repliesCount: 5,
    };

    const resTags = evaluateTweetHeuristic(tagStuffingTweet, {
      settings: DEFAULT_SETTINGS,
      now: FIXED_NOW,
    });
    expect(resTags.verdict).toBe("gray_zone");
    expect(resTags.reasons.some((r) => r.code === "ARTIFICIAL_TAG_STUFFING")).toBe(true);
  });

  it("respects toggleable Automated & Parody X labels and exempts Gold Business badges", () => {
    const automatedBot: TweetSignal = {
      tweetId: "501",
      text: "Weather update: sunny 24C",
      author: {
        handle: "weather_auto_bot",
        displayName: "Weather Bot",
        isBlueVerified: false,
        verifiedType: "none",
        isAutomatedLabel: true,
        isParodyLabel: false,
        isFollowing: false,
        followersCount: 3000,
        followingCount: 1,
        statusesCount: 1000,
        createdAt: "Mon Jan 01 00:00:00 +0000 2024",
        bio: "Automated account",
      },
      hasVideo: false,
      hasImage: false,
      hasExternalLink: false,
      isReply: false,
      isRetweet: false,
      viewsCount: 500,
      likesCount: 5,
      repliesCount: 0,
      source: "graphql",
    };

    const blockedWhenOn = evaluateTweetHeuristic(automatedBot, {
      settings: { ...DEFAULT_SETTINGS, filterAutomatedAccounts: true },
      now: FIXED_NOW,
    });
    expect(blockedWhenOn.verdict).toBe("slop");
    expect(blockedWhenOn.reasons.some((r) => r.code === "X_AUTOMATED_LABEL")).toBe(true);

    const allowedWhenOff = evaluateTweetHeuristic(automatedBot, {
      settings: { ...DEFAULT_SETTINGS, filterAutomatedAccounts: false },
      now: FIXED_NOW,
    });
    expect(allowedWhenOff.verdict).toBe("clean");
    expect(allowedWhenOff.score).toBe(0);

    const goldBusiness: TweetSignal = {
      ...automatedBot,
      tweetId: "502",
      author: {
        ...automatedBot.author,
        handle: "official_brand",
        isBlueVerified: true,
        verifiedType: "business",
        isAutomatedLabel: false,
        isParodyLabel: true,
      },
    };

    const bizDefault = evaluateTweetHeuristic(goldBusiness, {
      settings: { ...DEFAULT_SETTINGS, filterParodyAccounts: false },
      now: FIXED_NOW,
    });
    expect(bizDefault.score).toBe(0);
    expect(bizDefault.reasons.some((r) => r.code === "BLUE_UNFOLLOWED")).toBe(false);

    const parodyOn = evaluateTweetHeuristic(goldBusiness, {
      settings: { ...DEFAULT_SETTINGS, filterParodyAccounts: true },
      now: FIXED_NOW,
    });
    expect(parodyOn.reasons.some((r) => r.code === "X_PARODY_LABEL")).toBe(true);
  });
});
