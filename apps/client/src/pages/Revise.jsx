import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Eye, RotateCcw, Check, PartyPopper, Info, Layers } from 'lucide-react';
import { api } from '../lib/api.js';
import Nav from '../components/Nav.jsx';
import { ROUND_ICONS } from '../components/ui.jsx';
import { NotesField, QuestionPrompt, QuestionAnswer, STATUS_LABEL, STATUS_TONE, questionHeading, questionMeta } from '../components/SavedQuestion.jsx';
import { ALL_ID } from './Workbooks.jsx';

const RANK = { learning: 0, new: 1, mastered: 2 };

/** Questions still being learned first, then new ones, then the least recently reviewed. */
function order(questions) {
  return [...questions].sort((a, b) => RANK[a.status] - RANK[b.status]
    || (a.lastReviewedAt ? Date.parse(a.lastReviewedAt) : 0) - (b.lastReviewedAt ? Date.parse(b.lastReviewedAt) : 0));
}

export default function Revise({ id, navigate, route }) {
  const [workbook, setWorkbook] = useState(null);
  const [all, setAll] = useState(null);
  const [error, setError] = useState(null);
  const [includeMastered, setIncludeMastered] = useState(false);
  const [queue, setQueue] = useState(null);
  const [pos, setPos] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [results, setResults] = useState({}); // questionId -> 'again' | 'got_it'
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const load = id === ALL_ID
      ? api.savedQuestions().then((d) => ({ workbook: { id: ALL_ID, name: 'All saved questions' }, questions: d.questions }))
      : api.workbook(id);
    load.then((d) => { setWorkbook(d.workbook); setAll(d.questions); }).catch(setError);
  }, [id]);

  const pending = useMemo(() => (all || []).filter((q) => q.status !== 'mastered'), [all]);

  // Build the deck once loaded, and again when the mastered toggle changes.
  useEffect(() => {
    if (!all) return;
    const source = includeMastered || !pending.length ? all : pending;
    setQueue(order(source).map((q) => q.id));
    setPos(0);
    setRevealed(false);
    setResults({});
  }, [all === null, includeMastered]); // eslint-disable-line react-hooks/exhaustive-deps -- not on every grade

  const byId = useMemo(() => new Map((all || []).map((q) => [q.id, q])), [all]);
  const current = queue && byId.get(queue[pos]);
  const done = queue && pos >= queue.length;

  async function grade(result) {
    if (!current || busy) return;
    setBusy(true);
    try {
      const { question } = await api.reviewQuestion(current.id, result);
      setAll((list) => list.map((q) => (q.id === question.id ? { ...q, ...question } : q)));
      setResults((r) => ({ ...r, [current.id]: result }));
      setPos((p) => p + 1);
      setRevealed(false);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }

  // Keyboard: Space reveals, 1 = review again, 2 = got it.
  useEffect(() => {
    const onKey = (e) => {
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName) || e.metaKey || e.ctrlKey || e.altKey) return;
      if (!revealed && (e.key === ' ' || e.key === 'Enter') && current) { e.preventDefault(); setRevealed(true); }
      else if (revealed && e.key === '1') grade('again');
      else if (revealed && e.key === '2') grade('got_it');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const again = Object.entries(results).filter(([, r]) => r === 'again').map(([qid]) => qid);
  const back = () => navigate(`/workbooks/${id}`);

  return (
    <div className="page revise-page">
      <Nav navigate={navigate} route={route} />
      <div className="revise-top">
        <button className="link back-link" onClick={back}><ArrowLeft size={14} /> {workbook?.name || 'Workbook'}</button>
        {all && all.length > pending.length && pending.length > 0 && (
          <label className="switch">
            <input type="checkbox" checked={includeMastered} onChange={(e) => setIncludeMastered(e.target.checked)} />
            <i /> Include mastered
          </label>
        )}
      </div>

      {error && <div className="banner error"><Info size={16} /> {error.message}</div>}
      {!queue && !error && <div className="card skeleton" style={{ height: 360, marginTop: 16 }} />}

      {queue && queue.length === 0 && (
        <section className="card empty">
          <div className="empty-icon"><Layers size={22} /></div>
          <h2 className="serif">Nothing to revise</h2>
          <p className="muted">This workbook has no questions yet.</p>
          <button className="btn" onClick={back}>Back</button>
        </section>
      )}

      {queue && queue.length > 0 && !done && current && (
        <>
          <div className="revise-progress">
            <span className="faint xs">{pos + 1} of {queue.length}{!includeMastered && pending.length === 0 ? ' · all mastered, reviewing everything' : ''}</span>
            <div className="bar"><div className="bar-fill" style={{ width: `${(pos / queue.length) * 100}%` }} /></div>
          </div>

          <article className="card flashcard fade-in" key={current.id}>
            <div className="fc-head">
              <span className="role-icon sq-icon">{(() => { const I = ROUND_ICONS[current.roundType] || Layers; return <I size={14} />; })()}</span>
              <div className="sq-head">
                <strong>{questionHeading(current)}</strong>
                <span className="faint xs">{questionMeta(current)}</span>
              </div>
              <span className={`pill small ${STATUS_TONE[current.status]}`}>{STATUS_LABEL[current.status]}</span>
            </div>

            <QuestionPrompt q={current} />

            {!revealed ? (
              <div className="fc-reveal">
                <p className="muted small">Answer it out loud or in your head first, then check.</p>
                <button className="btn primary big" onClick={() => setRevealed(true)}><Eye size={16} /> Show answer <kbd>Space</kbd></button>
              </div>
            ) : (
              <div className="fc-back fade-in">
                <NotesField key={current.id} question={current} onSaved={(notes) => setAll((list) => list.map((q) => (q.id === current.id ? { ...q, notes } : q)))} />
                <QuestionAnswer q={current} />
                <div className="fc-grade">
                  <button className="btn big" onClick={() => grade('again')} disabled={busy}><RotateCcw size={15} /> Review again <kbd>1</kbd></button>
                  <button className="btn accent big" onClick={() => grade('got_it')} disabled={busy}><Check size={15} /> Got it <kbd>2</kbd></button>
                </div>
              </div>
            )}
          </article>
        </>
      )}

      {done && queue.length > 0 && (
        <section className="card empty fade-in">
          <div className="empty-icon"><PartyPopper size={22} /></div>
          <h2 className="serif">Round complete</h2>
          <p className="muted">
            {queue.length - again.length} of {queue.length} marked <b>got it</b>
            {again.length > 0 && <>, {again.length} to review again</>}.
          </p>
          <div className="row gap wrap" style={{ justifyContent: 'center' }}>
            {again.length > 0 && (
              <button className="btn accent" onClick={() => { setQueue(again); setPos(0); setResults({}); setRevealed(false); }}>
                <RotateCcw size={14} /> Revise the {again.length} again
              </button>
            )}
            <button className="btn" onClick={back}>Back to workbook</button>
          </div>
        </section>
      )}
    </div>
  );
}
