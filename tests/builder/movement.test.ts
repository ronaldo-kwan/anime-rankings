import { test, expect } from "bun:test";
import { computeMovement } from "../../src/builder/movement";
import { record, snap } from "../helpers/factories";

const cur = snap("2027-01", {
  top_rated: [1, 2, 3, 4], most_popular: [3],
  anime: { "1": record({ rank: 1 }), "2": record({ rank: 2 }), "3": record({ rank: 3, popularity: 7 }), "4": record({ rank: 4 }) },
});

test("first month → none", () => {
  expect(computeMovement(1, "top_rated", cur, null, new Set())).toEqual({ kind: "none" });
});

test("moved within list → up by 2, wasOnList true", () => {
  const prev = snap("2026-12", { top_rated: [9, 8, 1], anime: { "1": record({ rank: 3 }) } });
  expect(computeMovement(1, "top_rated", cur, prev, new Set([1]))).toEqual({ kind: "up", by: 2, from: 3, wasOnList: true });
});

test("down mirrors up", () => {
  const prev = snap("2026-12", { top_rated: [4], anime: { "4": record({ rank: 1 }) } });
  expect(computeMovement(4, "top_rated", cur, prev, new Set([4]))).toEqual({ kind: "down", by: 3, from: 1, wasOnList: true });
});

test("unchanged → same", () => {
  const prev = snap("2026-12", { top_rated: [2], anime: { "2": record({ rank: 2 }) } });
  expect(computeMovement(2, "top_rated", cur, prev, new Set([2]))).toEqual({ kind: "same" });
});

test("entered list from #1,240 → up, from 1240, wasOnList false", () => {
  const prev = snap("2026-12", { top_rated: [], most_popular: [], anime: { "3": record({ popularity: 1240 }) } });
  expect(computeMovement(3, "most_popular", cur, prev, new Set([3]))).toEqual({ kind: "up", by: 1233, from: 1240, wasOnList: false });
});

test("never tracked → new", () => {
  const prev = snap("2026-12", { anime: {} });
  expect(computeMovement(4, "top_rated", cur, prev, new Set([1]))).toEqual({ kind: "new" });
});

test("missing last month → new_to_list; null rank last month → new_to_list", () => {
  const a = snap("2026-12", { anime: {}, missing: { "1": "error:503" } });
  expect(computeMovement(1, "top_rated", cur, a, new Set([1]))).toEqual({ kind: "new_to_list" });
  const b = snap("2026-12", { anime: { "1": record({ rank: null }) } });
  expect(computeMovement(1, "top_rated", cur, b, new Set([1]))).toEqual({ kind: "new_to_list" });
  const c = snap("2026-12", { anime: {} });
  expect(computeMovement(1, "top_rated", cur, c, new Set([1]))).toEqual({ kind: "new_to_list" });
});
