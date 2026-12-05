// `npm run check:llm` - pings every configured provider individually so you can see which
// keys / model ids work before starting an interview.
import { loadProviders, stripReasoning } from './router.js';

const list = loadProviders();
if (!list.length) {
  console.log('No providers configured. See server/llm.config.example.json');
  process.exit(1);
}

for (const p of list) {
  const started = Date.now();
  try {
    const res = await fetch(`${p.baseURL}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(p.apiKey ? { Authorization: `Bearer ${p.apiKey}` } : {}), ...(p.headers || {}) },
      body: JSON.stringify({ model: p.model, max_tokens: 400, messages: [{ role: 'user', content: 'Reply with the single word: ready' }] }),
      signal: AbortSignal.timeout(p.timeoutMs || 60000),
    });
    const body = await res.text();
    if (!res.ok) {
      console.log(`✗ ${p.name.padEnd(28)} HTTP ${res.status}  ${body.slice(0, 160)}`);
      continue;
    }
    const text = stripReasoning(JSON.parse(body).choices?.[0]?.message?.content);
    console.log(`✓ ${p.name.padEnd(28)} ${p.model}  (${Date.now() - started} ms) -> "${text.slice(0, 40)}"`);
  } catch (e) {
    console.log(`✗ ${p.name.padEnd(28)} ${e.message}`);
  }
}
