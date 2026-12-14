// The live peer interview: video call, the countdown, and the interviewer's questions and marking.
import { useEffect, useRef, useState } from 'react';
import {
  Mic, MicOff, Video, VideoOff, PhoneOff, Flag, Clock, Check, Send, ChevronDown, ChevronUp, FileText, ListChecks,
  Loader, Info, Users, WifiOff, Eye,
} from 'lucide-react';
import { api } from '../lib/api.js';
import { usePeerRoom, usePeerCall } from '../lib/peer.js';
import { Brand, levelLabel, scoreTone } from '../components/ui.jsx';
import RichText from '../components/RichText.jsx';

const KIND_LABEL = { resume: 'Resume', concepts: 'Concepts', behavioral: 'Behavioral', coding: 'Coding', design: 'Design', debugging: 'Debugging', scenario: 'Troubleshooting' };
const LIVE = ['half1', 'half2'];

function useCountdown(endsAt, offset = 0) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!endsAt) return undefined;
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, [endsAt]);
  if (!endsAt) return null;
  return Math.max(0, Math.round((new Date(endsAt).getTime() - (now + offset)) / 1000));
}

const fmt = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

function VideoTile({ stream, muted, mirror, label, sub, off, initial, className = '', children }) {
  const ref = useRef(null);
  useEffect(() => {
    if (ref.current && ref.current.srcObject !== stream) ref.current.srcObject = stream || null;
  }, [stream]);
  const hasVideo = !!stream?.getVideoTracks().some((t) => t.readyState === 'live') && !off;
  return (
    <section className={`tile peer-tile ${className}`}>
      <video ref={ref} autoPlay playsInline muted={muted} style={{ transform: mirror ? 'scaleX(-1)' : undefined, opacity: hasVideo ? 1 : 0 }} />
      {!hasVideo && <div className="self-off"><span className="self-initial">{initial}</span></div>}
      <div className="tile-name"><b>{label}</b>{sub && <span>{sub}</span>}</div>
      {children}
    </section>
  );
}

function ResumeView({ resume }) {
  if (!resume) return <p className="muted small">No resume.</p>;
  return (
    <div className="peer-resume">
      {resume.headline && <p className="muted">{resume.headline}</p>}
      {resume.totalYearsExperience != null && <p className="small">~{resume.totalYearsExperience} years of experience</p>}
      {resume.skills?.length > 0 && <div className="chips">{resume.skills.slice(0, 30).map((s) => <span key={s} className="chip static">{s}</span>)}</div>}
      {resume.experience?.length > 0 && <h4>Experience</h4>}
      {(resume.experience || []).map((e, i) => (
        <div key={i} className="peer-resume-item">
          <b>{e.title}</b> <span className="muted">· {e.company}{e.duration ? ` · ${e.duration}` : ''}</span>
          {e.highlights?.length > 0 && <ul>{e.highlights.map((h, j) => <li key={j}>{h}</li>)}</ul>}
        </div>
      ))}
      {resume.projects?.length > 0 && <h4>Projects</h4>}
      {(resume.projects || []).map((p, i) => (
        <div key={i} className="peer-resume-item">
          <b>{p.name}</b>{p.tech?.length > 0 && <span className="muted small"> · {p.tech.join(', ')}</span>}
          {p.description && <p className="small">{p.description}</p>}
        </div>
      ))}
      {resume.education?.length > 0 && <h4>Education</h4>}
      {(resume.education || []).map((e, i) => (
        <div key={i} className="peer-resume-item small">{typeof e === 'string' ? e : [e.degree, e.school, e.year].filter(Boolean).join(' · ')}</div>
      ))}
    </div>
  );
}

