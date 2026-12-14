import { useEffect, useRef, useState } from 'react';
import { Plus, User, LogOut, ChevronDown, BookMarked, Users } from 'lucide-react';
import { useAuth } from '../lib/auth.jsx';
import { Brand } from './ui.jsx';
import ProviderStatus from './ProviderStatus.jsx';

export function Avatar({ name, size = 32 }) {
  const initials = String(name || '?').trim().split(/\s+/).map((p) => p[0]).slice(0, 2).join('').toUpperCase();
  return <span className="avatar-mono" style={{ width: size, height: size, fontSize: size * 0.4 }}>{initials}</span>;
}

export default function Nav({ navigate, route = '', actions, className = '' }) {
  const { user, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 10);
    const close = (e) => ref.current && !ref.current.contains(e.target) && setOpen(false);
    window.addEventListener('scroll', onScroll);
    document.addEventListener('mousedown', close);
    return () => {
      window.removeEventListener('scroll', onScroll);
      document.removeEventListener('mousedown', close);
    };
  }, []);

  return (
    <header className={`topbar ${scrolled ? 'scrolled' : ''} ${className}`}>
      <Brand onClick={() => navigate('/')} />
      {user && (
        <nav className="nav-links">
          <button className={route === '/' ? 'on' : ''} onClick={() => navigate('/')}>Practice</button>
          <button className={route.startsWith('/connect') ? 'on' : ''} onClick={() => navigate('/connect')}>Connect</button>
          <button className={route.startsWith('/workbooks') ? 'on' : ''} onClick={() => navigate('/workbooks')}>Workbooks</button>
          <button className={route.startsWith('/profile') ? 'on' : ''} onClick={() => navigate('/profile')}>Profile</button>
        </nav>
      )}
      <div className="spacer" />
      {actions}
      {user ? (
        <>
          <ProviderStatus />
          <div className="user-menu" ref={ref}>
            <button className="user-btn" onClick={() => setOpen((o) => !o)} aria-haspopup="menu" aria-expanded={open}>
              <Avatar name={user.name} size={30} />
              <ChevronDown size={14} className="faint" />
            </button>
            {open && (
              <div className="menu glass" role="menu">
                <div className="menu-head">
                  <div style={{ fontWeight: 600 }}>{user.name}</div>
                  <div className="muted xs">{user.email}</div>
                </div>
                <button role="menuitem" onClick={() => { setOpen(false); navigate('/'); }}><Plus size={15} /> New interview</button>
                <button role="menuitem" onClick={() => { setOpen(false); navigate('/connect'); }}><Users size={15} /> Peer interview</button>
                <button role="menuitem" onClick={() => { setOpen(false); navigate('/workbooks'); }}><BookMarked size={15} /> Workbooks</button>
                <button role="menuitem" onClick={() => { setOpen(false); navigate('/profile'); }}><User size={15} /> Your profile</button>
                <div className="menu-sep" />
                <button role="menuitem" onClick={() => { setOpen(false); navigate('/'); logout(); }}><LogOut size={15} /> Log out</button>
              </div>
            )}
          </div>
        </>
      ) : (
        <div className="row gap-sm">
          <button className="btn ghost" onClick={() => navigate('/login')}>Log in</button>
          <button className="btn primary" onClick={() => navigate('/signup')}>Get started</button>
        </div>
      )}
    </header>
  );
}
