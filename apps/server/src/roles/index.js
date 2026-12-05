// Role definitions: each role is an interview "loop" modeled on how tech companies run it
// in 2025-2026 (recruiter/HM screen, technical rounds, design, behavioral).

import { DSA, FRONTEND_CODING, AI_CODING, SQL_CODING, DS_PYTHON, IAC_CODING } from './banks/coding.js';
import { SDE_BUGS, FRONTEND_BUGS, AI_BUGS, DATA_BUGS, INFRA_BUGS, SCENARIOS, AI_SCENARIOS } from './banks/debugging.js';
import { SCREEN, BEHAVIORAL, CONCEPTS, DESIGN } from './banks/conversational.js';

export const LEVELS = ['intern', 'junior', 'mid', 'senior'];

// Shared round templates -----------------------------------------------------------------

const screenRound = (extra = {}) => ({
  id: 'screen',
  name: 'Recruiter / Hiring-Manager Screen',
  type: 'screen',
  minutes: 15,
  questions: { intern: 2, junior: 2, mid: 3, senior: 3 },
  maxFollowUps: 2,
  goal: 'Understand the candidate’s background, motivation and depth of ownership on past work.',
  realWorld: 'Usually a 20-30 minute call with a recruiter or hiring manager before technical rounds. Resume walk-through, one project deep-dive, motivation. Interviewers listen for clear, concise storytelling and genuine ownership.',
  guidance: 'Personalize questions using the resume: name their actual companies and projects. Probe vague claims ("we improved performance" -> by how much, what did YOU do?).',
  bank: SCREEN,
  ...extra,
});

const behavioralRound = (extra = {}) => ({
  id: 'behavioral',
  name: 'Behavioral / Culture Fit',
  type: 'behavioral',
  minutes: 25,
  questions: { intern: 2, junior: 2, mid: 3, senior: 3 },
  maxFollowUps: 2,
  goal: 'Assess collaboration, ownership, handling conflict and failure, and growth mindset using STAR stories.',
  realWorld: 'Every major company runs a dedicated behavioral round (e.g. Amazon Leadership Principles, Google "Googleyness", Meta "Jedi"). Interviewers expect Situation-Task-Action-Result stories with the candidate’s personal actions and measurable results, then dig into details to verify the story is real.',
  guidance: 'If the answer lacks a concrete situation, personal actions, or a result, ask for it. Probe "what would you do differently?" and "what did YOU specifically do?".',
  bank: BEHAVIORAL,
  ...extra,
});

const codingRound = (bank, extra = {}) => ({
  id: 'coding',
  name: 'Coding (Data Structures & Algorithms)',
  type: 'coding',
  minutes: 45,
  questions: { intern: 1, junior: 2, mid: 2, senior: 2 },
  maxFollowUps: 6,
  editor: { languages: ['python', 'javascript', 'java', 'cpp', 'go'], default: 'python', runnable: ['javascript'] },
  goal: 'Evaluate problem solving, coding fluency, correctness, complexity analysis and communication while coding.',
  realWorld: 'Live coding in a shared editor for 45 minutes (phone screen + 2-3 onsite rounds at FAANG-style companies). Candidates are expected to clarify the problem, discuss a brute force then an optimal approach, write clean working code, test it with examples and edge cases, and state time/space complexity. Thinking aloud matters as much as the final code.',
  guidance: 'Let the candidate clarify and propose an approach BEFORE coding; challenge suboptimal complexity; when code is submitted, check it against the reference, ask them to dry-run an example, ask about edge cases and complexity, then a follow-up variant if time allows. Do not write code for them.',
  bank,
  ...extra,
});

const debuggingRound = (bank, extra = {}) => ({
  id: 'debugging',
  name: 'Debugging & Code Review',
  type: 'debugging',
  minutes: 30,
  questions: { intern: 1, junior: 2, mid: 2, senior: 2 },
  maxFollowUps: 4,
  editor: { languages: ['python', 'javascript', 'java', 'sql', 'yaml', 'bash', 'dockerfile'], default: 'auto', runnable: ['javascript'] },
  goal: 'Evaluate the ability to read unfamiliar code, reproduce and localize a real bug, explain the root cause, and propose a robust fix and prevention.',
  realWorld: 'A growing share of 2025-2026 loops (e.g. Google’s code-comprehension round, practical rounds at Stripe/Cloudflare/Meta) give candidates existing code with a real production-style bug instead of a puzzle. Interviewers look for systematic reasoning (reproduce, hypothesize, verify), root cause rather than symptom patching, and awareness of related issues (tests, monitoring, security).',
  guidance: 'Present the code and symptom. Let the candidate reason. If they fix the symptom only, ask why it happened. Ask how they would verify the fix and prevent regressions. Credit spotting secondary issues.',
  bank,
  ...extra,
});

