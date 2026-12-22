// Paints the header drawing (hero-rig.ts) on its canvas and runs the loop. It pauses while the drawing is
// off screen or the tab is hidden, and shows a still picture when the visitor has asked for less motion.
import { drawingKey, frame, STILL, tickAt, VIEW } from "./hero-rig";

export function startHeroArt(canvas: HTMLCanvasElement): void {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");
  let shown = -1;
  let raf = 0;
  let clock = 0; // how far into the loop we are, in ms
  let last = 0;
  let visible = false;

  const paint = (tick: number) => {
    const key = drawingKey(tick);
    if (key === shown || !canvas.width) return;
    shown = key;
    const scale = canvas.width / VIEW.w;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(scale, 0, 0, scale, -VIEW.x * scale, -VIEW.y * scale);
    for (const { color, points } of frame(key)) {
      ctx.beginPath();
      for (const [x, y] of points) ctx.lineTo(x, y);
      ctx.closePath();
      ctx.fillStyle = color;
      ctx.fill();
    }
  };
  const now = () => (reduce.matches ? STILL : tickAt(clock));
  const step = (t: number) => {
    clock += Math.min(t - last, 100); // after a pause, carry on from the same pose
    last = t;
    paint(now());
    raf = requestAnimationFrame(step);
  };
  const update = () => {
    cancelAnimationFrame(raf);
    raf = 0;
    paint(now());
    if (visible && !reduce.matches) {
      last = performance.now();
      raf = requestAnimationFrame(step);
    }
  };

  new ResizeObserver(() => {
    const width = Math.round(canvas.clientWidth * Math.min(devicePixelRatio || 1, 3));
    if (width === canvas.width) return;
    canvas.width = width;
    canvas.height = Math.round((width * VIEW.h) / VIEW.w);
    shown = -1;
    paint(now());
  }).observe(canvas);
  new IntersectionObserver(([entry]) => {
    visible = !!entry?.isIntersecting;
    update();
  }).observe(canvas);
  reduce.addEventListener("change", update);
}
