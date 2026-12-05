import {
  Braces, Palette, Sparkles, Sigma, Database, Cloud, Infinity as InfinityIcon,
  MessageCircle, BookOpen, Terminal, Bug, Siren, Network, Users,
} from 'lucide-react';

export const ROLE_ICONS = {
  sde: Braces,
  frontend: Palette,
  ai_engineer: Sparkles,
  ml_data_scientist: Sigma,
  data_engineer: Database,
  cloud_engineer: Cloud,
  devops_sre: InfinityIcon,
};

export const ROUND_ICONS = {
  screen: MessageCircle,
  concepts: BookOpen,
  coding: Terminal,
  debugging: Bug,
  scenario: Siren,
  design: Network,
  behavioral: Users,
};

export const ROUND_LABEL = {
  screen: 'Screen',
  concepts: 'Fundamentals',
  coding: 'Coding',
  debugging: 'Debugging',
  scenario: 'Troubleshooting',
  design: 'Design',
  behavioral: 'Behavioral',
};

export function Brand({ onClick }) {
  return (
    <div className="brand" onClick={onClick} role="button" tabIndex={0}>
      <span className="brand-mark">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round">
          <path d="M4 16c2.5-6 5.5-6 8 0s5.5 6 8 0" />
        </svg>
      </span>
      <span>
        Mock<em>Loop</em>
      </span>
    </div>
  );
}

/** Animated presence orb for an interviewer persona. state: idle | speaking | thinking */
export function Orb({ persona, state = 'idle', size }) {
  const variant = `p${(persona?.voiceIndex || 0) % 5}`;
  return (
    <div className={`orb ${variant} ${state} ${size === 'sm' || size === 'xl' ? size : ''}`} aria-hidden>
      <span className="halo" />
      <span className="halo" />
      <span className="core">{persona?.name?.[0] || ''}</span>
    </div>
  );
}

export function Wave() {
  return (
    <span className="wave" aria-hidden>
      <i /><i /><i /><i />
    </span>
  );
}

export const scoreTone = (s) => (s == null ? '' : s >= 7 ? 'good' : s >= 5 ? 'warn' : 'bad');

export const LEVELS = [
  { id: 'intern', label: 'Intern / New grad' },
  { id: 'junior', label: 'Junior · 0–2 yrs' },
  { id: 'mid', label: 'Mid · 2–5 yrs' },
  { id: 'senior', label: 'Senior · 5+ yrs' },
];
export const levelLabel = (id) => LEVELS.find((l) => l.id === id)?.label || id;
