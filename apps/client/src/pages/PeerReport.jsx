// After a peer interview: the marks and notes your partner gave you, and the ones you gave.
import { useEffect, useState } from 'react';
import { ArrowLeft, Users, Info, MessageSquare, Award, Send, ChevronDown, ChevronUp } from 'lucide-react';
import { api } from '../lib/api.js';
import Nav from '../components/Nav.jsx';
import RichText from '../components/RichText.jsx';
import { scoreTone } from '../components/ui.jsx';

const KIND_LABEL = { resume: 'Resume', concepts: 'Concepts', behavioral: 'Behavioral', coding: 'Coding', design: 'Design', debugging: 'Debugging', scenario: 'Troubleshooting' };

function QuestionRow({ q }) {
  const [open, setOpen] = useState(false);
  return (
    <article className={`peer-report-q ${q.askedAt ? '' : 'skipped'}`}>
      <div className="row between">
        <span className="row gap-sm">
          <span className="peer-q-num">{q.position + 1}</span>
          <span className="tag question">{KIND_LABEL[q.kind] || q.kind}</span>
          {!q.askedAt && <span className="pill small">Not asked</span>}
        </span>
        <span className={`score-chip ${scoreTone(q.score)}`} style={{ width: 44 }}>{q.score ?? '–'}</span>
      </div>
      <div className="peer-q-text"><RichText text={q.text} /></div>
      {q.note && <div className="peer-note"><MessageSquare size={13} /> <span>{q.note}</span></div>}
      {q.keyPoints && (
        <>
          <button className="link xs" onClick={() => setOpen((o) => !o)}>{open ? <ChevronUp size={12} /> : <ChevronDown size={12} />} What a strong answer covers</button>
          {open && <div className="peer-q-key small"><RichText text={q.keyPoints} /></div>}
        </>
      )}
    </article>
  );
}

export default function PeerReport({ id, navigate, route }) {
  const [s, setS] = useState(null);
  const [error, setError] = useState(null);
  const [tab, setTab] = useState('received');

  useEffect(() => {
    api.peerSession(id).then((d) => {
      // Still running: go back to the room.
      if (!['completed', 'abandoned'].includes(d.session.status)) return navigate(`/connect/${id}`);
      setS(d.session);
    }).catch((e) => setError(e.message));
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  const given = s?.partnerQuestions || [];
  const received = s?.myQuestions || [];

  return (
    <div className="page peer-page">
      <Nav navigate={navigate} route={route} />
      <button className="link back-link" onClick={() => navigate('/connect')}><ArrowLeft size={14} /> Connect</button>
      {error && <div className="banner error"><Info size={16} /> {error}</div>}
      {!s && !error && <div className="card skeleton" style={{ height: 240, marginTop: 16 }} />}
      {s && (
        <>
          <header className="wb-hero fade-in">
            <div>
              <span className="eyebrow">Peer interview · {s.roleTitle}</span>
              <h1 className="serif">With {s.partner.name}</h1>
              <p className="muted">{new Date(s.createdAt).toLocaleString()}{s.status === 'abandoned' ? ' · cancelled before it started' : ''}</p>
            </div>
            <button className="btn accent" onClick={() => navigate('/connect')}><Users size={15} /> Find another partner</button>
          </header>

          {s.status === 'completed' && (
            <div className="grid-3 fade-in">
              <div className="card peer-stat"><Award size={18} /><span className={`peer-stat-n ${scoreTone(s.summary?.received)}`}>{s.summary?.received ?? '–'}</span><span className="muted small">Your average mark (out of 10)</span></div>
              <div className="card peer-stat"><Send size={18} /><span className="peer-stat-n">{s.summary?.questionsAsked ?? 0}/{received.length}</span><span className="muted small">Questions you were asked</span></div>
              <div className="card peer-stat"><MessageSquare size={18} /><span className="peer-stat-n">{s.summary?.given ?? '–'}</span><span className="muted small">Average mark you gave</span></div>
            </div>
          )}

          {s.status === 'completed' && (
            <section className="card section fade-in">
              <div className="tabs" style={{ marginTop: 0 }}>
                <button className={tab === 'received' ? 'on' : ''} onClick={() => setTab('received')}>Your answers</button>
                <button className={tab === 'given' ? 'on' : ''} onClick={() => setTab('given')}>Marks you gave {s.partner.name}</button>
              </div>
              <div className="peer-report-list">
                {(tab === 'received' ? received : given).map((q) => <QuestionRow key={q.id} q={q} />)}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
