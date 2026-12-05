import { useEffect, useState } from 'react';
import {
  CalendarDays, Target, Flame, Clock, Trophy, Gauge, Layers, Briefcase, Trash2, ArrowRight, Upload, Loader,
  Info, Check, KeyRound, TriangleAlert, Plus, TrendingUp, TrendingDown, X,
} from 'lucide-react';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import Nav, { Avatar } from '../components/Nav.jsx';
import TrendChart from '../components/TrendChart.jsx';
import CountUp from '../components/CountUp.jsx';
import { ROLE_ICONS, ROUND_ICONS, ROUND_LABEL, LEVELS, levelLabel, scoreTone } from '../components/ui.jsx';

const TABS = [
  { id: 'overview', label: 'Overview' },
  { id: 'history', label: 'History' },
  { id: 'settings', label: 'Settings' },
];

function fmtMinutes(m) {
  if (!m) return '0m';
  if (m < 60) return `${m}m`;
  return `${Math.floor(m / 60)}h ${m % 60 ? `${m % 60}m` : ''}`.trim();
}

function Stat({ icon: Icon, label, value, sub, unit }) {
  return (
    <div className="stat">
      <div className="stat-label"><Icon size={14} /> {label}</div>
      <div className="stat-value"><CountUp value={value} />{unit && <span className="stat-unit"> {unit}</span>}</div>
      {sub && <div className="stat-sub">{sub}</div>}
    </div>
  );
}

export default function Profile({ navigate, route, tab = 'overview' }) {
  const { user } = useAuth();
  const [stats, setStats] = useState(null);
  const [sessions, setSessions] = useState(null);
  const [roles, setRoles] = useState([]);
  const [error, setError] = useState(null);

  const load = () => Promise.all([api.stats(), api.sessions()])
    .then(([s, h]) => { setStats(s.stats); setSessions(h.sessions); })
    .catch((e) => setError(e.message));

  useEffect(() => {
    load();
    api.roles().then((d) => setRoles(d.roles)).catch(() => {});
  }, []);

  const roleTitle = (id) => roles.find((r) => r.id === id)?.title;
  const go = (t) => navigate(t === 'overview' ? '/profile' : `/profile/${t}`);

  return (
    <div className="page profile-page">
      <Nav navigate={navigate} route={route} />

      <section className="card profile-hero fade-in">
        <Avatar name={user.name} size={76} />
        <div className="ph-main">
          <h1 className="serif">{user.name}</h1>
          {user.headline && <p className="ph-headline">{user.headline}</p>}
          <div className="ph-meta">
            <span>{user.email}</span>
            <span><CalendarDays size={13} /> Joined {new Date(user.createdAt).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</span>
            {user.targetRole && <span><Target size={13} /> {roleTitle(user.targetRole) || user.targetRole}{user.level ? ` · ${levelLabel(user.level)}` : ''}</span>}
          </div>
          {user.resume?.skills?.length > 0 && (
            <div className="chips ph-skills">
              {user.resume.skills.slice(0, 12).map((s) => <span className="chip static" key={s}>{s}</span>)}
              {user.resume.skills.length > 12 && <span className="chip static faint">+{user.resume.skills.length - 12}</span>}
            </div>
          )}
        </div>
        <div className="ph-actions">
          <button className="btn accent" onClick={() => navigate('/')}><Plus size={15} /> New interview</button>
          <button className="btn ghost" onClick={() => go('settings')}>Edit profile</button>
        </div>
      </section>

      <div className="tabs" role="tablist">
        {TABS.map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} className={tab === t.id ? 'on' : ''} onClick={() => go(t.id)}>
            {t.label}
            {t.id === 'history' && sessions?.length > 0 && <span className="tab-count">{sessions.length}</span>}
          </button>
        ))}
      </div>

      {error && <div className="banner error"><Info size={16} /> {error}</div>}

      {tab === 'overview' && <Overview stats={stats} navigate={navigate} />}
      {tab === 'history' && <HistoryTab sessions={sessions} setSessions={setSessions} navigate={navigate} reload={load} />}
      {tab === 'settings' && <Settings roles={roles} navigate={navigate} />}
    </div>
  );
}

