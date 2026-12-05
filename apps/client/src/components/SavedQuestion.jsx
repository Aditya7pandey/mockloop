import { useState } from 'react';
import { Check, TriangleAlert, MessageCircle, Lightbulb, Lock, NotebookPen } from 'lucide-react';
import RichText from './RichText.jsx';
import { api } from '../lib/api.js';
import { ROUND_LABEL, scoreTone } from './ui.jsx';

export const STATUS_LABEL = { new: 'New', learning: 'Learning', mastered: 'Mastered' };
export const STATUS_TONE = { new: '', learning: 'warn', mastered: 'good' };

export const questionHeading = (q) => q.title || q.text.split('\n')[0].slice(0, 140);

/** "SDE · Coding · 4 Dec 2026" */
export const questionMeta = (q) => [q.roleTitle, q.roundName || ROUND_LABEL[q.roundType], q.interviewDate && new Date(q.interviewDate).toLocaleDateString(undefined, { dateStyle: 'medium' })].filter(Boolean).join(' · ');

/** Notes textarea that saves when it loses focus. */
export function NotesField({ question, onSaved, rows = 3 }) {
  const [value, setValue] = useState(question.notes || '');
  const [state, setState] = useState(null); // null | 'saving' | 'saved' | error message
  async function save() {
    if (value === (question.notes || '')) return;
    setState('saving');
    try {
      await api.updateQuestion(question.id, { notes: value });
      onSaved?.(value);
      setState('saved');
      setTimeout(() => setState((s) => (s === 'saved' ? null : s)), 1600);
    } catch (e) {
      setState(e.message);
    }
  }
  return (
    <label className="sq-notes">
      <span className="sq-label"><NotebookPen size={13} /> Your notes
        {state === 'saving' && <span className="faint xs">Saving…</span>}
        {state === 'saved' && <span className="saved xs"><Check size={12} /> Saved</span>}
        {state && !['saving', 'saved'].includes(state) && <span className="error-text xs">{state}</span>}
      </span>
      <textarea value={value} onChange={(e) => setValue(e.target.value)} onBlur={save} rows={rows} placeholder="Key insight, the trick you missed, what to say next time…" />
    </label>
  );
}

const LEAD_IN = /^(Okay, here is the problem\.|Alright, let's look at this one\.|Here's what I'd like you to work on\.)\s*/;

/** The question as a problem statement, without the interviewer's spoken lead-in and editor instructions. */
export function promptText(q) {
  const d = q.display || {};
  if (q.kind === 'coding' && d.statement) {
    return [d.statement, d.examples && `Examples:\n${d.examples}`, d.constraints && `Constraints: ${d.constraints}`].filter(Boolean).join('\n\n');
  }
  let t = q.text.replace(LEAD_IN, '');
  if (q.title && t.startsWith(`${q.title}.`)) t = t.slice(q.title.length + 1);
  return t
    .replace(/\n\nTake a moment, ask any clarifying questions[\s\S]*$/, '')
    .replace(/ The code is also loaded in your editor\.$/, '')
    .replace(/ You can use the notes pad on the right to sketch components and APIs as we talk\.$/, '')
    .trim();
}

/** The question itself, as it was asked. */
export function QuestionPrompt({ q }) {
  return <div className="sq-prompt"><RichText text={promptText(q)} /></div>;
}

/** Answer side: reference answer, interviewer feedback and the candidate's own answer. */
export function QuestionAnswer({ q }) {
  const a = q.assessment;
  const answers = (q.thread || []).filter((m) => m.from === 'candidate');
  return (
    <div className="sq-answer">
      <div className="sq-block">
        <span className="sq-label"><Lightbulb size={13} /> Model answer &amp; key points</span>
        {q.reference ? <RichText text={q.reference} />
          : q.interviewActive ? <p className="faint small row gap-sm"><Lock size={12} /> Shown once the interview it came from has ended.</p>
            : <p className="faint small">No reference answer for this question.</p>}
      </div>
      {a && (
        <div className="sq-block">
          <span className="sq-label"><MessageCircle size={13} /> Interviewer feedback
            {a.score != null && <span className={`score-chip ${scoreTone(a.score)}`}>{a.score.toFixed(1)}</span>}
          </span>
          <div className="qa">
            {a.summary && <div><MessageCircle size={13} className="faint" /><span>{a.summary}</span></div>}
            {a.strengths?.length > 0 && <div><Check size={13} style={{ color: 'var(--good)' }} /><span>{a.strengths.join(' · ')}</span></div>}
            {a.gaps?.length > 0 && <div><TriangleAlert size={13} style={{ color: 'var(--warn)' }} /><span>{a.gaps.join(' · ')}</span></div>}
          </div>
        </div>
      )}
      {(answers.length > 0 || q.code) && (
        <details className="sq-yours">
          <summary>Your answer in the interview{answers.length > 1 ? ` (${answers.length} replies)` : ''}</summary>
          {answers.map((m, i) => <div key={i} className="sq-reply"><RichText text={m.text} /></div>)}
          {q.code && <pre className="code-block" data-lang={q.language || ''}><code>{q.code}</code></pre>}
        </details>
      )}
    </div>
  );
}
