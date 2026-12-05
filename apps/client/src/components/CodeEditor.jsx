import { useMemo, useState } from 'react';
import CodeMirror from '@uiw/react-codemirror';
import { javascript } from '@codemirror/lang-javascript';
import { python } from '@codemirror/lang-python';
import { java } from '@codemirror/lang-java';
import { cpp } from '@codemirror/lang-cpp';
import { sql } from '@codemirror/lang-sql';
import { yaml } from '@codemirror/lang-yaml';
import { markdown } from '@codemirror/lang-markdown';
import { StreamLanguage } from '@codemirror/language';
import { shell } from '@codemirror/legacy-modes/mode/shell';
import { dockerFile } from '@codemirror/legacy-modes/mode/dockerfile';
import { go } from '@codemirror/legacy-modes/mode/go';
import { Play, X, Info } from 'lucide-react';
import { runJavaScript } from '../lib/runJs.js';

const LANGS = {
  javascript: { label: 'JavaScript', ext: () => javascript({ jsx: true }) },
  typescript: { label: 'TypeScript', ext: () => javascript({ jsx: true, typescript: true }) },
  python: { label: 'Python', ext: () => python() },
  java: { label: 'Java', ext: () => java() },
  cpp: { label: 'C++', ext: () => cpp() },
  go: { label: 'Go', ext: () => StreamLanguage.define(go) },
  sql: { label: 'SQL', ext: () => sql() },
  yaml: { label: 'YAML', ext: () => yaml() },
  bash: { label: 'Bash', ext: () => StreamLanguage.define(shell) },
  dockerfile: { label: 'Dockerfile', ext: () => StreamLanguage.define(dockerFile) },
  hcl: { label: 'Terraform (HCL)', ext: () => [] },
  markdown: { label: 'Notes', ext: () => markdown() },
};

export default function CodeEditor({ value, onChange, language, onLanguageChange, languages, runnable = [], notes = false, dirty }) {
  const [output, setOutput] = useState(null);
  const [running, setRunning] = useState(false);
  const extensions = useMemo(() => [(LANGS[language] || LANGS.markdown).ext()].flat(), [language]);
  const canRun = runnable.includes(language);

  async function run() {
    setRunning(true);
    setOutput(null);
    const res = await runJavaScript(value);
    setOutput(res);
    setRunning(false);
  }

  return (
    <div className="editor">
      <div className="editor-bar">
        <span className="traffic"><i /><i /><i /></span>
        {notes ? (
          <span className="muted small">Whiteboard · shared with the interviewer when you send</span>
        ) : (
          <select value={language} onChange={(e) => onLanguageChange(e.target.value)}>
            {(languages || Object.keys(LANGS)).filter((l) => LANGS[l]).map((l) => (
              <option key={l} value={l}>{LANGS[l].label}</option>
            ))}
          </select>
        )}
        <div className="spacer" />
        {dirty && <span className="pill small accent" title="Sent automatically with your next message"><span className="dot" />unsent changes</span>}
        {canRun && (
          <button className="btn small" onClick={run} disabled={running}>
            <Play size={12} fill="currentColor" /> {running ? 'Running…' : 'Run'}
          </button>
        )}
      </div>
      <CodeMirror
        value={value}
        onChange={onChange}
        theme="dark"
        height="100%"
        className="cm-wrap"
        extensions={extensions}
        basicSetup={{ lineNumbers: !notes, foldGutter: !notes, highlightActiveLine: true, autocompletion: !notes }}
        placeholder={notes ? 'Requirements, APIs, components, data model, bottlenecks…' : 'Write your solution here…'}
      />
      {output && (
        <pre className={`run-output ${output.ok ? '' : 'error'}`}>
          <div className="out-head">
            <span className={`dot ${output.ok ? 'good' : 'bad'}`} /> Console
            <span className="spacer" />
            <button className="btn icon small ghost" onClick={() => setOutput(null)} aria-label="Close output"><X size={13} /></button>
          </div>
          {output.output || '(no output - use console.log)'}
        </pre>
      )}
      {!notes && !canRun && <div className="editor-hint"><Info size={12} /> Reviewed by the interviewer · in-browser execution is available for JavaScript</div>}
    </div>
  );
}
