// Multi-provider LLM router with automatic failover.
//
// Every provider is an OpenAI-compatible /chat/completions endpoint (Groq, OpenRouter,
// Cerebras, Together, DeepInfra, Mistral, Hugging Face router, NVIDIA NIM, Ollama, vLLM,
// LM Studio ...). Providers are tried in priority order. When one fails because its
// tokens / quota / rate limit are exhausted (or it is down), it is put on cooldown and the
// next provider takes over transparently. Usage is tracked per provider so a configured
// daily token budget is respected before the remote API even starts refusing.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SERVER_ROOT = path.resolve(__dirname, '../..');

const DEFAULTS = {
  contextWindow: 8192,
  maxOutputTokens: 1024,
  timeoutMs: 60000,
  jsonMode: false,
};

// Zero-config fallbacks: used only when no llm.config.json exists. Each entry is enabled
// when its API key env var is set. Model ids change often - check the provider's model list.
const ENV_PRESETS = [
  { name: 'groq-gpt-oss-120b', baseURL: 'https://api.groq.com/openai/v1', apiKeyEnv: 'GROQ_API_KEY', model: 'openai/gpt-oss-120b', contextWindow: 131072, jsonMode: true },
  { name: 'cerebras-llama-3.3-70b', baseURL: 'https://api.cerebras.ai/v1', apiKeyEnv: 'CEREBRAS_API_KEY', model: 'llama-3.3-70b', contextWindow: 8192, jsonMode: true },
  { name: 'openrouter-free', baseURL: 'https://openrouter.ai/api/v1', apiKeyEnv: 'OPENROUTER_API_KEY', model: 'meta-llama/llama-3.3-70b-instruct:free', contextWindow: 32768 },
  { name: 'groq-qwen3.8-27b', baseURL: 'https://api.groq.com/openai/v1', apiKeyEnv: 'GROQ_API_KEY', model: 'qwen/qwen3.8-27b', contextWindow: 131072, jsonMode: true },
  { name: 'ollama-local', baseURL: 'http://localhost:11434/v1', apiKeyEnv: null, requiresEnv: 'OLLAMA_MODEL', modelEnv: 'OLLAMA_MODEL', contextWindow: 8192, jsonMode: true, timeoutMs: 180000 },
];

let providers = null;
const state = new Map(); // provider name -> runtime state

function today() {
  return new Date().toISOString().slice(0, 10);
}

function getState(name) {
  if (!state.has(name)) {
    state.set(name, {
      cooldownUntil: 0,
      cooldownReason: null,
      day: today(),
      tokensToday: 0,
      requestsToday: 0,
      recent: [], // request timestamps (for requestsPerMinute)
      successes: 0,
      failures: 0,
      lastError: null,
      lastUsedAt: null,
      jsonModeBroken: false,
    });
  }
  const s = state.get(name);
  if (s.day !== today()) {
    s.day = today();
    s.tokensToday = 0;
    s.requestsToday = 0;
  }
  return s;
}

export function loadProviders(force = false) {
  if (providers && !force) return providers;
  const configPath = process.env.LLM_CONFIG
    ? path.resolve(process.env.LLM_CONFIG)
    : path.join(SERVER_ROOT, 'llm.config.json');

  let list;
  if (fs.existsSync(configPath)) {
    const raw = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    list = Array.isArray(raw) ? raw : raw.providers;
    if (!Array.isArray(list)) throw new Error(`${configPath}: expected { "providers": [...] }`);
    console.log(`[llm] loaded ${list.length} provider(s) from ${configPath}`);
  } else {
    list = ENV_PRESETS.filter((p) => (p.apiKeyEnv ? process.env[p.apiKeyEnv] : process.env[p.requiresEnv]));
    console.log(`[llm] no llm.config.json - using ${list.length} provider(s) detected from env vars`);
  }

  providers = list
    .filter((p) => p.enabled !== false)
    .map((p, i) => {
      const model = p.modelEnv ? process.env[p.modelEnv] || p.model : p.model;
      const apiKey = p.apiKey || (p.apiKeyEnv ? process.env[p.apiKeyEnv] : undefined);
      return { ...DEFAULTS, priority: i, ...p, model, apiKey, baseURL: String(p.baseURL).replace(/\/+$/, '') };
    })
    .filter((p) => {
      if (!p.model) {
        console.warn(`[llm] provider "${p.name}" skipped: no model`);
        return false;
      }
      if (p.apiKeyEnv && !p.apiKey) {
        console.warn(`[llm] provider "${p.name}" skipped: env ${p.apiKeyEnv} not set`);
        return false;
      }
      return true;
    })
    .sort((a, b) => a.priority - b.priority);

  if (!providers.length) {
    console.warn('[llm] WARNING: no LLM providers configured. Copy server/llm.config.example.json to server/llm.config.json and set API keys in server/.env');
  }
  return providers;
}

