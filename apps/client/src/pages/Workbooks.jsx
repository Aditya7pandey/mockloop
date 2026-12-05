import { useEffect, useMemo, useState } from 'react';
import {
  BookMarked, Plus, ArrowRight, ArrowLeft, Play, Pencil, Trash2, X, ChevronRight, Layers, Info, Library, ExternalLink,
} from 'lucide-react';
import { api } from '../lib/api.js';
import Nav from '../components/Nav.jsx';
import { ROUND_ICONS } from '../components/ui.jsx';
import {
  NotesField, QuestionPrompt, QuestionAnswer, STATUS_LABEL, STATUS_TONE, questionHeading, questionMeta,
} from '../components/SavedQuestion.jsx';

export const ALL_ID = 'all';

export default function Workbooks({ navigate, route, id }) {
  return id ? <WorkbookDetail key={id} id={id} navigate={navigate} route={route} /> : <WorkbookList navigate={navigate} route={route} />;
}

function Progress({ total, mastered, learning }) {
  const pct = (n) => (total ? (n / total) * 100 : 0);
  return (
    <div className="wb-progress" title={`${mastered} mastered · ${learning} learning · ${total - mastered - learning} new`}>
      <i className="m" style={{ width: `${pct(mastered)}%` }} />
      <i className="l" style={{ width: `${pct(learning)}%` }} />
    </div>
  );
}

function NewWorkbookForm({ onCreated, onCancel, autoFocus }) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const { workbook } = await api.createWorkbook({ name, description });
      onCreated(workbook);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }
  return (
    <form className="wb-new card fade-in" onSubmit={submit}>
      <label className="field"><span>Name</span>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Graphs, System design, Weak spots" maxLength={60} autoFocus={autoFocus} />
      </label>
      <label className="field"><span>Description <span className="faint">(optional)</span></span>
        <input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="What goes in here" maxLength={280} />
      </label>
      <div className="form-foot">
        {error && <span className="error-text small">{error}</span>}
        <div className="spacer" />
        {onCancel && <button type="button" className="btn ghost" onClick={onCancel}>Cancel</button>}
        <button className="btn primary" disabled={busy || !name.trim()}>{busy ? 'Creating…' : 'Create workbook'}</button>
      </div>
    </form>
  );
}

// List ----------------------------------------------------------------------------------------
function WorkbookList({ navigate, route }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    api.workbooks().then(setData).catch((e) => setError(e.message));
  }, []);

  const books = data?.workbooks || [];
  return (
    <div className="page workbooks-page">
      <Nav navigate={navigate} route={route} />
      <header className="wb-hero fade-in">
        <div>
          <span className="eyebrow">Revision</span>
          <h1 className="serif">Workbooks</h1>
          <p className="muted">Questions you saved from your interviews, with your answers, the feedback and the model answer. Revise them as flashcards until they stick.</p>
        </div>
        {books.length > 0 && !creating && <button className="btn accent" onClick={() => setCreating(true)}><Plus size={15} /> New workbook</button>}
      </header>

      {error && <div className="banner error"><Info size={16} /> {error}</div>}
      {!data && !error && <div className="card skeleton" style={{ height: 220 }} />}

      {creating && (
        <NewWorkbookForm autoFocus onCancel={() => setCreating(false)} onCreated={(wb) => navigate(`/workbooks/${wb.id}`)} />
      )}

      {data && !books.length && !creating && (
        <section className="card empty fade-in">
          <div className="empty-icon"><BookMarked size={22} /></div>
          <h2 className="serif">Start your first workbook</h2>
          <p className="muted">During an interview or on its report, press <b>Save</b> on any question to add it to a workbook. You can also create one now.</p>
          <div className="wb-empty-form"><NewWorkbookForm onCreated={(wb) => navigate(`/workbooks/${wb.id}`)} /></div>
        </section>
      )}

      {books.length > 0 && (
        <div className="wb-grid fade-in">
          {data.savedTotal > 0 && (
            <WorkbookCard
              icon={Library}
              wb={{ id: ALL_ID, name: 'All saved questions', description: 'Everything you saved, across workbooks.', total: data.savedTotal }}
              navigate={navigate}
              muted
            />
          )}
          {books.map((wb) => <WorkbookCard key={wb.id} wb={wb} navigate={navigate} />)}
        </div>
      )}
    </div>
  );
}

