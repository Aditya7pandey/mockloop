// Runs candidate JavaScript in a throwaway Web Worker (no DOM, no network to our API from
// the page context) with a timeout, capturing console output.
const WORKER_SRC = `
self.onmessage = async (e) => {
  const out = [];
  const fmt = (a) => { try { return typeof a === 'string' ? a : JSON.stringify(a, (k, v) => v instanceof Map ? Object.fromEntries(v) : v instanceof Set ? [...v] : v); } catch { return String(a); } };
  const log = (...args) => out.push(args.map(fmt).join(' '));
  self.console = { log, info: log, warn: (...a) => log('[warn]', ...a), error: (...a) => log('[error]', ...a) };
  try {
    const fn = new (Object.getPrototypeOf(async function(){}).constructor)(e.data);
    const r = await fn();
    if (r !== undefined) out.push('=> ' + fmt(r));
    self.postMessage({ ok: true, output: out.join('\\n') });
  } catch (err) {
    out.push('Error: ' + (err && err.stack ? err.stack.split('\\n')[0] : err));
    self.postMessage({ ok: false, output: out.join('\\n') });
  }
};`;

export function runJavaScript(code, timeoutMs = 4000) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(new Blob([WORKER_SRC], { type: 'text/javascript' }));
    const worker = new Worker(url);
    const timer = setTimeout(() => {
      worker.terminate();
      URL.revokeObjectURL(url);
      resolve({ ok: false, output: `Stopped: exceeded ${timeoutMs / 1000}s (infinite loop?)` });
    }, timeoutMs);
    worker.onmessage = (e) => {
      clearTimeout(timer);
      worker.terminate();
      URL.revokeObjectURL(url);
      resolve(e.data);
    };
    worker.postMessage(code);
  });
}
