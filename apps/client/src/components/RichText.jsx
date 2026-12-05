// Minimal renderer: fenced code blocks, inline code and paragraphs (no HTML injection).
export default function RichText({ text }) {
  const parts = String(text || '').split(/```(\w*)\n?([\s\S]*?)```/g);
  const out = [];
  for (let i = 0; i < parts.length; i += 3) {
    const prose = parts[i];
    if (prose?.trim()) {
      prose.trim().split(/\n{2,}/).forEach((para, j) => {
        out.push(
          <p key={`p${i}-${j}`}>
            {para.split('\n').map((line, k) => (
              <span key={k}>
                {k > 0 && <br />}
                {line.split(/(`[^`]+`)/g).map((seg, m) =>
                  seg.startsWith('`') && seg.endsWith('`') && seg.length > 2 ? <code key={m}>{seg.slice(1, -1)}</code> : seg
                )}
              </span>
            ))}
          </p>
        );
      });
    }
    if (parts[i + 2] != null) {
      out.push(
        <pre key={`c${i}`} className="code-block" data-lang={parts[i + 1] || ''}>
          <code>{parts[i + 2].replace(/\n$/, '')}</code>
        </pre>
      );
    }
  }
  return <div className="rich">{out}</div>;
}
