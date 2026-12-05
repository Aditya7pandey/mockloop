import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Bookmark, BookmarkCheck, Check, Plus, Loader } from 'lucide-react';
import { api } from '../lib/api.js';

const POP_WIDTH = 288;

/** Keeps the popover next to its button, inside the viewport, flipping above when there is no room below. */
function usePosition(anchorRef, popRef, open) {
  const [pos, setPos] = useState(null);
  useLayoutEffect(() => {
    if (!open) return undefined;
    const place = () => {
      const a = anchorRef.current?.getBoundingClientRect();
      if (!a) return;
      const h = popRef.current?.offsetHeight || 260;
      const left = Math.max(8, Math.min(a.right - POP_WIDTH, window.innerWidth - POP_WIDTH - 8));
      const below = a.bottom + 6 + h <= window.innerHeight - 8;
      setPos({ left, top: below ? a.bottom + 6 : Math.max(8, a.top - 6 - h) });
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open, anchorRef, popRef]);
  return pos;
}

/**
 * "Save to workbook" button for one interview question. `saved` is the list of workbook ids the
 * question is in (empty when not saved); `onChange(workbookIds)` reports every change.
 */
export default function SaveToWorkbook({ sessionId, roundId, index, saved = [], onChange, compact = false }) {
  const [open, setOpen] = useState(false);
  const [workbooks, setWorkbooks] = useState(null);
  const [newName, setNewName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const btnRef = useRef(null);
  const popRef = useRef(null);
  const pos = usePosition(btnRef, popRef, open);

  useEffect(() => {
    if (!open) return undefined;
    setError(null);
    api.workbooks().then((d) => setWorkbooks(d.workbooks)).catch((e) => setError(e.message));
    const onDown = (e) => {
      if (!popRef.current?.contains(e.target) && !btnRef.current?.contains(e.target)) setOpen(false);
    };
    const onKey = (e) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  async function apply(workbookIds) {
    const previous = saved;
    onChange?.(workbookIds); // optimistic
    setBusy(true);
    setError(null);
    try {
      await api.setSaved(sessionId, { roundId, index, workbookIds });
    } catch (e) {
      onChange?.(previous);
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  const toggle = (id) => {
    const on = saved.includes(id);
    setWorkbooks((list) => list.map((w) => (w.id === id ? { ...w, total: w.total + (on ? -1 : 1) } : w)));
    apply(on ? saved.filter((x) => x !== id) : [...saved, id]);
  };

  async function create(e) {
    e.preventDefault();
    const name = newName.trim();
    if (!name) return;
    setBusy(true);
    setError(null);
    try {
      const { workbook } = await api.createWorkbook({ name });
      setWorkbooks((list) => [{ ...workbook, total: 1 }, ...(list || [])]);
      setNewName('');
      await apply([...saved, workbook.id]);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  const isSaved = saved.length > 0;
  const Icon = isSaved ? BookmarkCheck : Bookmark;
  const label = isSaved ? `Saved${saved.length > 1 ? ` · ${saved.length}` : ''}` : 'Save';

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        className={`btn small ghost save-wb ${isSaved ? 'on' : ''} ${compact ? 'icon' : ''}`}
        onClick={(e) => { e.preventDefault(); e.stopPropagation(); setOpen((o) => !o); }}
        title={isSaved ? 'Saved to a workbook' : 'Save to a workbook'}
        aria-haspopup="dialog"
        aria-expanded={open}
      >
        <Icon size={14} />{!compact && <span>{label}</span>}
      </button>
      {open && createPortal(
        <div
          ref={popRef}
          className="wb-pop glass"
          role="dialog"
          aria-label="Save to workbook"
          style={{ width: POP_WIDTH, left: pos?.left ?? -9999, top: pos?.top ?? -9999 }}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="wb-pop-head">
            <span>Save to workbook</span>
            {busy && <Loader size={13} className="spin faint" />}
          </div>
          {workbooks === null && !error ? (
            <div className="faint small wb-pop-empty">Loading…</div>
          ) : (
            <div className="wb-pop-list">
              {workbooks?.length === 0 && <div className="faint small wb-pop-empty">No workbooks yet. Name your first one below.</div>}
              {workbooks?.map((w) => {
                const on = saved.includes(w.id);
                return (
                  <button key={w.id} type="button" className={`wb-pop-item ${on ? 'on' : ''}`} onClick={() => toggle(w.id)} disabled={busy} aria-pressed={on}>
                    <span className="wb-check">{on && <Check size={11} strokeWidth={3} />}</span>
                    <span className="wb-pop-name">{w.name}</span>
                    <span className="faint xs">{w.total}</span>
                  </button>
                );
              })}
            </div>
          )}
          <form className="wb-pop-new" onSubmit={create}>
            <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="New workbook…" maxLength={60} autoFocus={workbooks?.length === 0} />
            <button className="btn small" disabled={busy || !newName.trim()} aria-label="Create workbook"><Plus size={14} /></button>
          </form>
          {error && <div className="error-text xs wb-pop-err">{error}</div>}
        </div>,
        document.body,
      )}
    </>
  );
}
