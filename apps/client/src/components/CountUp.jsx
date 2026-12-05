import { useEffect, useRef, useState } from 'react';
import { easeOut, prefersReducedMotion } from '../lib/scroll.js';

/** Counts a number up from 0 when it scrolls into view. Non-numbers render as-is. */
export default function CountUp({ value, duration = 1100, suffix = '' }) {
  const num = typeof value === 'number' && Number.isFinite(value) ? value : null;
  const decimals = num == null ? 0 : (String(value).split('.')[1] || '').length;
  const [shown, setShown] = useState(() => (num == null || prefersReducedMotion() ? num : 0));
  const ref = useRef(null);

  useEffect(() => {
    if (num == null || prefersReducedMotion()) {
      setShown(num);
      return undefined;
    }
    let raf = 0;
    const io = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return;
      io.disconnect();
      const start = performance.now();
      const step = (now) => {
        const t = Math.min(1, (now - start) / duration);
        setShown(num * easeOut(t));
        if (t < 1) raf = requestAnimationFrame(step);
      };
      raf = requestAnimationFrame(step);
    });
    io.observe(ref.current);
    return () => {
      io.disconnect();
      cancelAnimationFrame(raf);
    };
  }, [num, duration]);

  if (num == null) return <>{value}</>;
  return <span ref={ref} className="tabular">{shown.toFixed(decimals)}{suffix}</span>;
}
