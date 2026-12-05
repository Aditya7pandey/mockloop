// Scroll-driven story for the landing page. One tall section pins a full-screen stage; the
// scroll position through it plays six beats (hook → tension → resume → interview → code →
// verdict). Each beat is a caption plus a scene that animates from the beat's own progress,
// while the 3D interviewer orb moves behind them.
// Without motion (prefers-reduced-motion) the same markup renders as ordinary stacked sections.
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Square, Volume2 } from 'lucide-react';
import { Orb, Wave } from '../ui.jsx';
import './story.css';
import { useScrollProgress, span, easeOut, easeInOut, prefersReducedMotion } from '../../lib/scroll.js';
import { speak, stopSpeaking, speechOutputSupported } from '../../lib/speech.js';

const OrbScene = lazy(() => import('./OrbScene.jsx'));

// Story timeline (fractions of the pinned section). Captions never overlap in time.
const BEATS = [
  { id: 'hook', a: 0, b: 0.12, side: 'left' },
  { id: 'tension', a: 0.13, b: 0.27, side: 'right' },
  { id: 'resume', a: 0.28, b: 0.46, side: 'left' },
  { id: 'interview', a: 0.47, b: 0.65, side: 'right' },
  { id: 'code', a: 0.66, b: 0.82, side: 'left' },
  { id: 'verdict', a: 0.83, b: 1.0, side: 'right' },
];
const FADE = 0.035;

// Chapter rail under the stage: what's coming, and where you are.
const CHAPTERS = [
  { beat: 'tension', label: 'The problem' },
  { beat: 'resume', label: 'Resume' },
  { beat: 'interview', label: 'The loop' },
  { beat: 'code', label: 'Coding' },
  { beat: 'verdict', label: 'Report' },
];

// Pre-rendered with Kokoro (scripts/tts-bench/render-landing.mjs). If you edit MAYA_LINE,
// update the script's copy and re-run it. MAYA_LINE is also the browser-voice fallback.
const MAYA_AUDIO = `${import.meta.env.BASE_URL}voice/maya-intro.mp3`;
const MAYA_LINE = "Hi, I'm Maya. I've read your resume, so let's start with the Kafka pipeline you built. "
  + 'Walk me through why you chose Kafka over a simple queue, and what you would change if traffic grew ten times.';

const show = (el, v) => {
  if (!el) return;
  el.style.opacity = v;
  el.style.visibility = v > 0.001 ? 'visible' : 'hidden';
};

// Scenes ---------------------------------------------------------------------------------------

const PUSHBACK = ['Why that data structure?', 'What if traffic goes 10×?', 'You said “probably”. Are you sure?', 'Can you get it to O(n)?'];

function TensionScene() {
  return (
    <div className="sc-pushback" data-scene="tension">
      {PUSHBACK.map((q, i) => <span className="pb glass" data-pb={i} key={q}>{q}</span>)}
    </div>
  );
}
function updateTension(root, lp) {
  root.querySelectorAll('[data-pb]').forEach((el, i) => {
    const t = easeOut(span(lp, 0.12 + i * 0.1, 0.3 + i * 0.1));
    el.style.opacity = t;
    el.style.transform = `translate3d(0, ${(1 - t) * 18 - lp * 14}px, 0) scale(${0.94 + t * 0.06})`;
  });
}

const SKILLS = ['Go', 'Redis', 'Kafka', 'Docker', 'AWS', 'React', 'PostgreSQL'];

