import { useEffect, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { api } from '../lib/api.js';

// Which AI providers are in use is operator information: shown only in local development.
const SHOW = import.meta.env.DEV;

export default function ProviderStatus() {
  if (!SHOW) return null;
  return <ProviderStatusPanel />;
}

function ProviderStatusPanel() {
  const [providers, setProviders] = useState(null);
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  async function load() {
    try {
      setProviders((await api.llmStatus()).providers);
    } catch {
      setProviders([]);
    }
  }
  useEffect(() => {
    load();
    const t = setInterval(load, 15000);
    const close = (e) => ref.current && !ref.current.contains(e.target) && setOpen(false);
    document.addEventListener('mousedown', close);
    return () => {
      clearInterval(t);
      document.removeEventListener('mousedown', close);
    };
  }, []);

  if (!providers) return null;
  const available = providers.filter((p) => p.available).length;
  const tone = !providers.length || available === 0 ? 'bad' : available < providers.length ? 'warn' : 'good';
  const active = providers.find((p) => p.available);

  return (
    <div className="provider-status" ref={ref}>
      <button className="pill" onClick={() => setOpen((o) => !o)} title="AI model providers">
        <span className={`dot live ${tone}`} />
        {providers.length ? (active ? active.model.split('/').pop() : 'all models cooling down') : 'no models configured'}
        {providers.length > 1 && <span className="faint">+{providers.length - 1}</span>}
      </button>
      {open && (
        <div className="provider-pop glass">
          <div className="row between">
            <div>
              <div style={{ fontWeight: 600 }}>Model fallback chain</div>
              <div className="muted xs">{available} of {providers.length} ready · switches automatically on quota or rate limits</div>
            </div>
            <button className="btn small ghost" onClick={async () => setProviders((await api.resetLlm()).providers)} title="Reset cooldowns">
              <RefreshCw size={13} /> Reset
            </button>
          </div>
          {!providers.length && <p className="muted small">Configure server/llm.config.json (see README).</p>}
          <ol>
            {providers.map((p, i) => (
              <li key={p.name}>
                <span className="prio">{i + 1}</span>
                <div>
                  <div className="row gap-sm">
                    <span className={`dot ${p.available ? 'good' : 'bad'}`} />
                    <strong style={{ fontWeight: 500 }}>{p.model}</strong>
                  </div>
                  <div className="muted xs" style={{ marginTop: 2 }}>
                    {p.available ? 'Ready' : `Cooling down ${p.cooldownSeconds}s · ${p.cooldownReason}`} · {p.tokensToday.toLocaleString()}
                    {p.dailyTokenLimit ? ` / ${p.dailyTokenLimit.toLocaleString()}` : ''} tokens today
                    {p.failures ? ` · ${p.failures} failed` : ''}
                  </div>
                </div>
              </li>
            ))}
          </ol>
        </div>
      )}
    </div>
  );
}
