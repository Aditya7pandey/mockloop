// App-wide motion ("cinematic calm"), installed once from main.jsx:
//  - reveal: cards and list rows fade up with a short stagger as they enter the viewport
//  - spotlight: cards light up under the cursor (CSS reads --mx/--my)
//  - magnetic: large buttons lean slightly toward the cursor
// Everything is off when the user prefers reduced motion; content is never left hidden.
import { prefersReducedMotion } from './scroll.js';

const REVEAL = '.card, .stat, .role-card, .role-stat, .fact, .tl-item, .history li, .metric, .study li, .focus-list li';
const SKIP = '.story, .interview, .menu, .provider-pop';
const SPOT = '.card, .stat, .role-card, .role-stat';

export function installMotion() {
  if (typeof window === 'undefined' || prefersReducedMotion() || !('IntersectionObserver' in window)) return;
  document.documentElement.classList.add('motion');

  // Reveal ----------------------------------------------------------------------------------
  const seen = new WeakSet();
  const io = new IntersectionObserver((entries) => {
    let i = 0;
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      const el = e.target;
      io.unobserve(el);
      el.style.setProperty('--d', `${Math.min(i++, 7) * 55}ms`);
      el.classList.add('in');
      // Hand the element back to its normal styles (hover transforms etc.) once revealed.
      setTimeout(() => {
        el.classList.remove('rv', 'in');
        el.style.removeProperty('--d');
      }, 1100 + i * 55);
    }
  }, { rootMargin: '0px 0px -6% 0px', threshold: 0.01 });

  const scan = (root) => {
    const list = root.matches?.(REVEAL) ? [root] : [];
    root.querySelectorAll?.(REVEAL).forEach((el) => list.push(el));
    for (const el of list) {
      if (seen.has(el) || el.closest(SKIP)) continue;
      seen.add(el);
      if (el.classList.contains('skeleton')) continue; // placeholders show at once (after their own delay)
      const r = el.getBoundingClientRect();
      if (!r.width && !r.height) continue; // hidden (closed <details>, display:none): leave alone
      el.dataset.revealed = ''; // see .fade-in[data-revealed] in styles.css
      el.classList.add('rv');
      io.observe(el);
    }
  };
  new MutationObserver((muts) => {
    for (const m of muts) m.addedNodes.forEach((n) => n.nodeType === 1 && scan(n));
  }).observe(document.body, { childList: true, subtree: true });
  scan(document.body);

  // Spotlight + magnetic buttons -----------------------------------------------------------
  if (!window.matchMedia('(hover: hover)').matches) return;
  let magnet = null;
  document.addEventListener('pointermove', (e) => {
    const card = e.target.closest?.(SPOT);
    if (card) {
      const r = card.getBoundingClientRect();
      card.style.setProperty('--mx', `${e.clientX - r.left}px`);
      card.style.setProperty('--my', `${e.clientY - r.top}px`);
    }
    const btn = e.target.closest?.('.btn.big:not(:disabled)');
    if (magnet && magnet !== btn) {
      magnet.style.removeProperty('--tx');
      magnet.style.removeProperty('--ty');
    }
    magnet = btn;
    if (btn) {
      const r = btn.getBoundingClientRect();
      btn.style.setProperty('--tx', `${((e.clientX - r.left) / r.width - 0.5) * 8}px`);
      btn.style.setProperty('--ty', `${((e.clientY - r.top) / r.height - 0.5) * 6}px`);
    }
  }, { passive: true });
}
