import { describe, expect, it } from "vitest";
import { extractTweetsFromGraphQL } from "../src/core/graphqlParser";

describe("Layer 1 Passive GraphQL Parser", () => {
  it("extracts rich author and media metadata from nested X HomeTimeline payloads", () => {
    const samplePayload = {
      data: {
        home: {
          home_timeline_urt: {
            instructions: [
              {
                entries: [
                  {
                    content: {
                      itemContent: {
                        tweet_results: {
                          result: {
                            __typename: "TweetWithVisibilityResults",
                            tweet: {
                              rest_id: "2129181726543069215",
                              views: { count: "152525" },
                              core: {
                                user_results: {
                                  result: {
                                    is_blue_verified: true,
                                    legacy: {
                                      screen_name: "Leezahere",
                                      name: "syli",
                                      following: false,
                                      followers_count: 6560,
                                      friends_count: 2536,
                                      statuses_count: 31100,
                                      created_at: "Tue Aug 01 12:00:00 +0000 2023",
                                      description: "We live in a society.... Of Movies | Stories to the point |",
                                    },
                                  },
                                },
                              },
                              legacy: {
                                full_text:
                                  "The gang never expected this old woman to be their best seller. https://t.co/abc123",
                                favorite_count: 1815,
                                reply_count: 11,
                                extended_entities: {
                                  media: [{ type: "video" }],
                                },
                                entities: {
                                  urls: [],
                                },
                              },
                            },
                          },
                        },
                      },
                    },
                  },
                ],
              },
            ],
          },
        },
      },
    };

    const tweets = extractTweetsFromGraphQL(samplePayload);
    expect(tweets).toHaveLength(1);
    const t = tweets[0];
    expect(t.tweetId).toBe("2129181726543069215");
    expect(t.text).toBe("The gang never expected this old woman to be their best seller.");
    expect(t.author.handle).toBe("leezahere");
    expect(t.author.isBlueVerified).toBe(true);
    expect(t.author.statusesCount).toBe(31100);
    expect(t.author.followersCount).toBe(6560);
    expect(t.hasVideo).toBe(true);
    expect(t.hasExternalLink).toBe(false);
    expect(t.viewsCount).toBe(152525);
  });
});
