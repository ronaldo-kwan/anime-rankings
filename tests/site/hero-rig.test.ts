import { test, expect } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { chartShapes, drawingKey, frame, LOOP, poseAt, STILL, tickAt, VIEW } from "../../site/src/hero-rig";

const read = (p: string) => readFileSync(join(import.meta.dir, "../../site", p), "utf8");

test("the loop is seven seconds at twelve ticks a second and wraps", () => {
  expect(LOOP).toBe(84);
  expect(tickAt(0)).toBe(0);
  expect(tickAt(1000)).toBe(12);
  expect(tickAt(6999)).toBe(83);
  expect(tickAt(7000)).toBe(0);
});

test("the loop ends in the pose it starts with, so it repeats without a jump", () => {
  expect(poseAt(LOOP - 1)).toEqual(poseAt(0));
});

test("the still picture is the cheer with the finished chart", () => {
  expect(poseAt(STILL).joy).toBe(1);
  expect(chartShapes(STILL).length).toBeGreaterThan(chartShapes(47).length);
});

test("every point of every drawing is a number inside the picture, so nothing is cut off", () => {
  for (let t = 0; t < LOOP; t++) {
    for (const shape of frame(t)) {
      for (const [x, y] of shape.points) {
        if (!(x >= VIEW.x && x <= VIEW.x + VIEW.w && y >= VIEW.y && y <= VIEW.y + VIEW.h)) {
          throw new Error(`tick ${t}: point ${x},${y} is outside the picture`);
        }
      }
    }
  }
});

test("a tick always draws the same picture", () => {
  expect(frame(40)).toEqual(frame(40));
});

test("held poses are redrawn every second tick, for the hand-drawn wobble", () => {
  expect(drawingKey(0)).toBe(drawingKey(1));
  expect(drawingKey(1)).not.toBe(drawingKey(2));
  expect(frame(0)).toEqual(frame(1));
  expect(frame(0)).not.toEqual(frame(2));
});

test("the rank line is empty at first, grows, gets a star at the top, then clears", () => {
  expect(chartShapes(0)).toEqual([]);
  const reach = (t: number) => Math.max(...chartShapes(t).flatMap((s) => s.points.map(([x]) => x)));
  expect(reach(20)).toBeGreaterThan(reach(10));
  expect(reach(46)).toBeGreaterThan(reach(32));
  expect(chartShapes(46)).toHaveLength(1);
  expect(chartShapes(50)).toHaveLength(5);
  expect(chartShapes(80)).toEqual([]);
});

test("the header holds the new drawing, hidden from screen readers, and not the old one", () => {
  const html = read("index.html");
  expect(html).toMatch(/<div class="drawing" aria-hidden="true">\s*<canvas id="hero-art"/);
  expect(html).not.toContain('<svg class="drawing"');
});
