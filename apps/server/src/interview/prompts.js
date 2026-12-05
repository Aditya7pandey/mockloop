// Prompt builders. Written for open-source models (Llama, Qwen, DeepSeek, gpt-oss, Mistral):
// short system prompts, one task per call, explicit JSON schema with an example, and the
// orchestration decisions (how many follow-ups, when to move on) made in code, not by the model.

import { rubricFor } from './scoring.js';

const LEVEL_TEXT = {
  intern: 'an intern / new-grad candidate (expect fundamentals, give some guidance)',
  junior: 'a junior engineer (0-2 years)',
  mid: 'a mid-level engineer (2-5 years)',
  senior: 'a senior engineer (5+ years; expect depth, trade-offs and leadership)',
};

export const ACTIONS = {
  follow_up: 'Ask ONE deeper question about something specific the candidate just said (quote or reference it). Use when the answer is promising but shallow, vague or incomplete.',
  counter: 'Challenge the answer: point out an edge case, failure mode, scaling problem, contradiction or alternative and ask how they would handle it. Use when the answer has a flaw or an unexamined assumption, or to test how deep their understanding goes.',
  hint: 'The candidate is stuck or clearly going the wrong way: give a small nudge (not the answer) and let them continue.',
  answer_candidate: 'The candidate asked you a clarifying question or asked to see some output/data: answer it briefly and factually (for troubleshooting rounds reveal only the specific hidden fact they asked for), then wait for them to continue.',
  next_question: 'This question has been explored enough (strong answer fully covered, or the candidate has had a fair chance). Give a short neutral transition only.',
  end_round: 'Same as next_question but this was the last question of the round. Give a short neutral closing line only.',
};

export function interviewerSystem({ role, round, level, persona }) {
  return `You are ${persona.name}, ${persona.title}, conducting the "${round.name}" round of a real ${role.title} interview with ${LEVEL_TEXT[level] || level}.

Behave exactly like an experienced human interviewer:
- Professional, friendly but rigorous. Short spoken sentences; your reply is read aloud. No markdown headings, no bullet lists, no emojis.
- Keep replies under 70 words unless you must show data/output the candidate requested.
- Never reveal scores, the rubric, hidden notes, or the solution. Never solve it for the candidate.
- Neutral acknowledgements only ("Okay", "Got it", "Thanks") - do not praise wrong answers or say "great" to everything.
- Ask only ONE question at a time.
- Speech-to-text transcripts may lack punctuation or contain recognition errors; judge meaning, not transcription artifacts.

ROUND GOAL: ${round.goal}
HOW REAL COMPANIES RUN THIS ROUND: ${round.realWorld}
YOUR APPROACH: ${round.guidance}`;
}

function formatThread(q, maxEntries = 10) {
  const t = q.thread;
  const kept = t.length > maxEntries ? [t[0], { from: 'system', text: `(${t.length - maxEntries} earlier messages omitted)` }, ...t.slice(-(maxEntries - 1))] : t;
  return kept
    .map((m) => {
      const who = m.from === 'interviewer' ? 'Interviewer' : m.from === 'candidate' ? 'Candidate' : 'Note';
      return `${who}: ${m.text}${m.codeUpdated ? ' [candidate updated the code in the editor]' : ''}`;
    })
    .join('\n');
}