export function estimateTokens(messages) {
  const chars = messages.reduce((n, m) => n + String(m.content || '').length + 12, 0);
  return Math.ceil(chars / 3.5);
}

function unavailableReason(p, s, promptTokens, maxTokens) {
  const now = Date.now();
  if (s.cooldownUntil > now) return `cooling down (${s.cooldownReason}) for ${Math.ceil((s.cooldownUntil - now) / 1000)}s`;
  if (p.dailyTokenLimit && s.tokensToday + promptTokens + maxTokens > p.dailyTokenLimit) return 'daily token budget used up';
  if (p.dailyRequestLimit && s.requestsToday >= p.dailyRequestLimit) return 'daily request budget used up';
  if (p.requestsPerMinute) {
    s.recent = s.recent.filter((t) => now - t < 60000);
    if (s.recent.length >= p.requestsPerMinute) return 'requests-per-minute limit reached';
  }
  if (promptTokens + maxTokens > p.contextWindow) return `prompt (~${promptTokens} tok) too large for context window ${p.contextWindow}`;
  return null;
}

function cooldown(s, ms, reason) {
  s.cooldownUntil = Math.max(s.cooldownUntil, Date.now() + ms);
  s.cooldownReason = reason;
}

// Parse retry hints such as "Please try again in 2m59.5s" (Groq) or a Retry-After header.
function retryAfterMs(headers, bodyText) {
  const h = headers?.get?.('retry-after');
  if (h && !Number.isNaN(Number(h))) return Number(h) * 1000;
  const m = /try again in\s+(?:(\d+)h)?\s*(?:(\d+)m(?!s))?\s*(?:([\d.]+)s)?/i.exec(bodyText || '');
  if (m && (m[1] || m[2] || m[3])) {
    return ((Number(m[1] || 0) * 3600) + (Number(m[2] || 0) * 60) + Number(m[3] || 0)) * 1000;
  }
  return null;
}

class ProviderError extends Error {
  constructor(message, { status = 0, kind = 'error', retryMs = null } = {}) {
    super(message);
    this.status = status;
    this.kind = kind; // quota | rate | auth | model | context | json_unsupported | server | network | empty
    this.retryMs = retryMs;
  }
}

function classify(status, bodyText, headers) {
  const body = (bodyText || '').toLowerCase();
  const retryMs = retryAfterMs(headers, bodyText);
  if (/context|too long|maximum.*tokens|reduce the length|prompt is too large/.test(body) && (status === 400 || status === 413 || status === 422)) {
    return new ProviderError(`context too large: ${bodyText.slice(0, 200)}`, { status, kind: 'context' });
  }
  if (status === 400 && /response_format|json_object|json mode/.test(body)) {
    return new ProviderError('json mode unsupported', { status, kind: 'json_unsupported' });
  }
  if (status === 402 || /insufficient|credits|billing|payment/.test(body)) {
    return new ProviderError(`out of credits: ${bodyText.slice(0, 200)}`, { status, kind: 'quota', retryMs: 6 * 3600e3 });
  }
  if (status === 429 || /rate.?limit|quota|tokens per (day|minute)|requests per|tpd|rpd|exhausted/.test(body)) {
    const daily = /per day|daily|tpd|rpd|quota|exhausted/.test(body);
    return new ProviderError(`${daily ? 'quota' : 'rate'} limited: ${bodyText.slice(0, 200)}`, {
      status,
      kind: daily ? 'quota' : 'rate',
      retryMs: retryMs ?? (daily ? 30 * 60e3 : 60e3),
    });
  }
  if (status === 401 || status === 403) return new ProviderError(`auth failed (${status})`, { status, kind: 'auth', retryMs: 30 * 60e3 });
  if (status === 404) return new ProviderError(`model/endpoint not found: ${bodyText.slice(0, 200)}`, { status, kind: 'model', retryMs: 30 * 60e3 });
  if (status >= 500) return new ProviderError(`server error ${status}`, { status, kind: 'server', retryMs: retryMs ?? 20e3 });
  return new ProviderError(`HTTP ${status}: ${bodyText.slice(0, 200)}`, { status, kind: 'server', retryMs: 20e3 });
}

export function stripReasoning(text) {
  return String(text || '')
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/^[\s\S]*?<\/think>/i, '') // unterminated opening (some reasoning models)
    .trim();
}

