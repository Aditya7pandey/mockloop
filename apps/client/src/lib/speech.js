import { useCallback, useEffect, useRef, useState } from 'react';

const Recognition = typeof window !== 'undefined' ? window.SpeechRecognition || window.webkitSpeechRecognition : null;
export const speechInputSupported = !!Recognition;
export const speechOutputSupported = typeof window !== 'undefined' && 'speechSynthesis' in window;

/**
 * Continuous speech-to-text. Chrome stops recognition after silence, so we restart it
 * while the user still wants to listen. Tracks total speaking time for words-per-minute.
 */
export function useSpeechRecognition({ lang = 'en-US', onText }) {
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState('');
  const [error, setError] = useState(null);
  const recRef = useRef(null);
  const wantRef = useRef(false);
  const startedAtRef = useRef(0);
  const speakingMsRef = useRef(0);
  const onTextRef = useRef(onText);
  onTextRef.current = onText;

  const start = useCallback(() => {
    if (!Recognition || wantRef.current) return;
    setError(null);
    const rec = new Recognition();
    rec.lang = lang;
    rec.continuous = true;
    rec.interimResults = true;
    rec.onresult = (e) => {
      let finalText = '';
      let interimText = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) finalText += r[0].transcript;
        else interimText += r[0].transcript;
      }
      if (finalText) onTextRef.current?.(finalText.trim());
      setInterim(interimText);
    };
    rec.onerror = (e) => {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
        setError('Microphone permission denied.');
        wantRef.current = false;
      } else if (e.error !== 'no-speech' && e.error !== 'aborted') {
        setError(`Speech recognition error: ${e.error}`);
      }
    };
    rec.onend = () => {
      setInterim('');
      if (wantRef.current) {
        try {
          rec.start();
          return;
        } catch {
          /* fall through */
        }
      }
      speakingMsRef.current += Date.now() - startedAtRef.current;
      setListening(false);
    };
    recRef.current = rec;
    wantRef.current = true;
    startedAtRef.current = Date.now();
    rec.start();
    setListening(true);
  }, [lang]);

  const stop = useCallback(() => {
    wantRef.current = false;
    recRef.current?.stop();
  }, []);

  /** Returns seconds spoken since the last reset (including an ongoing session). */
  const takeSpeakingSeconds = useCallback(() => {
    let ms = speakingMsRef.current;
    if (wantRef.current) {
      ms += Date.now() - startedAtRef.current;
      startedAtRef.current = Date.now();
    }
    speakingMsRef.current = 0;
    return Math.round(ms / 1000);
  }, []);

  useEffect(() => () => {
    wantRef.current = false;
    recRef.current?.abort();
  }, []);

  return { listening, interim, error, start, stop, takeSpeakingSeconds, supported: speechInputSupported };
}

function englishVoices() {
  return window.speechSynthesis.getVoices().filter((v) => v.lang?.toLowerCase().startsWith('en'));
}

if (speechOutputSupported) window.speechSynthesis.onvoiceschanged = () => englishVoices();

export function cleanForSpeech(text) {
  return String(text || '')
    .replace(/```[\s\S]*?```/g, ' (code shown on screen) ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/[*#>_]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

// Word-by-word progress of the voice that is speaking. 'word' fires as each word starts (where
// the browser's voice reports it); 'start' and 'end' bracket each utterance. The interviewer
// video listens to these to move its mouth with the speech.
export const speechEvents = new EventTarget();
const emit = (type) => speechEvents.dispatchEvent(new Event(type));

// Voice names that are female or male, across Chrome, Edge, Safari and Windows voices.
export const VOICE_BY_GENDER = {
  female: /female|samantha|zira|susan|karen|moira|tessa|victoria|fiona|veena|serena|aria|jenny|libby|sonia|natasha|hazel|heera|michelle|emma|ava|allison|google us english/i,
  male: /(?<!fe)male|david|mark|daniel|alex|fred|george|guy|ryan|thomas|rishi|ravi|arthur|oliver|christopher|eric|brian|andrew/i,
};

// Identifies the utterance currently allowed to finish. Cancelling (stopSpeaking or a newer
// speak call) replaces it, so a cancelled utterance is never reported as a natural end.
let activeToken = null;

/**
 * onEnd({ natural }) fires once. natural is true only when the utterance played to the end;
 * it is false when it was cancelled or failed.
 */
export function speak(text, { voiceIndex = 0, rate = 1.02, prefer, onEnd } = {}) {
  if (!speechOutputSupported) return onEnd?.({ natural: false });
  const synth = window.speechSynthesis;
  synth.cancel();
  const token = {};
  activeToken = token;
  let done = false;
  const finish = (ok) => {
    if (done) return;
    done = true;
    const natural = ok && activeToken === token;
    if (activeToken === token) activeToken = null;
    onEnd?.({ natural });
  };
  const u = new SpeechSynthesisUtterance(cleanForSpeech(text));
  const voices = englishVoices();
  // prefer: optional RegExp matched against voice names; voiceIndex picks among the matches.
  // With prefer, rotate through the matching voices so two interviewers of the same gender differ.
  const matching = prefer ? voices.filter((v) => prefer.test(v.name)) : [];
  if (matching.length) u.voice = matching[voiceIndex % matching.length];
  else if (voices.length) u.voice = voices[voiceIndex % voices.length];
  u.rate = rate;
  u.onstart = () => { if (activeToken === token) emit('start'); };
  u.onboundary = (e) => { if (activeToken === token && e.name === 'word') emit('word'); };
  u.onend = () => { emit('end'); finish(true); };
  u.onerror = () => { emit('end'); finish(false); };
  synth.speak(u);
}

export function stopSpeaking() {
  if (activeToken) emit('end');
  activeToken = null;
  if (speechOutputSupported) window.speechSynthesis.cancel();
}
