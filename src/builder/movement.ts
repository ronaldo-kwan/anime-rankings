import type { ListKind, Snapshot } from "../types";

export type Movement =
  | { kind: "none" }
  | { kind: "new" }
  | { kind: "new_to_list" }
  | { kind: "same" }
  | { kind: "up" | "down"; by: number; from: number; wasOnList: boolean };

export const numberField = (list: ListKind) => (list === "top_rated" ? "rank" : "popularity") as "rank" | "popularity";

/** Movement of `id` in `list` compared with `prev` (Edge cases 2–3). Lower number = better = "up". */
export function computeMovement(id: number, list: ListKind, current: Snapshot, prev: Snapshot | null, trackedBefore: Set<number>): Movement {
  if (!prev) return { kind: "none" };
  if (!trackedBefore.has(id)) return { kind: "new" };
  const field = numberField(list);
  const was = prev.anime[id]?.[field] ?? null;
  const now = current.anime[id]?.[field] ?? null;
  if (was === null || now === null) return { kind: "new_to_list" };
  if (was === now) return { kind: "same" };
  return { kind: now < was ? "up" : "down", by: Math.abs(was - now), from: was, wasOnList: prev[list].includes(id) };
}