function ResumeScene() {
  return (
    <div className="sc sc-resume glass" data-scene="resume">
      <div className="doc" data-doc>
        <div className="doc-head">
          <b>Priya Sharma</b>
          <span>Backend Engineer · Bengaluru</span>
        </div>
        <div className="doc-sec">Experience</div>
        <div className="doc-row"><b>SDE II · Acme Pay</b><span>2022 – now</span></div>
        <ul>
          <li>Cut checkout p99 from 400 ms to 90 ms with a <mark>Redis</mark> read-through cache</li>
          <li>Built a <mark>Kafka</mark> pipeline in <mark>Go</mark> processing 2M events a day</li>
          <li>Moved 14 services to <mark>Docker</mark> on <mark>AWS</mark> ECS</li>
        </ul>
        <div className="doc-sec">Projects</div>
        <div className="doc-row"><span>Realtime order tracker · <mark>React</mark>, <mark>PostgreSQL</mark></span></div>
        <div className="scanline" data-scan />
      </div>
      <div className="sc-chips">
        <span className="sc-label">Detected skills</span>
        <div className="chips">{SKILLS.map((s, i) => <span className="chip static" data-chip={i} key={s}>{s}</span>)}</div>
      </div>
      <div className="sc-foot" data-suggest>Suggested loop <b>Software Engineer · Mid</b> <span className="faint">6 rounds</span></div>
    </div>
  );
}
function updateResume(root, lp) {
  const scan = span(lp, 0.06, 0.42);
  const scanEl = root.querySelector('[data-scan]');
  scanEl.style.transform = `translate3d(0, ${scan * 100}%, 0)`;
  scanEl.style.opacity = scan > 0 && scan < 1 ? 1 : 0;
  const doc = root.querySelector('[data-doc]');
  const h = doc.offsetHeight || 1;
  root.querySelectorAll('mark').forEach((m) => m.classList.toggle('lit', m.offsetTop / h < scan + 0.02));
  root.querySelectorAll('[data-chip]').forEach((el, i) => {
    const t = easeOut(span(lp, 0.36 + i * 0.045, 0.5 + i * 0.045));
    el.style.opacity = t;
    el.style.transform = `translate3d(0, ${(1 - t) * -26}px, 0) scale(${0.8 + t * 0.2})`;
  });
  const s = easeOut(span(lp, 0.72, 0.84));
  const sug = root.querySelector('[data-suggest]');
  sug.style.opacity = s;
  sug.style.transform = `translate3d(0, ${(1 - s) * 10}px, 0)`;
}

function ChatScene() {
  return (
    <div className="sc sc-chat glass" data-scene="interview">
      <div className="sc-bar">
        <Orb persona={{ name: 'Maya', voiceIndex: 0 }} state="speaking" size="sm" />
        <div><b>Maya</b> <span className="muted">· Hiring manager</span></div>
        <span className="pill small"><span className="dot live good" /> Live</span>
      </div>
      <div className="sc-msgs">
        <div className="cm ai" data-m="0">Your resume says checkout p99 fell from 400 ms to 90 ms. Walk me through what changed.</div>
        <div className="cm me" data-m="1">
          <div className="cm-voice"><Wave /> Voice answer</div>
          “We put a read-through Redis cache in front of the orders service, keyed by cart ID, with a 60-second TTL…”
          <div className="cm-meta">0:14 · 132 wpm · 0 fillers</div>
        </div>
        <div className="typing-dots" data-m="2"><i /><i /><i /></div>
        <div className="cm ai" data-m="3">
          <span className="tag counter">Counter-question</span>
          Right after a deploy the cache is cold. What happens to p99 then, and how would you protect it?
        </div>
      </div>
    </div>
  );
}
function updateChat(root, lp) {
  const windows = [[0.06, 0.16], [0.26, 0.36], [0.44, 0.5], [0.56, 0.66]];
  root.querySelectorAll('[data-m]').forEach((el) => {
    const i = +el.dataset.m;
    const [a, b] = windows[i];
    let t = easeOut(span(lp, a, b));
    if (i === 2) t *= 1 - span(lp, 0.55, 0.58); // typing dots give way to the counter-question
    el.style.opacity = t;
    el.style.transform = `translate3d(0, ${(1 - t) * 14}px, 0)`;
    el.style.display = i === 2 && t <= 0.001 ? 'none' : '';
  });
}

// Debugging scene: a real async bug, typed in, flagged, then fixed.
const CODE = [
  [['k', 'async function '], ['f', 'orderTotal'], ['', '(order) {']],
  [['', '  '], ['k', 'let'], ['', ' total = '], ['n', '0'], ['', ';']],
  [['', '  order.items.'], ['f', 'forEach'], ['', '('], ['k', 'async'], ['', ' (item) => {']],
  [['', '    '], ['k', 'const'], ['', ' product = '], ['k', 'await'], ['', ' db.products.'], ['f', 'find'], ['', '(item.id);']],
  [['', '    total += product.price * item.qty;']],
  [['', '  });']],
  [['', '  '], ['k', 'return'], ['', ' total;']],
  [['', '}']],
];
const FIXED = {
  2: [['', '  '], ['k', 'for'], ['', ' ('], ['k', 'const'], ['', ' item '], ['k', 'of'], ['', ' order.items) {']],
  5: [['', '  }']],
};
const Line = ({ tokens }) => tokens.map(([c, t], i) => <span key={i} className={c ? `t-${c}` : undefined}>{t}</span>);