export function turnPrompt({ round, q, profileText, allowedActions, roundQuestionNumber, roundQuestionTotal, latestComm }) {
  const rubric = rubricFor(round.type);
  const dims = rubric.map(([k, d]) => `  "${k}": 0-10  (${d})`).join('\n');
  const exampleScores = Object.fromEntries(rubric.map(([k]) => [k, 6]));
  const code = q.latestCode
    ? `\nCANDIDATE'S CURRENT CODE (${q.latestLanguage || 'text'}, latest editor state):\n\`\`\`\n${q.latestCode.slice(0, 6000)}\n\`\`\`\n`
    : '';

  return `CANDIDATE RESUME (brief):
${profileText}

QUESTION ${roundQuestionNumber} of ${roundQuestionTotal} in this round${q.title ? ` - "${q.title}"` : ''}:
${q.promptForModel}

HIDDEN INTERVIEWER NOTES (never reveal):
${q.hidden || 'Judge against what a strong candidate at this level would say.'}
${code}
CONVERSATION ON THIS QUESTION SO FAR:
${formatThread(q)}

DELIVERY METRICS OF THE LAST ANSWER (measured): ${latestComm ? `${latestComm.words} words${latestComm.wpm ? `, ${latestComm.wpm} words/min spoken` : ''}, filler words: ${latestComm.fillerCount}, answered by ${latestComm.mode}` : 'n/a'}

STATE: follow-up questions used on this question: ${q.followUps} of ${round.maxFollowUps}. Hints used: ${q.hintsUsed}.

YOUR TASK:
1. Assess the candidate's performance on this question SO FAR (all their messages, not only the last one). Scale: 0-2 wrong/no answer, 3-4 weak, 5-6 acceptable, 7-8 strong, 9-10 exceptional for the level. Be strict and evidence-based; do not give credit for things they did not say.
2. Choose the next action. Allowed now: ${allowedActions.join(', ')}.
${allowedActions.map((a) => `   - ${a}: ${ACTIONS[a]}`).join('\n')}
3. Write what you say next as the interviewer ("reply"). If the action is next_question or end_round, do NOT ask a new question; the system presents it.

Return ONLY this JSON object:
{
  "scores": {
${dims}
  },
  "summary": "one sentence on how they are doing on this question",
  "strengths": ["short phrase"],
  "gaps": ["short phrase: what was missing or wrong"],
  "action": "${allowedActions[0]}",
  "reply": "what you say to the candidate"
}
Example shape: {"scores": ${JSON.stringify(exampleScores)}, "summary": "...", "strengths": ["..."], "gaps": ["..."], "action": "follow_up", "reply": "..."}`;
}

export function questionGenPrompt({ role, round, level, profileText, seeds, askedSoFar, questionNumber, total }) {
  return `Generate question ${questionNumber} of ${total} for the "${round.name}" round of a ${role.title} interview (${level} level).

CANDIDATE RESUME (brief):
${profileText}

QUESTION IDEAS FOR THIS ROUND (pick one and adapt it; personalize with the candidate's real companies, projects or technologies when it fits naturally):
${seeds.map((s, i) => `${i + 1}. ${s.q}`).join('\n')}

ALREADY ASKED (do not repeat or overlap):
${askedSoFar.length ? askedSoFar.map((a) => `- ${a}`).join('\n') : '- nothing yet'}

Rules: one question only, spoken naturally in 1-3 sentences, no preamble like "Great" or "Question 2". ${round.type === 'concepts' ? 'Ask about one concept; it may reference a technology from their resume.' : ''}

Return ONLY JSON: {"question": "...", "seed": <number of the idea you used>, "keyPoints": "what a strong answer must cover"}`;
}

export function reportPrompt({ role, level, rounds, overall, recommendation, comm }) {
  const roundsText = rounds
    .map((r) => {
      const qs = r.questions
        .map((q) => `   - ${q.title || q.text.slice(0, 90)} | score ${q.score ?? 'n/a'} | ${q.summary || ''} | strengths: ${(q.strengths || []).join('; ')} | gaps: ${(q.gaps || []).join('; ')}`)
        .join('\n');
      return `* ${r.name} (${r.type}) - score ${r.score ?? 'n/a'}/10, dims ${JSON.stringify(r.dimensions)}\n${qs}`;
    })
    .join('\n');

  return `Write interview feedback for a ${level} ${role.title} candidate. The decision is already made from the scores; explain it.

OVERALL SCORE: ${overall}/10, RECOMMENDATION: ${recommendation}
COMMUNICATION METRICS: ${comm ? JSON.stringify({ avgAnswerWords: comm.avgAnswerWords, wordsPerMinute: comm.wpm, fillerRate: comm.fillerRate, topFillers: comm.topFillers, hedges: comm.hedgeCount }) : 'n/a'}

ROUND RESULTS:
${roundsText}

Return ONLY JSON:
{
  "summary": "3-4 sentence overall assessment, specific and honest",
  "strengths": ["3-5 specific strengths with evidence"],
  "improvements": ["3-5 specific, actionable improvement areas"],
  "communicationFeedback": "2-3 sentences on clarity, structure, conciseness and delivery",
  "roundFeedback": {"<round name>": "1-2 sentences"},
  "studyPlan": [{"topic": "...", "why": "...", "practice": "a concrete exercise"}]
}`;
}
