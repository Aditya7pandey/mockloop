import crypto from 'node:crypto';
import { chatJson } from '../llm/json.js';
import { getRole, roundsForLevel, LEVELS } from '../roles/index.js';
import { profileBrief } from '../resume/parse.js';
import { interviewerSystem, turnPrompt, questionGenPrompt, reportPrompt } from './prompts.js';
import {
  analyzeCommunication, aggregateCommunication, normalizeScores, questionScore, roundScore,
  dimensionAverages, recommendation, rubricFor,
} from './scoring.js';
import { saveSession } from '../store.js';

const PERSONAS = {
  screen: [{ name: 'Sofia', title: 'Technical Recruiter' }, { name: 'Aisha', title: 'Engineering Manager' }],
  behavioral: [{ name: 'Aisha', title: 'Engineering Manager' }, { name: 'Rahul', title: 'Director of Engineering' }],
  design: [{ name: 'Marco', title: 'Principal Engineer' }, { name: 'Daniel', title: 'Staff Engineer' }],
  default: [{ name: 'Priya', title: 'Senior Software Engineer' }, { name: 'Daniel', title: 'Staff Engineer' }, { name: 'Mei', title: 'Senior Engineer' }, { name: 'Arjun', title: 'Tech Lead' }],
};

const ROUND_WEIGHTS = { coding: 1.3, design: 1.3, debugging: 1.2, scenario: 1.2, concepts: 1.0, behavioral: 0.9, screen: 0.7 };

const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const shuffle = (arr) => [...arr].sort(() => Math.random() - 0.5);
const now = () => new Date().toISOString();

function choosePersona(type, used) {
  const pool = PERSONAS[type] || PERSONAS.default;
  return pool.find((p) => !used.has(p.name)) || pick(pool);
}

// Session creation -----------------------------------------------------------------------

export async function createSession({ userId, profile, roleId, level, roundIds, candidateName, questionsMode = 'standard' }) {
  const role = getRole(roleId);
  if (!role) throw Object.assign(new Error(`Unknown role ${roleId}`), { status: 400 });
  if (!LEVELS.includes(level)) throw Object.assign(new Error(`Unknown level ${level}`), { status: 400 });

  const defs = roundIds?.length ? role.rounds.filter((r) => roundIds.includes(r.id)) : roundsForLevel(role, level);
  if (!defs.length) throw Object.assign(new Error('Select at least one round'), { status: 400 });

  const usedPersonas = new Set();
  const rounds = defs.map((def) => {
    const persona = choosePersona(def.type, usedPersonas);
    usedPersonas.add(persona.name);
    let planned = def.questions?.[level] ?? 2;
    if (questionsMode === 'quick') planned = 1;
    return {
      id: def.id,
      name: def.name,
      type: def.type,
      minutes: def.minutes,
      maxFollowUps: questionsMode === 'quick' ? Math.min(def.maxFollowUps, 3) : def.maxFollowUps,
      plannedQuestions: planned,
      persona: { ...persona, voiceIndex: usedPersonas.size - 1 },
      editor: def.editor || null,
      status: 'pending',
      questions: [],
      usedBankIds: [],
      startedAt: null,
      endedAt: null,
    };
  });

  const session = {
    id: crypto.randomUUID(),
    userId,
    createdAt: now(),
    updatedAt: now(),
    status: 'active',
    candidateName: candidateName || profile?.name || 'there',
    profile: profile || null,
    roleId,
    roleTitle: role.title,
    level,
    rounds,
    current: { round: 0 },
    transcript: [],
    report: null,
    models: {},
  };

  const first = rounds[0];
  const firstName = String(session.candidateName).split(' ')[0];
  addMessage(session, {
    from: 'interviewer',
    persona: first.persona,
    text: `Hi ${firstName}, I'm ${first.persona.name}, ${first.persona.title}. Thanks for making the time today. This is your ${role.title} interview loop, and it has ${rounds.length} round${rounds.length > 1 ? 's' : ''}: ${rounds.map((r) => r.name).join(', ')}. Please think out loud as you go - I'm as interested in how you reason as in the final answer. Ready? Let's start.`,
    kind: 'greeting',
  });
  await startRound(session, 0, { skipIntro: true });
  await saveSession(session);
  return session;
}

function addMessage(session, msg) {
  const round = session.rounds[session.current.round];
  const entry = { id: crypto.randomUUID(), at: now(), roundId: round?.id, roundName: round?.name, ...msg };
  session.transcript.push(entry);
  return entry;
}