function CodeScene() {
  return (
    <div className="sc sc-code glass" data-scene="code">
      <div className="sc-bar">
        <span className="dots"><i /><i /><i /></span>
        <span className="mono xs muted">checkout/total.js</span>
        <span className="pill small">Debugging round</span>
      </div>
      <pre className="code">
        {CODE.map((tokens, i) => (
          <div className="ln" data-ln={i} key={i}>
            <span className="ln-n">{i + 1}</span>
            <span className="ln-code">
              <span className="ln-a"><Line tokens={tokens} /></span>
              {FIXED[i] && <span className="ln-b"><Line tokens={FIXED[i]} /></span>}
            </span>
          </div>
        ))}
      </pre>
      <div className="sc-note" data-note>forEach doesn’t wait for async callbacks, so the function returns 0.</div>
      <div className="sc-out mono">
        <span className="faint">›</span> orderTotal(cart) <b data-out className="ok">148.50</b>
        <span className="sc-pass" data-pass>✓ 3 tests passed</span>
      </div>
    </div>
  );
}
function updateCode(root, lp) {
  const lines = root.querySelectorAll('[data-ln]');
  lines.forEach((el, i) => {
    const t = span(lp, 0.04 + i * 0.045, 0.09 + i * 0.045);
    el.querySelector('.ln-code').style.clipPath = `inset(0 ${(1 - t) * 100}% 0 0)`;
  });
  const flag = span(lp, 0.46, 0.52);
  const fixed = span(lp, 0.66, 0.72);
  for (const i of [2, 5]) {
    const el = lines[i];
    el.classList.toggle('bug', flag > 0.5 && fixed < 0.5);
    el.classList.toggle('fix', fixed >= 0.5);
    el.querySelector('.ln-a').style.opacity = 1 - fixed;
    el.querySelector('.ln-b').style.opacity = fixed;
  }
  const note = root.querySelector('[data-note]');
  const n = easeOut(flag) * (1 - span(lp, 0.62, 0.68));
  note.style.opacity = n;
  note.style.transform = `translate3d(0, ${(1 - n) * 8}px, 0)`;
  const pass = span(lp, 0.76, 0.84);
  root.querySelector('[data-out]').textContent = pass > 0.3 ? '148.50' : '0';
  root.querySelector('[data-out]').classList.toggle('ok', pass > 0.3);
  root.querySelector('[data-pass]').style.opacity = easeOut(pass);
}

const RUBRIC = [['Problem solving', 7.8], ['Communication', 7.1], ['Code quality', 6.9], ['Testing', 6.2]];
const RING = 2 * Math.PI * 52;

function VerdictScene() {
  return (
    <div className="sc sc-verdict glass" data-scene="verdict">
      <div className="vd-top">
        <svg width="132" height="132" viewBox="0 0 132 132" className="vd-ring">
          <defs>
            <linearGradient id="vd-g" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#ffffff" stopOpacity="0.9" />
              <stop offset="100%" stopColor="#4ade80" />
            </linearGradient>
          </defs>
          <circle cx="66" cy="66" r="52" className="ring-bg" strokeWidth="8" />
          <circle cx="66" cy="66" r="52" fill="none" stroke="url(#vd-g)" strokeWidth="8" strokeLinecap="round"
            strokeDasharray={RING} strokeDashoffset={RING * (1 - 0.74)} transform="rotate(-90 66 66)" data-ring />
          <text x="66" y="64" textAnchor="middle" dominantBaseline="middle" className="ring-num" fontSize="38" data-num>7.4</text>
          <text x="66" y="92" textAnchor="middle" className="ring-den" fontSize="10.5">out of 10</text>
        </svg>
        <div>
          <span className="eyebrow">Hiring committee</span>
          <div className="verdict good" data-verdict><span className="dot" /> Hire</div>
          <div className="muted xs">Software Engineer · Mid · 6 rounds</div>
        </div>
      </div>
      <div className="vd-bars">
        {RUBRIC.map(([label, v], i) => (
          <div className="bar-row" key={label}>
            <span className="bar-label">{label}</span>
            <div className="bar"><div className={`vd-fill ${v >= 7 ? 'good' : 'warn'}`} data-bar={i} data-v={v} style={{ transform: `scaleX(${v / 10})` }} /></div>
            <span className="bar-val" data-bv={i}>{v.toFixed(1)}</span>
          </div>
        ))}
      </div>
      <div className="vd-foot"><span className="faint">Study plan</span> Cold-start caching · Edge-case tests · Quantify impact</div>
    </div>
  );
}
function updateVerdict(root, lp) {
  const r = easeInOut(span(lp, 0.08, 0.5));
  root.querySelector('[data-ring]').style.strokeDashoffset = RING * (1 - 0.74 * r);
  root.querySelector('[data-num]').textContent = (7.4 * r).toFixed(1);
  root.querySelectorAll('[data-bar]').forEach((el, i) => {
    const t = easeOut(span(lp, 0.22 + i * 0.07, 0.42 + i * 0.07));
    const v = +el.dataset.v;
    el.style.transform = `scaleX(${(v / 10) * t})`;
    root.querySelector(`[data-bv="${i}"]`).textContent = (v * t).toFixed(1);
  });
  const v = easeOut(span(lp, 0.52, 0.62));
  const vd = root.querySelector('[data-verdict]');
  vd.style.opacity = v;
  vd.style.transform = `scale(${0.9 + v * 0.1})`;
}

