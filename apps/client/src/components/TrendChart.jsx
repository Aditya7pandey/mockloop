import { useEffect, useMemo, useRef, useState } from 'react';

// Overall vs communication score across interviews, on one shared 0–10 axis.
// Palette for the graphite surface: overall #c6f432 (solid), communication #38bdf8 (dashed), told apart by lightness and dash
// (dashed - their tritan separation is in the 6–8 band, so the dash is the secondary cue).
const SERIES = [
  { key: 'overall', label: 'Overall', color: '#c6f432', dash: null },
  { key: 'communication', label: 'Communication', color: '#38bdf8', dash: '5 4' },
];

const H = 240;
const PAD = { top: 16, right: 132, bottom: 30, left: 34 };

export default function TrendChart({ data, onOpen }) {
  const wrap = useRef(null);
  const [hover, setHover] = useState(null);
  const [W, setW] = useState(720); // drawn at the container's real pixel width so text stays 11px
  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setW(Math.max(320, Math.round(e.contentRect.width))));
    ro.observe(wrap.current);
    return () => ro.disconnect();
  }, []);

  const pts = useMemo(() => {
    const n = data.length;
    const iw = W - PAD.left - PAD.right;
    const ih = H - PAD.top - PAD.bottom;
    const x = (i) => PAD.left + (n === 1 ? iw / 2 : (i / (n - 1)) * iw);
    const y = (v) => PAD.top + ih - (v / 10) * ih;
    return { x, y, n, iw, ih };
  }, [data, W]);

  if (!data.length) return null;
  const { x, y } = pts;

  const path = (key) => {
    let d = '';
    let pen = false;
    data.forEach((p, i) => {
      if (p[key] == null) { pen = false; return; }
      d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)},${y(p[key]).toFixed(1)}`;
      pen = true;
    });
    return d;
  };

  function onMove(e) {
    const rect = wrap.current.getBoundingClientRect();
    const px = e.clientX - rect.left;
    let best = 0;
    data.forEach((_, i) => { if (Math.abs(x(i) - px) < Math.abs(x(best) - px)) best = i; });
    setHover(best);
  }

  // Direct end labels, nudged apart when the two series end close together.
  const last = data.length - 1;
  const ends = SERIES.map((s) => {
    let i = last;
    while (i >= 0 && data[i][s.key] == null) i--;
    return i < 0 ? null : { ...s, i, v: data[i][s.key], ly: y(data[i][s.key]) };
  }).filter(Boolean);
  if (ends.length === 2 && Math.abs(ends[0].ly - ends[1].ly) < 16) {
    const mid = (ends[0].ly + ends[1].ly) / 2;
    const up = ends[0].ly <= ends[1].ly ? 0 : 1;
    ends[up].ly = mid - 8;
    ends[1 - up].ly = mid + 8;
  }

  const h = hover != null ? data[hover] : null;
  const fmtDate = (d) => new Date(d).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  // One date label per calendar day, thinned so labels never crowd.
  const minGap = 64;
  const ticks = [];
  data.forEach((p, i) => {
    const label = fmtDate(p.date);
    const prev = ticks.at(-1);
    if (prev && (prev.label === label || x(i) - x(prev.i) < minGap)) return;
    ticks.push({ i, label, id: p.id });
  });

  return (
    <div className="trend">
      <div className="legend">
        {SERIES.map((s) => (
          <span key={s.key} className="legend-item">
            <svg width="22" height="8" aria-hidden><line x1="1" y1="4" x2="21" y2="4" stroke={s.color} strokeWidth="2" strokeDasharray={s.dash || undefined} strokeLinecap="round" /></svg>
            {s.label}
          </span>
        ))}
      </div>
      <div className="trend-plot" ref={wrap} onMouseMove={onMove} onMouseLeave={() => setHover(null)}>
        <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Score trend: overall and communication scores per interview, out of 10">
          {[0, 2.5, 5, 7.5, 10].map((v) => (
            <g key={v}>
              <line x1={PAD.left} x2={W - PAD.right} y1={y(v)} y2={y(v)} className="grid-line" />
              <text x={PAD.left - 10} y={y(v)} dy="0.32em" textAnchor="end" className="axis-text">{v}</text>
            </g>
          ))}
          {ticks.map((t) => (
            <text key={t.id} x={x(t.i)} y={H - 8} textAnchor="middle" className="axis-text">{t.label}</text>
          ))}

          {h && <line x1={x(hover)} x2={x(hover)} y1={PAD.top} y2={H - PAD.bottom} className="crosshair" />}

          {SERIES.map((s) => (
            <path key={s.key} d={path(s.key)} fill="none" stroke={s.color} strokeWidth="2" strokeDasharray={s.dash || undefined} strokeLinecap="round" strokeLinejoin="round" />
          ))}
          {SERIES.map((s) => data.map((p, i) => p[s.key] != null && (
            <circle key={`${s.key}${i}`} cx={x(i)} cy={y(p[s.key])} r={hover === i ? 5 : data.length > 20 ? 0 : 3.5}
              fill={s.color} stroke="#0f1113" strokeWidth="2" />
          )))}
          {ends.map((e) => (
            <text key={e.key} x={x(e.i) + 10} y={e.ly} dy="0.32em" className="end-label">
              {e.label} <tspan className="end-val">{e.v.toFixed(1)}</tspan>
            </text>
          ))}
          {/* Hit area: whole plot, so a click opens the hovered interview's report. */}
          <rect x={0} y={0} width={W} height={H} fill="transparent" style={{ cursor: h ? 'pointer' : 'default' }} onClick={() => h && onOpen?.(h.id)} />
        </svg>
        {h && (
          <div className="chart-tip glass" style={{ left: `${(x(hover) / W) * 100}%`, transform: `translateX(${x(hover) > W * 0.6 ? 'calc(-100% - 12px)' : '12px'})` }}>
            <div className="tip-title">{h.roleTitle}</div>
            <div className="faint xs">{h.level} · {new Date(h.date).toLocaleDateString(undefined, { dateStyle: 'medium' })}</div>
            {SERIES.map((s) => (
              <div className="tip-row" key={s.key}>
                <svg width="14" height="8" aria-hidden><line x1="1" y1="4" x2="13" y2="4" stroke={s.color} strokeWidth="2" strokeDasharray={s.dash ? '3 2' : undefined} /></svg>
                <span>{s.label}</span>
                <b>{h[s.key] != null ? h[s.key].toFixed(1) : '-'}</b>
              </div>
            ))}
            <div className="faint xs" style={{ marginTop: 4 }}>Click to open report</div>
          </div>
        )}
      </div>
    </div>
  );
}
