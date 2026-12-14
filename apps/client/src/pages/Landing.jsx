import { useEffect, useState } from 'react';
import { ArrowRight, Briefcase, RefreshCw, Mic, ShieldCheck, ListChecks, Users, FileText, Shuffle, Video } from 'lucide-react';
import { api } from '../lib/api.js';
import Nav from '../components/Nav.jsx';
import StoryLanding from '../components/story/StoryLanding.jsx';
import { ROLE_ICONS } from '../components/ui.jsx';

const PEER_STEPS = [
  { icon: Users, title: 'Matched by role', body: 'You’re paired with another candidate preparing for the same role, at your level or close to it.' },
  { icon: FileText, title: '10 questions each', body: 'Each of you gets 10 questions written from your own resume: deep-dives, concepts, behavioral, plus a coding, design and debugging problem.' },
  { icon: Shuffle, title: 'Take turns', body: 'One of you interviews for 30 minutes over a live video call, then you swap seats.' },
  { icon: ListChecks, title: 'Marked 0–10', body: 'Your partner marks every answer and leaves notes. You get the full breakdown when the session ends.' },
];

const FACTS = [
  { icon: RefreshCw, title: 'Never loses an answer', body: 'If the interviewer is ever busy, your answer is kept and the interview carries on where you left off.' },
  { icon: Mic, title: 'Voice or text', body: 'Speak your answers in Chrome or Edge. Pace, filler words and hedging are measured from what you say.' },
  { icon: ListChecks, title: 'Per-round rubrics', body: 'Each round type has its own rubric, and a weak core technical round caps the final hiring decision.' },
  { icon: ShieldCheck, title: 'Your data stays yours', body: 'Self-hosted. Your resume and interviews live in your own Postgres database.' },
];

export default function Landing({ navigate, route }) {
  const [roles, setRoles] = useState([]);
  useEffect(() => {
    api.roles().then((d) => setRoles(d.roles)).catch(() => {});
  }, []);

  return (
    <div className="page landing">
      <Nav navigate={navigate} route={route} />

      <StoryLanding navigate={navigate} />

      <section className="facts">
        {FACTS.map((f) => (
          <div className="fact" key={f.title}>
            <span className="role-icon"><f.icon size={17} strokeWidth={1.7} /></span>
            <h3>{f.title}</h3>
            <p className="muted">{f.body}</p>
          </div>
        ))}
      </section>

      <section className="landing-peer">
        <div className="peer-pitch">
          <span className="eyebrow">New · Peer interviews</span>
          <h2 className="serif">Practice with a real person, too.</h2>
          <p className="muted">
            Get matched with another candidate going for the same role and interview each other face to face.
            Sitting in the interviewer’s chair shows you what a strong answer sounds like from the other side.
          </p>
          <div className="peer-pitch-cta">
            <button className="btn accent big" onClick={() => navigate('/signup?next=%2Fconnect')}>
              <Video size={17} /> Find a practice partner
            </button>
            <span className="muted xs">Free · peer-to-peer video · 2 × 30 minutes</span>
          </div>
        </div>
        <div className="card peer-pitch-steps">
          <ol className="peer-steps">
            {PEER_STEPS.map((s) => (
              <li key={s.title}><s.icon size={15} /><div><b>{s.title}</b><span className="muted">{s.body}</span></div></li>
            ))}
          </ol>
        </div>
      </section>

      {roles.length > 0 && (
        <section className="landing-roles">
          <div className="section-head center">
            <span className="eyebrow">Seven loops</span>
            <h2 className="serif">Practice the process your target company runs.</h2>
          </div>
          <div className="role-grid">
            {roles.map((r) => {
              const Icon = ROLE_ICONS[r.id] || Briefcase;
              return (
                <button key={r.id} className="role-card" onClick={() => navigate('/signup')}>
                  <div className="role-icon"><Icon size={19} strokeWidth={1.7} /></div>
                  <div className="role-title">{r.title}</div>
                  <div className="muted small">{r.summary}</div>
                  <div className="faint xs">{r.rounds.length} rounds</div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      <section className="card cta-band">
        <div>
          <h2 className="serif">Your next interview is a rehearsal away.</h2>
          <p className="muted">Create a free account to save your resume, track your scores over time, see where to focus, and swap interviews with other candidates.</p>
        </div>
        <button className="btn accent big" onClick={() => navigate('/signup')}>Start practicing free <ArrowRight size={17} /></button>
      </section>

      <p className="footer">Your resume and interviews stay on your server</p>
    </div>
  );
}
