import { useState } from 'react';
import { ArrowRight, Eye, EyeOff, Check } from 'lucide-react';
import { useAuth } from '../lib/auth.jsx';
import { Brand, Orb } from '../components/ui.jsx';

function strength(pw) {
  let s = 0;
  if (pw.length >= 8) s++;
  if (pw.length >= 12) s++;
  if (/\d/.test(pw) && /[A-Za-z]/.test(pw)) s++;
  if (/[^A-Za-z0-9]/.test(pw) || /[A-Z]/.test(pw)) s++;
  return s;
}
const STRENGTH = ['Too short', 'Weak', 'Okay', 'Good', 'Strong'];

export default function Auth({ mode, navigate, next }) {
  const { login, signup } = useAuth();
  const isSignup = mode === 'signup';
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (isSignup) await signup(name, email, password);
      else await login(email, password);
      navigate(next || '/');
    } catch (err) {
      setError({ message: err.message, field: err.field });
      setBusy(false);
    }
  }

  const s = strength(password);
  const go = (to) => navigate(next ? `${to}?next=${encodeURIComponent(next)}` : to);

  return (
    <div className="auth-page">
      <aside className="auth-art">
        <Brand onClick={() => navigate('/')} />
        <div className="auth-art-body">
          <Orb persona={{ name: 'M', voiceIndex: 0 }} state="speaking" />
          <blockquote className="serif">
            “Walk me through how you’d debug it. <em>What would you check first?</em>”
          </blockquote>
          <p className="muted">Practice with interviewers who follow up, push back, and score how clearly you explain your thinking, across seven real hiring loops.</p>
          <ul className="auth-points">
            <li><Check size={14} /> Resume-aware questions</li>
            <li><Check size={14} /> Coding, debugging, design & behavioral rounds</li>
            <li><Check size={14} /> Progress tracked on your profile</li>
          </ul>
        </div>
        <div className="faint xs">Your resume and interviews stay on your server</div>
      </aside>

      <main className="auth-main">
        <form className="auth-form fade-in" onSubmit={submit} noValidate>
          <h1 className="serif">{isSignup ? 'Create your account' : 'Welcome back'}</h1>
          <p className="muted">{isSignup ? 'Start practicing in under a minute.' : 'Log in to continue practicing.'}</p>

          {error && <div className="banner error">{error.message}</div>}

          {isSignup && (
            <label className={`field ${error?.field === 'name' ? 'invalid' : ''}`}>
              <span>Full name</span>
              <input autoFocus autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Ada Lovelace" required />
            </label>
          )}
          <label className={`field ${error?.field === 'email' ? 'invalid' : ''}`}>
            <span>Email</span>
            <input autoFocus={!isSignup} type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" required />
          </label>
          <label className={`field ${error?.field === 'password' ? 'invalid' : ''}`}>
            <span>Password</span>
            <div className="pw-wrap">
              <input type={show ? 'text' : 'password'} autoComplete={isSignup ? 'new-password' : 'current-password'} value={password} onChange={(e) => setPassword(e.target.value)} placeholder={isSignup ? 'At least 8 characters, with a number' : '••••••••'} required />
              <button type="button" className="pw-toggle" onClick={() => setShow((v) => !v)} aria-label={show ? 'Hide password' : 'Show password'}>
                {show ? <EyeOff size={15} /> : <Eye size={15} />}
              </button>
            </div>
            {isSignup && password && (
              <div className="pw-meter">
                <div className="pw-bars">{[0, 1, 2, 3].map((i) => <i key={i} className={i < s ? `on s${s}` : ''} />)}</div>
                <span className="xs muted">{STRENGTH[s]}</span>
              </div>
            )}
          </label>

          <button className="btn accent big" type="submit" disabled={busy}>
            {busy ? (isSignup ? 'Creating account…' : 'Logging in…') : <>{isSignup ? 'Create account' : 'Log in'} <ArrowRight size={16} /></>}
          </button>

          <p className="auth-switch muted small">
            {isSignup ? <>Already have an account? <button type="button" className="link" onClick={() => go('/login')}>Log in</button></>
              : <>New here? <button type="button" className="link" onClick={() => go('/signup')}>Create an account</button></>}
          </p>
        </form>
      </main>
    </div>
  );
}
