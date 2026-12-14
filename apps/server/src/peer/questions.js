// The 10 questions a peer interviewer asks their partner: written from the partner's resume and
// the role's question banks. Spoken rounds (resume deep-dive, concepts, behavioral) are
// personalised by the model in one call; coding, design and debugging problems come straight from
// the banks so their reference answers stay correct. If the model is unavailable every slot falls
// back to a bank question, so preparing a session never fails.
import { chatJson } from '../llm/json.js';
import { getRole } from '../roles/index.js';
import { profileBrief } from '../resume/parse.js';

export const QUESTION_COUNT = 10;

const shuffle = (arr) => [...arr].sort(() => Math.random() - 0.5);
const clip = (s, n) => (String(s || '').length > n ? `${String(s).slice(0, n - 1)}…` : String(s || ''));

const DIFFICULTY = { intern: ['easy'], junior: ['easy', 'medium'], mid: ['medium'], senior: ['medium', 'hard'] };

/** Every bank item of the role, by round type, for this level. */
function banksFor(role, level) {
  const out = {};
  for (const round of role.rounds) {
    let bank = round.bank;
    if (bank && !Array.isArray(bank)) bank = ['intern', 'junior'].includes(level) ? bank.lld : bank.hld;
    const items = (bank || []).filter((it) => !it.levels || it.levels.includes(level));
    (out[round.type] ||= []).push(...items);
  }
  return out;
}

function byDifficulty(items, level) {
  const ok = items.filter((it) => !it.difficulty || DIFFICULTY[level].includes(it.difficulty));
  return ok.length ? ok : items;
}

/** A bank problem as a question an interviewer can read out, with what a strong answer covers. */
function fixedQuestion(type, it) {
  if (type === 'coding') {
    return {
      kind: 'coding',
      text: `${it.title}. ${it.statement}${it.examples ? `\n\nExamples:\n${it.examples}` : ''}\n\nAsk them to talk through a brute force, then an optimal approach, and its time/space complexity.`,
      keyPoints: clip(`Reference approach: ${it.reference || ''}${it.followUps?.length ? `\nFollow-ups: ${it.followUps.join(' | ')}` : ''}`, 1500),
    };
  }
  if (type === 'debugging') {
    return {
      kind: 'debugging',
      text: `${it.title}. ${it.context}\nWhat we see: ${it.symptom}\n\n\`\`\`${it.language || ''}\n${it.code}\n\`\`\`\nHow would you find and fix the problem?`,
      keyPoints: clip(`Bug: ${it.bug}\nFix: ${it.fix}`, 1500),
    };
  }
  if (type === 'scenario') {
    return {
      kind: 'scenario',
      text: `${it.title}. ${it.opening}`,
      keyPoints: clip(`Root cause: ${it.rootCause}\nIdeal approach: ${it.idealSteps}\nFacts to reveal only if asked: ${it.hiddenFacts}`, 1500),
    };
  }
  return { kind: 'design', text: `${it.title}. ${it.prompt}`, keyPoints: clip(it.keyPoints, 1500) };
}

/**
 * The plan for one candidate: 7 spoken slots for the model to personalise (each with a bank seed
 * to fall back on) and 3 fixed problems.
 */
function plan(role, level) {
  const banks = banksFor(role, level);
  const take = (type, n) => shuffle(banks[type] || []).slice(0, n);
  const spoken = [
    ...take('screen', 2).map((s) => ({ kind: 'resume', seed: s })),
    ...take('concepts', 3).map((s) => ({ kind: 'concepts', seed: s })),
    ...take('behavioral', 2).map((s) => ({ kind: 'behavioral', seed: s })),
  ];
  const fixed = [];
  const coding = byDifficulty(banks.coding || [], level);
  if (coding.length) fixed.push(fixedQuestion('coding', shuffle(coding)[0]));
  if (banks.design?.length) fixed.push(fixedQuestion('design', shuffle(banks.design)[0]));
  const debugging = byDifficulty(banks.debugging || [], level);
  if (debugging.length) fixed.push(fixedQuestion('debugging', shuffle(debugging)[0]));
  else if (banks.scenario?.length) fixed.push(fixedQuestion('scenario', shuffle(banks.scenario)[0]));
  // Roles without one of the problem types get extra concept questions instead.
  const spareConcepts = shuffle((banks.concepts || []).filter((c) => !spoken.some((s) => s.seed === c)));
  while (spoken.length + fixed.length < QUESTION_COUNT && spareConcepts.length) spoken.push({ kind: 'concepts', seed: spareConcepts.pop() });
  return { spoken, fixed };
}

function personalisePrompt({ role, level, profileText, spoken }) {
  return `You are preparing questions for a peer mock interview for a ${role.title} role (${level} level). Another engineer will read these out to the candidate below.

CANDIDATE RESUME (brief):
${profileText}

Rewrite each question idea below into one question for THIS candidate. Rules:
- "resume" items: ask about a specific project, company or claim from their resume (name it).
- "concepts" items: keep the concept, but tie it to a technology from their resume when it fits naturally.
- "behavioral" items: keep the theme; you may reference a real role or project of theirs.
- 1-2 spoken sentences each, no numbering, no preamble.
- keyPoints: what a strong answer must cover, in one line, so the interviewer can mark it.

QUESTION IDEAS:
${spoken.map((s, i) => `${i + 1}. [${s.kind}] ${s.seed.q}`).join('\n')}

Return ONLY JSON with exactly ${spoken.length} items in the same order:
{"questions": [{"question": "...", "keyPoints": "..."}]}`;
}

/** The questions for one candidate, in interview order (resume first, problems last). */
export async function questionsFor({ roleId, level, resume }) {
  const role = getRole(roleId);
  const { spoken, fixed } = plan(role, level);
  let written = [];
  if (spoken.length) {
    try {
      const { data } = await chatJson({
        task: 'question',
        temperature: 0.6,
        maxTokens: 1600,
        messages: [
          { role: 'system', content: 'You write interview questions for a real technical interview. Output only JSON.' },
          { role: 'user', content: personalisePrompt({ role, level, profileText: profileBrief(resume, 1400), spoken }) },
        ],
        validate: (o) => (Array.isArray(o.questions) && o.questions.length >= Math.ceil(spoken.length / 2) ? null : '"questions" must be an array of questions'),
      });
      written = data.questions;
    } catch (e) {
      console.warn('[peer] question personalisation failed, using bank questions:', e.message);
    }
  }
  const spokenQs = spoken.map((s, i) => {
    const w = written[i];
    const text = typeof w?.question === 'string' && w.question.trim().length > 10 ? w.question.trim() : s.seed.q;
    return { kind: s.kind, text: clip(text, 1000), keyPoints: clip((typeof w?.keyPoints === 'string' && w.keyPoints.trim()) || s.seed.keyPoints, 1500) };
  });
  return [...spokenQs, ...fixed].slice(0, QUESTION_COUNT);
}
