// The two tiles of the interview room: the AI interviewer (a 3D orb) and the candidate's own camera.
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { MicOff, VideoOff } from 'lucide-react';
import { speechEvents } from '../lib/speech.js';
import { Orb, Wave } from './ui.jsx';

// A pause in the words longer than this (between sentences) stills the orb.
const WORD_GAP_MS = 700;

/**
 * Whether the interviewer is mid-word: true while the voice is speaking words,
 * false in the pauses between sentences. Voices that report no word events count as talking
 * for the whole utterance.
 */
function useMidWord(speaking) {
  const [moving, setMoving] = useState(false);
  useEffect(() => {
    if (!speaking) {
      setMoving(false);
      return;
    }
    let lastWord = 0;
    let gotWords = false;
    setMoving(true);
    const onWord = () => {
      gotWords = true;
      lastWord = Date.now();
      setMoving(true);
    };
    const onStart = () => setMoving(true);
    const onEnd = () => setMoving(false);
    speechEvents.addEventListener('word', onWord);
    speechEvents.addEventListener('start', onStart);
    speechEvents.addEventListener('end', onEnd);
    const t = setInterval(() => {
      if (gotWords && Date.now() - lastWord > WORD_GAP_MS) setMoving(false);
    }, 120);
    return () => {
      clearInterval(t);
      speechEvents.removeEventListener('word', onWord);
      speechEvents.removeEventListener('start', onStart);
      speechEvents.removeEventListener('end', onEnd);
    };
  }, [speaking]);
  return moving;
}

const OrbScene = lazy(() => import('./story/OrbScene.jsx'));

/**
 * The interviewer, shown as the same 3D orb as the landing page: it pulses with each spoken word,
 * spins faster while thinking and floats calmly while listening. state: 'speaking' | 'thinking' | 'idle'.
 * children are overlaid on the tile (captions).
 */
export function InterviewerTile({ persona, state, badge, compact, children }) {
  const talking = useMidWord(state === 'speaking');
  const voiceRef = useRef(false);
  const poseRef = useRef({});
  voiceRef.current = talking;
  poseRef.current = { r: 0.22, fy: compact ? 0 : 0.14, think: state === 'thinking' ? 1 : 0 };
  return (
    <section className={`tile iv-tile ${compact ? 'compact' : ''} ${state}`} aria-label={`Interviewer ${persona?.name || ''}`}>
      <div className="iv-avatar"><Orb persona={persona} state={state} size="xl" /></div>
      <Suspense fallback={null}>
        <OrbScene voiceRef={voiceRef} poseRef={poseRef} />
      </Suspense>
      <div className="tile-name">
        {state === 'speaking' && <Wave />}
        <b>{persona?.name}</b>
        {!compact && <span>{persona?.title}</span>}
      </div>
      {state === 'thinking' && <div className="tile-chip">Thinking…</div>}
      {badge && state !== 'thinking' && <div className="tile-chip faint-chip">{badge}</div>}
      {children}
    </section>
  );
}

/** The candidate's own camera. Video only: the microphone is used by speech recognition. */
export function SelfTile({ cameraOn, listening, initial = 'Y', pip }) {
  const videoRef = useRef(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    if (!cameraOn) return;
    if (!navigator.mediaDevices?.getUserMedia) {
      setError('Camera not supported in this browser');
      return;
    }
    let stream = null;
    let live = true;
    setError(null);
    navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' }, audio: false })
      .then((s) => {
        if (!live) return s.getTracks().forEach((t) => t.stop());
        stream = s;
        if (videoRef.current) videoRef.current.srcObject = s;
      })
      .catch((e) => setError(e.name === 'NotAllowedError' ? 'Camera permission denied' : 'Camera unavailable'));
    return () => {
      live = false;
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [cameraOn]);

  const showVideo = cameraOn && !error;
  return (
    <section className={`tile self-tile ${pip ? 'pip' : ''} ${listening ? 'listening' : ''}`} aria-label="Your camera">
      {showVideo ? <video ref={videoRef} autoPlay muted playsInline /> : (
        <div className="self-off">
          <span className="self-initial">{initial}</span>
          {cameraOn && error && <span className="self-error">{error}</span>}
        </div>
      )}
      <div className="tile-name">
        {listening ? <Wave /> : <MicOff size={12} className="muted-ic" />}
        <b>You</b>
        {!cameraOn && <VideoOff size={12} className="muted-ic" />}
      </div>
    </section>
  );
}
