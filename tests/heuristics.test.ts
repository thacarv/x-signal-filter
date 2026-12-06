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
});
