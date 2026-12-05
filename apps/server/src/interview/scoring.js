// Rubrics, deterministic communication metrics, and score aggregation. Aggregation is done
// in code (not by the model) so the final verdict is stable even with small models.

export const RUBRICS = {
  screen: [
    ['relevance', 'Answers the actual question with relevant experience'],
    ['ownership', 'Clear personal contribution and depth on past work'],
    ['impact', 'Concrete outcomes, numbers, business/user impact'],
    ['communication', 'Clear, concise, well-structured explanation'],
  ],
  behavioral: [
    ['star_structure', 'Situation, Task, Action, Result are all present and specific'],
    ['ownership', 'Personal actions and accountability ("I", not just "we")'],
    ['impact', 'Measurable result and lessons learned'],
    ['self_awareness', 'Reflection, growth, handling of feedback/conflict'],
    ['communication', 'Clear, concise, engaging storytelling'],
  ],
  concepts: [
    ['accuracy', 'Technically correct statements'],
    ['depth', 'Understands why/how, not just definitions; handles twists'],
    ['examples', 'Uses concrete real-world examples or experience'],
    ['communication', 'Explains clearly, structured, at the right level'],
  ],
  coding: [
    ['problem_solving', 'Clarifies, finds a good approach, considers alternatives'],
    ['correctness', 'Code/solution is correct, handles edge cases'],
    ['code_quality', 'Readable, well-structured, idiomatic code'],
    ['complexity', 'Correct time/space analysis and optimization'],
    ['communication', 'Thinks aloud, explains approach and code clearly'],
  ],
  debugging: [
    ['diagnosis', 'Systematically localizes the bug; reproduces/hypothesizes'],
    ['root_cause', 'Explains the true root cause, not just the symptom'],
    ['fix_quality', 'Fix is correct, robust, and considers related issues'],
    ['prevention', 'Tests, monitoring, or practices to prevent recurrence'],
    ['communication', 'Explains reasoning clearly'],
  ],
  scenario: [
    ['methodology', 'Structured, hypothesis-driven investigation; mitigation first'],
    ['tooling', 'Asks for the right signals/commands/metrics'],
    ['root_cause', 'Identifies the actual root cause from evidence'],
    ['remediation', 'Correct fix plus prevention and follow-ups'],
    ['communication', 'Clear, calm, structured incident communication'],
  ],
  design: [
    ['requirements', 'Clarifies functional/non-functional requirements and scale'],
    ['architecture', 'Sound high-level components, data flow, and data model'],
    ['tradeoffs', 'Justifies choices and discusses alternatives'],
    ['scalability_reliability', 'Handles scale, bottlenecks, failures, consistency'],
    ['communication', 'Drives the discussion with clear structure'],
  ],
};

export function rubricFor(type) {
  return RUBRICS[type] || RUBRICS.concepts;
}

const FILLERS = ['um', 'uh', 'umm', 'uhh', 'er', 'erm', 'hmm', 'like', 'you know', 'basically', 'actually', 'literally', 'sort of', 'kind of', 'i mean', 'so yeah'];
const HEDGES = ['i think', 'i guess', 'maybe', 'probably', 'not sure', 'i believe', 'kind of', 'sort of'];

function countPhrases(text, list) {
  const t = ` ${text.toLowerCase().replace(/[^a-z' ]+/g, ' ')} `;
  let n = 0;
  const hits = {};
  for (const p of list) {
    const re = new RegExp(` ${p} `, 'g');
    const c = (t.match(re) || []).length;
    if (c) {
      hits[p] = c;
      n += c;
    }
  }
  return { n, hits };
}

/**
 * Deterministic communication metrics for one answer.
 * meta: { mode: 'voice'|'text', speakingSeconds, responseLatencySeconds }
 */