const UPDATERS = { tension: updateTension, resume: updateResume, interview: updateChat, code: updateCode, verdict: updateVerdict };

// Story ----------------------------------------------------------------------------------------

export default function StoryLanding({ navigate }) {
  const motion = useMemo(() => !prefersReducedMotion(), []);
  const section = useRef(null);
  const content = useRef(null);
  const progress = useRef(0);
  const voiceRef = useRef(false);
  const [voice, setVoice] = useState(false);

  const audioRef = useRef(null);

  const getAudio = () => {
    if (!audioRef.current) {
      const a = new Audio(MAYA_AUDIO);
      a.preload = 'auto';
      audioRef.current = a;
    }
    return audioRef.current;
  };
  const voiceDone = () => {
    voiceRef.current = false;
    setVoice(false);
  };
  const stopVoice = () => {
    if (!voiceRef.current) return;
    voiceRef.current = false;
    const a = audioRef.current;
    if (a) {
      a.pause();
      a.currentTime = 0;
    }
    stopSpeaking();
    setVoice(false);
  };
  // Browser voice, used only if the Kokoro clip can't play.
  const speakFallback = () => {
    if (!speechOutputSupported) return voiceDone();
    speak(MAYA_LINE, {
      voiceIndex: 0,
      prefer: /female|samantha|zira|aria|jenny|libby|sonia|google uk english female|google us english/i,
      rate: 1,
      onEnd: voiceDone,
    });
  };
  const toggleVoice = () => {
    if (voiceRef.current) return stopVoice();
    voiceRef.current = true;
    setVoice(true);
    const a = getAudio();
    a.onended = voiceDone;
    a.currentTime = 0;
    // Rejects if the file fails to load or decode; also on pause() before playback starts,
    // which is a user stop (voiceRef already false), so no fallback then.
    a.play().catch(() => {
      if (voiceRef.current) speakFallback();
    });
  };
  useEffect(() => () => {
    audioRef.current?.pause();
    if (voiceRef.current) stopSpeaking();
  }, []);

  const goTo = (beatId) => {
    const root = section.current;
    const beat = BEATS.find((b) => b.id === beatId);
    if (!root || !beat) return;
    const travel = root.offsetHeight - window.innerHeight;
    const top = root.getBoundingClientRect().top + window.scrollY;
    window.scrollTo({ top: top + travel * (beat.a + FADE + 0.02), behavior: 'smooth' });
  };

  const onProgress = (p) => {
    progress.current = p;
    const root = section.current;
    if (!root) return;
    for (const beat of BEATS) {
      const el = root.querySelector(`[data-beat="${beat.id}"]`);
      const fadeIn = beat.a === 0 ? 1 : span(p, beat.a, beat.a + FADE);
      const fadeOut = beat.b === 1 ? 1 : 1 - span(p, beat.b - FADE, beat.b);
      const o = Math.min(fadeIn, fadeOut);
      show(el, o);
      if (o <= 0.001) continue;
      const enter = 1 - fadeIn;
      const leave = 1 - fadeOut;
      el.querySelector('.beat-copy').style.transform = `translate3d(0, ${enter * 26 - leave * 26}px, 0)`;
      const vis = el.querySelector('.beat-visual');
      vis.style.transform = `translate3d(0, ${enter * 40 - leave * 30}px, 0) scale(${1 - enter * 0.04 - leave * 0.03})`;
      UPDATERS[beat.id]?.(el, span(p, beat.a, beat.b));
    }
    root.querySelector('.story-word').style.transform = `translate3d(${-p * 38}%, 0, 0)`;
    root.querySelector('.scroll-hint').style.opacity = 1 - span(p, 0.01, 0.05);
    const at = BEATS.findLastIndex((b) => p >= b.a - FADE / 2) - 1; // -1 while on the hook
    root.querySelectorAll('[data-chapter]').forEach((el, i) => {
      el.classList.toggle('on', i === at);
      el.classList.toggle('past', i < at);
    });
    if (p > BEATS[0].b) stopVoice();
  };
  useScrollProgress(section, onProgress, { enabled: motion, smooth: 0.11 });

  // Paint the first frame before any scroll so nothing opens blank.
  useEffect(() => {
    if (motion) onProgress(0);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const cta = (
    <div className="hero-cta left">
      <button className="btn accent big" onClick={() => navigate('/signup')}>Start practicing free <ArrowRight size={17} /></button>
      <button className="btn big ghost" onClick={() => navigate('/login')}>I have an account</button>
    </div>
  );

  return (
    <section className={`story ${motion ? 'on' : 'static'}`} ref={section} aria-label="How MockLoop works">
      <div className="story-stage">
        <div className="story-bg" aria-hidden>
          <div className="story-glow" />
          <div className="story-word serif">interview</div>
          {motion && (
            <Suspense fallback={null}>
              <OrbScene progressRef={progress} contentRef={content} voiceRef={voiceRef} />
            </Suspense>
          )}
        </div>

        <div className="story-content" ref={content}>
          <article className="beat side-left" data-beat="hook">
            <div className="beat-copy">
              <span className="eyebrow">AI mock interviews · 7 real hiring loops</span>
              <h1 className="serif">Rehearse the interview <em className="grad-text">before it counts.</em></h1>
              <p className="lead">Upload your resume, pick a role, and sit a full loop with interviewers who listen, push back, and score how well you think and explain.</p>
              {cta}
            </div>
            <div className="beat-visual">
              <div className="orb-fallback" aria-hidden />
              <button type="button" className={`listening glass voice-btn ${voice ? 'speaking' : ''}`} onClick={toggleVoice}
                onPointerEnter={getAudio} onFocus={getAudio} aria-pressed={voice}
                aria-label={voice ? 'Stop Maya' : 'Hear Maya ask a question'}>
                <span className="voice-icon">{voice ? <Square size={11} fill="currentColor" /> : <Volume2 size={14} />}</span>
                <Wave />
                <span>{voice ? 'Maya is speaking…' : 'Hear Maya ask a question'}</span>
              </button>
            </div>
          </article>

          <article className="beat side-right" data-beat="tension">
            <div className="beat-copy">
              <span className="eyebrow">The problem</span>
              <h2 className="serif">Flashcards don’t push back.</h2>
              <p>Real interviewers ask why, change the constraints, and notice when you hedge. Memorised answers fall apart on the second question.</p>
            </div>
            <div className="beat-visual"><TensionScene /></div>
          </article>

          <article className="beat side-left" data-beat="resume">
            <div className="beat-copy">
              <span className="eyebrow">01 · Resume</span>
              <h2 className="serif">It reads your resume first.</h2>
              <p>Your projects become the questions. Built a Kafka pipeline? Expect to defend it, the way a real panel would.</p>
            </div>
            <div className="beat-visual"><ResumeScene /></div>
          </article>

          <article className="beat side-right" data-beat="interview">
            <div className="beat-copy">
              <span className="eyebrow">02 · The loop</span>
              <h2 className="serif">It listens, then digs deeper.</h2>
              <p>Answer by voice or text. Every answer gets a follow-up or a counter-question, and the interviewer only moves on when you’ve shown your reasoning.</p>
            </div>
            <div className="beat-visual"><ChatScene /></div>
          </article>

          <article className="beat side-left" data-beat="code">
            <div className="beat-copy">
              <span className="eyebrow">03 · Coding & debugging</span>
              <h2 className="serif">Real bugs, not puzzles.</h2>
              <p>Debugging rounds hand you production-style code with a real defect. Reproduce it, find the root cause, explain the fix.</p>
            </div>
            <div className="beat-visual"><CodeScene /></div>
          </article>

          <article className="beat side-right" data-beat="verdict">
            <div className="beat-copy">
              <span className="eyebrow">04 · Report</span>
              <h2 className="serif">A verdict you can act on.</h2>
              <p>Rubric scores for every round, a read on your pace, fillers and clarity, and a study plan for what to fix before the real thing.</p>
            </div>
            <div className="beat-visual"><VerdictScene /></div>
          </article>
        </div>

        <div className="story-foot">
          <div className="scroll-hint" aria-hidden><span className="mouse"><i /></span> Scroll to watch a full mock interview play out</div>
          <nav className="story-rail" aria-label="Story chapters">
            {CHAPTERS.map((c, i) => (
              <button type="button" key={c.beat} data-chapter={i} onClick={() => goTo(c.beat)}>
                <span className="rail-n">0{i + 1}</span>{c.label}
              </button>
            ))}
          </nav>
        </div>
      </div>
    </section>
  );
}