// Rounds & questions ---------------------------------------------------------------------

async function startRound(session, index, { skipIntro = false } = {}) {
  session.current.round = index;
  const round = session.rounds[index];
  round.status = 'active';
  round.startedAt = now();
  if (!skipIntro) {
    addMessage(session, {
      from: 'interviewer',
      persona: round.persona,
      kind: 'round_intro',
      text: `Hi, I'm ${round.persona.name}, ${round.persona.title}. I'll be running the ${round.name} round. We have about ${round.minutes} minutes.`,
    });
  }
  addMessage(session, { from: 'system', kind: 'round_start', text: `${round.name} started`, round: { id: round.id, name: round.name, type: round.type, editor: round.editor } });
  await askNextQuestion(session);
}

function difficultyFilter(level, qIndex) {
  if (level === 'intern') return ['easy'];
  if (level === 'junior') return qIndex === 0 ? ['easy'] : ['easy', 'medium'];
  if (level === 'mid') return ['medium'];
  return qIndex === 0 ? ['medium'] : ['medium', 'hard'];
}

function bankFor(session, round) {
  const def = getRole(session.roleId).rounds.find((r) => r.id === round.id);
  let bank = def.bank;
  if (bank && !Array.isArray(bank)) bank = ['intern', 'junior'].includes(session.level) ? bank.lld : bank.hld;
  return (bank || []).filter((item) => !item.levels || item.levels.includes(session.level));
}

function pickItem(session, round, items) {
  const keyOf = (it) => it.id || it.title || it.q;
  let pool = items.filter((it) => !round.usedBankIds.includes(keyOf(it)));
  if (round.type === 'coding' || round.type === 'debugging') {
    const diffs = difficultyFilter(session.level, round.questions.length);
    const byDiff = pool.filter((it) => !it.difficulty || diffs.includes(it.difficulty));
    if (byDiff.length) pool = byDiff;
  }
  if (!pool.length) pool = items;
  // Prefer items matching resume skills for technical rounds (e.g. a Java bug for a Java dev).
  const skills = new Set((session.profile?.skills || []).map((s) => s.toLowerCase()));
  const ALIASES = { hcl: 'terraform', yaml: 'kubernetes', dockerfile: 'docker', bash: 'linux', javascript: 'react' };
  const matching = pool.filter((it) => it.language && (skills.has(it.language) || skills.has(ALIASES[it.language])));
  const item = matching.length && Math.random() < 0.6 ? pick(matching) : pick(pool);
  round.usedBankIds.push(keyOf(item));
  return item;
}

const LEADS = ['Okay, here is the problem.', "Alright, let's look at this one.", "Here's what I'd like you to work on."];

