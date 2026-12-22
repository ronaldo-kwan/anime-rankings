import { test, expect } from "bun:test";
import {
  rankRange, rankTicks, logY, linearY, niceTicks, membersRange, xPositions, labelIndexes, maxLabels, linePath, nearestIndex,
} from "../../site/src/chart-math";

test("rankRange pads the ranks on a log scale and never starts below #1", () => {
  expect(rankRange([1, 95])).toEqual([1, 190]);
  expect(rankRange([40, 300, null])).toEqual([20, 600]);
  // Two anime far down the lists still fill the chart: the axis starts near them, not near #1.
  expect(rankRange([800, 900])).toEqual([400, 1800]);
  expect(rankRange([])).toEqual([5, 20]);
});

test("rankTicks gives 1, 2, 5 steps, thinned to powers of ten when crowded", () => {
  expect(rankTicks(5, 40)).toEqual([5, 10, 20]);
  expect(rankTicks(1, 190)).toEqual([1, 10, 100]);
  expect(rankTicks(150, 2400)).toEqual([200, 500, 1000, 2000]);
});

test("logY puts the best rank at the top", () => {
  expect(logY(1, 1, 100, 0, 200)).toBe(0);
  expect(logY(10, 1, 100, 0, 200)).toBeCloseTo(100, 6);
  expect(logY(100, 1, 100, 10, 200)).toBeCloseTo(210, 6);
});

test("linearY puts higher values higher", () => {
  expect(linearY(9, 8, 10, 0, 100)).toBe(50);
  expect(linearY(10, 8, 10, 5, 100)).toBe(5);
  expect(linearY(8, 8, 10, 0, 100)).toBe(100);
});

test("niceTicks steps by 1, 2 or 5 times a power of ten, inside the range", () => {
  expect(niceTicks(8.3, 8.7)).toEqual([8.3, 8.4, 8.5, 8.6, 8.7]);
  expect(niceTicks(0, 2_000_000)).toEqual([0, 500_000, 1_000_000, 1_500_000, 2_000_000]);
  expect(niceTicks(6.7, 9.3)).toEqual([7, 7.5, 8, 8.5, 9]);
  expect(niceTicks(1, 1)).toEqual([1]);
});

test("membersRange starts at zero and ends on a round number above the data", () => {
  expect(membersRange([1_400_000, 1_558_952, null])).toEqual([0, 2_000_000]);
  expect(membersRange([12_000])).toEqual([0, 15_000]);
  expect(membersRange([null])).toEqual([0, 1]);
});

test("xPositions spreads months evenly and centres a single month", () => {
  expect(xPositions(1, 40, 100)).toEqual([90]);
  expect(xPositions(3, 0, 100)).toEqual([0, 50, 100]);
  expect(xPositions(0, 0, 100)).toEqual([]);
});

test("labelIndexes keeps at most about 8 month labels and always the last", () => {
  expect(labelIndexes(3)).toEqual([0, 1, 2]);
  expect(labelIndexes(1)).toEqual([0]);
});

test("labelIndexes drops the label just before the last when the two would touch", () => {
  expect(labelIndexes(20)).toEqual([0, 3, 6, 9, 12, 15, 19]);
  expect(labelIndexes(6, 3)).toEqual([0, 2, 5]);
  expect(labelIndexes(7, 3)).toEqual([0, 3, 6]);
});

test("maxLabels fits one month label per 72px of plot, between 2 and 8", () => {
  expect(maxLabels(246)).toBe(3);
  expect(maxLabels(800)).toBe(8);
  expect(maxLabels(100)).toBe(2);
});

test("linePath breaks the line at missing months", () => {
  expect(linePath([[0, 0], [10, 10.04], null, [30, 30]])).toBe("M0 0L10 10M30 30");
  expect(linePath([null, [5, 5]])).toBe("M5 5");
  expect(linePath([])).toBe("");
});

test("nearestIndex picks the closest month to the pointer", () => {
  expect(nearestIndex([0, 50, 100], 70)).toBe(1);
  expect(nearestIndex([0, 50, 100], 80)).toBe(2);
  expect(nearestIndex([90], 0)).toBe(0);
  expect(nearestIndex([], 10)).toBe(-1);
});
