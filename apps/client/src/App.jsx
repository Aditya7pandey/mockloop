import { useEffect, useState } from 'react';
import Setup from './pages/Setup.jsx';
import Interview from './pages/Interview.jsx';
import Report from './pages/Report.jsx';
import Landing from './pages/Landing.jsx';
import Auth from './pages/Auth.jsx';
import Profile from './pages/Profile.jsx';
import Workbooks from './pages/Workbooks.jsx';
import Revise from './pages/Revise.jsx';
import PeerLobby from './pages/PeerLobby.jsx';
import PeerRoom from './pages/PeerRoom.jsx';
import PeerReport from './pages/PeerReport.jsx';
import { AuthProvider, useAuth } from './lib/auth.jsx';
import { Orb } from './components/ui.jsx';
import { speechInputSupported } from './lib/speech.js';

function useHashRoute() {
  const get = () => window.location.hash.replace(/^#/, '') || '/';
  const [route, setRoute] = useState(get);
  useEffect(() => {
    const on = () => {
      setRoute(get());
      window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return [route, (to) => { window.location.hash = to; }];
}

const DEFAULT_SETTINGS = { voice: speechInputSupported, tts: true, lang: 'en-US' };

function Redirect({ to, navigate }) {
  useEffect(() => { navigate(to); }, [to]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

function Routes({ route, navigate }) {
  const { user } = useAuth();
  const [settings, setSettingsState] = useState(() => {
    try {
      return { ...DEFAULT_SETTINGS, ...JSON.parse(localStorage.getItem('settings') || '{}') };
    } catch {
      return DEFAULT_SETTINGS;
    }
  });
  const setSettings = (s) => {
    setSettingsState(s);
    localStorage.setItem('settings', JSON.stringify(s));
  };

  if (user === undefined) {
    return <div className="page loading-screen"><Orb state="thinking" /></div>;
  }

  const [path, query = ''] = route.split('?');
  const [, page, id, sub] = path.split('/');
  const next = new URLSearchParams(query).get('next');
  const safeNext = next && next.startsWith('/') && !next.startsWith('//') ? next : null;

  // Public pages.
  if (page === 'login' || page === 'signup') {
    if (user) return <Redirect to={safeNext || '/'} navigate={navigate} />;
    return <Auth key={page} mode={page} navigate={navigate} next={safeNext} />;
  }
  if (!page) {
    return user
      ? <Setup navigate={navigate} route={path} settings={settings} setSettings={setSettings} />
      : <Landing navigate={navigate} route={path} />;
  }

  // Everything else needs an account.
  if (!user) return <Redirect to={`/login?next=${encodeURIComponent(path)}`} navigate={navigate} />;
  if (page === 'profile') return <Profile navigate={navigate} route={path} tab={id || 'overview'} />;
  if (page === 'interview' && id) return <Interview key={id} id={id} navigate={navigate} settings={settings} setSettings={setSettings} />;
  if (page === 'report' && id) return <Report key={id} id={id} navigate={navigate} route={path} />;
  if (page === 'workbooks' && id && sub === 'revise') return <Revise key={id} id={id} navigate={navigate} route={path} />;
  if (page === 'connect' && id && sub === 'report') return <PeerReport key={id} id={id} navigate={navigate} route={path} />;
  if (page === 'connect' && id) return <PeerRoom key={id} id={id} navigate={navigate} />;
  if (page === 'connect') return <PeerLobby navigate={navigate} route={path} />;
  if (page === 'workbooks') return <Workbooks key={id || 'list'} id={id} navigate={navigate} route={path} />;
  return <Redirect to="/" navigate={navigate} />;
}

// Wraps each page so it plays the enter transition once per page (not per profile tab).
function Page() {
  const { user } = useAuth();
  const [route, navigate] = useHashRoute();
  const [, section = '', sectionId = ''] = route.split('?')[0].split('/');
  const pageKey = ['interview', 'report', 'workbooks', 'connect'].includes(section) ? `${section}/${sectionId}` : section;
  const authKey = user === undefined ? 'loading' : user ? 'in' : 'out';
  return (
    <div className="route" key={`${pageKey}|${authKey}`}>
      <Routes route={route} navigate={navigate} />
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <Page />
    </AuthProvider>
  );
}