async function buildQuestion(session, round) {
  const qIndex = round.questions.length;
  const items = bankFor(session, round);
  const base = { index: qIndex, thread: [], followUps: 0, hintsUsed: 0, clarifications: 0, turns: 0, assessment: null, answers: [], status: 'active', latestCode: null };

  if (round.type === 'coding') {
    const it = pickItem(session, round, items);
    const text = `${pick(LEADS)} ${it.title}.\n\n${it.statement}\n\nExamples:\n${it.examples}\n\nConstraints: ${it.constraints}\n\nTake a moment, ask any clarifying questions you have, and talk me through your approach before you start coding. Use the editor on the right when you're ready.`;
    return {
      ...base, kind: 'coding', title: it.title, text, speech: `${it.title}. ${it.statement.replace(/`/g, '')} Talk me through your approach before you start coding.`,
      display: { title: it.title, statement: it.statement, examples: it.examples, constraints: it.constraints, difficulty: it.difficulty, language: it.language },
      promptForModel: `${it.title} (${it.difficulty})\n${it.statement}\nExamples: ${it.examples}\nConstraints: ${it.constraints}`,
      hidden: `Reference: ${it.reference}\nGood follow-up variants to use once solved: ${(it.followUps || []).join(' | ')}`,
      defaultLanguage: it.language || null,
    };
  }
  if (round.type === 'debugging') {
    const it = pickItem(session, round, items);
    const text = `${it.title}.\n\nContext: ${it.context}\n\nWhat we see: ${it.symptom}\n\nHere's the code:\n\`\`\`${it.language}\n${it.code}\n\`\`\`\nWalk me through how you'd find the problem, what the root cause is, and how you'd fix it. The code is also loaded in your editor.`;
    return {
      ...base, kind: 'debugging', title: it.title, text, speech: `${it.title}. ${it.context} What we see: ${it.symptom} The code is in your editor. Walk me through how you'd debug it.`,
      display: { title: it.title, context: it.context, symptom: it.symptom, code: it.code, language: it.language },
      starterCode: it.code, defaultLanguage: it.language,
      promptForModel: `${it.title}\nContext: ${it.context}\nSymptom: ${it.symptom}\nCode:\n${it.code}`,
      hidden: `Actual bug(s): ${it.bug}\nExpected fix: ${it.fix}`,
    };
  }
  if (round.type === 'scenario') {
    const it = pickItem(session, round, items);
    return {
      ...base, kind: 'scenario', title: it.title, text: it.opening, speech: it.opening,
      display: { title: it.title },
      promptForModel: `${it.title}\n${it.opening}`,
      hidden: `Facts you can reveal ONLY when the candidate asks for that specific signal/command:\n${it.hiddenFacts}\nRoot cause (do not reveal): ${it.rootCause}\nIdeal approach: ${it.idealSteps}`,
    };
  }
  if (round.type === 'design') {
    const it = pickItem(session, round, items);
    const text = `${it.prompt} You can use the notes pad on the right to sketch components and APIs as we talk.`;
    return {
      ...base, kind: 'design', title: it.title, text, speech: it.prompt,
      display: { title: it.title },
      promptForModel: `${it.title}: ${it.prompt}`,
      hidden: `A strong answer covers: ${it.keyPoints}\nUse counter questions such as: 10x traffic, a component/region failure, data consistency, cost limits.`,
    };
  }

  // Conversational rounds (screen / concepts / behavioral): personalize with the model.
  const role = getRole(session.roleId);
  const asked = round.questions.map((q) => q.text);
  const fresh = items.filter((it) => !round.usedBankIds.includes(it.q));
  const pool = fresh.length ? fresh : items;

  if (round.type === 'screen' && qIndex === 0) {
    const it = items[0];
    round.usedBankIds.push(it.q);
    return { ...base, kind: round.type, title: null, text: it.q, speech: it.q, promptForModel: it.q, hidden: `Strong answer: ${it.keyPoints}` };
  }

  const seeds = shuffle(pool).slice(0, 5);
  try {
    const { data, provider } = await chatJson({
      task: 'question',
      temperature: 0.7,
      maxTokens: 400,
      messages: [
        { role: 'system', content: 'You write interview questions for a real technical interview. Output only JSON.' },
        { role: 'user', content: questionGenPrompt({ role, round, level: session.level, profileText: profileBrief(session.profile, 1200), seeds, askedSoFar: asked, questionNumber: qIndex + 1, total: round.plannedQuestions }) },
      ],
      validate: (o) => (typeof o.question === 'string' && o.question.trim().length > 10 ? null : '"question" must be a non-empty string'),
    });
    session.models.question = provider;
    const seed = seeds[(Number(data.seed) || 1) - 1] || seeds[0];
    round.usedBankIds.push(seed.q);
    return { ...base, kind: round.type, title: seed.topic || null, text: data.question.trim(), speech: data.question.trim(), promptForModel: data.question.trim(), hidden: `Strong answer: ${data.keyPoints || seed.keyPoints}` };
  } catch (e) {
    console.warn('[engine] question generation failed, using bank question:', e.message);
    const it = seeds[0];
    round.usedBankIds.push(it.q);
    return { ...base, kind: round.type, title: it.topic || null, text: it.q, speech: it.q, promptForModel: it.q, hidden: `Strong answer: ${it.keyPoints}` };
  }
}

async function askNextQuestion(session) {
  const round = session.rounds[session.current.round];
  const q = await buildQuestion(session, round);
  round.questions.push(q);
  q.thread.push({ from: 'interviewer', text: q.text });
  addMessage(session, {
    from: 'interviewer',
    persona: round.persona,
    kind: 'question',
    text: q.text,
    speech: q.speech,
    question: { index: q.index, kind: q.kind, title: q.title, display: q.display || null, starterCode: q.starterCode || null, defaultLanguage: q.defaultLanguage || null },
  });
}

async function finishRound(session) {
  const round = session.rounds[session.current.round];
  round.status = 'done';
  round.endedAt = now();
  addMessage(session, { from: 'system', kind: 'round_end', text: `${round.name} complete` });
  const next = session.rounds.findIndex((r, i) => i > session.current.round && r.status === 'pending');
  if (next === -1) {
    completeSession(session);
  } else {
    await startRound(session, next);
  }
}