/** One question on the interviewer's side: ask it, see what a strong answer covers, mark 0-10 and take notes. */
function QuestionCard({ sessionId, q, canAsk, canMark, current }) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState(q.note || '');
  const [saving, setSaving] = useState(null);
  const [error, setError] = useState(null);
  const timer = useRef(null);

  useEffect(() => () => clearTimeout(timer.current), []);

  const save = async (patch) => {
    setSaving('saving');
    setError(null);
    try {
      await api.peerMark(sessionId, q.id, patch);
      setSaving('saved');
    } catch (e) {
      setError(e.message);
      setSaving(null);
    }
  };
  const onNote = (v) => {
    setNote(v);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => save({ note: v }), 700);
  };
  const ask = () => api.peerAsk(sessionId, q.id).catch((e) => setError(e.message));

  return (
    <article className={`peer-q ${q.askedAt ? 'asked' : ''} ${current ? 'current' : ''} ${q.score != null ? 'marked' : ''}`}>
      <header className="row between">
        <span className="row gap-sm">
          <span className="peer-q-num">{q.position + 1}</span>
          <span className="tag question">{KIND_LABEL[q.kind] || q.kind}</span>
          {q.askedAt && <span className="pill small"><Eye size={10} /> Asked</span>}
        </span>
        {canAsk && !q.askedAt && <button className="btn small primary" onClick={ask}><Send size={12} /> Ask</button>}
      </header>
      <div className="peer-q-text"><RichText text={q.text} /></div>
      {q.keyPoints && (
        <>
          <button className="link xs" onClick={() => setOpen((o) => !o)}>
            {open ? <ChevronUp size={12} /> : <ChevronDown size={12} />} What a strong answer covers
          </button>
          {open && <div className="peer-q-key small"><RichText text={q.keyPoints} /></div>}
        </>
      )}
      {canMark && (
        <div className="peer-mark">
          <div className="peer-scores" role="radiogroup" aria-label={`Score for question ${q.position + 1}`}>
            {Array.from({ length: 11 }, (_, n) => (
              <button
                key={n}
                role="radio"
                aria-checked={q.score === n}
                className={q.score === n ? `on ${scoreTone(n)}` : ''}
                onClick={() => save({ score: q.score === n ? null : n })}
              >{n}</button>
            ))}
          </div>
          <textarea rows={2} placeholder="Notes for your partner: what was strong, what was missing…" value={note} onChange={(e) => onNote(e.target.value)} />
          <div className="xs muted peer-save">{error ? <span className="error-text">{error}</span> : saving === 'saving' ? 'Saving…' : saving === 'saved' ? <><Check size={11} /> Saved</> : null}</div>
        </div>
      )}
    </article>
  );
}

function ReportDialog({ sessionId, partnerName, onClose, onDone }) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api.peerReport(sessionId, reason);
      onDone();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };
  return (
    <div className="modal-scrim" onMouseDown={onClose}>
      <form className="card peer-dialog" onMouseDown={(e) => e.stopPropagation()} onSubmit={submit}>
        <h3><Flag size={16} /> Report {partnerName}</h3>
        <p className="muted small">This ends the session for both of you, and you won’t be matched with {partnerName} again.</p>
        <textarea rows={4} autoFocus placeholder="What happened?" value={reason} onChange={(e) => setReason(e.target.value)} />
        {error && <p className="error-text small">{error}</p>}
        <div className="row gap-sm" style={{ justifyContent: 'flex-end', marginTop: 12 }}>
          <button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
          <button className="btn danger" disabled={busy || !reason.trim()}>Report and leave</button>
        </div>
      </form>
    </div>
  );
}

