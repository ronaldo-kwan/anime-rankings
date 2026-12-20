import type { AnimeRecord, Snapshot } from "../../src/types";

export function record(overrides: Partial<AnimeRecord> = {}): AnimeRecord {
  return {
    title: "Sample", title_en: null, picture: null, media_type: "tv", start_season: "2020-spring",
    mean: 8.5, rank: 10, popularity: 20, members: 100000,
    ...overrides,
  };
}

export function snap(month: string, overrides: Partial<Snapshot> = {}): Snapshot {
  return {
    month, fetched_at: `${month}-01T03:17:00Z`, nsfw: false,
    top_rated: [1], most_popular: [1],
    anime: { "1": record() }, missing: {},
    ...overrides,
  };
}
