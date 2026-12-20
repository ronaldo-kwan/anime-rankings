export type ListKind = "top_rated" | "most_popular";

export interface AnimeRecord {
  title: string; title_en: string | null; picture: string | null;
  media_type: string | null; start_season: string | null;
  mean: number | null; rank: number | null; popularity: number | null; members: number | null;
}

export type MissingReason = "not_found" | `merged:${number}` | "bad_record" | `error:${string}`;

export interface Snapshot {
  month: string; fetched_at: string; nsfw: boolean;
  top_rated: number[]; most_popular: number[];
  anime: Record<string, AnimeRecord>; missing: Record<string, MissingReason>;
}

export interface Config { nsfw?: boolean }

export type RunOutcomeKind = "saved" | "saved_with_outage" | "skipped" | "dry_run" | "failed";

export interface Status {
  run_at: string; month: string; outcome: RunOutcomeKind; message: string;
  counts: { top_rated: number; most_popular: number; dropped_out: number; recorded: number; missing: number };
  missing: Record<string, MissingReason>;
}