const scenarioRound = (bank, extra = {}) => ({
  id: 'troubleshooting',
  name: 'Live Troubleshooting Scenario',
  type: 'scenario',
  minutes: 30,
  questions: { intern: 1, junior: 1, mid: 2, senior: 2 },
  maxFollowUps: 8,
  goal: 'Evaluate structured troubleshooting under pressure: mitigation first, hypothesis-driven investigation, use of the right tools/signals, root cause, and prevention.',
  realWorld: 'Cloud, DevOps and SRE loops (Google SRE, Meta Production Engineering, Atlassian, AWS) commonly run an interactive "something is broken" round: the interviewer describes an incident and reveals command outputs, logs and metrics only when the candidate asks for them.',
  guidance: 'Behave like a live incident simulator. Reveal ONLY the hidden facts the candidate explicitly asks for (e.g. if they run kubectl describe, give that output). Do not volunteer the root cause. If they jump to conclusions, ask what evidence supports it. Once root cause is found, ask for the fix and how to prevent recurrence.',
  bank,
  ...extra,
});

const designRound = (bank, extra = {}) => ({
  id: 'design',
  name: 'System Design',
  type: 'design',
  minutes: 45,
  questions: { intern: 1, junior: 1, mid: 1, senior: 1 },
  maxFollowUps: 7,
  editor: { languages: ['markdown'], default: 'markdown', notes: true },
  goal: 'Evaluate requirement gathering, high-level architecture, component deep dives, scalability, reliability and trade-off reasoning.',
  realWorld: 'A 45-60 minute open-ended design discussion, standard for mid and senior levels (and more heavily weighted at senior). Strong candidates drive the conversation: clarify functional/non-functional requirements, estimate scale, sketch components and data flow, choose storage, then deep-dive and discuss bottlenecks and trade-offs.',
  guidance: 'Let the candidate drive. If they jump into components, ask about requirements and scale first. Then push on bottlenecks, failure modes, data model, consistency and cost. Introduce a new constraint (10x traffic, a region failure) as a counter question.',
  bank,
  ...extra,
});

const conceptsRound = (bank, extra = {}) => ({
  id: 'concepts',
  name: 'Technical Fundamentals',
  type: 'concepts',
  minutes: 25,
  questions: { intern: 3, junior: 3, mid: 3, senior: 3 },
  maxFollowUps: 2,
  goal: 'Evaluate depth and accuracy of core knowledge and the ability to explain it clearly with examples.',
  realWorld: 'Technical phone screens and fundamentals rounds ask concept questions and then dig deeper with "why?" and "what happens if...?" to separate memorized definitions from real understanding.',
  guidance: 'Ask one concept at a time. If the answer is a memorized definition, ask for a real example from their experience or a "what happens if" twist. Tie questions to technologies on the resume when possible.',
  bank,
  ...extra,
});

// Role catalogue -------------------------------------------------------------------------

