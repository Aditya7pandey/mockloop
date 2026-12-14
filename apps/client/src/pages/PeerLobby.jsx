// Connect: find another candidate for the same role and interview each other.
import { useEffect, useState } from 'react';
import { Users, Clock, ArrowRight, Info, Shuffle, FileText, ListChecks, Video, X, Loader } from 'lucide-react';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { usePeerQueue } from '../lib/peer.js';
import Nav from '../components/Nav.jsx';
import { ROLE_ICONS, LEVELS, scoreTone } from '../components/ui.jsx';

const STATUS_LABEL = { preparing: 'Starting', ready: 'Waiting to start', half1: 'In progress', half2: 'In progress', completed: 'Completed', abandoned: 'Cancelled' };

function Elapsed({ since }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const s = Math.max(0, Math.floor((now - since) / 1000));
  return <span className="mono">{Math.floor(s / 60)}:{String(s % 60).padStart(2, '0')}</span>;
}

export default function PeerLobby({ navigate, route }) {
  const { user } = useAuth();
  const [roles, setRoles] = useState([]);
  const [roleId, setRoleId] = useState(user.targetRole || user.resume?.suggestedRoles?.[0] || '');
  const [level, setLevel] = useState(user.level || 'junior');
  const [search, setSearch] = useState(null);
  const [error, setError] = useState(null);
  const [history, setHistory] = useState(null);

  useEffect(() => {
    api.roles().then((d) => {
      setRoles(d.roles);
      setRoleId((r) => (d.roles.some((x) => x.id === r) ? r : d.roles[0]?.id || ''));
    }).catch((e) => setError({ error: e.message }));
    api.peerSessions().then((d) => setHistory(d.sessions)).catch(() => setHistory([]));
  }, []);

  const queue = usePeerQueue(search, {
    onMatched: ({ sessionId }) => navigate(`/connect/${sessionId}`),
    onFailed: (d) => {
      setSearch(null);
      setError(d);
    },
  });

  const active = history?.find((s) => ['preparing', 'ready', 'half1', 'half2'].includes(s.status));
  const start = () => {
    setError(null);
    setSearch({ roleId, level });
  };

  return (
    <div className="page peer-page">
      <Nav navigate={navigate} route={route} />
      <header className="wb-hero fade-in">
        <div>
          <span className="eyebrow">Peer interviews</span>
          <h1 className="serif">Connect</h1>
          <p className="muted">Get matched with another candidate preparing for the same role. You take turns: one interviews for 30 minutes using 10 questions written from the other’s resume, then you swap.</p>
        </div>
      </header>

      {!user.resume && (
        <div className="banner warn"><Info size={16} /> Your partner’s questions come from your resume. <button className="link" onClick={() => navigate('/')}>Add your resume</button> before you join.</div>
      )}
      {error && (
        <div className="banner error"><Info size={16} /> {error.error}
          {error.code === 'NO_RESUME' && <button className="link" onClick={() => navigate('/')}>Add resume</button>}
        </div>
      )}
      {active && (
        <div className="banner warn"><Video size={16} /> You have a session with {active.partnerName} that hasn’t finished.
          <button className="btn small" onClick={() => navigate(`/connect/${active.id}`)}>Rejoin <ArrowRight size={13} /></button>
        </div>
      )}

      <div className="peer-grid">
        <section className="card fade-in">
          {search ? (
            <div className="peer-searching">
              <div className="peer-radar"><Users size={26} /></div>
              <h2 className="serif">Finding a partner…</h2>
              <p className="muted">
                {roles.find((r) => r.id === roleId)?.title} · {LEVELS.find((l) => l.id === level)?.label}
                {queue && <> · waiting <Elapsed since={queue.since} /></>}
              </p>
              <p className="muted small">
                {queue?.inQueue > 1 ? `${queue.inQueue - 1} other ${queue.inQueue === 2 ? 'person is' : 'people are'} waiting for this role.` : 'You’re the first one waiting for this role. Keep this tab open.'}
                {' '}After 45 seconds, partners one level away are matched too, then any level.
              </p>
              <button className="btn" onClick={() => setSearch(null)}><X size={15} /> Cancel</button>
            </div>
          ) : (
            <>
              <h3><Users size={16} /> Find a partner</h3>
              <label className="field"><span>Role</span>
                <select value={roleId} onChange={(e) => setRoleId(e.target.value)}>
                  {roles.map((r) => <option key={r.id} value={r.id}>{r.title}</option>)}
                </select>
              </label>
              <div className="field" style={{ marginTop: 14 }}><span>Your level</span>
                <div className="segmented">
                  {LEVELS.map((l) => <button key={l.id} className={level === l.id ? 'on' : ''} onClick={() => setLevel(l.id)}>{l.label}</button>)}
                </div>
              </div>
              <button className="btn accent big peer-go" disabled={!roleId || !user.resume || !!active} onClick={start}>
                Find a partner <ArrowRight size={16} />
              </button>
              <p className="muted xs">Your camera and microphone are used for the call, which is peer-to-peer. Your partner sees your first name, headline and resume during the session.</p>
            </>
          )}
        </section>

        <section className="card fade-in">
          <h3><ListChecks size={16} /> How it works</h3>
          <ol className="peer-steps">
            <li><Users size={15} /><div><b>Matched by role</b><span className="muted">You’re paired with someone preparing for the same role, at your level or close to it.</span></div></li>
            <li><FileText size={15} /><div><b>10 questions each</b><span className="muted">We write 10 questions for each of you from your resume and the role’s question bank: resume deep-dives, concepts, behavioral and a coding, design and debugging problem.</span></div></li>
            <li><Shuffle size={15} /><div><b>Random first interviewer</b><span className="muted">One of you is picked to interview first for 30 minutes, with the other’s resume and questions. Then you swap.</span></div></li>
            <li><Clock size={15} /><div><b>Marked 0–10 per question</b><span className="muted">The interviewer marks each answer and adds notes. You see your marks when the session ends.</span></div></li>
          </ol>
        </section>
      </div>

      <section className="card section fade-in">
        <h3><Clock size={16} /> Past peer interviews</h3>
        {!history && <div className="skeleton" style={{ height: 80 }} />}
        {history?.length === 0 && <p className="muted small">No peer interviews yet.</p>}
        {history?.length > 0 && (
          <div className="peer-history">
            {history.map((s) => {
              const Icon = ROLE_ICONS[s.roleId] || Users;
              const live = ['preparing', 'ready', 'half1', 'half2'].includes(s.status);
              return (
                <button key={s.id} className="peer-history-row" onClick={() => navigate(live ? `/connect/${s.id}` : `/connect/${s.id}/report`)}>
                  <span className="role-icon"><Icon size={15} /></span>
                  <span className="grow"><b>{s.partnerName}</b><span className="muted small"> · {s.roleTitle}</span></span>
                  <span className="muted xs">{new Date(s.createdAt).toLocaleDateString()}</span>
                  <span className={`pill small ${live ? 'accent' : ''}`}>{live && <Loader size={10} />}{STATUS_LABEL[s.status]}</span>
                  <span className={`score-chip ${scoreTone(s.received)}`} style={{ width: 40 }}>{s.received ?? '–'}</span>
                </button>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