async function callProvider(p, s, { messages, temperature, maxTokens, json }) {
  const body = {
    model: p.model,
    messages,
    temperature,
    max_tokens: maxTokens,
    ...(p.extraBody || {}),
  };
  if (json && p.jsonMode && !s.jsonModeBroken) body.response_format = { type: 'json_object' };

  const headers = { 'Content-Type': 'application/json', ...(p.headers || {}) };
  if (p.apiKey) headers.Authorization = `Bearer ${p.apiKey}`;

  let res;
  try {
    res = await fetch(`${p.baseURL}/chat/completions`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(p.timeoutMs),
    });
  } catch (e) {
    throw new ProviderError(`network/timeout: ${e.message}`, { kind: 'network', retryMs: 20e3 });
  }
  const text = await res.text();
  if (!res.ok) throw classify(res.status, text, res.headers);

  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new ProviderError('invalid JSON from provider', { kind: 'server', retryMs: 20e3 });
  }
  if (data.error) {
    const err = data.error;
    throw classify(Number(err.code) || 500, typeof err === 'string' ? err : JSON.stringify(err), res.headers);
  }
  const choice = data.choices?.[0];
  const content = stripReasoning(choice?.message?.content);
  if (!content) throw new ProviderError('empty completion', { kind: 'empty', retryMs: 5e3 });
  return { content, usage: data.usage || null, finishReason: choice?.finish_reason };
}

/**
 * Send a chat completion through the provider chain.
 * @returns {Promise<{text:string, provider:string, model:string, usage:object|null, attempts:object[]}>}
 */
export async function chat({ messages, task = 'chat', temperature = 0.5, maxTokens, json = false }) {
  const list = loadProviders().filter((p) => !p.tasks || p.tasks.includes(task));
  const promptTokens = estimateTokens(messages);
  const attempts = [];

  for (const p of list) {
    const s = getState(p.name);
    const outTokens = Math.min(maxTokens || p.maxOutputTokens, p.maxOutputTokens);
    const reason = unavailableReason(p, s, promptTokens, outTokens);
    if (reason) {
      attempts.push({ provider: p.name, skipped: reason });
      continue;
    }

    for (let attempt = 0; attempt < 2; attempt++) {
      s.recent.push(Date.now());
      s.requestsToday += 1;
      s.lastUsedAt = new Date().toISOString();
      try {
        const out = await callProvider(p, s, { messages, temperature, maxTokens: outTokens, json });
        const used = out.usage?.total_tokens ?? promptTokens + Math.ceil(out.content.length / 3.5);
        s.tokensToday += used;
        s.successes += 1;
        s.lastError = null;
        attempts.push({ provider: p.name, ok: true });
        return { text: out.content, provider: p.name, model: p.model, usage: out.usage, finishReason: out.finishReason, attempts };
      } catch (e) {
        s.failures += 1;
        s.lastError = { message: e.message, kind: e.kind, at: new Date().toISOString() };
        attempts.push({ provider: p.name, error: e.message, kind: e.kind });
        if (e.kind === 'json_unsupported') {
          s.jsonModeBroken = true; // retry once on the same provider without response_format
          continue;
        }
        if (e.kind === 'context') break; // try a provider with a larger window, no cooldown
        if (e.kind === 'empty' && attempt === 0) continue;
        cooldown(s, e.retryMs ?? 20e3, e.kind);
        console.warn(`[llm] ${p.name} failed (${e.kind}): ${e.message.slice(0, 160)} -> falling back`);
        break;
      }
    }
  }

  const err = new Error(
    list.length
      ? `All LLM providers failed or are exhausted: ${attempts.map((a) => `${a.provider}: ${a.skipped || a.error}`).join(' | ')}`
      : 'No LLM providers configured (see server/llm.config.example.json)'
  );
  err.code = 'LLM_UNAVAILABLE';
  err.attempts = attempts;
  throw err;
}

export function providerStatus() {
  const now = Date.now();
  return loadProviders().map((p) => {
    const s = getState(p.name);
    return {
      name: p.name,
      model: p.model,
      baseURL: p.baseURL,
      tasks: p.tasks || 'all',
      available: s.cooldownUntil <= now,
      cooldownSeconds: Math.max(0, Math.ceil((s.cooldownUntil - now) / 1000)),
      cooldownReason: s.cooldownUntil > now ? s.cooldownReason : null,
      tokensToday: s.tokensToday,
      dailyTokenLimit: p.dailyTokenLimit || null,
      requestsToday: s.requestsToday,
      successes: s.successes,
      failures: s.failures,
      lastError: s.lastError,
      lastUsedAt: s.lastUsedAt,
    };
  });
}

export function resetCooldowns() {
  for (const s of state.values()) {
    s.cooldownUntil = 0;
    s.cooldownReason = null;
  }
}