// Overview ------------------------------------------------------------------------------------
function Overview({ stats, navigate }) {
  if (!stats) return <div className="card skeleton" style={{ height: 320 }} />;
  const { totals, scores, trend, roundTypes, roles, focusAreas } = stats;

  if (!totals.interviews) {
    return (
      <section className="card empty fade-in">
        <div className="empty-icon"><Layers size={22} /></div>
        <h2 className="serif">No interviews yet</h2>
        <p className="muted">Finish your first mock interview and your scores, trends, and focus areas will show up here.</p>
        <button className="btn accent" onClick={() => navigate('/')}>Start your first interview <ArrowRight size={15} /></button>
      </section>
    );
  }

  const change = scores.change;
  return (
    <div className="flow fade-in">
      <div className="stats">
        <Stat icon={Layers} label="Interviews" value={totals.interviews} sub={`${totals.completed} completed${totals.inProgress ? ` · ${totals.inProgress} in progress` : ''}`} />
        <Stat icon={Gauge} label="Average score" value={scores.average ?? '-'}
          sub={change != null ? (
            <span className={change >= 0 ? 'up' : 'down'}>{change >= 0 ? <TrendingUp size={12} /> : <TrendingDown size={12} />} {change >= 0 ? '+' : ''}{change} vs earlier</span>
          ) : 'out of 10'} />
        <Stat icon={Trophy} label="Best score" value={scores.best ?? '-'} sub={scores.latest != null ? `Latest ${scores.latest}` : 'out of 10'} />
        <Stat icon={Clock} label="Practice time" value={fmtMinutes(totals.practiceMinutes)} sub={`${totals.answers} answers given`} />
        <Stat icon={Flame} label="Streak" value={totals.streakDays} unit={totals.streakDays === 1 ? 'day' : 'days'} sub={`${totals.activeDays} active day${totals.activeDays === 1 ? '' : 's'}`} />
      </div>

      <section className="card">
        <div className="card-head">
          <div>
            <h3>Score trend</h3>
            <p className="muted small">Overall and communication score for each completed interview, out of 10.</p>
          </div>
        </div>
        {trend.length ? <TrendChart data={trend} onOpen={(id) => navigate(`/report/${id}`)} />
          : <p className="muted small">Complete an interview to start your trend line.</p>}
      </section>

      <div className="two-col">
        <section className="card">
          <h3>By round type</h3>
          {roundTypes.length ? (
            <div className="bars">
              {roundTypes.map((r) => {
                const Icon = ROUND_ICONS[r.type] || Layers;
                return (
                  <div className="bar-row" key={r.type}>
                    <span className="bar-label row gap-sm"><Icon size={13} className="faint" /> {ROUND_LABEL[r.type] || r.type} <span className="faint xs">· {r.rounds}</span></span>
                    <div className="bar"><div className={`bar-fill ${scoreTone(r.average)}`} style={{ width: `${r.average * 10}%` }} /></div>
                    <span className="bar-val">{r.average.toFixed(1)}</span>
                  </div>
                );
              })}
            </div>
          ) : <p className="muted small">No scored rounds yet.</p>}

          {scores.communicationAverage != null && (
            <div className="comm-mini">
              <div><span className="faint xs">Communication</span><b>{scores.communicationAverage}</b></div>
              {scores.wpmAverage != null && <div><span className="faint xs">Speaking pace</span><b>{Math.round(scores.wpmAverage)} <small>wpm</small></b></div>}
              {scores.fillerRateAverage != null && <div><span className="faint xs">Filler words</span><b>{(scores.fillerRateAverage * 100).toFixed(1)}<small>%</small></b></div>}
            </div>
          )}
        </section>

        <section className="card">
          <h3>Where to focus next</h3>
          {focusAreas.length ? (
            <ul className="focus-list">
              {focusAreas.map((f, i) => <li key={i}><span className="focus-n">{i + 1}</span><span>{f}</span></li>)}
            </ul>
          ) : <p className="muted small">Focus areas come from your interview reports.</p>}
        </section>
      </div>

      {roles.length > 0 && (
        <section className="card">
          <h3>Roles practiced</h3>
          <div className="role-stats">
            {roles.map((r) => {
              const Icon = ROLE_ICONS[r.roleId] || Briefcase;
              return (
                <div className="role-stat" key={r.roleId}>
                  <span className="role-icon"><Icon size={16} /></span>
                  <div>
                    <div style={{ fontWeight: 500 }}>{r.roleTitle}</div>
                    <div className="muted xs">{r.interviews} interview{r.interviews === 1 ? '' : 's'}{r.best != null ? ` · best ${r.best}` : ''}</div>
                  </div>
                  <span className="rs-score" style={{ color: r.average == null ? 'var(--faint)' : `var(--${scoreTone(r.average)})` }}>{r.average ?? '-'}</span>
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}

// History -------------------------------------------------------------------------------------
function HistoryTab({ sessions, setSessions, navigate, reload }) {
  const [confirm, setConfirm] = useState(null);
  const [filter, setFilter] = useState('all');
  if (!sessions) return <div className="card skeleton" style={{ height: 320 }} />;

  async function remove(id) {
    setConfirm(null);
    setSessions((s) => s.filter((x) => x.id !== id));
    await api.deleteSession(id).catch(() => {});
    reload();
  }

  const shown = sessions.filter((s) => filter === 'all' || (filter === 'completed' ? s.status === 'completed' : s.status !== 'completed'));

  if (!sessions.length) {
    return (
      <section className="card empty fade-in">
        <div className="empty-icon"><Clock size={22} /></div>
        <h2 className="serif">Nothing here yet</h2>
        <p className="muted">Every interview you take is saved here with its full report and transcript.</p>
        <button className="btn accent" onClick={() => navigate('/')}>Start an interview <ArrowRight size={15} /></button>
      </section>
    );
  }

  return (
    <section className="card fade-in">
      <div className="card-head">
        <h3>All interviews</h3>
        <div className="segmented">
          {['all', 'completed', 'active'].map((f) => (
            <button key={f} className={filter === f ? 'on' : ''} onClick={() => setFilter(f)}>{f === 'all' ? 'All' : f === 'completed' ? 'Completed' : 'In progress'}</button>
          ))}
        </div>
      </div>
      <ul className="history">
        {shown.map((h) => {
          const Icon = ROLE_ICONS[h.roleId] || Briefcase;
          const done = h.status === 'completed';
          return (
            <li key={h.id} className="history-row">
              <button onClick={() => navigate(done ? `/report/${h.id}` : `/interview/${h.id}`)}>
                <span className="row gap">
                  <span className="role-icon" style={{ width: 32, height: 32 }}><Icon size={15} /></span>
                  <span>
                    <div style={{ fontWeight: 500 }}>{h.roleTitle}</div>
                    <div className="muted xs">{h.level} · {new Date(h.createdAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}</div>
                  </span>
                </span>
                <span className={`pill small ${done ? '' : 'accent'}`}>{done ? h.recommendation || 'Completed' : <><Clock size={11} /> In progress</>}</span>
                <span className="h-score" style={{ color: h.overall == null ? 'var(--faint)' : `var(--${scoreTone(h.overall)})` }}>{h.overall ?? '-'}</span>
              </button>
              {confirm === h.id ? (
                <span className="row gap-sm confirm-del">
                  <button className="btn small danger" onClick={() => remove(h.id)}>Delete</button>
                  <button className="btn small icon ghost" onClick={() => setConfirm(null)} aria-label="Cancel"><X size={14} /></button>
                </span>
              ) : (
                <button className="btn small icon ghost del-btn" onClick={() => setConfirm(h.id)} aria-label="Delete interview" title="Delete interview"><Trash2 size={14} /></button>
              )}
            </li>
          );
        })}
        {!shown.length && <li className="muted small" style={{ padding: 16 }}>No interviews match this filter.</li>}
      </ul>
    </section>
  );
}

// Settings ------------------------------------------------------------------------------------
function Saved({ show }) {
  return show ? <span className="saved fade-in"><Check size={14} /> Saved</span> : null;
}

function Settings({ roles, navigate }) {
  const { user, update, setUser } = useAuth();
  const [form, setForm] = useState({ name: user.name, headline: user.headline || '', targetRole: user.targetRole || '', level: user.level || '' });
  const [msg, setMsg] = useState({});
  const [busy, setBusy] = useState({});
  const [pw, setPw] = useState({ currentPassword: '', newPassword: '' });
  const [delPw, setDelPw] = useState('');
  const [delOpen, setDelOpen] = useState(false);

  const flash = (k, v) => {
    setMsg((m) => ({ ...m, [k]: v }));
    if (v?.ok) setTimeout(() => setMsg((m) => ({ ...m, [k]: null })), 2400);
  };
  const run = async (k, fn) => {
    setBusy((b) => ({ ...b, [k]: true }));
    try {
      await fn();
      flash(k, { ok: true });
    } catch (e) {
      flash(k, { error: e.message, field: e.field });
    } finally {
      setBusy((b) => ({ ...b, [k]: false }));
    }
  };

  const saveProfile = (e) => {
    e.preventDefault();
    run('profile', () => update({ ...form, targetRole: form.targetRole || null, level: form.level || null }));
  };
  const uploadResume = (file) => file && run('resume', async () => {
    const { profile } = await api.parseResumeFile(file);
    await update({ resume: profile, ...(!user.headline && profile.headline ? { headline: profile.headline } : {}) });
  });
  const changePassword = (e) => {
    e.preventDefault();
    run('password', async () => {
      await api.changePassword(pw);
      setPw({ currentPassword: '', newPassword: '' });
    });
  };
  const deleteAccount = (e) => {
    e.preventDefault();
    run('delete', async () => {
      await api.deleteAccount(delPw);
      setUser(null);
      navigate('/');
    });
  };

  const err = (k, field) => msg[k]?.error && (!field || msg[k].field === field);
  const r = user.resume;

  return (
    <div className="flow fade-in settings">
      <section className="card">
        <div className="card-head"><div><h3>Profile</h3><p className="muted small">Your name and target role are used to set up new interviews.</p></div></div>
        <form className="form-grid" onSubmit={saveProfile}>
          <label className={`field ${err('profile', 'name') ? 'invalid' : ''}`}>
            <span>Full name</span>
            <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} maxLength={80} />
          </label>
          <label className="field">
            <span>Headline</span>
            <input value={form.headline} onChange={(e) => setForm({ ...form, headline: e.target.value })} maxLength={160} placeholder="e.g. Backend engineer · Go, Postgres, AWS" />
          </label>
          <label className="field">
            <span>Target role</span>
            <select value={form.targetRole} onChange={(e) => setForm({ ...form, targetRole: e.target.value })}>
              <option value="">Not set</option>
              {roles.map((ro) => <option key={ro.id} value={ro.id}>{ro.title}</option>)}
            </select>
          </label>
          <label className="field">
            <span>Level</span>
            <select value={form.level} onChange={(e) => setForm({ ...form, level: e.target.value })}>
              <option value="">Not set</option>
              {LEVELS.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
            </select>
          </label>
          <div className="form-foot">
            {msg.profile?.error && <span className="error-text small">{msg.profile.error}</span>}
            <Saved show={msg.profile?.ok} />
            <button className="btn primary" disabled={busy.profile}>{busy.profile ? 'Saving…' : 'Save changes'}</button>
          </div>
        </form>
      </section>

      <section className="card">
        <div className="card-head"><div><h3>Resume</h3><p className="muted small">Saved to your account and used automatically when you start an interview.</p></div></div>
        {r ? (
          <div className="resume-saved">
            <div className="row gap">
              <span className="role-icon"><Briefcase size={16} /></span>
              <div>
                <div style={{ fontWeight: 500 }}>{r.name || user.name}</div>
                <div className="muted xs">{r.skills?.length || 0} skills · {r.experience?.length || 0} roles · {r.projects?.length || 0} projects</div>
              </div>
              <div className="spacer" />
              <label className="btn small ghost">
                <input type="file" accept=".pdf,.docx,.txt,.md" hidden onChange={(e) => uploadResume(e.target.files?.[0])} />
                {busy.resume ? <Loader size={13} className="spin" /> : <Upload size={13} />} Replace
              </label>
              <button className="btn small ghost" onClick={() => run('resume', () => update({ resume: null }))}>Remove</button>
            </div>
            {r.skills?.length > 0 && <div className="chips">{r.skills.map((s) => <span className="chip static" key={s}>{s}</span>)}</div>}
          </div>
        ) : (
          <label className={`dropzone compact ${busy.resume ? 'busy' : ''}`}>
            <input type="file" accept=".pdf,.docx,.txt,.md" hidden onChange={(e) => uploadResume(e.target.files?.[0])} />
            <div className="dz-icon">{busy.resume ? <Loader size={20} className="spin" /> : <Upload size={20} />}</div>
            <strong>{busy.resume ? 'Reading your resume…' : 'Upload your resume'}</strong>
            <span className="muted small">PDF, DOCX or TXT</span>
          </label>
        )}
        {msg.resume?.error && <div className="banner error"><Info size={16} /> {msg.resume.error}</div>}
        <Saved show={msg.resume?.ok} />
      </section>

      <section className="card">
        <div className="card-head"><div><h3><KeyRound size={15} /> Password</h3><p className="muted small">Changing it signs you out on every other device.</p></div></div>
        <form className="form-grid" onSubmit={changePassword}>
          <label className={`field ${err('password', 'currentPassword') ? 'invalid' : ''}`}>
            <span>Current password</span>
            <input type="password" autoComplete="current-password" value={pw.currentPassword} onChange={(e) => setPw({ ...pw, currentPassword: e.target.value })} />
          </label>
          <label className={`field ${err('password', 'newPassword') ? 'invalid' : ''}`}>
            <span>New password</span>
            <input type="password" autoComplete="new-password" value={pw.newPassword} onChange={(e) => setPw({ ...pw, newPassword: e.target.value })} placeholder="At least 8 characters, with a number" />
          </label>
          <div className="form-foot">
            {msg.password?.error && <span className="error-text small">{msg.password.error}</span>}
            <Saved show={msg.password?.ok} />
            <button className="btn primary" disabled={busy.password || !pw.currentPassword || !pw.newPassword}>{busy.password ? 'Updating…' : 'Update password'}</button>
          </div>
        </form>
      </section>

      <section className="card danger-zone">
        <div className="card-head">
          <div><h3><TriangleAlert size={15} /> Delete account</h3><p className="muted small">Permanently deletes your account, saved resume, and every interview and report. This cannot be undone.</p></div>
          {!delOpen && <button className="btn danger" onClick={() => setDelOpen(true)}>Delete account</button>}
        </div>
        {delOpen && (
          <form className="form-grid fade-in" onSubmit={deleteAccount}>
            <label className={`field ${err('delete') ? 'invalid' : ''}`}>
              <span>Enter your password to confirm</span>
              <input type="password" autoComplete="current-password" value={delPw} onChange={(e) => setDelPw(e.target.value)} autoFocus />
            </label>
            <div className="form-foot">
              {msg.delete?.error && <span className="error-text small">{msg.delete.error}</span>}
              <button type="button" className="btn ghost" onClick={() => { setDelOpen(false); setDelPw(''); }}>Cancel</button>
              <button className="btn danger" disabled={!delPw || busy.delete}>{busy.delete ? 'Deleting…' : 'Delete forever'}</button>
            </div>
          </form>
        )}
      </section>
    </div>
  );
}
