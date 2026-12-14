// Live parts of a peer interview: the queue stream, the room stream and the WebRTC call.
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api.js';

/** Opens an event stream and closes it on unmount. handlers: { [event]: (data) => void } */
function useEventStream(url, handlers) {
  const ref = useRef(handlers);
  ref.current = handlers;
  useEffect(() => {
    if (!url) return undefined;
    const es = new EventSource(url, { withCredentials: true });
    const names = Object.keys(ref.current).filter((n) => n !== 'error');
    const listeners = names.map((name) => {
      const fn = (e) => ref.current[name]?.(JSON.parse(e.data), es);
      es.addEventListener(name, fn);
      return [name, fn];
    });
    es.onerror = () => ref.current.error?.(es);
    es.onopen = () => ref.current.open?.(es);
    return () => {
      listeners.forEach(([n, fn]) => es.removeEventListener(n, fn));
      es.close();
    };
  }, [url]);
}

/**
 * The matchmaking queue. Waiting is holding the stream open, so `search` = null leaves the queue.
 * Returns { inQueue, since } while waiting.
 */
export function usePeerQueue(search, { onMatched, onFailed }) {
  const [info, setInfo] = useState(null);
  const url = search ? `/api/peer/queue?${new URLSearchParams(search)}` : null;
  useEffect(() => setInfo(null), [url]);
  useEventStream(url, {
    waiting: (d) => setInfo(d),
    matched: (d, es) => {
      es.close();
      onMatched(d);
    },
    failed: (d, es) => {
      es.close();
      onFailed(d);
    },
  });
  return info;
}

/**
 * The room: live session state for this user, partner presence and WebRTC signals.
 * onSignal is called with every signal the partner sends.
 */
export function usePeerRoom(id, onSignal) {
  const [session, setSession] = useState(null);
  const [connected, setConnected] = useState(false);
  const signalRef = useRef(onSignal);
  signalRef.current = onSignal;
  useEventStream(`/api/peer/sessions/${id}/events`, {
    open: () => setConnected(true),
    error: () => setConnected(false),
    state: (s) => {
      setConnected(true);
      // Clock skew: keep the server's notion of "now" for the countdown.
      setSession({ ...s, clockOffset: new Date(s.serverNow).getTime() - Date.now() });
    },
    presence: ({ online }) => setSession((s) => (s ? { ...s, partner: { ...s.partner, online } } : s)),
    signal: (d) => signalRef.current?.(d),
  });
  return { session, connected, setSession };
}

let iceCache = null;
const getIce = () => (iceCache ||= api.peerIce().then((d) => d.iceServers).catch(() => [{ urls: 'stun:stun.l.google.com:19302' }]));

/**
 * Camera + microphone and the peer connection, using the "perfect negotiation" pattern so either
 * side may (re)connect at any time. The connection exists only while `active` and the partner is
 * online; it is rebuilt when the partner comes back.
 *
 * Returns { localStream, remoteStream, micOn, camOn, toggleMic, toggleCam, mediaError, link, handleSignal }.
 * link: 'waiting' | 'connecting' | 'connected' | 'failed'.
 */