export const ROLES = [
  {
    id: 'sde',
    title: 'Software Development Engineer (SDE)',
    icon: '💻',
    summary: 'General software engineering / backend roles at product companies.',
    process: 'Recruiter screen → online assessment / phone screen (DSA) → onsite loop: 2 coding rounds (DSA), a debugging / code-comprehension round (increasingly common in 2026), system design (LLD for junior, HLD for mid/senior), and a behavioral round. Some companies (especially in India) add a CS fundamentals round (OS, DBMS, networks, OOP).',
    rounds: [
      screenRound(),
      codingRound(DSA),
      debuggingRound(SDE_BUGS),
      conceptsRound(CONCEPTS.cs_fundamentals, { id: 'fundamentals', name: 'CS Fundamentals (OS, DBMS, Networks, OOP)', defaultLevels: ['intern', 'junior'] }),
      designRound({ lld: DESIGN.sde_lld, hld: DESIGN.sde_hld }, { name: 'System Design (LLD / HLD)' }),
      behavioralRound(),
    ],
  },
  {
    id: 'frontend',
    title: 'Frontend Engineer',
    icon: '🎨',
    summary: 'Web UI engineering with JavaScript/TypeScript and React.',
    process: 'Recruiter screen → JavaScript fundamentals phone screen → onsite: machine-coding round (build a UI component or utility live), UI debugging, frontend system design (component architecture, performance, accessibility), and behavioral. Some loops add a lighter DSA round.',
    rounds: [
      screenRound(),
      conceptsRound(CONCEPTS.frontend, { name: 'JavaScript, React & Web Fundamentals' }),
      codingRound(FRONTEND_CODING, {
        id: 'machine_coding',
        name: 'Machine Coding (UI / JS utilities)',
        editor: { languages: ['javascript', 'typescript'], default: 'javascript', runnable: ['javascript'] },
        realWorld: 'Frontend loops (Uber, Atlassian, Flipkart, Meta) replace or complement DSA with "machine coding": implement debounce, Promise.all, an event emitter, or a working React component in 45-60 minutes, judged on correctness, code structure, edge cases, accessibility and state handling.',
      }),
      debuggingRound(FRONTEND_BUGS, { name: 'UI Debugging', editor: { languages: ['javascript'], default: 'javascript', runnable: ['javascript'] } }),
      designRound(DESIGN.frontend, { name: 'Frontend System Design' }),
      behavioralRound(),
    ],
  },
  {
    id: 'ai_engineer',
    title: 'AI / LLM Engineer',
    icon: '🤖',
    summary: 'Building LLM-powered products: RAG, agents, evaluation, model serving.',
    process: 'Recruiter screen → project deep-dive on past AI work → ML/LLM fundamentals → coding (practical Python + some DSA) → AI system design (RAG, agents, evaluation, cost/latency) → debugging an LLM system → behavioral. Many companies also give a take-home (build a small RAG or agent) followed by a discussion of it.',
    rounds: [
      screenRound({ name: 'Screen & AI Project Deep-Dive', guidance: 'Focus on AI/ML projects from the resume. Ask about data, model choice, evaluation method, failure cases and production concerns. Probe whether they really built it.' }),
      conceptsRound(CONCEPTS.ai, { name: 'ML & LLM Fundamentals' }),
      codingRound([...AI_CODING, ...DSA.filter((p) => p.difficulty !== 'hard')], {
        name: 'Applied AI Coding',
        editor: { languages: ['python', 'javascript'], default: 'python', runnable: ['javascript'] },
        realWorld: 'AI engineer loops mix LeetCode-style problems with practical tasks: implement retrieval, chunking, attention, or resilient API calls. Interviewers judge correctness, numerical care, and production awareness.',
      }),
      designRound(DESIGN.ai, { name: 'AI System Design' }),
      scenarioRound([...AI_SCENARIOS], {
        id: 'ai_debugging',
        name: 'LLM System Debugging',
        realWorld: 'Increasingly common: the interviewer describes a misbehaving LLM system (quality regression, cost blow-up, hallucinations) and reveals logs/metrics on request. Tests whether the candidate separates retrieval vs generation problems and uses evals and data rather than guessing.',
      }),
      debuggingRound(AI_BUGS, { id: 'ai_code_review', name: 'AI Code Review', defaultLevels: ['intern', 'junior'], editor: { languages: ['python'], default: 'python' } }),
      behavioralRound(),
    ],
  },
  {
    id: 'ml_data_scientist',
    title: 'Data Scientist / ML Engineer',
    icon: '📊',
    summary: 'Statistics, experimentation, ML modeling and product analytics.',
    process: 'Recruiter screen → SQL + Python technical screen → onsite: statistics & ML fundamentals, SQL/analytics coding, ML case study or product-sense case (metric investigation, model design), and behavioral.',
    rounds: [
      screenRound(),
      conceptsRound(CONCEPTS.ml, { name: 'Statistics & ML Fundamentals' }),
      codingRound([...SQL_CODING, ...DS_PYTHON], {
        name: 'SQL & Python Coding',
        editor: { languages: ['sql', 'python'], default: 'sql' },
        realWorld: 'Data science loops (Meta, Airbnb, Uber) include live SQL (window functions, joins, aggregations) and Python/pandas exercises, judged on correctness, edge cases (NULLs, duplicates, ties) and explaining the query logic.',
      }),
      designRound(DESIGN.ml, { name: 'ML / Product Case Study', realWorld: 'An open-ended case: design an ML system or investigate a metric change. Interviewers evaluate problem framing, metrics, hypotheses, data and experiment design, and business judgment.' }),
      behavioralRound(),
    ],
  },
  {
    id: 'data_engineer',
    title: 'Data Engineer',
    icon: '🗄️',
    summary: 'Pipelines, warehousing, SQL, Spark and streaming.',
    process: 'Recruiter screen → SQL + Python phone screen → (sometimes a take-home) → onsite: SQL deep dive, Python/DSA coding, data modeling & pipeline design, pipeline debugging, and behavioral.',
    rounds: [
      screenRound(),
      codingRound(SQL_CODING, { id: 'sql', name: 'SQL Deep Dive', questions: { intern: 2, junior: 2, mid: 2, senior: 2 }, editor: { languages: ['sql'], default: 'sql' }, realWorld: 'SQL is the most heavily tested skill in data engineering loops: window functions, gaps-and-islands, deduplication, joins and their pitfalls, performance.' }),
      codingRound(DSA.filter((p) => p.difficulty !== 'hard'), { name: 'Python / DSA Coding', questions: { intern: 1, junior: 1, mid: 1, senior: 1 } }),
      conceptsRound(CONCEPTS.data, { name: 'Data Engineering Fundamentals', defaultLevels: ['intern', 'junior'] }),
      designRound(DESIGN.data, { name: 'Data Modeling & Pipeline Design' }),
      debuggingRound(DATA_BUGS, { name: 'Pipeline / Query Debugging', editor: { languages: ['sql', 'python'], default: 'auto' } }),
      behavioralRound(),
    ],
  },
  {
    id: 'cloud_engineer',
    title: 'Cloud Engineer',
    icon: '☁️',
    summary: 'Designing and operating infrastructure on AWS / Azure / GCP.',
    process: 'Recruiter screen → cloud & networking fundamentals (VPC, IAM, compute, storage) → live troubleshooting scenarios (502s, unreachable instances, broken deployments) → hands-on IaC task (Terraform / Docker / Kubernetes) → cloud architecture design (HA, DR, security, cost) → behavioral.',
    rounds: [
      screenRound(),
      conceptsRound(CONCEPTS.cloud, { name: 'Cloud & Networking Fundamentals' }),
      scenarioRound(SCENARIOS.filter((s) => ['aws', 'k8s', 'linux'].includes(s.domain))),
      codingRound(IAC_CODING, {
        id: 'iac', name: 'Hands-on IaC / Automation', questions: { intern: 1, junior: 1, mid: 1, senior: 1 }, maxFollowUps: 4,
        editor: { languages: ['hcl', 'yaml', 'dockerfile', 'bash', 'python'], default: 'auto' },
        realWorld: 'Cloud and DevOps loops include a practical task: write a Dockerfile, Kubernetes manifest, Terraform module, pipeline or script, then explain choices around security, reliability and maintainability.',
        guidance: 'Ask the candidate to write the config, then review it like a senior reviewer: security (least privilege, public exposure, secrets), reliability, idempotency, and how it would be operated.',
      }),
      designRound(DESIGN.cloud, { name: 'Cloud Architecture Design' }),
      behavioralRound(),
    ],
  },
  {
    id: 'devops_sre',
    title: 'DevOps / SRE',
    icon: '🛠️',
    summary: 'CI/CD, Kubernetes, observability, reliability and incident response.',
    process: 'Recruiter screen → Linux, containers, CI/CD and Kubernetes fundamentals → live incident / troubleshooting round → scripting & automation coding → reliability design (SLOs, observability, deployment platforms) → behavioral focused on incidents, on-call and postmortems.',
    rounds: [
      screenRound(),
      conceptsRound(CONCEPTS.devops, { name: 'Linux, Containers & CI/CD Fundamentals' }),
      scenarioRound(SCENARIOS, { name: 'Live Incident Troubleshooting' }),
      codingRound(IAC_CODING, {
        id: 'automation', name: 'Scripting & Automation', questions: { intern: 1, junior: 1, mid: 1, senior: 1 }, maxFollowUps: 4,
        editor: { languages: ['bash', 'python', 'yaml', 'dockerfile', 'hcl'], default: 'auto' },
        realWorld: 'SRE/DevOps loops (Google SRE, Meta PE) include practical scripting or config tasks and review them for robustness: error handling, idempotency, security, and operability.',
      }),
      debuggingRound(INFRA_BUGS, { name: 'Config & Script Review', editor: { languages: ['yaml', 'bash', 'dockerfile'], default: 'auto' } }),
      designRound(DESIGN.devops, { name: 'Reliability & Platform Design' }),
      behavioralRound({ bank: [BEHAVIORAL[4], { q: 'Tell me about an incident you were on call for. How was it detected, mitigated, and what changed afterwards?', topic: 'incident', keyPoints: 'Detection, mitigation first, communication, blameless postmortem, follow-up actions.' }, ...BEHAVIORAL.filter((_, i) => i !== 4)] }),
    ],
  },
];

export function getRole(id) {
  return ROLES.find((r) => r.id === id);
}

export function roundsForLevel(role, level) {
  return role.rounds.filter((r) => !r.defaultLevels || r.defaultLevels.includes(level));
}

export function publicRoles() {
  return ROLES.map((r) => ({
    id: r.id,
    title: r.title,
    icon: r.icon,
    summary: r.summary,
    process: r.process,
    rounds: r.rounds.map((rd) => ({
      id: rd.id,
      name: rd.name,
      type: rd.type,
      minutes: rd.minutes,
      questions: rd.questions,
      realWorld: rd.realWorld,
      defaultLevels: rd.defaultLevels || null,
    })),
  }));
}
