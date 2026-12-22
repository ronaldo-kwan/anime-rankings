// The header drawing: two friends watch a rank line climb on an old television and cheer when it peaks.
// Every frame is drawn from a pose, as brush-shaped polygons with a little seeded wobble, so it looks
// redrawn by hand. This file is the drawing only, with no DOM, and hero-art.ts paints it on the canvas.

export type Pt = readonly [number, number];
export type Shape = { color: string; points: Pt[] };

/** Ticks in one loop, at 12 ticks a second: seven seconds. */
export const LOOP = 84;
/** The tick shown when motion is off: the cheer. */
export const STILL = 58;
/** The part of the drawing's coordinate space that the canvas shows. */
export const VIEW = { x: -20, y: -14, w: 500, h: 332 };

const INK = "#0c0c0c";
const PAPER = "#ffffff";
const TICK_MS = 1000 / 12;

export const tickAt = (ms: number): number => Math.floor(ms / TICK_MS + 1e-6) % LOOP;

/* ---------- Geometry ---------- */

const { cos, sin, PI, hypot, min, max } = Math;
const rad = (deg: number) => (deg * PI) / 180;
const num = (a: number, b: number, t: number) => a + (b - a) * t;
const between = (a: Pt, b: Pt, t: number): Pt => [num(a[0], b[0], t), num(a[1], b[1], t)];
const ease = (t: number) => t * t * (3 - 2 * t);
const dot = (x: number, y: number, r: number, n: number, ry = r): Pt[] =>
  Array.from({ length: n }, (_, i) => [x + r * cos((i * 2 * PI) / n), y + ry * sin((i * 2 * PI) / n)]);

/** A smooth (Catmull-Rom) curve through the points, `per` steps between each pair. */
function curve(p: readonly Pt[], closed: boolean, per: number): Pt[] {
  const n = p.length;
  const at = (i: number): Pt => p[closed ? (i + n) % n : min(max(i, 0), n - 1)]!;
  const out: Pt[] = [];
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    const axis = (k: 0 | 1, t: number) =>
      0.5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t * t + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t ** 3);
    for (let s = 0; s < per; s++) out.push([axis(0, s / per), axis(1, s / per)]);
  }
  if (!closed) out.push(at(n - 1));
  return out;
}

/** The two edges of a line whose half-width at point i is half(i). */
function edges(q: readonly Pt[], half: (i: number) => number): [Pt[], Pt[]] {
  const left: Pt[] = [];
  const right: Pt[] = [];
  q.forEach((p, i) => {
    const a = q[max(i - 1, 0)]!;
    const b = q[min(i + 1, q.length - 1)]!;
    const len = hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const [nx, ny] = [-(b[1] - a[1]) / len, (b[0] - a[0]) / len];
    left.push([p[0] + nx * half(i), p[1] + ny * half(i)]);
    right.push([p[0] - nx * half(i), p[1] - ny * half(i)]);
  });
  return [left, right];
}