export function usePeerCall({ id, active, polite, partnerOnline }) {
  const [localStream, setLocalStream] = useState(null);
  const [mediaSettled, setMediaSettled] = useState(false);
  const [mediaError, setMediaError] = useState(null);
  const [remoteStream, setRemoteStream] = useState(null);
  const [micOn, setMicOn] = useState(true);
  const [camOn, setCamOn] = useState(true);
  const [link, setLink] = useState('waiting');
  const pcRef = useRef(null);
  const pending = useRef([]); // signals that arrived before the connection existed
  const handlerRef = useRef(null);

  // Camera and microphone, for as long as the room is open.
  useEffect(() => {
    if (!active) return undefined;
    let stream = null;
    let live = true;
    const get = async () => {
      if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error('unsupported'), { name: 'NotSupportedError' });
      try {
        return await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true }, video: { width: { ideal: 960 }, height: { ideal: 540 }, facingMode: 'user' } });
      } catch (e) {
        if (e.name === 'NotAllowedError') throw e;
        // No camera (or it is busy): join with audio only.
        const audio = await navigator.mediaDevices.getUserMedia({ audio: true });
        setMediaError('Camera unavailable: joined with audio only.');
        return audio;
      }
    };
    get()
      .then((s) => {
        if (!live) return s.getTracks().forEach((t) => t.stop());
        stream = s;
        setLocalStream(s);
      })
      .catch((e) => live && setMediaError(e.name === 'NotAllowedError'
        ? 'Camera and microphone are blocked. Allow them in the address bar to be seen and heard.'
        : 'No camera or microphone found. You can still see and hear your partner.'))
      .finally(() => live && setMediaSettled(true));
    return () => {
      live = false;
      stream?.getTracks().forEach((t) => t.stop());
      setLocalStream(null);
      setMediaSettled(false);
    };
  }, [active]);

  // The peer connection.
  useEffect(() => {
    if (!active || !partnerOnline || !mediaSettled) {
      setLink('waiting');
      setRemoteStream(null);
      return undefined;
    }
    let closed = false;
    let makingOffer = false;
    let ignoreOffer = false;
    let pc = null;
    const send = (payload) => !closed && api.peerSignal(id, payload).catch(() => {});

    const handle = async ({ description, candidate }) => {
      if (!pc) return pending.current.push({ description, candidate });
      try {
        if (description) {
          const collision = description.type === 'offer' && (makingOffer || pc.signalingState !== 'stable');
          ignoreOffer = !polite && collision;
          if (ignoreOffer) return;
          await pc.setRemoteDescription(description);
          if (description.type === 'offer') {
            await pc.setLocalDescription();
            send({ description: pc.localDescription });
          }
        } else if (candidate !== undefined) {
          try {
            await pc.addIceCandidate(candidate);
          } catch (e) {
            if (!ignoreOffer) throw e;
          }
        }
      } catch (e) {
        console.warn('[peer] signal failed', e);
      }
    };
    handlerRef.current = handle;

    setLink('connecting');
    getIce().then((iceServers) => {
      if (closed) return;
      pc = new RTCPeerConnection({ iceServers });
      pcRef.current = pc;
      const remote = new MediaStream();
      setRemoteStream(remote);
      pc.ontrack = ({ track }) => {
        remote.addTrack(track);
        setRemoteStream(new MediaStream(remote.getTracks())); // new object so <video> re-renders
      };
      pc.onicecandidate = ({ candidate }) => send({ candidate });
      pc.onnegotiationneeded = async () => {
        try {
          makingOffer = true;
          await pc.setLocalDescription();
          send({ description: pc.localDescription });
        } catch (e) {
          console.warn('[peer] offer failed', e);
        } finally {
          makingOffer = false;
        }
      };
      pc.onconnectionstatechange = () => {
        const st = pc.connectionState;
        if (st === 'connected') setLink('connected');
        else if (st === 'failed') {
          setLink('failed');
          pc.restartIce();
        } else if (st === 'connecting' || st === 'new') setLink('connecting');
      };
      if (localStream) localStream.getTracks().forEach((t) => pc.addTrack(t, localStream));
      // Without local media, still ask to receive the partner's audio and video.
      if (!localStream?.getAudioTracks().length) pc.addTransceiver('audio', { direction: 'recvonly' });
      if (!localStream?.getVideoTracks().length) pc.addTransceiver('video', { direction: 'recvonly' });
      const queued = pending.current;
      pending.current = [];
      queued.forEach(handle);
    });

    return () => {
      closed = true;
      handlerRef.current = null;
      pending.current = [];
      pc?.close();
      pcRef.current = null;
    };
  }, [id, active, partnerOnline, mediaSettled, localStream, polite]);

  const handleSignal = useCallback((sig) => {
    if (handlerRef.current) handlerRef.current(sig);
    else pending.current.push(sig);
  }, []);

  const toggle = (kind, set) => () => set((on) => {
    localStream?.getTracks().filter((t) => t.kind === kind).forEach((t) => { t.enabled = !on; });
    return !on;
  });

  return {
    localStream, remoteStream, mediaError, link, handleSignal,
    micOn, camOn,
    hasCamera: !!localStream?.getVideoTracks().length,
    toggleMic: toggle('audio', setMicOn),
    toggleCam: toggle('video', setCamOn),
  };
}
