// Smoothed wheel scrolling in the manner of Lenis, written in-house: the wheel sets a target and each
// frame the page covers a fixed share of the remaining distance (glideStep). Keyboard, scrollbar and touch
// scroll natively, and the glide picks up from wherever they leave the page.
import { glideStep, GLIDE } from "./lib";

export function startSmoothScroll(isPaused: () => boolean): { glideTo(y: number): void; stop(): void } {
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");
  let cur = scrollY;
  let target = scrollY;
  let raf = 0;
  const max = () => Math.max(0, document.documentElement.scrollHeight - innerHeight);
  const clamp = (y: number) => Math.min(max(), Math.max(0, y));

  const halt = () => { if (raf) cancelAnimationFrame(raf); raf = 0; };
  const tick = () => {
    cur = glideStep(cur, target, GLIDE);
    window.scrollTo(0, cur);
    raf = cur === target ? 0 : requestAnimationFrame(tick);
  };
  const run = () => { if (!raf) raf = requestAnimationFrame(tick); };

  const onWheel = (e: WheelEvent) => {
    if (reduce.matches || isPaused() || e.ctrlKey || Math.abs(e.deltaX) > Math.abs(e.deltaY) || max() <= 0) return;
    e.preventDefault();
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? innerHeight : 1;
    if (!raf) cur = target = scrollY;
    target = clamp(target + e.deltaY * unit);
    run();
  };
  // A scroll we didn't cause (keyboard, scrollbar, touch, find-in-page): stop gliding and follow it.
  const onScroll = () => {
    if (raf && Math.abs(scrollY - cur) <= 2) return;
    if (Math.abs(scrollY - cur) > 2) { halt(); cur = target = scrollY; }
  };
  const onMotion = () => { if (reduce.matches) halt(); };

  window.addEventListener("wheel", onWheel, { passive: false });
  window.addEventListener("scroll", onScroll, { passive: true });
  reduce.addEventListener("change", onMotion);

  return {
    glideTo(y: number) {
      if (reduce.matches) { halt(); window.scrollTo(0, clamp(y)); cur = target = scrollY; return; }
      if (!raf) cur = scrollY;
      target = clamp(y);
      run();
    },
    stop() {
      halt();
      window.removeEventListener("wheel", onWheel);
      window.removeEventListener("scroll", onScroll);
      reduce.removeEventListener("change", onMotion);
    },
  };
}