function WorkbookCard({ wb, navigate, icon: Icon = BookMarked, muted = false }) {
  return (
    <article className={`card wb-card ${muted ? 'muted-card' : ''}`}>
      <button className="wb-card-main" onClick={() => navigate(`/workbooks/${wb.id}`)}>
        <span className="role-icon"><Icon size={16} /></span>
        <div className="wb-card-text">
          <h3>{wb.name}</h3>
          {wb.description && <p className="muted small">{wb.description}</p>}
        </div>
      </button>
      <div className="wb-card-foot">
        <span className="muted xs">
          {wb.total} question{wb.total === 1 ? '' : 's'}
          {wb.mastered != null && wb.total > 0 && <> · {wb.mastered} mastered</>}
        </span>
        {wb.mastered != null && <Progress total={wb.total} mastered={wb.mastered} learning={wb.learning} />}
        <button className="btn small" disabled={!wb.total} onClick={() => navigate(`/workbooks/${wb.id}/revise`)}><Play size={12} /> Revise</button>
      </div>
    </article>
  );
}

// Detail --------------------------------------------------------------------------------------
const FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'todo', label: 'To revise', test: (q) => q.status !== 'mastered' },
  { id: 'mastered', label: 'Mastered', test: (q) => q.status === 'mastered' },
];

function WorkbookDetail({ id, navigate, route }) {
  const isAll = id === ALL_ID;
  const [workbook, setWorkbook] = useState(null);
  const [questions, setQuestions] = useState(null);
  const [error, setError] = useState(null);
  const [filter, setFilter] = useState('all');
  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    const load = isAll
      ? api.savedQuestions().then((d) => ({ workbook: { id: ALL_ID, name: 'All saved questions', description: 'Everything you saved, across workbooks.' }, questions: d.questions }))
      : api.workbook(id);
    load.then((d) => { setWorkbook(d.workbook); setQuestions(d.questions); }).catch((e) => setError(e));
  }, [id, isAll]);

  const counts = useMemo(() => ({
    total: questions?.length || 0,
    mastered: questions?.filter((q) => q.status === 'mastered').length || 0,
    learning: questions?.filter((q) => q.status === 'learning').length || 0,
  }), [questions]);

  const patchQuestion = (qid, patch) => setQuestions((list) => list.map((q) => (q.id === qid ? { ...q, ...patch } : q)));

  async function remove(q) {
    setQuestions((list) => list.filter((x) => x.id !== q.id));
    try {
      if (isAll) await api.unsaveQuestion(q.id);
      else await api.removeFromWorkbook(id, q.id);
    } catch (e) {
      setQuestions((list) => [q, ...list]);
      setError(e);
    }
  }

  async function deleteWorkbook() {
    try {
      await api.deleteWorkbook(id);
      navigate('/workbooks');
    } catch (e) {
      setError(e);
    }
  }

  if (error?.status === 404) {
    return (
      <div className="page workbooks-page">
        <Nav navigate={navigate} route={route} />
        <section className="card empty" style={{ marginTop: 32 }}>
          <h2 className="serif">Workbook not found</h2>
          <button className="btn" onClick={() => navigate('/workbooks')}><ArrowLeft size={15} /> All workbooks</button>
        </section>
      </div>
    );
  }

  const shown = (questions || []).filter(FILTERS.find((f) => f.id === filter).test || (() => true));
  return (
    <div className="page workbooks-page">
      <Nav navigate={navigate} route={route} />
      <button className="link back-link" onClick={() => navigate('/workbooks')}><ArrowLeft size={14} /> Workbooks</button>

      {error && <div className="banner error"><Info size={16} /> {error.message}</div>}
      {!workbook && !error && <div className="card skeleton" style={{ height: 220, marginTop: 16 }} />}

      {workbook && (
        <>
          {editing ? (
            <EditWorkbook workbook={workbook} onDone={(wb) => { if (wb) setWorkbook(wb); setEditing(false); }} />
          ) : (
            <header className="wb-hero fade-in">
              <div>
                <span className="eyebrow">{counts.total} question{counts.total === 1 ? '' : 's'} · {counts.mastered} mastered</span>
                <h1 className="serif">{workbook.name}</h1>
                {workbook.description && <p className="muted">{workbook.description}</p>}
                {counts.total > 0 && <Progress {...counts} />}
              </div>
              <div className="row gap wrap">
                <button className="btn accent" disabled={!counts.total} onClick={() => navigate(`/workbooks/${id}/revise`)}><Play size={14} /> Revise</button>
                {!isAll && <button className="btn ghost" onClick={() => setEditing(true)}><Pencil size={14} /> Rename</button>}
                {!isAll && (confirmDelete ? (
                  <span className="row gap-sm">
                    <button className="btn danger" onClick={deleteWorkbook}>Delete workbook</button>
                    <button className="btn icon ghost" onClick={() => setConfirmDelete(false)} aria-label="Cancel"><X size={15} /></button>
                  </span>
                ) : (
                  <button className="btn ghost" onClick={() => setConfirmDelete(true)}><Trash2 size={14} /> Delete</button>
                ))}
              </div>
            </header>
          )}
          {confirmDelete && <p className="muted small">The workbook goes away. Questions that are also in another workbook stay there.</p>}

          {questions && questions.length === 0 ? (
            <section className="card empty fade-in">
              <div className="empty-icon"><Layers size={22} /></div>
              <h2 className="serif">No questions yet</h2>
              <p className="muted">Press <b>Save</b> next to a question during an interview, or on any question in a report, and pick this workbook.</p>
              <button className="btn accent" onClick={() => navigate('/')}>Practice an interview <ArrowRight size={15} /></button>
            </section>
          ) : questions && (
            <section className="card fade-in">
              <div className="card-head">
                <h3>Questions</h3>
                <div className="segmented">
                  {FILTERS.map((f) => <button key={f.id} className={filter === f.id ? 'on' : ''} onClick={() => setFilter(f.id)}>{f.label}</button>)}
                </div>
              </div>
              {shown.map((q) => (
                <QuestionRow key={q.id} q={q} isAll={isAll} navigate={navigate} onPatch={(p) => patchQuestion(q.id, p)} onRemove={() => remove(q)} />
              ))}
              {!shown.length && <p className="muted small">No questions match this filter.</p>}
            </section>
          )}
        </>
      )}
    </div>
  );
}

