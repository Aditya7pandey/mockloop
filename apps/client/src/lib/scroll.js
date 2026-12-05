// A single requestAnimationFrame loop for the whole page. Each subscriber gets the eased scroll
// progress (0..1) of its element through the viewport and updates the DOM directly, so
// scroll-driven animation never re-renders React.
import { useEffect } from 'react';

export const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
/** The part of p between a and b, remapped to 0..1. */
export const span = (p, a, b) => clamp((p - a) / (b - a));
export const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
export const easeOut = (t) => 1 - (1 - t) ** 3;
export const lerp = (a, b, t) => a + (b - a) * t;

/** Progress of a tall section through a pinned viewport: 0 when its top hits the top, 1 at the end. */
export function pinnedProgress(el) {
  const r = el.getBoundingClientRect();
  const travel = r.height - window.innerHeight;
  return travel > 0 ? clamp(-r.top / travel) : 0;
}

export const prefersReducedMotion = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

const subs = new Set();
let frame = 0;
let lastTime = 0;

function tick(now) {
  frame = 0;
  // Frame-rate independent easing: `smooth` is the fraction covered per 60 Hz frame.
  const dt = lastTime ? Math.min(now - lastTime, 100) : 16.7;
  lastTime = now;
  for (const s of subs) {
    const target = s.measure(s.el);
    const k = 1 - (1 - s.smooth) ** (dt / 16.7);
    s.cur = s.cur < 0 ? target : s.cur + (target - s.cur) * k;
    if (Math.abs(target - s.cur) < 1e-4) s.cur = target;
    if (s.cur !== s.last) {
      s.last = s.cur;
      s.fn(s.cur);
    }
  }
  if (subs.size) frame = requestAnimationFrame(tick);
}

export function subscribe(el, fn, { smooth = 0.1, measure = pinnedProgress } = {}) {
  const s = { el, fn, smooth, measure, cur: -1, last: -1 };
  subs.add(s);
  if (!frame) frame = requestAnimationFrame(tick);
  return () => subs.delete(s);
}

/** Calls fn(progress) whenever the pinned section in ref scrolls. */
export function useScrollProgress(ref, fn, { enabled = true, smooth } = {}) {
  useEffect(() => {
    if (!enabled || !ref.current) return undefined;
    return subscribe(ref.current, fn, { smooth });
  }, [enabled]); // eslint-disable-line react-hooks/exhaustive-deps
}