export function analyzeCommunication(text, meta = {}) {
  const words = (text.match(/[A-Za-z0-9'+#.-]+/g) || []).length;
  const fillers = countPhrases(text, FILLERS);
  const hedges = countPhrases(text, HEDGES);
  const sentences = Math.max(1, (text.match(/[.!?]+(\s|$)/g) || []).length);
  const voice = meta.mode === 'voice' && meta.speakingSeconds > 3;
  const wpm = voice ? Math.round((words / meta.speakingSeconds) * 60) : null;
  const structureMarkers = (text.toLowerCase().match(/\b(first|second|third|then|next|finally|because|so that|for example|trade-?off|in summary|to summarize)\b/g) || []).length;

  return {
    words,
    mode: meta.mode || 'text',
    wpm,
    fillerCount: fillers.n,
    fillerRate: words ? +(fillers.n / words).toFixed(3) : 0,
    fillers: fillers.hits,
    hedgeCount: hedges.n,
    avgSentenceWords: Math.round(words / sentences),
    structureMarkers,
    responseLatencySeconds: meta.responseLatencySeconds ?? null,
  };
}

/** 0-10 delivery score from aggregated metrics (only meaningful when enough words). */
export function deliveryScore(agg) {
  if (!agg || agg.words < 30) return null;
  let s = 10;
  const fr = agg.fillerRate;
  if (fr > 0.02) s -= Math.min(3, (fr - 0.02) * 60);
  if (agg.wpm) {
    // wpm includes natural thinking pauses while the mic is open, so the lower bound is lenient.
    if (agg.wpm < 85) s -= Math.min(2.5, (85 - agg.wpm) / 15);
    if (agg.wpm > 175) s -= Math.min(2.5, (agg.wpm - 175) / 15);
  }
  const hedgeRate = agg.hedgeCount / agg.words;
  if (hedgeRate > 0.015) s -= Math.min(1.5, (hedgeRate - 0.015) * 60);
  if (agg.avgSentenceWords > 40) s -= 1; // run-on answers (text mode mostly)
  if (agg.avgAnswerWords < 20) s -= 2; // too terse
  return Math.max(0, Math.min(10, +s.toFixed(1)));
}

export function aggregateCommunication(answers) {
  const list = answers.filter((a) => a.comm);
  if (!list.length) return null;
  const words = list.reduce((n, a) => n + a.comm.words, 0);
  const fillers = list.reduce((n, a) => n + a.comm.fillerCount, 0);
  const hedges = list.reduce((n, a) => n + a.comm.hedgeCount, 0);
  const voiced = list.filter((a) => a.comm.wpm);
  const fillerHits = {};
  for (const a of list) for (const [k, v] of Object.entries(a.comm.fillers || {})) fillerHits[k] = (fillerHits[k] || 0) + v;
  const latencies = list.map((a) => a.comm.responseLatencySeconds).filter((x) => x != null);
  const agg = {
    answers: list.length,
    words,
    avgAnswerWords: Math.round(words / list.length),
    fillerRate: words ? +(fillers / words).toFixed(3) : 0,
    fillerCount: fillers,
    topFillers: Object.entries(fillerHits).sort((a, b) => b[1] - a[1]).slice(0, 5),
    hedgeCount: hedges,
    wpm: voiced.length ? Math.round(voiced.reduce((n, a) => n + a.comm.wpm, 0) / voiced.length) : null,
    voiceAnswers: voiced.length,
    avgSentenceWords: Math.round(list.reduce((n, a) => n + a.comm.avgSentenceWords, 0) / list.length),
    avgResponseLatencySeconds: latencies.length ? +(latencies.reduce((a, b) => a + b, 0) / latencies.length).toFixed(1) : null,
  };
  agg.deliveryScore = deliveryScore(agg);
  return agg;
}

const clamp = (x) => Math.max(0, Math.min(10, Number(x) || 0));
const avg = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

export function normalizeScores(type, scores = {}) {
  const out = {};
  for (const [key] of rubricFor(type)) {
    if (scores[key] != null && !Number.isNaN(Number(scores[key]))) out[key] = clamp(scores[key]);
  }
  return out;
}

/** Question score = mean of rubric dims, minus a small penalty per hint used. */
export function questionScore(q) {
  if (!q.assessment?.scores) return null;
  const vals = Object.values(q.assessment.scores);
  if (!vals.length) return null;
  return +Math.max(0, avg(vals) - 0.5 * (q.hintsUsed || 0)).toFixed(2);
}

export function roundScore(round) {
  const qs = round.questions.map(questionScore).filter((x) => x != null);
  if (!qs.length) return null;
  return +avg(qs).toFixed(2);
}

export function dimensionAverages(round) {
  const dims = {};
  for (const q of round.questions) {
    for (const [k, v] of Object.entries(q.assessment?.scores || {})) (dims[k] ||= []).push(v);
  }
  return Object.fromEntries(Object.entries(dims).map(([k, v]) => [k, +avg(v).toFixed(1)]));
}

const CORE_TYPES = new Set(['coding', 'debugging', 'scenario', 'design', 'concepts']);

export function recommendation(overall, rounds) {
  let level;
  if (overall >= 8.2) level = 'Strong Hire';
  else if (overall >= 6.8) level = 'Hire';
  else if (overall >= 5.6) level = 'Lean Hire';
  else if (overall >= 4.2) level = 'Lean No Hire';
  else level = 'No Hire';
  // Bar-raiser style rule: a very weak core technical round caps the outcome.
  const weakCore = rounds.find((r) => CORE_TYPES.has(r.type) && r.score != null && r.score < 4);
  const order = ['No Hire', 'Lean No Hire', 'Lean Hire', 'Hire', 'Strong Hire'];
  if (weakCore && order.indexOf(level) > 1) {
    return { level: 'Lean No Hire', note: `Capped because the ${weakCore.name} round scored below 4/10.` };
  }
  return { level, note: null };
}
