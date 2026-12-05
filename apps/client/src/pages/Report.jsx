import { useEffect, useState } from 'react';
import { RefreshCw, Printer, Plus, Check, TriangleAlert, ChevronRight, AudioLines, Target, Lightbulb, MessageCircle, Layers } from 'lucide-react';
import { api } from '../lib/api.js';
import RichText from '../components/RichText.jsx';
import { Orb, ROUND_ICONS, scoreTone } from '../components/ui.jsx';
import Nav from '../components/Nav.jsx';
import SaveToWorkbook from '../components/SaveToWorkbook.jsx';
import { useSessionSaved } from '../lib/saved.js';

const REC_TONE = { 'Strong Hire': 'good', Hire: 'good', 'Lean Hire': 'warn', 'Lean No Hire': 'warn', 'No Hire': 'bad' };
const TONE_COLOR = { good: '#4ade80', warn: '#fbbf24', bad: '#f87171', '': '#5f666d' };
const pretty = (k) => k.replace(/_/g, ' ');

function ScoreRing({ value, label, size = 148, stroke = 9, id }) {
  const [shown, setShown] = useState(0);
  useEffect(() => {
    const t = setTimeout(() => setShown(value || 0), 120);
    return () => clearTimeout(t);
  }, [value]);
  const r = size / 2 - stroke;
  const c = 2 * Math.PI * r;
  const tone = scoreTone(value);
  return (
    <div className="ring">
      <svg width={size} height={size}>
        <defs>
          <linearGradient id={`g-${id}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#ffffff" stopOpacity="0.9" />
            <stop offset="100%" stopColor={TONE_COLOR[tone]} />
          </linearGradient>
        </defs>
        <circle cx={size / 2} cy={size / 2} r={r} className="ring-bg" strokeWidth={stroke} />
        <circle
          cx={size / 2} cy={size / 2} r={r} className="ring-fg" strokeWidth={stroke}
          stroke={value == null ? 'transparent' : `url(#g-${id})`}
          strokeDasharray={c} strokeDashoffset={c * (1 - shown / 10)}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
          style={{ filter: `drop-shadow(0 0 10px ${TONE_COLOR[tone]}55)` }}
        />
        <text x="50%" y="50%" dy="0.06em" dominantBaseline="middle" textAnchor="middle" className="ring-num" fontSize={size * 0.3}>
          {value == null ? '-' : value.toFixed(1)}
        </text>
        <text x="50%" y="50%" dy={size * 0.21} dominantBaseline="middle" textAnchor="middle" className="ring-den" fontSize={11}>out of 10</text>
      </svg>
      <div className="ring-label">{label}</div>
    </div>
  );
}

function Bar({ label, value }) {
  return (
    <div className="bar-row">
      <span className="bar-label">{pretty(label)}</span>
      <div className="bar"><div className={`bar-fill ${scoreTone(value)}`} style={{ width: `${(value || 0) * 10}%` }} /></div>
      <span className="bar-val">{value?.toFixed?.(1) ?? '-'}</span>
    </div>
  );
}

export default function Report({ id, navigate, route }) {
  const [report, setReport] = useState(null);
  const [session, setSession] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);
  const [showTranscript, setShowTranscript] = useState(false);
  const [savedFor, setSavedFor] = useSessionSaved(id);

  async function load(refresh = false) {
    setLoading(true);
    setError(null);
    try {
      const [{ report: r }, { session: s }] = await Promise.all([api.report(id, refresh), api.session(id)]);
      setReport(r);
      setSession(s);
    } catch (e) {
      if (e.status === 409 && !refresh) {
        navigate(`/interview/${id}`);
        return;
      }
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    load();
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (loading && !report) {
    return (
      <div className="page loading-screen">
        <div style={{ display: 'grid', gap: 18, justifyItems: 'center' }}>
          <Orb state="thinking" />
          <div className="serif" style={{ fontSize: 26, color: 'var(--text)' }}>The hiring committee is deliberating…</div>
          <div className="small">Reviewing every answer against the round rubrics</div>
        </div>
      </div>
    );
  }
  if (error) return <div className="page loading-screen"><div className="banner error"><span style={{ flex: 1 }}>{error}</span><button className="btn small" onClick={() => load()}>Retry</button></div></div>;
  if (!report) return null;

  // Reports written before questions carried their index: find it in the transcript.
  const questionIndex = (roundId, q) => q.index ?? session?.transcript.find((t) => t.kind === 'question' && t.roundId === roundId && t.text === q.text)?.question?.index;

  const n = report.narrative || {};
  const comm = report.communication || {};
  const m = comm.metrics;
  const recTone = REC_TONE[report.recommendation.level.replace(/ \(.*\)$/, '')] || '';
  const firstName = report.candidateName && report.candidateName !== 'there' ? report.candidateName.split(' ')[0] : null;

  return (
    <div className="page report">
      <Nav navigate={navigate} route={route} className="no-print" actions={<>
        <button className="btn small ghost" onClick={() => load(true)} disabled={loading}><RefreshCw size={13} className={loading ? 'spin' : ''} /> {loading ? 'Rewriting…' : 'Regenerate'}</button>
        <button className="btn small ghost" onClick={() => window.print()}><Printer size={13} /> Export PDF</button>
      </>} />

      <section className="card report-hero fade-in" style={{ '--hero-glow': `${TONE_COLOR[recTone]}26`, marginTop: 24 }}>
        <div style={{ position: 'relative', zIndex: 1 }}>
          <span className="eyebrow">{report.roleTitle} · {report.level} · {new Date(report.generatedAt).toLocaleDateString(undefined, { dateStyle: 'long' })}</span>
          <h1>{firstName ? <>{firstName}, here's how <em>it went.</em></> : <>Here's how <em>it went.</em></>}</h1>
          <span className={`verdict ${recTone}`}><span className="dot" /> {report.recommendation.level}</span>
          {report.recommendation.note && <div className="muted small" style={{ marginTop: 10 }}>{report.recommendation.note}</div>}
          {n.summary && <p className="summary">{n.summary}</p>}
          {report.skippedRounds?.length > 0 && <p className="faint small" style={{ marginTop: 12 }}>Not completed: {report.skippedRounds.join(', ')}</p>}
        </div>
        <div className="rings">
          <ScoreRing id="overall" value={report.overall} label="Overall" />
          <ScoreRing id="comm" value={comm.score} label="Communication" size={116} stroke={7} />
        </div>
      </section>

      <div className="grid-2">
        <section className="card">
          <h3><Check size={15} /> What went well</h3>
          <ul className="list-clean good">{(n.strengths || []).map((s, i) => <li key={i}><Check size={14} strokeWidth={2.5} /><span>{s}</span></li>)}</ul>
        </section>
        <section className="card">
          <h3><Target size={15} /> Where to improve</h3>
          <ul className="list-clean warn">{(n.improvements || []).map((s, i) => <li key={i}><TriangleAlert size={14} /><span>{s}</span></li>)}</ul>
        </section>
      </div>

      <section className="card section">
        <h3><AudioLines size={15} /> Communication & delivery</h3>
        {n.communicationFeedback && <p className="comm-feedback">{n.communicationFeedback}</p>}
        {m ? (
          <div className="metrics">
            <div className="metric"><b>{comm.interviewerRating ?? '-'}</b><span>Clarity rating from interviewers</span></div>
            <div className="metric"><b>{m.deliveryScore ?? '-'}</b><span>Delivery score</span></div>
            <div className="metric"><b>{m.wpm ?? '-'}</b><span>Words per minute{m.wpm ? '' : ' (voice answers only)'}</span></div>
            <div className="metric"><b>{(m.fillerRate * 100).toFixed(1)}%</b><span>Filler words{m.topFillers?.length ? `: ${m.topFillers.map(([w, c]) => `"${w}" ×${c}`).join(', ')}` : ''}</span></div>
            <div className="metric"><b>{m.avgAnswerWords}</b><span>Average words per answer</span></div>
            <div className="metric"><b>{m.hedgeCount}</b><span>Hedging phrases ("I think", "maybe")</span></div>
            <div className="metric"><b>{m.avgResponseLatencySeconds ?? '-'}<small style={{ fontSize: 16 }}>s</small></b><span>Average pause before answering</span></div>
          </div>
        ) : <p className="muted">No answers recorded.</p>}
        <p className="faint xs" style={{ margin: 0 }}>Browser speech recognition often drops "um" and "uh", so spoken filler counts are a lower bound.</p>
      </section>

      {report.rounds.map((r, idx) => {
        const Icon = ROUND_ICONS[r.type] || Layers;
        return (
          <section className="card round-report fade-in" key={r.id} style={{ animationDelay: `${idx * 60}ms` }}>
            <div className="rr-head">
              <div>
                <span className="eyebrow" style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}><Icon size={12} /> Round {idx + 1} · {r.interviewer}</span>
                <h3>{r.name}</h3>
              </div>
              <div className={`rr-score ${scoreTone(r.score)}`}>{r.score?.toFixed(1) ?? '-'}<small>/10</small></div>
            </div>
            {n.roundFeedback?.[r.name] && <p className="rr-feedback">{n.roundFeedback[r.name]}</p>}
            <div className="bars">{Object.entries(r.dimensions).map(([k, v]) => <Bar key={k} label={k} value={v} />)}</div>
            {r.questions.map((q, i) => (
              <details className="q-detail" key={i}>
                <summary>
                  <span className={`score-chip ${scoreTone(q.score)}`}>{q.score?.toFixed(1) ?? '-'}</span>
                  <span className="q-title">{q.title || q.text.slice(0, 120)}{q.status === 'skipped' ? ' · skipped' : ''}</span>
                  <span className="faint xs">{q.exchanges} answers · {q.followUps} follow-ups{q.hintsUsed ? ` · ${q.hintsUsed} hints` : ''}</span>
                  <ChevronRight size={15} className="chev" />
                </summary>
                <div className="q-body">
                  {questionIndex(r.id, q) != null && (
                    <div className="q-save no-print">
                      <SaveToWorkbook
                        sessionId={id}
                        roundId={r.id}
                        index={questionIndex(r.id, q)}
                        saved={savedFor(r.id, questionIndex(r.id, q))}
                        onChange={(ids) => setSavedFor(r.id, questionIndex(r.id, q), ids)}
                      />
                    </div>
                  )}
                  <RichText text={q.text} />
                  <div className="qa">
                    {q.summary && <div><MessageCircle size={13} className="faint" /><span>{q.summary}</span></div>}
                    {q.strengths?.length > 0 && <div><Check size={13} style={{ color: 'var(--good)' }} /><span>{q.strengths.join(' · ')}</span></div>}
                    {q.gaps?.length > 0 && <div><TriangleAlert size={13} style={{ color: 'var(--warn)' }} /><span>{q.gaps.join(' · ')}</span></div>}
                  </div>
                </div>
              </details>
            ))}
          </section>
        );
      })}

      {n.studyPlan?.length > 0 && (
        <section className="card section">
          <h3><Lightbulb size={15} /> Your study plan</h3>
          <ol className="study">
            {n.studyPlan.map((s, i) => (
              <li key={i}>
                <span className="n">{String(i + 1).padStart(2, '0')}</span>
                <strong>{s.topic}</strong>
                <p>{s.why}</p>
                {s.practice && <div className="practice">Practice: {s.practice}</div>}
              </li>
            ))}
          </ol>
        </section>
      )}

      {session && (
        <section className="card section no-print">
          <button className="link" onClick={() => setShowTranscript((v) => !v)}>{showTranscript ? 'Hide' : 'Show'} full transcript</button>
          {showTranscript && (
            <div className="transcript">
              {session.transcript.filter((t) => t.from !== 'system').map((t) => (
                <div key={t.id} className={`t-line ${t.from}`}>
                  <strong>{t.from === 'candidate' ? 'You' : t.persona?.name || 'Interviewer'}</strong>
                  <RichText text={t.text} />
                </div>
              ))}
            </div>
          )}
        </section>
      )}
      <p className="report-foot">Scores are computed from per-question rubric assessments.</p>
    </div>
  );
}