function completeSession(session) {
  session.status = 'completed';
  session.completedAt = now();
  const last = session.rounds[session.current.round];
  addMessage(session, {
    from: 'interviewer',
    persona: last.persona,
    kind: 'closing',
    text: "That's the end of the interview. Thank you for your time today - you'll be able to see your detailed feedback report now.",
  });
}

// Turn handling --------------------------------------------------------------------------

function allowedActions(round, q) {
  const isLast = round.questions.length >= round.plannedQuestions;
  const moveOn = isLast ? 'end_round' : 'next_question';
  const hardCap = round.maxFollowUps + 4;
  if (q.turns >= hardCap || q.followUps >= round.maxFollowUps) {
    return q.turns >= hardCap ? [moveOn] : ['answer_candidate', moveOn];
  }
  const acts = ['follow_up', 'counter'];
  if (q.hintsUsed < 2 && ['coding', 'debugging', 'scenario', 'design'].includes(round.type)) acts.push('hint');
  acts.push('answer_candidate', moveOn);
  return acts;
}

function stripSpeakerPrefix(s) {
  return String(s || '').replace(/^\s*(interviewer|[A-Z][a-z]+)\s*:\s*/, '').trim();
}

export async function handleAnswer(session, { text, code, language, meta = {} }) {
  if (session.status !== 'active') throw Object.assign(new Error('Interview already finished'), { status: 409 });
  const round = session.rounds[session.current.round];
  const q = round.questions[round.questions.length - 1];
  const answer = String(text || '').trim();
  const codeChanged = typeof code === 'string' && code.trim() && code !== q.latestCode;
  if (!answer && !codeChanged) throw Object.assign(new Error('Empty answer'), { status: 400 });

  // Work on copies so a model failure leaves the session untouched (client can retry).
  const comm = answer ? analyzeCommunication(answer, meta) : null;
  const draftQ = { ...q, thread: [...q.thread, { from: 'candidate', text: answer || '(updated the code)', codeUpdated: !!codeChanged }], latestCode: codeChanged ? code : q.latestCode, latestLanguage: codeChanged ? language : q.latestLanguage };
  const role = getRole(session.roleId);
  const actions = allowedActions(round, q);

  const { data, provider } = await chatJson({
    task: 'interview',
    temperature: 0.4,
    maxTokens: 900,
    messages: [
      { role: 'system', content: interviewerSystem({ role, round, level: session.level, persona: round.persona }) },
      {
        role: 'user',
        content: turnPrompt({ round, q: draftQ, profileText: profileBrief(session.profile, 900), allowedActions: actions, roundQuestionNumber: q.index + 1, roundQuestionTotal: round.plannedQuestions, latestComm: comm }),
      },
    ],
    validate: (o) => {
      if (!o.scores || typeof o.scores !== 'object') return '"scores" object missing';
      if (typeof o.reply !== 'string' || !o.reply.trim()) return '"reply" must be a non-empty string';
      return null;
    },
  });
  session.models.interview = provider;

  // Commit the candidate turn.
  q.thread = draftQ.thread;
  q.latestCode = draftQ.latestCode;
  q.latestLanguage = draftQ.latestLanguage;
  q.turns += 1;
  if (comm) q.answers.push({ comm });
  const startIdx = session.transcript.length;
  addMessage(session, { from: 'candidate', text: answer || '(updated the code)', code: codeChanged ? code : undefined, language: codeChanged ? language : undefined, comm });

  let action = actions.includes(data.action) ? data.action : null;
  if (!action) action = actions.includes('follow_up') ? 'follow_up' : actions[actions.length - 1];
  if (action === 'next_question' || action === 'end_round') action = actions.includes('end_round') ? 'end_round' : 'next_question';

  const scores = normalizeScores(round.type, data.scores);
  if (Object.keys(scores).length) {
    q.assessment = {
      scores,
      summary: String(data.summary || ''),
      strengths: Array.isArray(data.strengths) ? data.strengths.map(String).slice(0, 5) : [],
      gaps: Array.isArray(data.gaps) ? data.gaps.map(String).slice(0, 5) : [],
      provider,
    };
  }

  if (action === 'follow_up' || action === 'counter') q.followUps += 1;
  if (action === 'hint') {
    q.followUps += 1;
    q.hintsUsed += 1;
  }
  if (action === 'answer_candidate') q.clarifications += 1;

  const reply = stripSpeakerPrefix(data.reply);
  q.thread.push({ from: 'interviewer', text: reply });
  addMessage(session, { from: 'interviewer', persona: round.persona, kind: action, text: reply });

  if (action === 'next_question' || action === 'end_round') {
    q.status = 'done';
    if (round.questions.length < round.plannedQuestions) await askNextQuestion(session);
    else await finishRound(session);
  }

  session.updatedAt = now();
  await saveSession(session);
  return { newMessages: session.transcript.slice(startIdx), provider };
}