export default function PeerRoom({ id, navigate }) {
  const callRef = useRef(null);
  const { session, connected } = usePeerRoom(id, (sig) => callRef.current?.handleSignal(sig));
  const s = session;
  const over = s && (s.status === 'completed' || s.status === 'abandoned');
  const call = usePeerCall({ id, active: !!s && !over, polite: s?.polite, partnerOnline: !!s?.partner.online });
  callRef.current = call;
  const left = useCountdown(LIVE.includes(s?.status) ? s.phaseEndsAt : null, s?.clockOffset);
  const [tab, setTab] = useState('questions');
  const [error, setError] = useState(null);
  const [reporting, setReporting] = useState(false);
  const [missing, setMissing] = useState(false);
  const [qHidden, setQHidden] = useState(false);
  // A newly asked question is always shown, even if the previous one was hidden.
  useEffect(() => setQHidden(false), [s?.myQuestions?.length]);

  useEffect(() => {
    if (over) navigate(`/connect/${id}/report`);
  }, [over]); // eslint-disable-line react-hooks/exhaustive-deps

  // A session that isn't ours (or doesn't exist) never sends state: check once.
  useEffect(() => {
    api.peerSession(id).catch((e) => e.status === 404 && setMissing(true));
  }, [id]);

  // Leaving the page by accident during a live half.
  useEffect(() => {
    if (!LIVE.includes(s?.status)) return undefined;
    const warn = (e) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [s?.status]);

  const act = (fn) => async () => {
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e.message);
    }
  };
  const leave = act(async () => {
    const msg = LIVE.includes(s.status) ? 'End the peer interview for both of you? Marks given so far are kept.' : 'Leave and cancel this session?';
    if (!window.confirm(msg)) return;
    await api.peerLeave(id);
    navigate(`/connect/${id}/report`);
  });

  if (missing) {
    return (
      <div className="page"><section className="card empty" style={{ marginTop: 48 }}>
        <h2 className="serif">Session not found</h2>
        <button className="btn" onClick={() => navigate('/connect')}>Back to Connect</button>
      </section></div>
    );
  }
  if (!s) return <div className="page loading-screen"><Loader className="spin" /></div>;

  const interviewing = s.myRole === 'interviewer';
  const answering = s.myRole === 'candidate';
  const iGoFirst = s.myInterviewHalf === 'half1';
  const myHalfStarted = s.status === 'half2' || (s.status === 'half1' && iGoFirst);
  const askedMine = s.myQuestions.filter((q) => q.askedAt).sort((a, b) => new Date(a.askedAt) - new Date(b.askedAt));
  const currentMine = askedMine[askedMine.length - 1];
  const lastAskedTheirs = [...s.partnerQuestions].filter((q) => q.askedAt).sort((a, b) => new Date(b.askedAt) - new Date(a.askedAt))[0];
  const marked = s.partnerQuestions.filter((q) => q.score != null).length;

  const phaseText = {
    preparing: 'Preparing questions',
    ready: 'Getting ready',
    half1: iGoFirst ? 'You’re interviewing · part 1 of 2' : 'You’re answering · part 1 of 2',
    half2: iGoFirst ? 'You’re answering · part 2 of 2' : 'You’re interviewing · part 2 of 2',
  }[s.status];

  return (
    <div className="page interview peer-room-page">
      <header className="peer-bar">
        <Brand onClick={() => navigate('/connect')} />
        <span className="muted small">{s.roleTitle}</span>
        <span className={`pill ${interviewing ? 'accent' : answering ? 'good' : ''}`}>{phaseText}</span>
        <div className="spacer" />
        {!connected && <span className="pill warn small"><WifiOff size={11} /> Reconnecting…</span>}
        {left != null && <span className={`peer-timer ${left < 300 ? 'low' : ''}`}><Clock size={14} /> {fmt(left)}</span>}
        <button className="btn ghost small" onClick={() => setReporting(true)} title="Report your partner"><Flag size={14} /></button>
        <button className="btn danger small" onClick={leave}><PhoneOff size={14} /> Leave</button>
      </header>

      {error && <div className="banner error peer-banner"><Info size={16} /> {error}</div>}
      {call.mediaError && <div className="banner warn peer-banner"><Info size={16} /> {call.mediaError}</div>}

      <div className="peer-room">
        <div className="peer-stage-col">
          <div className="peer-stage">
            <VideoTile
              className="peer-remote"
              stream={call.remoteStream}
              label={s.partner.name}
              sub={s.partner.online ? (call.link === 'connected' ? levelLabel(s.partner.level) : 'Connecting…') : 'Not in the room'}
              initial={s.partner.name[0]}
            >
              {!s.partner.online && <div className="tile-chip">Waiting for {s.partner.name} to join…</div>}
              {s.partner.online && call.link === 'failed' && <div className="tile-chip">Connection blocked by the network. Retrying…</div>}
              {/* What the candidate sees: the question just asked, as a caption over the call. */}
              {answering && (
                <div className={`peer-q-overlay ${qHidden ? 'collapsed' : ''}`}>
                  <div className="row between">
                    <span className="eyebrow">
                      {currentMine ? `Question ${askedMine.length} · ${KIND_LABEL[currentMine.kind]}` : 'Waiting for the first question'}
                    </span>
                    {currentMine && (
                      <button className="btn ghost small" onClick={() => setQHidden((h) => !h)} title={qHidden ? 'Show question' : 'Hide question'}>
                        {qHidden ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                      </button>
                    )}
                  </div>
                  {!qHidden && (currentMine
                    ? <div className="peer-q-text big"><RichText text={currentMine.text} /></div>
                    : <p className="muted small" style={{ margin: '4px 0 0' }}>{s.partner.name} will ask you the first question. It will appear here.</p>)}
                </div>
              )}
            </VideoTile>
            <VideoTile className="self-tile pip" stream={call.localStream} muted mirror label="You" off={!call.camOn} initial={(s.me.name || 'Y')[0]} />
          </div>

          <div className="peer-controls">
            <button className={`btn icon ${call.micOn ? '' : 'danger'}`} onClick={call.toggleMic} disabled={!call.localStream} title={call.micOn ? 'Mute' : 'Unmute'}>
              {call.micOn ? <Mic size={16} /> : <MicOff size={16} />}
            </button>
            <button className={`btn icon ${call.camOn ? '' : 'danger'}`} onClick={call.toggleCam} disabled={!call.hasCamera} title={call.camOn ? 'Turn camera off' : 'Turn camera on'}>
              {call.camOn ? <Video size={16} /> : <VideoOff size={16} />}
            </button>
            <div className="spacer" />
            {interviewing && (
              <button className="btn" onClick={act(async () => {
                if (window.confirm(s.status === 'half1' ? 'Finish your turn and swap roles now?' : 'Finish the interview now?')) await api.peerFinishHalf(id);
              })}>
                <Check size={15} /> {s.status === 'half1' ? 'Finish turn & swap' : 'Finish interview'}
              </button>
            )}
          </div>

          {interviewing && lastAskedTheirs && (
            <section className="peer-current card subtle">
              <span className="eyebrow">On {s.partner.name}’s screen</span>
              <p className="small muted" style={{ margin: '6px 0 0' }}>Q{lastAskedTheirs.position + 1}: {lastAskedTheirs.text.split('\n')[0]}</p>
            </section>
          )}

          {(s.status === 'preparing' || s.status === 'ready') && (
            <section className="peer-current card">
              {s.status === 'preparing' ? (
                <div className="row gap"><Loader size={18} className="spin" /><div>
                  <b>Matched with {s.partner.name}</b> <span className="muted">({levelLabel(s.partner.level)})</span>
                  <p className="muted small" style={{ margin: '4px 0 0' }}>Writing 10 questions for each of you from your resumes…</p>
                </div></div>
              ) : (
                <div className="peer-ready">
                  <div>
                    <b>{iGoFirst ? 'You interview first.' : `${s.partner.name} interviews first.`}</b>
                    <p className="muted small" style={{ margin: '4px 0 0' }}>
                      Each turn is {s.halfMinutes} minutes, then you swap. Check your camera and microphone, then press Ready. The timer starts when you’re both ready.
                    </p>
                    <div className="row gap-sm" style={{ marginTop: 10 }}>
                      <span className={`pill small ${s.me.ready ? 'good' : ''}`}>{s.me.ready ? <Check size={11} /> : null} You</span>
                      <span className={`pill small ${s.partner.ready ? 'good' : ''}`}>{s.partner.ready ? <Check size={11} /> : null} {s.partner.name}</span>
                    </div>
                  </div>
                  <button className="btn accent big" disabled={s.me.ready} onClick={act(() => api.peerReady(id))}>
                    {s.me.ready ? `Waiting for ${s.partner.name}…` : 'I’m ready'}
                  </button>
                </div>
              )}
            </section>
          )}
        </div>

        <aside className="side-panel peer-side">
          <div className="peer-side-head">
            <div className="row between">
              <div>
                <b>{s.partner.name}</b>
                <div className="muted xs">{s.partner.headline || levelLabel(s.partner.level)}</div>
              </div>
              {myHalfStarted && <span className="pill small">{marked}/{s.partnerQuestions.length} marked</span>}
            </div>
            {!myHalfStarted && s.status !== 'preparing' && (
              <p className="muted xs peer-preview-note"><Users size={11} /> Your turn to interview comes {iGoFirst ? 'first' : 'after this part'}. Read ahead to prepare.</p>
            )}
            <div className="segmented peer-tabs">
              <button className={tab === 'questions' ? 'on' : ''} onClick={() => setTab('questions')}><ListChecks size={14} /> Questions to ask</button>
              <button className={tab === 'resume' ? 'on' : ''} onClick={() => setTab('resume')}><FileText size={14} /> Resume</button>
            </div>
          </div>
          <div className="peer-side-body">
            {tab === 'resume' && <ResumeView resume={s.partner.resume} />}
            {tab === 'questions' && s.status === 'preparing' && <div className="skeleton" style={{ height: 200 }} />}
            {tab === 'questions' && s.partnerQuestions.map((q) => (
              <QuestionCard
                key={q.id}
                sessionId={id}
                q={q}
                canAsk={interviewing}
                canMark={myHalfStarted}
                current={interviewing && lastAskedTheirs?.id === q.id}
              />
            ))}
          </div>
        </aside>
      </div>

      {reporting && (
        <ReportDialog sessionId={id} partnerName={s.partner.name} onClose={() => setReporting(false)} onDone={() => navigate(`/connect/${id}/report`)} />
      )}
    </div>
  );
}
