import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Mic, Square, ArrowUp, SkipForward, FastForward, Volume2, VolumeX, Repeat, Clock, Code, ArrowRight, Check,
  Video, VideoOff, Captions, MessageSquare, PhoneOff, X, ChevronUp, ChevronDown, Pause, Play,
} from 'lucide-react';
import { api } from '../lib/api.js';
import { useSpeechRecognition, speak, stopSpeaking, speechOutputSupported, cleanForSpeech } from '../lib/speech.js';
import { personaVoice } from '../lib/interviewers.js';
import { useAuth } from '../lib/auth.jsx';
import RichText from '../components/RichText.jsx';
import ProviderStatus from '../components/ProviderStatus.jsx';
import { Brand, Orb } from '../components/ui.jsx';
import { InterviewerTile, SelfTile } from '../components/VideoCall.jsx';
import SaveToWorkbook from '../components/SaveToWorkbook.jsx';
import { useSessionSaved } from '../lib/saved.js';

const CodeEditor = lazy(() => import('../components/CodeEditor.jsx'));

function useNow(intervalMs = 1000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}

const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const KIND_TAG = { counter: 'Counter', hint: 'Hint', follow_up: 'Follow-up', question: 'Question' };

/** The current question, kept on screen during rounds with an editor. */
function ProblemPanel({ round, questionMsg, open, onToggle, className = '' }) {
  const d = questionMsg?.question?.display;
  const title = d?.title || questionMsg?.question?.title || (round.editor?.notes ? 'Whiteboard' : 'Question');
  // Coding and debugging questions carry structured parts; others show what the interviewer said.
  const structured = d && (d.statement || d.context);
  return (
    <section className={`problem-panel ${className} ${open ? '' : 'collapsed'}`} aria-label="Question">
      <div className="problem-card">
        <strong>{title}</strong>
        {d?.difficulty && <span className={`pill small ${d.difficulty}`}>{d.difficulty}</span>}
        {questionMsg && (
          <button className="btn small ghost problem-toggle" onClick={onToggle} aria-expanded={open}>
            {open ? <><ChevronUp size={14} /> Hide question</> : <><ChevronDown size={14} /> Show question</>}
          </button>
        )}
      </div>
      {questionMsg && open && (
        <div className="problem-body rich">
          {structured ? (
            <>
              {d.statement && <RichText text={d.statement} />}
              {d.context && <p><b>Context.</b> {d.context}</p>}
              {d.symptom && <p><b>What we see.</b> {d.symptom}</p>}
              {d.examples && <><h3>Examples</h3><pre className="code-block"><code>{d.examples}</code></pre></>}
              {d.constraints && <><h3>Constraints</h3><p>{d.constraints}</p></>}
            </>
          ) : (
            <RichText text={questionMsg.text} />
          )}
        </div>
      )}
    </section>
  );
}