export async function skipQuestion(session) {
  if (session.status !== 'active') throw Object.assign(new Error('Interview already finished'), { status: 409 });
  const round = session.rounds[session.current.round];
  const q = round.questions[round.questions.length - 1];
  const startIdx = session.transcript.length;
  q.status = 'skipped';
  if (!q.assessment) {
    q.assessment = { scores: Object.fromEntries(rubricFor(round.type).map(([k]) => [k, 0])), summary: 'Skipped without an answer.', strengths: [], gaps: ['Question skipped'] };
  }
  addMessage(session, { from: 'candidate', kind: 'skip', text: '(skipped this question)' });
  addMessage(session, { from: 'interviewer', persona: round.persona, kind: 'next_question', text: "No problem, let's move on." });
  if (round.questions.length < round.plannedQuestions) await askNextQuestion(session);
  else await finishRound(session);
  session.updatedAt = now();
  await saveSession(session);
  return { newMessages: session.transcript.slice(startIdx) };
}

export async function skipRound(session) {
  if (session.status !== 'active') throw Object.assign(new Error('Interview already finished'), { status: 409 });
  const round = session.rounds[session.current.round];
  const startIdx = session.transcript.length;
  round.status = round.questions.some((q) => q.assessment) ? 'done' : 'skipped';
  // Unanswered current question does not count against the candidate when skipping a whole round.
  round.questions = round.questions.filter((q) => q.assessment);
  round.endedAt = now();
  addMessage(session, { from: 'system', kind: 'round_end', text: `${round.name} ended early` });
  const next = session.rounds.findIndex((r, i) => i > session.current.round && r.status === 'pending');
  if (next === -1) completeSession(session);
  else await startRound(session, next);
  session.updatedAt = now();
  await saveSession(session);
  return { newMessages: session.transcript.slice(startIdx) };
}

// Pause ----------------------------------------------------------------------------------
// While paused the round clock stops: the paused stretch is added to round.pausedMs on resume,
// and the client subtracts pausedMs (plus any pause in progress) from the time since startedAt.

function settlePause(session) {
  if (!session.pausedAt) return;
  const round = session.rounds[session.current.round];
  if (round?.startedAt) round.pausedMs = (round.pausedMs || 0) + Math.max(0, Date.now() - new Date(session.pausedAt).getTime());
  session.pausedAt = null;
}

export async function pauseInterview(session) {
  if (session.status === 'active' && !session.pausedAt) {
    session.pausedAt = now();
    session.updatedAt = now();
    await saveSession(session);
  }
  return session;
}

export async function resumeInterview(session) {
  if (session.pausedAt) {
    settlePause(session);
    session.updatedAt = now();
    await saveSession(session);
  }
  return session;
}

export async function endInterview(session) {
  settlePause(session);
  if (session.status === 'active') {
    const round = session.rounds[session.current.round];
    round.questions = round.questions.filter((q) => q.assessment);
    round.status = round.questions.length ? 'done' : 'skipped';
    for (const r of session.rounds) if (r.status === 'pending') r.status = 'skipped';
    completeSession(session);
    await saveSession(session);
  }
  return session;
}

// Report ---------------------------------------------------------------------------------

