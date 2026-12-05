// Robust JSON handling for open-source models, which often wrap JSON in prose or code
// fences, leave trailing commas, or truncate. We extract, repair, and as a last resort ask
// the model (any provider in the chain) to fix its own output.

import { chat } from './router.js';

function findBalancedObject(text) {
  const start = text.indexOf('{');
  if (start === -1) return null;
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (inStr) {
      if (esc) esc = false;
      else if (c === '\\') esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === '{') depth++;
    else if (c === '}') {
      depth--;
      if (depth === 0) return text.slice(start, i + 1);
    }
  }
  return text.slice(start); // unterminated - let repair try
}

function repair(s) {
  let out = s
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/,\s*([}\]])/g, '$1') // trailing commas
    .replace(/\/\/[^\n"]*$/gm, ''); // line comments outside strings (best effort)
  // close unterminated structures
  const stack = [];
  let inStr = false;
  let esc = false;
  for (const c of out) {
    if (inStr) {
      if (esc) esc = false;
      else if (c === '\\') esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === '{' || c === '[') stack.push(c);
    else if (c === '}' || c === ']') stack.pop();
  }
  if (inStr) out += '"';
  while (stack.length) out += stack.pop() === '{' ? '}' : ']';
  return out.replace(/,\s*([}\]])/g, '$1');
}

export function extractJson(text) {
  if (!text) return null;
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(text);
  const candidates = [fenced?.[1], text].filter(Boolean);
  for (const c of candidates) {
    const obj = findBalancedObject(c);
    if (!obj) continue;
    for (const attempt of [obj, repair(obj)]) {
      try {
        const parsed = JSON.parse(attempt);
        if (parsed && typeof parsed === 'object') return parsed;
      } catch {
        /* try next */
      }
    }
  }
  return null;
}

/**
 * Ask for a JSON object. `validate(obj)` should return an error string or null.
 * Retries once with a repair prompt; throws if no valid JSON could be obtained.
 */
export async function chatJson({ messages, task = 'chat', temperature = 0.3, maxTokens, validate }) {
  const first = await chat({ messages, task, temperature, maxTokens, json: true });
  let obj = extractJson(first.text);
  let problem = obj ? validate?.(obj) : 'not valid JSON';
  if (!problem) return { data: obj, provider: first.provider, model: first.model };

  const fix = await chat({
    task,
    json: true,
    temperature: 0,
    maxTokens,
    messages: [
      ...messages,
      { role: 'assistant', content: first.text.slice(0, 6000) },
      {
        role: 'user',
        content: `Your previous reply was rejected: ${problem}. Reply again with ONLY the corrected JSON object, no prose, no code fences.`,
      },
    ],
  });
  obj = extractJson(fix.text);
  problem = obj ? validate?.(obj) : 'not valid JSON';
  if (!problem) return { data: obj, provider: fix.provider, model: fix.model };
  const err = new Error(`Model did not return valid JSON: ${problem}`);
  err.code = 'BAD_JSON';
  throw err;
}