function EditWorkbook({ workbook, onDone }) {
  const [name, setName] = useState(workbook.name);
  const [description, setDescription] = useState(workbook.description || '');
  const [error, setError] = useState(null);
  async function submit(e) {
    e.preventDefault();
    try {
      const { workbook: wb } = await api.updateWorkbook(workbook.id, { name, description });
      onDone(wb);
    } catch (err) {
      setError(err.message);
    }
  }
  return (
    <form className="wb-new card fade-in" onSubmit={submit} style={{ marginTop: 16 }}>
      <label className="field"><span>Name</span><input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} autoFocus /></label>
      <label className="field"><span>Description</span><input value={description} onChange={(e) => setDescription(e.target.value)} maxLength={280} /></label>
      <div className="form-foot">
        {error && <span className="error-text small">{error}</span>}
        <div className="spacer" />
        <button type="button" className="btn ghost" onClick={() => onDone(null)}>Cancel</button>
        <button className="btn primary" disabled={!name.trim()}>Save</button>
      </div>
    </form>
  );
}

function QuestionRow({ q, isAll, navigate, onPatch, onRemove }) {
  const Icon = ROUND_ICONS[q.roundType] || Layers;
  async function setStatus(status) {
    const prev = q.status;
    onPatch({ status });
    try {
      await api.updateQuestion(q.id, { status });
    } catch {
      onPatch({ status: prev });
    }
  }
  return (
    <details className="q-detail sq-row">
      <summary>
        <span className="role-icon sq-icon"><Icon size={14} /></span>
        <span className="sq-head">
          <span className="q-title">{questionHeading(q)}</span>
          <span className="faint xs">{questionMeta(q)}</span>
        </span>
        <span className={`pill small ${STATUS_TONE[q.status]}`}>{STATUS_LABEL[q.status]}</span>
        <ChevronRight size={15} className="chev" />
      </summary>
      <div className="q-body sq-body">
        <QuestionPrompt q={q} />
        <NotesField question={q} onSaved={(notes) => onPatch({ notes })} />
        <QuestionAnswer q={q} />
        <div className="sq-foot">
          <div className="segmented" aria-label="Status">
            {Object.entries(STATUS_LABEL).map(([k, label]) => (
              <button key={k} className={q.status === k ? 'on' : ''} onClick={() => setStatus(k)}>{label}</button>
            ))}
          </div>
          <div className="spacer" />
          {q.sessionId && !q.interviewActive && <button className="btn small ghost" onClick={() => navigate(`/report/${q.sessionId}`)}><ExternalLink size={13} /> Report</button>}
          <button className="btn small ghost" onClick={onRemove} title={isAll ? 'Remove from every workbook' : 'Remove from this workbook'}>
            <Trash2 size={13} /> {isAll ? 'Unsave' : 'Remove'}
          </button>
        </div>
      </div>
    </details>
  );
}