export async function buildReport(session, { force = false } = {}) {
  if (session.report && !force) return session.report;
  const role = getRole(session.roleId);

  const rounds = session.rounds
    .filter((r) => r.questions.some((q) => q.assessment))
    .map((r) => ({
      id: r.id,
      name: r.name,
      type: r.type,
      interviewer: `${r.persona.name}, ${r.persona.title}`,
      score: roundScore(r),
      dimensions: dimensionAverages(r),
      questions: r.questions
        .filter((q) => q.assessment)
        .map((q) => ({
          index: q.index,
          title: q.title,
          text: q.text,
          kind: q.kind,
          status: q.status,
          score: questionScore(q),
          scores: q.assessment.scores,
          summary: q.assessment.summary,
          strengths: q.assessment.strengths,
          gaps: q.assessment.gaps,
          followUps: q.followUps,
          hintsUsed: q.hintsUsed,
          exchanges: q.thread.filter((m) => m.from === 'candidate').length,
        })),
    }));

  const scored = rounds.filter((r) => r.score != null);
  const weightSum = scored.reduce((n, r) => n + (ROUND_WEIGHTS[r.type] || 1), 0);
  const overallTech = weightSum ? scored.reduce((n, r) => n + r.score * (ROUND_WEIGHTS[r.type] || 1), 0) / weightSum : null;

  const allAnswers = session.rounds.flatMap((r) => r.questions.flatMap((q) => q.answers));
  const comm = aggregateCommunication(allAnswers);
  const llmComm = rounds.flatMap((r) => r.questions.map((q) => q.scores?.communication)).filter((x) => x != null);
  const llmCommAvg = llmComm.length ? llmComm.reduce((a, b) => a + b, 0) / llmComm.length : null;
  const communicationScore = llmCommAvg == null ? comm?.deliveryScore ?? null
    : comm?.deliveryScore != null ? +(0.65 * llmCommAvg + 0.35 * comm.deliveryScore).toFixed(1) : +llmCommAvg.toFixed(1);

  const overall = overallTech == null ? null : +overallTech.toFixed(1);
  const rec = overall == null ? { level: 'Incomplete', note: 'Not enough answered questions to make a decision.' } : recommendation(overall, rounds);
  const plannedRounds = session.rounds.length;
  if (overall != null && scored.length < plannedRounds) {
    const partial = `Provisional: based on ${scored.length} of ${plannedRounds} rounds.`;
    rec.note = rec.note ? `${rec.note} ${partial}` : partial;
    if (scored.length < Math.ceil(plannedRounds / 2)) rec.level = `${rec.level} (incomplete loop)`;
  }

  const report = {
    generatedAt: now(),
    candidateName: session.candidateName,
    roleTitle: session.roleTitle,
    level: session.level,
    overall,
    recommendation: rec,
    communication: { score: communicationScore, interviewerRating: llmCommAvg == null ? null : +llmCommAvg.toFixed(1), metrics: comm },
    rounds,
    skippedRounds: session.rounds.filter((r) => r.status === 'skipped').map((r) => r.name),
    narrative: null,
  };

  if (scored.length) {
    try {
      const { data, provider } = await chatJson({
        task: 'report',
        temperature: 0.3,
        maxTokens: 1800,
        messages: [
          { role: 'system', content: 'You are a hiring committee member writing precise, constructive interview feedback. Output only JSON.' },
          { role: 'user', content: reportPrompt({ role, level: session.level, rounds, overall, recommendation: rec.level, comm }) },
        ],
        validate: (o) => (typeof o.summary === 'string' ? null : '"summary" missing'),
      });
      report.narrative = { ...data, provider };
    } catch (e) {
      console.warn('[report] narrative generation failed:', e.message);
      report.narrative = {
        summary: `Overall ${overall}/10 (${rec.level}). Detailed AI narrative unavailable right now - per-round results below are complete.`,
        strengths: rounds.flatMap((r) => r.questions.flatMap((q) => q.strengths)).slice(0, 5),
        improvements: rounds.flatMap((r) => r.questions.flatMap((q) => q.gaps)).slice(0, 5),
        communicationFeedback: '',
        roundFeedback: {},
        studyPlan: [],
        fallback: true,
      };
    }
  }

  session.report = report;
  await saveSession(session);
  return report;
}

// Public view (hide interviewer notes, reference solutions, hidden facts) ----------------

export function publicSession(session) {
  return {
    id: session.id,
    status: session.status,
    candidateName: session.candidateName,
    roleId: session.roleId,
    roleTitle: session.roleTitle,
    level: session.level,
    createdAt: session.createdAt,
    current: session.current,
    rounds: session.rounds.map((r) => ({
      id: r.id, name: r.name, type: r.type, minutes: r.minutes, status: r.status, persona: r.persona, editor: r.editor,
      plannedQuestions: r.plannedQuestions, asked: r.questions.length, startedAt: r.startedAt, pausedMs: r.pausedMs || 0,
    })),
    pausedAt: session.pausedAt || null,
    transcript: session.transcript,
    hasReport: !!session.report,
  };
}
