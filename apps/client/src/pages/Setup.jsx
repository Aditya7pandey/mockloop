import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Upload, ClipboardPaste, ArrowRight, X, Check, Briefcase, Folder, ChevronRight, Info, Mic, Keyboard,
  Layers, Clock, History, Loader,
} from 'lucide-react';
import { api } from '../lib/api.js';
import { speechInputSupported } from '../lib/speech.js';
import { useAuth } from '../lib/auth.jsx';
import Nav from '../components/Nav.jsx';
import { ROLE_ICONS, ROUND_ICONS, ROUND_LABEL, LEVELS, scoreTone } from '../components/ui.jsx';

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}

function guessLevel(profile) {
  if (profile?.seniorityGuess) return profile.seniorityGuess;
  const y = profile?.totalYearsExperience;
  if (y == null) return 'junior';
  if (y < 1) return 'intern';
  if (y < 2.5) return 'junior';
  if (y < 5) return 'mid';
  return 'senior';
}

export default function Setup({ navigate, route, settings, setSettings }) {
  const { user, update } = useAuth();
  const [roles, setRoles] = useState([]);
  const [profile, setProfile] = useState(() => (user.resume ? { ...user.resume, name: user.resume.name || user.name } : null));
  const [parsing, setParsing] = useState(false);
  const [drag, setDrag] = useState(false);
  const [pasteMode, setPasteMode] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [roleId, setRoleId] = useState(() => user.targetRole || (user.resume?.suggestedRoles?.[0] ?? null));
  const [level, setLevel] = useState(() => user.level || (user.resume ? guessLevel(user.resume) : 'junior'));
  const userPicked = useRef(false); // only auto-scroll after the user chooses a role
  const [selectedRounds, setSelectedRounds] = useState([]);
  const [mode, setMode] = useState('standard');
  const [error, setError] = useState(null);
  const [starting, setStarting] = useState(false);
  const [history, setHistory] = useState([]);
  const [newSkill, setNewSkill] = useState('');

  useEffect(() => {
    api.roles().then((d) => setRoles(d.roles)).catch((e) => setError(e.message));
    api.sessions().then((d) => setHistory(d.sessions.slice(0, 5))).catch(() => {});
  }, []);

  const role = useMemo(() => roles.find((r) => r.id === roleId), [roles, roleId]);

  useEffect(() => {
    if (!role) return;
    setSelectedRounds(role.rounds.filter((r) => !r.defaultLevels || r.defaultLevels.includes(level)).map((r) => r.id));
  }, [role, level]);

  useEffect(() => {
    if (role && userPicked.current) document.getElementById('step-loop')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [roleId]); // eslint-disable-line react-hooks/exhaustive-deps

  async function parse(fn) {
    setError(null);
    setParsing(true);
    try {
      const { profile: p } = await fn();
      setProfile(p);
      if (!user.level) setLevel(guessLevel(p));
      if (!user.targetRole && p.suggestedRoles?.[0]) setRoleId(p.suggestedRoles[0]);
      setPasteMode(false);
      update({ resume: p }).catch(() => {}); // remember it for next time
    } catch (e) {
      setError(e.message);
    } finally {
      setParsing(false);
    }
  }
  const handleFile = (file) => file && parse(() => api.parseResumeFile(file));

  async function start() {
    setStarting(true);
    setError(null);
    if (profile?.parsedWith !== 'none' && JSON.stringify(profile) !== JSON.stringify(user.resume)) update({ resume: profile }).catch(() => {});
    try {
      const { session } = await api.createSession({
        profile,
        roleId,
        level,
        roundIds: role.rounds.map((r) => r.id).filter((id) => selectedRounds.includes(id)),
        candidateName: profile?.name || user.name,
        questionsMode: mode,
      });
      navigate(`/interview/${session.id}`);
    } catch (e) {
      setError(e.message);
      setStarting(false);
    }
  }

  const chosen = role ? role.rounds.filter((r) => selectedRounds.includes(r.id)) : [];
  const minutes = chosen.reduce((n, r) => n + (mode === 'quick' ? Math.ceil(r.minutes / 2) : r.minutes), 0);
  const questionCount = chosen.reduce((n, r) => n + (mode === 'quick' ? 1 : r.questions[level]), 0);

  return (
    <div className="page setup">
      <Nav navigate={navigate} route={route} />

      <section className="greet fade-in">
        <span className="eyebrow">{greeting()}, {user.name.split(' ')[0]}</span>
        <h1 className="serif">Set up your <em className="grad-text">next interview.</em></h1>
        <p className="muted">{user.resume ? 'Your saved resume is loaded. Pick a role and the rounds you want to practice.' : 'Add your resume, pick a role, and choose the rounds you want to practice.'}</p>
      </section>

      {error && <div className="banner error"><Info size={16} /> {error}</div>}

      <div className="flow">
        {/* Step 1 ------------------------------------------------------------------ */}
        <section className={`card step fade-in ${profile ? 'done' : ''}`}>
          <div className="step-head">
            <div className="step-n">{profile ? <Check size={16} /> : '1'}</div>
            <div>
              <h2>Your resume</h2>
              <p>Interviewers read it before you walk in, and they'll ask about your real projects.</p>
            </div>
          </div>

          {!profile ? (
            <>
              <label
                className={`dropzone ${parsing ? 'busy' : ''} ${drag ? 'drag' : ''}`}
                onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
                onDragLeave={() => setDrag(false)}
                onDrop={(e) => { e.preventDefault(); setDrag(false); handleFile(e.dataTransfer.files?.[0]); }}
              >
                <input type="file" accept=".pdf,.docx,.txt,.md" hidden onChange={(e) => handleFile(e.target.files?.[0])} />
                <div className="dz-icon">{parsing ? <Loader size={22} className="spin" /> : <Upload size={22} />}</div>
                <strong>{parsing ? 'Reading your resume…' : 'Drop your resume here, or click to browse'}</strong>
                <span className="muted small">PDF, DOCX or TXT · parsed locally on your server</span>
              </label>
              <div className="alt-actions">
                <button className="link" onClick={() => setPasteMode((m) => !m)}><ClipboardPaste size={13} /> {pasteMode ? 'Cancel paste' : 'Paste text instead'}</button>
                <button className="link" onClick={() => setProfile({ name: '', skills: [], experience: [], projects: [], parsedWith: 'none' })}>Continue without a resume</button>
              </div>
              {pasteMode && (
                <div className="paste fade-in">
                  <textarea rows={8} value={pasteText} onChange={(e) => setPasteText(e.target.value)} placeholder="Paste your resume text…" />
                  <div><button className="btn" disabled={parsing || pasteText.trim().length < 50} onClick={() => parse(() => api.parseResumeText(pasteText))}>{parsing ? 'Parsing…' : 'Parse resume'}</button></div>
                </div>
              )}
            </>
          ) : (
            <div className="profile fade-in">
              {profile.parseWarning && <div className="banner warn"><Info size={16} /> {profile.parseWarning}</div>}
              <div className="profile-top">
                <div className="monogram">{(profile.name || '?')[0]}</div>
                <div style={{ display: 'grid', gap: 2 }}>
                  <input className="name-input" value={profile.name || ''} onChange={(e) => setProfile({ ...profile, name: e.target.value })} placeholder="Your name" />
                  <span className="muted small">{profile.headline || 'Add skills below so interviewers can tailor questions'}</span>
                </div>
                <div className="spacer" />
                <button className="btn small ghost" onClick={() => setProfile(null)}><Upload size={13} /> Replace</button>
              </div>
              <div className="chips">
                {profile.skills.map((s) => (
                  <span className="chip" key={s}>
                    {s}
                    <button onClick={() => setProfile({ ...profile, skills: profile.skills.filter((x) => x !== s) })} aria-label={`Remove ${s}`}><X size={12} /></button>
                  </span>
                ))}
                <form onSubmit={(e) => { e.preventDefault(); if (newSkill.trim()) setProfile({ ...profile, skills: [...profile.skills, newSkill.trim()] }); setNewSkill(''); }}>
                  <input className="chip-input" value={newSkill} onChange={(e) => setNewSkill(e.target.value)} placeholder="+ Add skill" />
                </form>
              </div>
              {(profile.experience?.length > 0 || profile.projects?.length > 0) && (
                <details className="resume-details">
                  <summary><ChevronRight size={14} /> What your interviewers will see · {profile.experience?.length || 0} roles, {profile.projects?.length || 0} projects</summary>
                  <ul>
                    {profile.experience?.map((e, i) => <li key={`e${i}`}><Briefcase size={13} /><span><strong>{e.title}</strong> · {e.company} <span className="faint">{e.duration}</span></span></li>)}
                    {profile.projects?.map((p, i) => <li key={`p${i}`}><Folder size={13} /><span><strong>{p.name}</strong> - {p.description}</span></li>)}
                  </ul>
                </details>
              )}
            </div>
          )}
        </section>

        {/* Step 2 ------------------------------------------------------------------ */}
        <section className={`card step ${!profile ? 'disabled' : ''} ${role ? 'done' : ''}`}>
          <div className="step-head">
            <div className="step-n">{role ? <Check size={16} /> : '2'}</div>
            <div>
              <h2>Target role</h2>
              <p>Each role runs the loop companies actually use for it.</p>
            </div>
          </div>
          <div className="role-grid">
            {roles.map((r) => {
              const Icon = ROLE_ICONS[r.id] || Briefcase;
              const active = roleId === r.id;
              return (
                <button key={r.id} className={`role-card ${active ? 'active' : ''}`} onClick={() => { userPicked.current = true; setRoleId(r.id); }} disabled={!profile}>
                  <div className="role-icon"><Icon size={19} strokeWidth={1.7} /></div>
                  <div className="role-title">{r.title}</div>
                  <div className="muted small">{r.summary}</div>
                  {active ? <span className="role-check"><Check size={13} strokeWidth={3} /></span>
                    : profile?.suggestedRoles?.includes(r.id) && <span className="pill small accent">Fits resume</span>}
                </button>
              );
            })}
          </div>
        </section>

        {/* Step 3 ------------------------------------------------------------------ */}
        {role && profile && (
          <section className="card step fade-in" id="step-loop" style={{ scrollMarginTop: 80 }}>
            <div className="step-head">
              <div className="step-n">3</div>
              <div>
                <h2>Your interview loop</h2>
                <p>{role.title}. Toggle rounds to focus your practice.</p>
              </div>
            </div>

            <div className="process"><Info size={16} /><span><strong style={{ color: 'var(--text)' }}>How companies run it. </strong>{role.process}</span></div>

            <div className="settings-grid">
              <label className="field">
                <span>Level</span>
                <select value={level} onChange={(e) => setLevel(e.target.value)}>
                  {LEVELS.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
                </select>
              </label>
              <div className="field">
                <span>Length</span>
                <div className="segmented">
                  <button className={mode === 'standard' ? 'on' : ''} onClick={() => setMode('standard')}>Full loop</button>
                  <button className={mode === 'quick' ? 'on' : ''} onClick={() => setMode('quick')}>Quick practice</button>
                </div>
              </div>
              <div className="field">
                <span>Answer by</span>
                <div className="segmented">
                  <button className={settings.voice ? 'on' : ''} disabled={!speechInputSupported} title={speechInputSupported ? '' : 'Needs Chrome or Edge'} onClick={() => setSettings({ ...settings, voice: true })}><Mic size={13} /> Voice</button>
                  <button className={!settings.voice ? 'on' : ''} onClick={() => setSettings({ ...settings, voice: false })}><Keyboard size={13} /> Text</button>
                </div>
              </div>
              {settings.voice && (
                <label className="field">
                  <span>Speech accent</span>
                  <select value={settings.lang} onChange={(e) => setSettings({ ...settings, lang: e.target.value })}>
                    <option value="en-US">English (US)</option>
                    <option value="en-IN">English (India)</option>
                    <option value="en-GB">English (UK)</option>
                    <option value="en-AU">English (Australia)</option>
                  </select>
                </label>
              )}
              <label className="switch" style={{ paddingBottom: 8 }}>
                <input type="checkbox" checked={settings.tts} onChange={(e) => setSettings({ ...settings, tts: e.target.checked })} />
                <i /> Interviewer speaks aloud
              </label>
            </div>

            <ol className="timeline">
              {role.rounds.map((r) => {
                const on = selectedRounds.includes(r.id);
                const Icon = ROUND_ICONS[r.type] || Layers;
                const qs = mode === 'quick' ? 1 : r.questions[level];
                return (
                  <li key={r.id} className={`tl-item ${on ? 'on' : 'off'}`} onClick={() => setSelectedRounds((s) => (on ? s.filter((x) => x !== r.id) : [...s, r.id]))}>
                    <div className="tl-node"><Icon size={15} strokeWidth={1.8} /></div>
                    <div className="tl-body">
                      <div className="row gap"><strong>{r.name}</strong><span className="pill small">{ROUND_LABEL[r.type] || r.type}</span></div>
                      <p>{r.realWorld}</p>
                    </div>
                    <div className="tl-meta">
                      <label className="switch tl-toggle" onClick={(e) => e.stopPropagation()}>
                        <input type="checkbox" checked={on} onChange={() => setSelectedRounds((s) => (on ? s.filter((x) => x !== r.id) : [...s, r.id]))} />
                        <i />
                      </label>
                      <span>~{mode === 'quick' ? Math.ceil(r.minutes / 2) : r.minutes} min</span>
                      <span>{qs} question{qs > 1 ? 's' : ''}</span>
                    </div>
                  </li>
                );
              })}
            </ol>

            <div className="start-bar">
              <div className="summary-stats">
                <div><b>{chosen.length}</b>rounds</div>
                <div><b>{questionCount}</b>questions</div>
                <div><b>~{minutes}</b>minutes</div>
              </div>
              <button className="btn accent big" disabled={!chosen.length || starting} onClick={start}>
                {starting ? <>Preparing your interviewers…</> : <>Begin interview <ArrowRight size={17} /></>}
              </button>
            </div>
          </section>
        )}

        {history.length > 0 && (
          <section className="card">
            <div className="card-head">
              <h3><History size={15} /> Recent interviews</h3>
              <button className="link small" onClick={() => navigate('/profile/history')}>View all <ChevronRight size={13} /></button>
            </div>
            <ul className="history">
              {history.map((h) => {
                const Icon = ROLE_ICONS[h.roleId] || Briefcase;
                return (
                  <li key={h.id}>
                    <button onClick={() => navigate(h.status === 'completed' ? `/report/${h.id}` : `/interview/${h.id}`)}>
                      <span className="row gap">
                        <span className="role-icon" style={{ width: 32, height: 32 }}><Icon size={15} /></span>
                        <span>
                          <div style={{ fontWeight: 500 }}>{h.roleTitle}</div>
                          <div className="muted xs">{h.level} · {new Date(h.createdAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}</div>
                        </span>
                      </span>
                      <span className={`pill small ${h.status === 'completed' ? '' : 'accent'}`}>
                        {h.status === 'completed' ? h.recommendation || 'Completed' : <><Clock size={11} /> In progress</>}
                      </span>
                      <span className={`h-score ${scoreTone(h.overall)}`} style={{ color: h.overall == null ? 'var(--faint)' : `var(--${scoreTone(h.overall)})` }}>{h.overall ?? '-'}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        )}
      </div>
      <p className="footer">Your resume and interviews stay on your server</p>
    </div>
  );
}