/** A small seeded random number generator (mulberry32), so a tick always draws the same picture. */
function random(seed: number): () => number {
  let a = (seed * 0x9e3779b1) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Stroke = { peak?: number; ends?: number; color?: string };

class Pen {
  readonly shapes: Shape[] = [];
  private readonly rnd: () => number;
  constructor(seed: number, public wobble = 0.45) { this.rnd = random(seed); }

  private shake(p: readonly Pt[]): Pt[] {
    const by = () => (this.rnd() * 2 - 1) * this.wobble;
    return p.map(([x, y]) => [x + by(), y + by()]);
  }
  /** A solid shape with smooth edges. */
  blob(p: readonly Pt[], color = INK) { this.shapes.push({ color, points: curve(this.shake(p), true, 8) }); }
  /** The same without wobble, for details too small to shake. */
  steady(p: readonly Pt[], color = INK) { this.shapes.push({ color, points: curve(p, true, 8) }); }
  /** A solid shape with straight edges. */
  flat(p: readonly Pt[], color = INK, shake = true) { this.shapes.push({ color, points: shake ? this.shake(p) : [...p] }); }
  /** A brush stroke through the points: thin at both ends, heaviest at `peak`. */
  brush(p: readonly Pt[], width: number, s: Stroke = {}) { this.trace(curve(this.shake(p), false, 9), width, s); }
  /** A brush stroke along a finished line. */
  trace(q: readonly Pt[], width: number, { peak = 0.5, ends = 0.12, color = INK }: Stroke = {}) {
    const along = [0];
    for (let i = 1; i < q.length; i++) along.push(along[i - 1]! + hypot(q[i]![0] - q[i - 1]![0], q[i]![1] - q[i - 1]![1]));
    const total = along.at(-1) || 1;
    const w = width * (0.93 + this.rnd() * 0.14);
    const [a, b] = edges(q, (i) => {
      const t = along[i]! / total;
      const u = t < peak ? (t / peak) * 0.5 : 0.5 + ((t - peak) / (1 - peak)) * 0.5;
      return (w * (ends + (1 - ends) * max(0, sin(PI * min(max(u, 0), 1))) ** 0.7)) / 2;
    });
    this.shapes.push({ color, points: [...a, ...b.reverse()] });
  }
  /** An arm or leg from start through elbow (or knee) to end, with a width at each. Returns its edges. */
  limb(from: Pt, joint: Pt, to: Pt, w: readonly [number, number, number], black = false, lines: Pt = [3, 2]): [Pt[], Pt[]] {
    const q = curve(this.shake([from, joint, to]), false, 15);
    const [a, b] = edges(q, (i) => {
      const t = (i / (q.length - 1)) * 2;
      return (t < 1 ? num(w[0], w[1], t) : num(w[1], w[2], t - 1)) / 2;
    });
    this.flat([...a, ...[...b].reverse()], black ? INK : PAPER, false);
    if (!black) {
      this.trace(a, lines[0], { peak: 0.45 });
      this.trace(b, lines[1], { peak: 0.6 });
    }
    return [a, b];
  }
  /** A mitten hand at the end of an arm. `up` opens the thumb. */
  hand(elbow: Pt, at: Pt, r: number, up = false) {
    const len = hypot(at[0] - elbow[0], at[1] - elbow[1]) || 1;
    const [ux, uy] = [(at[0] - elbow[0]) / len, (at[1] - elbow[1]) / len];
    const g = (a: number, b: number): Pt => [at[0] + (ux * a - uy * b) * r, at[1] + (uy * a + ux * b) * r];
    const palm = [g(-0.5, -0.75), g(0.7, -0.95), g(1.9, -0.6), g(2.1, 0.1), g(1.6, 0.75), g(0.6, 0.95), g(-0.5, 0.75)];
    this.blob(palm, PAPER);
    this.brush(palm, 2.1, { ends: 0.3 });
    this.brush(up ? [g(0.5, 0.8), g(1.1, 1.5), g(1.6, 1.35)] : [g(0.5, 0.85), g(1.2, 0.5), g(1.5, 0.1)], 1.7);
  }
}

/* ---------- Poses ---------- */

export type Pose = {
  /** Standing friend: ponytail swing, lean, drop, head drop, near and far elbow and hand. */
  sway: number; lean: number; drop: number; head: number;
  nearElbow: Pt; nearHand: Pt; farElbow: Pt; farHand: Pt;
  /** Seated friend: lean, drop, elbow and hand, and the popcorn bowl. */
  sitLean: number; sitDrop: number; sitElbow: Pt; sitHand: Pt; bowl: Pt; tilt: number;
  /** 1 while cheering, otherwise 0. */
  joy: number;
};

const WATCH: Pose = {
  sway: 0, lean: 0, drop: 0, head: 0, nearElbow: [33, 134], nearHand: [55, 165], farElbow: [121, 143], farHand: [143, 120],
  sitLean: 0, sitDrop: 0, sitElbow: [270, 146], sitHand: [262, 166], bowl: [262, 178], tilt: 0, joy: 0,
};
const MUNCH: Pose = { ...WATCH, sitElbow: [272, 134], sitHand: [246, 96] };
const LEAN: Pose = {
  ...WATCH, sway: 5, lean: 20, drop: 4, head: 3, nearElbow: [40, 138], nearHand: [62, 168], farElbow: [134, 146], farHand: [157, 126],
  sitLean: 21, sitDrop: 6, sitElbow: [284, 152], sitHand: [268, 168],
};
const DIP: Pose = {
  ...LEAN, sway: -4, lean: 6, drop: 11, head: 4, nearElbow: [36, 142], nearHand: [46, 176], farElbow: [126, 150], farHand: [149, 138],
  sitLean: 10, sitDrop: 11, sitElbow: [276, 164], sitHand: [276, 186],
};
const CHEER: Pose = {
  sway: 2, lean: -3, drop: -5, head: -3, nearElbow: [28, 66], nearHand: [40, 21], farElbow: [142, 64], farHand: [135, 18],
  sitLean: -7, sitDrop: -5, sitElbow: [266, 92], sitHand: [258, 44], bowl: [264, 171], tilt: -9, joy: 1,
};

/** Part way from one pose to another. `swing` sends the arms outward in an arc instead of through the body. */
function mix(a: Pose, b: Pose, t: number, swing = false): Pose {
  const out = {} as Record<keyof Pose, number | Pt>;
  for (const k of Object.keys(a) as (keyof Pose)[]) {
    const [from, to] = [a[k], b[k]];
    out[k] = typeof from === "number" ? num(from, to as number, t) : between(from, to as Pt, t);
  }
  const q = out as Pose;
  q.joy = q.joy > 0.5 ? 1 : 0;
  if (!swing) return q;
  const arc = sin(PI * min(max(t, 0), 1));
  const push = (p: Pt, x: number, y = 0): Pt => [p[0] + x * arc, p[1] + y * arc];
  return {
    ...q, nearElbow: push(q.nearElbow, -6, 4), nearHand: push(q.nearHand, -50, 2),
    farHand: push(q.farHand, 20), sitHand: push(q.sitHand, 30),
  };
}

export function poseAt(t: number): Pose {
  if (t < 6) return WATCH;
  if (t < 10) return mix(WATCH, MUNCH, ease((t - 5) / 4));
  if (t < 14) return MUNCH;
  if (t < 18) return mix(MUNCH, WATCH, ease((t - 13) / 4));
  if (t < 26) return WATCH;
  if (t < 31) return mix(WATCH, LEAN, ease((t - 25) / 5));
  if (t < 45) return LEAN;
  if (t < 48) return mix(LEAN, DIP, (t - 44) / 3);
  if (t < 53) return mix(DIP, CHEER, [0.45, 0.95, 1.12, 1.05, 1][t - 48]!, true);
  if (t < 73) {
    const s = sin(((t - 53) * PI) / 3);
    const bounce = (p: Pt, way: number): Pt => [p[0] + 4 * s * way, p[1] + 2 * Math.abs(s)];
    return {
      ...CHEER, nearHand: bounce(CHEER.nearHand, 1), farHand: bounce(CHEER.farHand, -1), sitHand: bounce(CHEER.sitHand, 1),
      sway: 9 * sin(((t - 54) * PI) / 3) * max(0, 1 - (t - 53) / 26) + 3,
      drop: CHEER.drop + 2 * Math.abs(s), sitDrop: CHEER.sitDrop + 1.5 * Math.abs(s),
    };
  }
  if (t < 80) return mix(CHEER, WATCH, ease((t - 72) / 7), true);
  return WATCH;
}

/* ---------- The drawing ---------- */

type Place = (p: readonly Pt[]) => Pt[];
const offset = (x: number, y: number): Place => (p) => p.map(([a, b]) => [x + a, y + b]);
const turned = (x: number, y: number, deg: number): Place => {
  const [c, s] = [cos(rad(deg)), sin(rad(deg))];
  return (p) => p.map(([u, v]) => [x + u * c - v * s, y + u * s + v * c]);
};
/** Moves body points by the lean and drop. Each point's third number is how much it follows. */
const leaning = (x: number, y: number) => (p: readonly (readonly [number, number, number])[]): Pt[] =>
  p.map(([a, b, k]) => [a + x * k, b + y * k]);

const HEAD: Pt[] = [[-9, 6], [-4, 14], [4, 15], [11, 8], [12, -3], [8, -11], [-3, -12], [-10, -4]];

function face(p: Pen, head: Place, r: number, joy: boolean, eyeX = 2.5) {
  for (const x of [eyeX, eyeX + 6.8]) p.steady(head(dot(x, -0.4, r, 6, r * 1.25)));
  if (joy) p.blob(head([[1.5, 5.6], [5, 6.4], [8.6, 5.4], [7, 10], [4, 10.4]]));
  else p.brush(head([[3.5, 8], [6, 8.8], [8.5, 7.8]]), 1.3, { ends: 0.4 });
}

function mug(p: Pen, [x, y]: Pt, deg: number) {
  const at = turned(x, y, deg);
  p.brush(at([[12, -9], [19, -8], [19, 1], [12, 2]]), 2.2, { ends: 0.4 });
  p.flat(at([[-4, -14], [-3, 6], [12, 6], [13, -14]]), INK, false);
  p.brush(at([[-4, -14], [4, -12.6], [13, -14]]), 1.6);
}

function popcorn(p: Pen, [x, y]: Pt, r: number) {
  const ring: Pt[] = Array.from({ length: 9 }, (_, i) => {
    const a = (i * PI) / 4.5;
    const k = r * (1 + 0.13 * cos(3 * a));
    return [x + k * cos(a + x * 0.05), y + k * sin(a + x * 0.05)];
  });
  p.steady(ring, PAPER);
  p.trace(curve([...ring, ring[0]!], false, 4), 1.9, { ends: 0.5 });
}

/** The friend on the left: ponytail, white jumper, wide black trousers and a mug. */
function standing(p: Pen, q: Pose) {
  const body = leaning(q.lean, q.drop);
  const [farShoulder, nearShoulder] = body([[107, 98, 0.9], [63, 98, 0.9]]) as [Pt, Pt];
  const head = offset(88 + q.lean * 1.25, 52 + q.drop * 1.1 + q.head);
  const up = q.joy === 1;
  const farHand = () => { mug(p, q.farHand, q.tilt * -1.3); p.hand(q.farElbow, q.farHand, 5, up); };

  p.limb(farShoulder, q.farElbow, q.farHand, [20, 15.5, 10]);
  if (up) farHand();
  const w = q.sway;
  p.blob(head([[-9, -13], [-18 - w * 0.3, -17], [-29 - w * 0.8, -8 - w * 0.3], [-33 - w, 9 - w * 0.7], [-27 - w * 1.2, 29 - w * 1.1],
    [-25 - w * 0.8, 14 - w * 0.6], [-20 - w * 0.4, 0], [-12, -5]]));

  const hip = q.lean * 0.1;
  p.blob([[57 + hip, 170], [83, 166], [112 + hip, 170], [117, 205], [120, 250], [123.5, 292], [125, 300], [109, 301], [93, 300], [92.3, 292],
    [89, 250], [85, 214], [82, 214], [75, 250], [68, 292], [67, 300], [51, 301], [36, 300], [37.4, 292], [47, 240], [54, 200]]);
  for (const x of [39, 97]) {
    p.flat([[x + 6, 299], [x + 3, 311], [x + 31, 311], [x + 30, 306], [x + 20, 299]], PAPER);
    p.brush([[x + 6, 300], [x + 2.5, 306], [x + 2, 311]], 2.6, { ends: 0.4 });
    p.brush([[x + 18, 300], [x + 29, 304], [x + 32, 311]], 2.8, { peak: 0.6, ends: 0.35 });
  }

  const top = body([[76, 82, 1], [58, 90, 0.95], [51, 112, 0.8], [48, 145, 0.4], [47, 181, 0.05], [82, 187, 0.05], [120, 180, 0.05],
    [118, 145, 0.4], [116, 112, 0.8], [110, 90, 0.95], [97, 82, 1]]);
  p.blob(top, PAPER);
  p.brush(top.slice(0, 5), 4.2, { peak: 0.6 });
  p.brush(top.slice(4, 7), 2.6);
  p.brush(top.slice(6), 3, { peak: 0.3 });
  p.brush(body([[57, 170, 0.05], [84, 175, 0.05], [109, 170, 0.05]]), 1.4);

  const neck = body([[77, 84, 1], [79, 68, 1.05], [96, 69, 1.05], [98, 84, 1]]) as [Pt, Pt, Pt, Pt];
  p.flat(neck, PAPER);
  p.brush(neck.slice(0, 2), 2.2);
  p.brush(neck.slice(2), 2.4);
  p.brush([neck[0], [(neck[0][0] + neck[3][0]) / 2, neck[0][1] + 4], neck[3]], 2.4);

  p.blob(head(HEAD), PAPER);
  p.brush(head(HEAD.slice(0, 6)), 2.4);
  p.blob(head([[13, -3], [12, -12], [4, -18], [-6, -17], [-13, -10], [-13, 0], [-9, 6], [-7, 0], [-3, -3], [0, -8], [5, -7], [9, -8]]));
  p.brush(head([[-6, 1], [-9.5, 2], [-8.5, 6], [-6, 6]]), 1.5, { ends: 0.4 });
  face(p, head, 1.5, up);

  p.limb(nearShoulder, q.nearElbow, q.nearHand, [23, 19, 10], false, [3.6, 2.6]);
  p.hand(q.nearElbow, q.nearHand, 5, up);
  if (!up) farHand();
}

function shoe(p: Pen, x: number, y: number) {
  p.blob([[x - 7, y - 3], [x + 7, y - 4], [x + 15, y + 4], [x + 29, y + 9], [x + 31, y + 13], [x + 10, y + 14], [x - 8, y + 13]]);
}

/** The friend on the stool: curly hair, glasses, big black jumper and a bowl of popcorn. */
function seated(p: Pen, q: Pose) {
  const body = leaning(q.sitLean, q.sitDrop);
  const up = q.joy === 1;
  const [farShoulder, nearShoulder] = body([[230, 126, 0.85], [200, 126, 0.85]]) as [Pt, Pt];
  const farArm = () => p.limb(farShoulder, q.sitElbow, q.sitHand, [22, 19, 12], true);

  p.limb([212, 204], [276, 214], [240, 291], [34, 25, 13], false, [2.2, 3]);
  shoe(p, 240, 297);
  if (!up) farArm();
  p.limb([210, 198], [292, 200], [282, 291], [36, 28, 13], false, [2.4, 3.8]);
  shoe(p, 282, 297);

  const bowl = turned(q.bowl[0], q.bowl[1], q.tilt);
  for (const at of bowl([[-13, -5], [-5, -9], [4, -10], [12, -5], [-1, -4]])) popcorn(p, at, 5);
  if (up) { farArm(); p.hand(q.sitElbow, q.sitHand, 5.2, true); }
  const rim = bowl([[-22, -3], [-17, 11], [-8, 17], [8, 17], [17, 11], [22, -3]]);
  p.blob(rim, PAPER);
  p.brush(rim, 3.2, { peak: 0.45 });
  p.brush(bowl([[-24, -3], [0, -1], [24, -3]]), 2.6);
  p.brush(bowl([[-18, 6], [0, 8.5], [18, 6]]), 1.4);
  if (!up) p.hand(q.sitElbow, q.sitHand, 5.2);

  p.blob(body([[211, 97, 1], [190, 105, 0.95], [171, 132, 0.7], [164, 168, 0.3], [169, 201, 0], [182, 209, 0], [215, 211, 0], [236, 205, 0],
    [243, 176, 0.25], [241, 138, 0.65], [234, 107, 0.95], [224, 97, 1]]));
  const elbow: Pt = [208 + q.sitLean * 0.6, 172 + q.sitDrop * 0.5];
  const hold: Pt = [q.bowl[0] - 20, q.bowl[1] + 7];
  const [a, b] = p.limb(nearShoulder, elbow, hold, [25, 21, 12], true);
  p.trace(a.slice(2), 1.5, { color: PAPER });
  p.trace(b.slice(4), 1.5, { color: PAPER });
  p.hand(elbow, hold, 5);

  const head = offset(224 + q.sitLean * 1.3, 76 + q.sitDrop * 1.1 + q.head);
  const neck = head([[-9, 24], [-6, 8], [5, 10], [5, 24]]);
  p.flat(neck, PAPER);
  p.brush(neck.slice(2), 2);
  p.blob(body([[208, 100, 1], [222, 96, 1], [234, 100, 1], [222, 107, 1]]));
  p.blob(head(HEAD), PAPER);
  p.brush(head(HEAD.slice(0, 6)), 2.4);
  p.blob(head([[12, -8], [15, -15], [9, -20], [3, -25], [-5, -22], [-13, -24], [-16, -16], [-22, -11], [-18, -4], [-21, 4], [-14, 8],
    [-9, 5], [-7, -2], [-1, -4], [4, -9]]));
  for (const x of [2.4, 10.4]) {
    p.brush(head(Array.from({ length: 9 }, (_, i): Pt => [x + 3.6 * cos((i * PI) / 4 - 0.4), 3.6 * sin((i * PI) / 4 - 0.4) - 0.5])), 1.3, { ends: 0.6 });
  }
  p.brush(head([[-8, -2], [-1.2, -1]]), 1.2, { ends: 0.5 });
  face(p, head, 1.1, up, 2.6);
}

/** Flying popcorn, and dashes of excitement above the television, while they cheer. */
function burst(t: number): Shape[] {
  if (t < 49 || t >= 72) return [];
  const p = new Pen(t);
  const k = (t - 49) / 22;
  const u = k * 1.25;
  for (const [vx, vy, r] of [[-26, 150, 5], [6, 178, 5.4], [34, 140, 4.6], [52, 112, 4.4], [-4, 118, 4.2]] as const) {
    const y = 162 - vy * u + 150 * u * u;
    if (y < 162 && k < 0.97) popcorn(p, [264 + vx * u * 1.1, y], r);
  }
  if (k < 0.8) {
    const grow = min(1, k * 6);
    for (const deg of [-131, -89, -49]) {
      const at = (r: number): Pt => [398 + cos(rad(deg)) * r * 1.02, 214 + sin(rad(deg)) * r];
      const r = 84 + 10 * grow;
      p.brush([at(r), at(r + 7.5 * grow), at(r + 15 * grow)], 3.4, { peak: 0.4 });
    }
  }
  return p.shapes;
}

/** A rectangle with round corners, as points for a smooth curve. */
function rounded(x0: number, y0: number, x1: number, y1: number, r: number): Pt[] {
  return ([[x1 - r, y0 + r, -90], [x1 - r, y1 - r, 0], [x0 + r, y1 - r, 90], [x0 + r, y0 + r, 180]] as const).flatMap(([cx, cy, from]) => {
    const on = (deg: number): Pt => [cx + r * cos(rad(from + deg)), cy + r * sin(rad(from + deg))];
    const [first, last, e] = [on(0), on(90), r * 0.4];
    // One extra point on each straight side keeps the curve flat there.
    return [[first[0] + sin(rad(from)) * e, first[1] - cos(rad(from)) * e], first, on(22.5), on(45), on(67.5), last,
      [last[0] - sin(rad(from + 90)) * e, last[1] + cos(rad(from + 90)) * e]] as Pt[];
  });
}

/** The ground lines, the stool and the television. */
function scenery(seed: number): Shape[] {
  const p = new Pen(seed, 0.3);
  p.brush([[14, 312], [80, 312.6], [146, 312]], 4, { peak: 0.4 });
  p.brush([[158, 312.5], [240, 312], [320, 312.6]], 4.2, { peak: 0.55 });
  p.brush([[330, 312], [400, 312.6], [474, 312]], 4, { peak: 0.6 });

  p.brush([[200, 214], [201, 262], [201, 311]], 2);
  p.brush([[178, 214], [172, 262], [165, 312]], 3.6, { peak: 0.35 });
  p.brush([[224, 214], [230, 262], [236, 312]], 3, { peak: 0.4 });
  p.brush([[171, 272], [200, 275], [231, 272]], 2);
  p.blob([[163, 210], [166, 205], [200, 203], [236, 205], [239, 210], [236, 217], [200, 220], [166, 217]]);

  p.brush([[396, 172], [386, 148], [370, 126]], 2.4, { peak: 0.3 });
  p.brush([[402, 172], [414, 146], [432, 120]], 2.4, { peak: 0.3 });
  p.blob(dot(369, 124, 3.6, 6));
  p.blob(dot(433, 118, 3.6, 6));
  p.blob([[382, 175], [387, 168], [399, 165], [411, 168], [416, 175]]);
  p.brush([[356, 270], [350, 292], [344, 312]], 3.8, { peak: 0.3 });
  p.brush([[442, 270], [448, 292], [455, 312]], 3.8, { peak: 0.3 });
  p.wobble = 0.12;
  p.blob(rounded(336, 173, 462, 272, 15));
  p.blob(rounded(347, 184, 431, 261, 16), PAPER);
  p.wobble = 0.3;
  for (const y of [232, 239, 246]) p.brush([[439, y], [447, y + 0.4], [455, y]], 2, { color: PAPER });
  p.steady(dot(447, 197, 6.5, 8), PAPER);
  p.brush([[447, 198], [449.5, 192.5]], 2, { ends: 0.5 });
  p.blob(dot(447, 215, 4, 8), PAPER);
  return p.shapes;
}

const RANKS: Pt[] = [[357, 247], [372, 234], [386, 240], [402, 213], [418, 199]];

/** How much of the rank line is drawn at tick t: a first climb, a pause, then the rest. */
function progress(t: number): number {
  if (t < 3) return 0;
  if (t < 26) return (0.55 * (t - 3)) / 22;
  if (t < 32) return 0.55;
  return 0.55 + 0.45 * ease(min(1, (t - 32) / 15));
}

/** The rank line on the television. A star lands at the top as they start to cheer. */
export function chartShapes(t: number): Shape[] {
  if (t >= 80) return [];
  const p = new Pen(t, 0.25);
  const line = RANKS.slice(1).flatMap((to, i) => Array.from({ length: 10 }, (_, j) => between(RANKS[i]!, to, j / 10)));
  line.push(RANKS.at(-1)!);
  const n = Math.floor(progress(t) * 40);
  if (n > 1) p.trace(line.slice(0, n + 1), 3.6, { peak: 0.7, ends: 0.45 });
  if (t >= 48) {
    const r = 7.5 * ([0.5, 1.5, 1.25][t - 48] ?? 1);
    for (let i = 0; i < 4; i++) {
      const a = (i * PI) / 4 + Math.floor(t / 4) * 0.2;
      p.brush([[418 - r * cos(a), 198 - r * sin(a)], [418, 198], [418 + r * cos(a), 198 + r * sin(a)]], 2.4, { ends: 0.35 });
    }
  }
  return p.shapes;
}

/** Ticks where someone moves fast get a new drawing each. The rest share one between two, as animators do. */
const FAST: Pt[] = [[6, 10], [14, 18], [26, 31], [45, 53], [73, 80]];

/** Which drawing tick t shows. The canvas only needs repainting when this changes. */
export function drawingKey(t: number): number {
  if (FAST.some(([from, to]) => t >= from && t < to)) return t;
  return t >= 53 && t < 73 ? t - ((t - 53) % 2) : t - (t % 2);
}

/** Everything in the picture at tick t, back to front. */
export function frame(t: number): Shape[] {
  const k = drawingKey(t);
  const p = new Pen(100 + k);
  const q = poseAt(k);
  standing(p, q);
  seated(p, q);
  return [...scenery(1 + (Math.floor(k / 4) % 3)), ...chartShapes(k), ...p.shapes, ...burst(k)];
}