export default function Interview({ id, navigate, settings, setSettings }) {
  const [session, setSession] = useState(null);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState(null);
  const [code, setCode] = useState('');
  const [language, setLanguage] = useState('python');
  const [lastSentCode, setLastSentCode] = useState('');
  const [speakingNow, setSpeakingNow] = useState(false);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [editorOpen, setEditorOpen] = useState(true);
  const [questionOpen, setQuestionOpen] = useState(true);
  const { user } = useAuth();
  const cameraOn = settings.camera ?? true;
  const captionsOn = settings.captions ?? true;
  const panelOpen = settings.transcript ?? (typeof window === 'undefined' || window.innerWidth >= 1100);
  const toggleSetting = (key, current) => setSettings({ ...settings, [key]: !current });
  const chatRef = useRef(null);
  const inputRef = useRef(null);
  const usedVoiceRef = useRef(false);
  const promptShownAtRef = useRef(Date.now());
  const firstInputAtRef = useRef(null);
  const questionKeyRef = useRef(null);
  const spokenRef = useRef(new Set());
  const silentTalkRef = useRef(null);
  useEffect(() => () => clearTimeout(silentTalkRef.current), []);
  const now = useNow();
  const [savedFor, setSavedFor] = useSessionSaved(id);

  const speech = useSpeechRecognition({
    lang: settings.lang,
    onText: (t) => {
      usedVoiceRef.current = true;
      if (!firstInputAtRef.current) firstInputAtRef.current = Date.now();
      setInput((prev) => (prev ? `${prev} ${t}` : t));
    },
  });

  // Hand the turn to the candidate: open the mic once the interviewer finishes speaking.
  // speak() callbacks outlive renders, so read the latest state through a ref.
  const autoMicRef = useRef({});
  autoMicRef.current = { settings, speech, sending, input, active: session?.status === 'active' && !session?.pausedAt };
  const autoMicTimerRef = useRef(null);
  const openMicAfterSpeech = useCallback(({ natural } = {}) => {
    clearTimeout(autoMicTimerRef.current);
    if (!natural) return;
    // Short pause so the tail of the TTS audio isn't picked up by the mic.
    autoMicTimerRef.current = setTimeout(() => {
      const s = autoMicRef.current;
      if (!s.active || s.sending || !s.settings.voice || !s.speech.supported) return;
      if (s.speech.listening || s.speech.error) return; // already on, or permission denied
      if (s.input.trim()) return; // candidate is typing; don't make the box read-only
      s.speech.start();
    }, 250);
  }, []);
  useEffect(() => () => clearTimeout(autoMicTimerRef.current), []);

  // While dictating, keep the newest words in view instead of letting the box grow.
  useEffect(() => {
    const el = inputRef.current;
    if (el && speech.listening) el.scrollTop = el.scrollHeight;
  }, [speech.listening, speech.interim, input]);

  // Load session ----------------------------------------------------------------------
  useEffect(() => {
    api.session(id)
      .then(({ session: s }) => {
        s.transcript.slice(0, -2).forEach((m) => spokenRef.current.add(m.id)); // don't replay history aloud
        setSession(s);
      })
      .catch((e) => setError({ message: e.message }));
    return () => stopSpeaking();
  }, [id]);

  const transcript = session?.transcript || [];
  const round = session ? session.rounds[session.current.round] : null;
  const currentQuestionMsg = useMemo(() => [...transcript].reverse().find((m) => m.kind === 'question'), [transcript]);
  const starterCode = currentQuestionMsg?.question?.starterCode || '';

  // New question -> reset editor --------------------------------------------------------
  useEffect(() => {
    if (!currentQuestionMsg || !round) return;
    const key = currentQuestionMsg.id;
    if (questionKeyRef.current === key) return;
    const isFirstLoad = questionKeyRef.current === null;
    questionKeyRef.current = key;
    const editor = round.editor;
    if (!editor) return;
    const q = currentQuestionMsg.question || {};
    let lang = q.defaultLanguage || editor.default;
    if (!lang || lang === 'auto' || !editor.languages.includes(lang)) lang = q.defaultLanguage && editor.languages.includes(q.defaultLanguage) ? q.defaultLanguage : editor.languages[0];
    setLanguage(lang);
    const saved = isFirstLoad ? localStorage.getItem(`code:${id}:${key}`) : null;
    if (editor.notes && !isFirstLoad && code) return; // keep design notes within the round
    setCode(saved ?? q.starterCode ?? '');
    setLastSentCode('');
  }, [currentQuestionMsg, round, id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (currentQuestionMsg && code) localStorage.setItem(`code:${id}:${currentQuestionMsg.id}`, code);
  }, [code, currentQuestionMsg, id]);

  // Speak new interviewer messages -----------------------------------------------------
  useEffect(() => {
    if (!session || session.pausedAt) return; // spoken once the interview is resumed
    const fresh = transcript.filter((m) => m.from === 'interviewer' && !spokenRef.current.has(m.id));
    if (!fresh.length) return;
    fresh.forEach((m) => spokenRef.current.add(m.id));
    promptShownAtRef.current = Date.now();
    firstInputAtRef.current = null;
    const text = fresh.map((m) => m.speech || m.text).join(' ');
    if (!settings.tts || !speechOutputSupported) {
      // Voice muted: the interviewer still "talks" on video for about as long as the words
      // take to read, so the picture matches the caption.
      const words = cleanForSpeech(text).split(' ').length;
      clearTimeout(silentTalkRef.current);
      setSpeakingNow(true);
      silentTalkRef.current = setTimeout(() => setSpeakingNow(false), Math.min(20, Math.max(1.5, words / 2.6)) * 1000);
      return;
    }
    setSpeakingNow(true);
    speak(text, {
      ...personaVoice(fresh[fresh.length - 1].persona),
      onEnd: (info) => {
        setSpeakingNow(false);
        promptShownAtRef.current = Date.now();
        openMicAfterSpeech(info);
      },
    });
  }, [transcript, session, settings.tts, openMicAfterSpeech]);

  useEffect(() => {
    chatRef.current?.scrollTo({ top: chatRef.current.scrollHeight, behavior: 'smooth' });
  }, [transcript.length, sending, panelOpen]);

  // A new question always starts with the question showing.
  const questionId = currentQuestionMsg?.id;
  useEffect(() => { setQuestionOpen(true); }, [questionId]);

  // Each round with an editor opens with it showing.
  const roundIndex = session?.current.round;
  useEffect(() => { setEditorOpen(true); }, [roundIndex]);

  useEffect(() => {
    if (session?.status === 'completed') {
      const t = setTimeout(() => navigate(`/report/${session.id}`), 3000);
      return () => clearTimeout(t);
    }
  }, [session?.status]); // eslint-disable-line react-hooks/exhaustive-deps

  // Actions ----------------------------------------------------------------------------
  const codeDirty = !!round?.editor && code.trim() && code !== lastSentCode && code !== starterCode;

  const send = useCallback(async () => {
    if (sending || session?.pausedAt) return;
    const text = input.trim();
    if (!text && !codeDirty) return;
    if (speech.listening) speech.stop();
    stopSpeaking();
    setSpeakingNow(false);
    setSending(true);
    setError(null);
    const meta = {
      mode: usedVoiceRef.current ? 'voice' : 'text',
      speakingSeconds: speech.takeSpeakingSeconds(),
      responseLatencySeconds: firstInputAtRef.current ? Math.max(0, Math.round((firstInputAtRef.current - promptShownAtRef.current) / 1000)) : null,
    };
    try {
      const res = await api.answer(id, { text, code: codeDirty ? code : undefined, language: round?.editor?.notes ? 'design notes' : language, meta });
      setSession(res.session);
      setInput('');
      usedVoiceRef.current = false;
      if (codeDirty) setLastSentCode(code);
    } catch (e) {
      setError({ message: e.message, retry: e.status === 503 || e.status === 409 || !e.status });
    } finally {
      setSending(false);
    }
  }, [sending, session?.pausedAt, input, codeDirty, code, language, id, speech, round]);

  async function simpleAction(fn) {
    if (sending) return;
    stopSpeaking();
    if (speech.listening) speech.stop();
    setSending(true);
    setError(null);
    try {
      const res = await fn(id);
      setSession(res.session);
    } catch (e) {
      setError({ message: e.message });
    } finally {
      setSending(false);
      setConfirmEnd(false);
    }
  }

  // Pausing stops the voice, the mic and the round clock; nothing can be answered until resumed.
  async function togglePause() {
    if (sending) return;
    const pausing = !session.pausedAt;
    if (pausing) {
      stopSpeaking();
      setSpeakingNow(false);
      clearTimeout(silentTalkRef.current);
      clearTimeout(autoMicTimerRef.current);
      if (speech.listening) speech.stop();
    }
    setSending(true);
    setError(null);
    try {
      const res = await (pausing ? api.pause(id) : api.resume(id));
      setSession(res.session);
      if (!pausing) promptShownAtRef.current = Date.now(); // paused time doesn't count as thinking time
    } catch (e) {
      setError({ message: e.message });
    } finally {
      setSending(false);
    }
  }

  function toggleMic() {
    if (speech.listening) speech.stop();
    else {
      stopSpeaking();
      setSpeakingNow(false);
      speech.start();
    }
  }

  if (error && !session) {
    return (
      <div className="page loading-screen">
        <div className="banner error">{error.message}</div>
        <button className="btn" onClick={() => navigate('/')}>Back home</button>
      </div>
    );
  }
  if (!session) return <div className="page loading-screen"><Orb state="thinking" /><span>Connecting you to the interview room…</span></div>;

  const paused = !!session.pausedAt;
  const clockNow = paused ? new Date(session.pausedAt).getTime() : now;
  const roundElapsed = round?.startedAt ? Math.max(0, clockNow - new Date(round.startedAt).getTime() - (round.pausedMs || 0)) / 1000 : 0;
  const overTime = round && roundElapsed > round.minutes * 60;
  const lastInterviewer = [...transcript].reverse().find((m) => m.from === 'interviewer');
  const active = session.status === 'active';
  const hasEditor = !!round?.editor && active;
  const showEditor = hasEditor && editorOpen;
  const orbState = sending ? 'thinking' : speakingNow ? 'speaking' : 'idle';
  const questionBadge = round && `Question ${Math.max(1, Math.min(round.asked, round.plannedQuestions))} of ${round.plannedQuestions}`;
  const caption = captionsOn && lastInterviewer && !sending ? cleanForSpeech(lastInterviewer.speech || lastInterviewer.text) : '';
  const liveAnswer = speech.listening && speech.interim ? `${input} ${speech.interim}`.trim() : input.trim();
  const canSend = !sending && !paused && (!!input.trim() || codeDirty);
  const repeatLast = () => {
    setSpeakingNow(true);
    speak(lastInterviewer.speech || lastInterviewer.text, {
      ...personaVoice(lastInterviewer.persona),
      onEnd: (info) => { setSpeakingNow(false); openMicAfterSpeech(info); },
    });
  };

  const interviewerTile = round && (
    <InterviewerTile persona={round.persona} state={orbState} badge={showEditor ? null : questionBadge} compact={showEditor}>
      {caption && !showEditor && <p className={`caption ${speakingNow ? 'live' : ''}`}>{caption}</p>}
    </InterviewerTile>
  );
  const selfTile = <SelfTile cameraOn={cameraOn} listening={speech.listening} initial={user?.name?.[0]?.toUpperCase() || 'Y'} pip={!showEditor} />;

  return (
    <div className="page interview">
      <header className="topbar">
        <Brand onClick={() => navigate('/')} />
        <nav className="stepper" aria-label="Rounds">
          {session.rounds.map((r, i) => (
            <div key={r.id} style={{ display: 'contents' }}>
              {i > 0 && <span className="step-line" />}
              <div className={`step-seg ${r.status} ${i === session.current.round && active ? 'current' : ''}`} title={`${r.name} · ${r.status}`}>
                <span className="seg-ic">{r.status === 'done' ? <Check size={10} strokeWidth={3} /> : i + 1}</span>
                <span className="seg-label">{r.name}</span>
              </div>
            </div>
          ))}
        </nav>
        <div className="spacer" />
        {round && active && (
          <div className={`timer ${overTime ? 'over' : ''} ${paused ? 'paused' : ''}`} title={paused ? 'Timer paused' : 'Time in this round'}>
            {paused ? <Pause size={13} /> : <Clock size={13} />}
            {fmt(roundElapsed)}
            <span className="timer-bar"><i style={{ width: `${Math.min(100, (roundElapsed / (round.minutes * 60)) * 100)}%` }} /></span>
            <span className="faint">{round.minutes}m</span>
          </div>
        )}
        <button className="btn icon ghost" onClick={() => { stopSpeaking(); setSpeakingNow(false); setSettings({ ...settings, tts: !settings.tts }); }} title={settings.tts ? 'Mute interviewer' : 'Unmute interviewer'} aria-label={settings.tts ? 'Mute interviewer' : 'Unmute interviewer'}>
          {settings.tts ? <Volume2 size={17} /> : <VolumeX size={17} />}
        </button>
        <ProviderStatus />
      </header>

      <div className={`call ${panelOpen ? 'with-panel' : ''}`}>
        <div className={`call-stage ${showEditor ? 'with-editor' : ''}`}>
          {paused && active && (
            <div className="paused-overlay" role="status">
              <Pause size={28} />
              <div className="paused-title">Interview paused</div>
              <div className="muted small">The timer is stopped. Take your time.</div>
              <button className="btn accent big" onClick={togglePause} disabled={sending}><Play size={16} /> Resume interview</button>
            </div>
          )}
          {error && session && (
            <div className="banner error call-banner">
              <span style={{ flex: 1 }}>{error.message}</span>
              {error.retry && <button className="btn small" onClick={send}>Retry</button>}
              <button className="btn icon small ghost" onClick={() => setError(null)} aria-label="Dismiss"><X size={14} /></button>
            </div>
          )}

          {showEditor ? (
            <>
              <div className="editor-col">
                <ProblemPanel round={round} questionMsg={currentQuestionMsg} open={questionOpen} onToggle={() => setQuestionOpen(!questionOpen)} />
                <Suspense fallback={<div className="editor loading-screen"><span className="faint small">Loading editor…</span></div>}>
                  <CodeEditor
                    value={code}
                    onChange={setCode}
                    language={round.editor.notes ? 'markdown' : language}
                    onLanguageChange={setLanguage}
                    languages={round.editor.languages}
                    runnable={round.editor.runnable || []}
                    notes={!!round.editor.notes}
                    dirty={codeDirty}
                  />
                </Suspense>
              </div>
              <div className="tile-col">
                {interviewerTile}
                {selfTile}
                {captionsOn && (caption || liveAnswer) && (
                  <div className="caption-box">
                    {caption && <p><b className="c-them">{round.persona.name}:</b> {caption}</p>}
                    {liveAnswer && <p><b className="c-you">You:</b> {liveAnswer}</p>}
                  </div>
                )}
              </div>
            </>
          ) : (
            <div className="tile-stage">
              {interviewerTile || <div className="tile iv-tile"><div className="iv-avatar"><Orb state="idle" size="xl" /></div></div>}
              {selfTile}
              {hasEditor && <ProblemPanel round={round} questionMsg={currentQuestionMsg} open={questionOpen} onToggle={() => setQuestionOpen(!questionOpen)} className="floating" />}
              {active && captionsOn && liveAnswer && <p className="caption you">{liveAnswer}</p>}
            </div>
          )}
        </div>

        {panelOpen && (
          <aside className="side-panel" aria-label="Transcript">
            <div className="side-head">
              <h2>Transcript</h2>
              <button className="btn icon small ghost" onClick={() => toggleSetting('transcript', panelOpen)} aria-label="Close transcript"><X size={16} /></button>
            </div>
            <div className="chat" ref={chatRef}>
              {transcript.map((m) => {
                if (m.from === 'system') {
                  return m.kind === 'round_start' ? <div key={m.id} className="divider"><span>{m.text.replace(/ started$/, '')}</span></div> : null;
                }
                const mine = m.from === 'candidate';
                const tag = KIND_TAG[m.kind];
                return (
                  <div key={m.id} className={`msg ${mine ? 'mine' : 'theirs'} ${m.kind || ''}`}>
                    {!mine && <Orb persona={m.persona} size="sm" />}
                    <div className="msg-body">
                      <div className="who">
                        {mine ? <b>You</b> : <b>{m.persona?.name}</b>}
                        {!mine && tag && <span className={`tag ${m.kind}`}>{tag}</span>}
                        {m.kind === 'question' && m.question && m.roundId && (
                          <SaveToWorkbook
                            sessionId={id}
                            roundId={m.roundId}
                            index={m.question.index}
                            saved={savedFor(m.roundId, m.question.index)}
                            onChange={(ids) => setSavedFor(m.roundId, m.question.index, ids)}
                          />
                        )}
                      </div>
                      <div className="bubble"><RichText text={m.text} /></div>
                      {m.code && (
                        <details className="sent-code">
                          <summary><Code size={12} /> Code submitted · {m.language}</summary>
                          <pre className="code-block"><code>{m.code}</code></pre>
                        </details>
                      )}
                      {mine && m.comm && (
                        <div className="comm-meta">
                          <span>{m.comm.mode === 'voice' ? <Mic size={10} /> : null}{m.comm.words} words</span>
                          {m.comm.wpm ? <span>{m.comm.wpm} wpm</span> : null}
                          {m.comm.fillerCount ? <span>{m.comm.fillerCount} filler{m.comm.fillerCount > 1 ? 's' : ''}</span> : null}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
              {sending && (
                <div className="msg theirs">
                  <Orb persona={round?.persona} size="sm" state="thinking" />
                  <div className="msg-body"><div className="who"><b>{round?.persona?.name}</b></div><div className="typing-dots"><i /><i /><i /></div></div>
                </div>
              )}
            </div>
            {active && (
              <div className={`composer glass ${speech.listening ? 'listening' : ''}`}>
                <textarea
                  ref={inputRef}
                  value={speech.listening && speech.interim ? `${input} ${speech.interim}` : input}
                  onChange={(e) => {
                    if (!firstInputAtRef.current) firstInputAtRef.current = Date.now();
                    setInput(e.target.value);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                      e.preventDefault();
                      send();
                    }
                  }}
                  readOnly={speech.listening || paused}
                  rows={2}
                  aria-label="Your answer"
                  placeholder={speech.listening ? 'Listening…' : 'Type instead of speaking…'}
                />
                <div className="composer-bar">
                  {speech.error ? <span className="small error-text">{speech.error}</span> : <span className="composer-hint"><kbd>Ctrl</kbd><kbd>↵</kbd> to send</span>}
                  <div className="spacer" />
                  <button className="btn primary send" onClick={send} disabled={!canSend}>
                    {codeDirty && !input.trim() ? 'Send code' : 'Send'} <ArrowUp size={15} />
                  </button>
                </div>
              </div>
            )}
          </aside>
        )}
      </div>

      {active ? (
        <footer className="call-bar">
          <div className="call-info">
            <b>{round?.name}</b>
            {questionBadge && <span className="muted"> · {questionBadge}</span>}
          </div>
          <div className="call-controls">
            <button className={`cbtn ${paused ? 'lit' : ''}`} onClick={togglePause} disabled={sending} title={paused ? 'Resume interview' : 'Pause interview'} aria-label={paused ? 'Resume interview' : 'Pause interview'} aria-pressed={paused}>
              {paused ? <Play size={19} /> : <Pause size={19} />}
            </button>
            {speech.supported && (
              <button className={`cbtn ${speech.listening ? 'live' : ''}`} onClick={toggleMic} disabled={sending || paused} title={speech.listening ? 'Stop answering by voice' : 'Answer by voice'} aria-label={speech.listening ? 'Stop answering by voice' : 'Answer by voice'}>
                {speech.listening ? <Square size={16} fill="currentColor" /> : <Mic size={20} />}
              </button>
            )}
            <button className={`cbtn ${cameraOn ? '' : 'off'}`} onClick={() => toggleSetting('camera', cameraOn)} title={cameraOn ? 'Turn camera off' : 'Turn camera on'} aria-label={cameraOn ? 'Turn camera off' : 'Turn camera on'}>
              {cameraOn ? <Video size={20} /> : <VideoOff size={20} />}
            </button>
            <button className={`cbtn ${captionsOn ? 'lit' : ''}`} onClick={() => toggleSetting('captions', captionsOn)} title={captionsOn ? 'Hide captions' : 'Show captions'} aria-label={captionsOn ? 'Hide captions' : 'Show captions'} aria-pressed={captionsOn}>
              <Captions size={20} />
            </button>
            {hasEditor && (
              <button className={`cbtn ${editorOpen ? 'lit' : ''}`} onClick={() => setEditorOpen(!editorOpen)} title={editorOpen ? 'Hide editor' : 'Show editor'} aria-label={editorOpen ? 'Hide editor' : 'Show editor'} aria-pressed={editorOpen}>
                <Code size={20} />
              </button>
            )}
            {lastInterviewer && settings.tts && (
              <button className="cbtn" onClick={repeatLast} disabled={speakingNow || sending || paused} title="Repeat the question" aria-label="Repeat the question">
                <Repeat size={19} />
              </button>
            )}
            <button className="cbtn" onClick={() => simpleAction(api.skipQuestion)} disabled={sending || paused} title="Skip question" aria-label="Skip question"><SkipForward size={19} /></button>
            <button className="cbtn" onClick={() => simpleAction(api.skipRound)} disabled={sending || paused} title="End this round" aria-label="End this round"><FastForward size={19} /></button>
            {confirmEnd ? (
              <span className="end-confirm">
                <button className="btn danger" onClick={() => simpleAction(api.end)}>End interview?</button>
                <button className="btn ghost" onClick={() => setConfirmEnd(false)}>Cancel</button>
              </span>
            ) : (
              <button className="cbtn end" onClick={() => setConfirmEnd(true)} disabled={sending} title="End interview" aria-label="End interview"><PhoneOff size={20} /></button>
            )}
          </div>
          <div className="call-right">
            {!panelOpen && (input.trim() || codeDirty) && (
              <button className="btn accent send" onClick={send} disabled={!canSend}>
                {codeDirty && !input.trim() ? 'Send code' : 'Send answer'} <ArrowUp size={15} />
              </button>
            )}
            <button className={`cbtn ${panelOpen ? 'lit' : ''}`} onClick={() => toggleSetting('transcript', panelOpen)} title={panelOpen ? 'Hide transcript' : 'Show transcript'} aria-label={panelOpen ? 'Hide transcript' : 'Show transcript'} aria-pressed={panelOpen}>
              <MessageSquare size={19} />
            </button>
          </div>
        </footer>
      ) : (
        <div className="call-bar done">
          <div className="done-panel glass fade-in">
            <div>
              <div style={{ fontWeight: 600 }}>That's a wrap.</div>
              <div className="muted small">Your interviewers are writing up their feedback…</div>
            </div>
            <button className="btn accent" onClick={() => navigate(`/report/${session.id}`)}>View report <ArrowRight size={15} /></button>
          </div>
        </div>
      )}
    </div>
  );
}
