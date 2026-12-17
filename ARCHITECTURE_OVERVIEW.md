# MockLoop: AI Interview Platform
## Architecture Overview & Developer Code-Review Flow

---

## 1. Executive Summary

**MockLoop** is an AI-powered technical interview platform. A candidate uploads a resume, picks a role and level, and runs a realistic multi-round interview loop against free/open-source models (Llama, Qwen, DeepSeek, gpt-oss, Mistral, etc.) via any OpenAI-compatible API. Voice and text answers are supported. Each round has its own AI interviewer persona that asks follow-ups, pushes back on weak answers, and—at the end—a hiring-committee-style report scores both technical answers and communication and issues a hire recommendation (Strong Hire → No Hire).

### What makes it distinctive
- **One interviewer persona per round** (recruiter, engineering manager, principal engineer, etc.), each with a distinct voice and round introduction.
- **Resume-driven personalization:** questions reference the candidate's real companies, projects, and skills; technical rounds prefer problems in languages/tools on the resume.
- **Adaptive conversation in code:** after every answer the interviewer chooses one allowed action — follow-up, counter (edge case / scale challenge), hint, answer a clarifying question, or move on. Turn-taking and action bounds are enforced in code, not left to the model.
- **Interactive troubleshooting rounds:** hidden facts (kubectl output, metrics, logs) are revealed only when the candidate asks for that specific signal.
- **Real-bug debugging round:** code contains genuine production bugs (async `forEach`, lost-update race, LEFT JOIN→INNER JOIN, Service selector mismatch); the candidate must explain root cause, fix, and prevention.
- **Sandboxed code editor:** JavaScript runs in a Web Worker; code is sent to the interviewer with the next message.
- **Deterministic hiring decision:** round scores are combined with weights in code; one bar-raiser rule caps outcomes. The model writes only the narrative explanation.
- **Communication scoring:** model-rated clarity plus measured delivery metrics (words-per-minute, filler words, hedging, answer length, response latency).
- **Multi-provider LLM failover:** providers are tried in priority order; rate limits, quota exhaustion, auth errors, 5xx, and timeouts trigger automatic fallback to the next provider with cooldowns and daily budgets.
- **Workbooks & flashcard revision:** saved questions (with answer, feedback, reference) outlive the interview; revision uses spaced repetition (new → learning → mastered).

---

## 2. High-Level Architecture

### 2.1 Deployment topology (development)

```
┌─────────────────────────────────────────────────────────────────┐
│                     Browser (port 5173, Vite dev server)         │
│  React 19 SPA — hash routing, Web Speech API, TTS, code editor   │
└────────────────────┬────────────────────────────────────────────┘
                     │  /api  (Vite proxy → :4000, changeOrigin=false)
                     v
┌─────────────────────────────────────────────────────────────────┐
│                 Express 5 API (port 4000)                        │
│  src/index.js — routes, CORS, CSRF-ish same-origin check, auth   │
│  ├── auth.js              signup/login/session/account settings  │
│  ├── profile.js           profile statistics                      │
│  ├── workbooks.js         workbooks / saved questions / revision │
│  ├── store.js             interview persistence (JSONB row)      │
│  ├── interview/engine.js  session state machine                   │
│  ├── interview/scoring.js rubrics + communication metrics        │
│  ├── interview/prompts.js prompt builders                         │
│  ├── roles/index.js       role loops + round catalog              │
│  ├── roles/banks/*        DSA, debugging, conversational banks    │
│  ├── llm/router.js        multi-provider failover + cooldowns     │
│  ├── llm/json.js          robust JSON extraction + repair retry   │
│  ├── llm/check.js         provider ping utility                   │
│  └── resume/parse.js      PDF/DOCX/TXT → structured profile      │
└────────────────────┬────────────────────────────────────────────┘
                     │  DATABASE_URL (pg driver over TCP)
                     v
┌─────────────────────────────────────────────────────────────────┐
│              PostgreSQL 17 (Docker, localhost:5433)             │
│  Prisma ORM — single JSONB `data` column per interview row       │
└─────────────────────────────────────────────────────────────────┘
```

### 2.2 Monorepo layout (Turbo + pnpm workspaces)

| Workspace | Package | Purpose |
|---|---|---|
| `packages/db` | `@mockloop/db` | Shared Prisma client + helpers (`prisma`, `toJson`, `isUniqueViolation`, `claimOrphanInterviews`) |
| `apps/server` | `@mockloop/server` | Express 5 API (port 4000), all interview logic, LLM router, auth |
| `apps/client` | `@mockloop/client` | React 19 + Vite SPA (port 5173), hash-routed UI |

Root tooling: `turbo.json` (task orchestration, caching), `pnpm-workspace.yaml`, `docker-compose.yml` (Postgres 17 on 127.0.0.1:5433, volume `pgdata`).

### 2.3 Tech stack

| Layer | Technology |
|---|---|
| Language | JavaScript (ESM), Node.js ≥22.5 |
| Server framework | Express 5 |
| Client framework | React 19 + Vite |
| Database | PostgreSQL 17 via Prisma ORM (`pg` driver adapter) |
| Package manager | pnpm 11 |
| Monorepo / build | Turborepo 2 |
| LLM access | Native `fetch` to OpenAI-compatible `/chat/completions` (no vendor SDK) |
| Auth | scrypt password hashing + httpOnly SameSite=Lax cookie sessions (SHA-256 token hash stored) |
| Resume parsing | `unpdf` (PDF), `mammoth` (DOCX), LLM extraction with keyword fallback |
| Voice | Browser Web Speech API (recognition + synthesis) |
| Code execution | Web Worker sandbox (client-side JS only) |
| Styling | Custom CSS (no UI framework) |

---

## 3. Data Model (Prisma Schema)

File: `packages/db/prisma/schema.prisma`

All interviews are stored as **one row per interview**, with the full state machine (rounds, transcript, questions, scores, report) in a single JSONB column called `data`. A few denormalized columns (`status`, `overall`, `recommendation`, `createdAt`, etc.) are copied out for listing and statistics. Every request reads the row fresh, so multiple API instances can share one database.

### Entities

**User** — `users`
- `id` (UUID), `email` (unique, lowercased), `passwordHash` (scrypt), `name`, `headline`, `targetRole`, `level`, `resume` (Json), timestamps.
- Relations: `RefreshToken[]`, `Interview[]`, `Workbook[]`, `SavedQuestion[]`.

**RefreshToken** — `refresh_tokens` (rotating login credentials)
- `tokenHash` (PK — SHA-256 of the opaque refresh cookie), `familyId`, `userId`, `expiresAt`, `revokedAt`, `replacedByHash`, `userAgent`.
- Refresh tokens rotate on use; only token hashes are persisted. Reuse of a revoked token revokes its active family.
- Access JWTs are short-lived (15 minutes), signed with `AUTH_ACCESS_TOKEN_SECRET`, and held in a separate HttpOnly cookie.

**Interview** — `interviews` (one row per interview loop)
- `id` (UUID), `userId` (nullable — orphan interviews from pre-account era), `roleId`, `roleTitle`, `level`, `status`, `overall` (Float?), `recommendation`, `data` (Json — full state machine), timestamps.
- `status` values: `active`, `completed`.
- Relations: `User?`, `SavedQuestion[]`.
- Index on `(userId, createdAt desc)` for fast history listing.

**Workbook** — `workbooks` (named collections for revision)
- `id` (UUID default), `userId`, `name`, `description`, timestamps.
- Unique `(userId, name)`. Max 100 workbooks per user.

**SavedQuestion** — `saved_questions` (one row per distinct question per user)
- `id` (UUID default), `userId`, `questionKey` (SHA-256 of kind+content — recognizes the same question across interviews), `sessionId` (nullable, SetNull on interview delete), `roundId`, `questionIndex`, `kind`, `title`, `text`, `roleTitle`, `level`, `snapshot` (Json — question, answer, feedback, reference), `notes`, `status` (`new`\|`learning`\|`mastered`), `reviewCount`, `lastReviewedAt`, timestamps.
- Unique `(userId, questionKey)`: notes and revision progress are shared by every workbook a question is in.
- Outlives the interview it came from (`freezeSavedQuestions` snapshots final state on delete).

**WorkbookEntry** — `workbook_entries` (join table)
- PK `(workbookId, questionId)`, relations cascade.

### Relationship summary
```
User 1──N RefreshToken
User 1──N Interview
User 1──N Workbook
User 1──N SavedQuestion
Interview 1──N SavedQuestion
Workbook 1──N WorkbookEntry
SavedQuestion 1──N WorkbookEntry
```

---

## 4. Server Architecture (`apps/server/src/`)

### 4.1 Entry point — `index.js` (Express 5)

Startup sequence:
1. `loadProviders()` — reads `llm.config.json` (or env presets), builds the ordered provider list.
2. Express app with `trust proxy: loopback`, `x-powered-by` disabled, JSON body limit 1MB.
3. CORS only opened when `CLIENT_ORIGIN` is set (UI is same-origin in dev via Vite proxy, and same-origin in prod via `express.static`).
4. **Same-origin CSRF defense:** non-GET/HEAD requests to `/api` are rejected unless `Origin` matches `Host` or `CLIENT_ORIGIN`.
5. `loadUser` middleware — verifies the signed `ml_access` cookie and confirms its refresh-token family remains active, then attaches `req.user`.
6. `loadProviders()` is called; the server exits if Postgres is unreachable (`prisma.$queryRaw SELECT 1`).
7. Routes are registered (see below).
8. Production: serves the built React app from `client/dist` with SPA fallback (`express.static` + `index.html` for non-API paths).
9. Error handler: maps `LLM_UNAVAILABLE`/`BAD_JSON` to 503 with a retry-friendly message; multer errors to 400; logs ≥500.
10. `setInterval(purgeExpiredRefreshTokens, 1 hour).unref()` — housekeeping for expired refresh tokens.
11. `app.listen(PORT || 4000)` with graceful shutdown on SIGINT/SIGTERM (`prisma.$disconnect()`).

### 4.2 Route map

| Route | Method | Auth | Handler | Purpose |
|---|---|---|---|---|
| `/api/health` | GET | no | inline | DB ping + provider count |
| `/api/roles` | GET | no | `roles/index.js` | Public role catalogue |
| `/api/auth/*` | POST/GET | no | `auth.js` | signup, login, logout, me |
| `/api/me/*` | PATCH/POST/DELETE | yes | `auth.js` (accountRouter) | profile update, password change, delete account |
| `/api/me/stats` | GET | yes | `profile.js` | profile statistics |
| `/api/llm/status` | GET | dev only | `llm/router.js` | provider status (exposed only in non-prod) |
| `/api/llm/reset` | POST | dev only | `llm/router.js` | reset provider cooldowns |
| `/api/resume` | POST | yes | `index.js` (multer) | parse uploaded resume file or text |
| `/api/workbooks/*` | various | yes | `workbooks.js` | workbook CRUD |
| `/api/questions/*` | various | yes | `workbooks.js` | saved-question CRUD + review |
| `/api/sessions/:id/saved/*` | PUT/GET | yes | `workbooks.js` | save/unsave a question from an interview |
| `/api/sessions` | GET | yes | `index.js` | list user's interviews |
| `/api/sessions` | POST | yes | `index.js` → `engine.createSession` | create a new interview |
| `/api/sessions/:id` | GET/DELETE | yes | `index.js` → `store.getSession/deleteSession` | get or delete an interview |
| `/api/sessions/:id/pause\|resume` | POST | yes | `index.js` → `engine.pauseInterview/resumeInterview` | pause/resume round clock |
| `/api/sessions/:id/answer` | POST | yes | `index.js` → `engine.handleAnswer` | submit an answer (+code) |
| `/api/sessions/:id/skip-question` | POST | yes | `index.js` → `engine.skipQuestion` | skip current question |
| `/api/sessions/:id/skip-round` | POST | yes | `index.js` → `engine.skipRound` | end current round early |
| `/api/sessions/:id/end` | POST | yes | `index.js` → `engine.endInterview` | end the whole interview |
| `/api/sessions/:id/report` | GET | yes | `index.js` → `engine.buildReport` | get the final report |

A `withSession` wrapper guarantees **one in-flight model call per session** — a second click while waiting returns 409 ("Still processing the previous answer"). A `notPaused` wrapper blocks answering while paused.

### 4.3 Store pattern — `store.js`

- `saveSession(session)` — upserts the interview row: `data = toJson(session)` plus denormalized `status`/`overall`/`recommendation`/`updatedAt`.
- `getSession(id, userId)` — returns the interview only if it belongs to the user (UUID validation + userId filter → isolation; other users get 404).
- `listSessions(userId)` — id/role/level/status/overall/recommendation/createdAt, newest first, limit 100.
- `deleteSession(id, userId)` — delete + cascade (SavedQuestion sessionId set to NULL via Prisma `onDelete: SetNull`).
- `userInterviews(userId)` — full JSON docs oldest-first (used for profile analytics).

---

## 5. Interview Engine (`apps/server/src/interview/`)

### 5.1 `engine.js` — the session state machine

**Session creation** (`createSession`):
1. Validate `roleId` (from `ROLES` catalogue) and `level` (`intern`/`junior`/`mid`/`senior`).
2. Pick round definitions: either the client-supplied `roundIds` filtered from the role, or `roundsForLevel(role, level)` (rounds with `defaultLevels` are level-gated, e.g. CS Fundamentals only for intern/junior).
3. Assign a **persona** to each round (drawn from `PERSONAS` by round type, no repeats where possible) and a `voiceIndex`.
4. Set `plannedQuestions` per level; `questionsMode === 'quick'` halves to 1 and caps follow-ups at 3.
5. Initialize session state: `status: 'active'`, `current: {round: 0}`, `transcript: []`, `report: null`, `models: {}`.
6. Emit a greeting from the first round's persona listing all rounds; then `startRound(session, 0)`.

**Round lifecycle** (`startRound` → `askNextQuestion` → `handleAnswer` → `finishRound` → `completeSession`):
- `startRound`: marks round active, sets `startedAt`, emits round intro + `round_start` system message, asks the first question.
- `askNextQuestion`/`buildQuestion`: builds the current question based on round type:
  - **coding** — pick from DSA/coding bank, render statement/examples/constraints, store `hidden` reference solution + follow-up variants.
  - **debugging** — pick buggy code + symptom, store `hidden` actual bug + expected fix; code loaded into editor.
  - **scenario** — troubleshooting opening; `hidden` contains reveal-only-on-request facts, root cause, ideal approach.
  - **design** — system-design prompt; `hidden` key points + counter questions (10x traffic, region failure, consistency, cost).
  - **conversational** (screen/concepts/behavioral) — personalized question generated by the LLM from resume brief + bank seeds, with fallback to a bank question on failure.
- Difficulty filtering by level (intern→easy, junior→easy/medium, mid→medium, senior→medium/hard); resume-skill matching biases item selection (60% chance).
- Each question object: `index`, `thread` (interviewer/candidate turns), `followUps`, `hintsUsed`, `clarifications`, `turns`, `assessment` (scores once evaluated), `answers` (with comm metrics), `status` (`active`/`done`/`skipped`), `latestCode`, `defaultLanguage`.

**Answer handling** (`handleAnswer`):
1. Reject if session not active; reject empty answer+no code change (400).
2. Compute communication metrics for the answer (`analyzeCommunication`).
3. Work on **copies** of the question so an LLM failure leaves the session untouched (client can retry).
4. Call `chatJson` with `interviewerSystem` system prompt + `turnPrompt` user prompt (resume brief, question, hidden notes, current code, thread so far, delivery metrics, allowed actions). The model returns JSON: `{scores, summary, strengths, gaps, action, reply}`.
5. Validate the chosen `action` against `allowedActions(round, q)` — which depend on turn count, follow-up budget, hints used, and whether this is the last question.
6. Commit the candidate turn, record scores (`normalizeScores` clamps each rubric dimension to 0–10), increment follow-ups/hints/clarifications per action.
7. Strip any speaker prefix from the reply, append to thread + transcript.
8. If action is `next_question`/`end_round` and more questions remain → `askNextQuestion`; else → `finishRound`.
9. Save session; return `newMessages` (transcript slice since start) + provider used.

**Skip / pause / resume / end:**
- `skipQuestion`: marks current question skipped (zero scores if unassessed), moves to next question or finishes round.
- `skipRound`: ends the round early (unanswered current question excluded), moves to next or completes session.
- `pauseInterview`/`resumeInterview`: `pausedAt` timestamp; on resume the elapsed pause is added to `round.pausedMs` so the client clock excludes paused time.
- `endInterview`: settles pause, filters out unassessed questions, marks round done/skipped, completes session.

**Allowed actions** (`allowedActions`):
- `follow_up`, `counter` always; `hint` (max 2, coding/debugging/scenario/design only); `answer_candidate`; `next_question` or `end_round` (if last question).
- Hard cap: `maxFollowUps + 4` turns per question forces move-on.

### 5.2 `scoring.js` — rubrics, metrics, hire decision

**Rubrics** (5 dimensions each, scored 0–10 by the model per question):
- `screen`: relevance, ownership, impact, communication
- `behavioral`: star_structure, ownership, impact, self_awareness, communication
- `concepts`: accuracy, depth, examples, communication
- `coding`: problem_solving, correctness, code_quality, complexity, communication
- `debugging`: diagnosis, root_cause, fix_quality, prevention, communication
- `scenario`: methodology, tooling, root_cause, remediation, communication
- `design`: requirements, architecture, tradeoffs, scalability_reliability, communication

**Communication metrics** (deterministic, client + server measured):
- `analyzeCommunication(text, meta)`: word count, filler words (um/uh/like/basically/…), hedge phrases (i think/maybe/probably/…), sentence count, WPM (voice only), structure markers, response latency.
- `deliveryScore(agg)`: 0–10 score penalized for high filler rate, slow/fast WPM, hedge rate, run-on sentences, overly terse answers.
- `aggregateCommunication(answers)`: aggregates across all answers in the interview.

**Aggregation (in code, not by the model):**
- `questionScore(q)`: mean of rubric dims − 0.5 penalty per hint used.
- `roundScore(round)`: mean of question scores.
- `overallTech`: weighted mean of round scores using `ROUND_WEIGHTS = {coding: 1.3, design: 1.3, debugging: 1.2, scenario: 1.2, concepts: 1.0, behavioral: 0.9, screen: 0.7}`.
- `communicationScore`: blend of LLM-rated communication (65%) and measured delivery (35%).
- `recommendation(overall, rounds)`:
  - ≥8.2 Strong Hire, ≥6.8 Hire, ≥5.6 Lean Hire, ≥4.2 Lean No Hire, else No Hire.
  - **Bar-raiser rule:** if any *core technical* round (coding/debugging/scenario/design/concepts) scores < 4, the result is capped at Lean No Hire.
  - Provisional note if fewer than half the planned rounds were scored.

### 5.3 `prompts.js` — prompt builders

Written for open-source models: short system prompts, one task per call, explicit JSON schema + example, orchestration in code.

- `interviewerSystem(...)`: persona, round goal, real-world context, guidance; rules (professional but rigorous, <70 words, no scores/solutions revealed, one question at a time, tolerate STT errors).
- `turnPrompt(...)`: resume brief, question text, hidden interviewer notes (never revealed), current code, thread so far, delivery metrics, allowed actions with descriptions; model must return `{scores, summary, strengths, gaps, action, reply}`.
- `questionGenPrompt(...)`: generates a personalized conversational question from bank seeds, avoiding repeats.
- `reportPrompt(...)`: hiring-committee narrative from round results, overall score, recommendation, communication metrics → `{summary, strengths, improvements, communicationFeedback, roundFeedback, studyPlan}`.

### 5.4 `roles/index.js` — role catalogue

Defines `LEVELS = ['intern','junior','mid','senior']` and 7 roles, each a list of round definitions:

| Role | Rounds |
|---|---|
| **sde** (SDE) | Screen → Coding (DSA) → Debugging → CS Fundamentals (intern/junior) → System Design (LLD/HLD) → Behavioral |
| **frontend** | Screen → JS/React Fundamentals → Machine Coding → UI Debugging → Frontend System Design → Behavioral |
| **ai_engineer** | Screen & AI Project Deep-Dive → ML/LLM Fundamentals → Applied AI Coding → AI System Design → LLM System Debugging → AI Code Review (junior) → Behavioral |
| **ml_data_scientist** | Screen → Stats & ML Fundamentals → SQL & Python Coding → ML/Product Case Study → Behavioral |
| **data_engineer** | Screen → SQL Deep Dive → Python/DSA → Data Eng Fundamentals (intern/junior) → Data Modeling & Pipeline Design → Pipeline Debugging → Behavioral |
| **cloud_engineer** | Screen → Cloud & Networking Fundamentals → Live Troubleshooting → Hands-on IaC → Cloud Architecture Design → Behavioral |
| **devops_sre** | Screen → Linux/Containers/CI-CD → Live Incident Troubleshooting → Scripting & Automation → Config Review → Reliability & Platform Design → Behavioral (incident-focused) |

Round templates (`screenRound`, `behavioralRound`, `codingRound`, `debuggingRound`, `scenarioRound`, `designRound`, `conceptsRound`) carry `id`, `name`, `type`, `minutes`, `questions per level`, `maxFollowUps`, `goal`, `realWorld`, `guidance`, `bank`, optional `editor` config.

`publicRoles()` strips hidden internals for the `/api/roles` endpoint.

### 5.5 `roles/banks/` — curated question banks

- `coding.js`: DSA, FRONTEND_CODING, AI_CODING, SQL_CODING, DS_PYTHON, IAC_CODING — each item: title, statement, examples, constraints, difficulty, language, reference, followUps.
- `debugging.js`: SDE/FRONTEND/AI/DATA/INFRA bugs + SCENARIOS/AI_SCENARIOS — each: title, context, symptom, code, language, bug, fix, hiddenFacts, rootCause, idealSteps.
- `conversational.js`: SCREEN, BEHAVIORAL, CONCEPTS (cs_fundamentals, frontend, ai, ml, data, cloud, devops), DESIGN (sde_lld, sde_hld, frontend, ai, ml, data, cloud, devops) — each: q, topic, keyPoints.

---

## 6. LLM Layer

### 6.1 `llm/router.js` — multi-provider failover

Every provider is an OpenAI-compatible `/chat/completions` endpoint (Groq, OpenRouter, Cerebras, Together, DeepInfra, Mistral, HF router, NVIDIA NIM, Ollama, vLLM, LM Studio).

**Provider selection** (`loadProviders`): reads `llm.config.json` (or env presets if absent), filters enabled providers with API keys, sorts by priority.

**Per-request flow** (`chat`):
1. Filter providers by `tasks` (per-task routing — e.g. an 8B model limited to `["interview","question","resume"]` never writes reports).
2. Estimate prompt tokens (`chars / 3.5`).
3. For each provider in priority order, check `unavailableReason`: cooldown active, daily token/request budget, RPM, or prompt too large for context window → skip.
4. Try up to 2 attempts per provider:
   - `json_unsupported` → retry once on same provider without `response_format`, mark `jsonModeBroken`.
   - `context` → break to next provider (larger window), no cooldown.
   - `empty` on attempt 0 → retry once.
   - other errors → cooldown (`retryMs` from `Retry-After` header or "try again in XmYs" text, or defaults: rate 60s, quota/auth/model 30min, server 20s, network 20s).
5. Track usage (`tokensToday`, `requestsToday`, successes/failures, lastError, lastUsedAt); daily counters reset at midnight.
6. If all providers fail → throw `LLM_UNAVAILABLE` (error code; server maps to 503 with retry message).
7. `stripReasoning()` removes `<think>…</think>` blocks from reasoning models.

**`providerStatus()` / `resetCooldowns()`** — back the `/api/llm/status` UI pill and reset button (dev-only).

### 6.2 `llm/json.js` — robust JSON extraction

Open-source models often wrap JSON in prose/code fences, leave trailing commas, use curly quotes, or truncate.
1. `extractJson`: finds code-fenced JSON or the first balanced `{…}` object; tries `JSON.parse`, then `repair()` (curly quotes→straight, trailing commas removed, line comments stripped, unterminated structures closed).
2. `chatJson`: calls `chat` with `json: true`; if extraction/validation fails, sends a single **repair retry** prompt (previous output + "Reply again with ONLY the corrected JSON object"). If still invalid → throws `BAD_JSON` (server maps to 503).

### 6.3 `llm/check.js`

`pnpm check:llm` pings every configured provider with "Reply with the single word: ready" and prints latency/status. Run before starting interviews.

---

## 7. Authentication & Security (`apps/server/src/auth.js`)

- **Passwords:** scrypt (N=16384, r=8, p=1, keylen=64) with a per-user 16-byte random salt; format `scrypt$N$r$p$salt$key`. Constant-time comparison via `crypto.timingSafeEqual`. Plain passwords never stored.
- **Dummy hash:** when the email doesn't exist, `verifyPassword` runs against a fixed dummy hash so timing doesn't reveal registered emails.
- **Access token:** HS256-signed JWT in the `ml_access` HttpOnly cookie, valid for 15 minutes; signature secret is `AUTH_ACCESS_TOKEN_SECRET`.
- **Refresh token:** random 256-bit opaque token in the `ml_refresh` HttpOnly cookie, valid for 30 days and rotated on use. Only its SHA-256 hash is stored; reuse of a revoked token revokes its active family.
- **`loadUser` middleware:** validates the access JWT and confirms its token family is active before attaching `req.user`; runs on every request.
- **Client refresh:** the API wrapper uses the HttpOnly refresh cookie and retries one failed request once; credentials never enter JavaScript storage.
- **`requireAuth`:** 401 `UNAUTHENTICATED` if no user.
- **Brute-force:** max 8 failed logins per `email|IP` per 15 minutes (in-memory Map); 429 beyond that.
- **Password validation:** ≥8 chars, ≤200, must contain letters and a digit.
- **Password change:** updates hash in a transaction and revokes all *other* refresh-token families (signs out every other device).
- **Account deletion:** cascades to refresh-token records and interviews (Prisma `onDelete: Cascade`); interview's saved questions have `sessionId` set to NULL.
- **`claimOrphanInterviews`:** pre-account interviews (userId NULL) are adopted by the first account that signs up (only when exactly one user exists).
- **Public user shape:** strips `passwordHash`; redacts resume provider details (`parsedWith` → `'ai'`).
- **Cross-site POST blocking** (in `index.js`): rejects state-changing `/api` requests whose `Origin` doesn't match `Host` or `CLIENT_ORIGIN`.

---

## 8. Supporting Server Modules

### 8.1 `resume/parse.js`
- Extracts text from PDF (`unpdf`), DOCX (`mammoth`), TXT/MD (raw); 8 MB upload limit via multer memory storage.
- LLM extraction (`chatJson`, task `resume`) into a structured profile: name, headline, years experience, seniority guess, skills (max 40), experience, projects, education, achievements, suggestedRoles (filtered to the 7 role IDs), summary.
- **Keyword fallback** (`SKILL_DICT` ~130 skills) if the LLM fails; result merged with LLM skills, capped at 50.
- `profileBrief(profile, maxChars)`: compact text (name, headline, experience, top skills, 4 experiences, 4 projects, summary) used inside interview prompts to keep them small.

### 8.2 `workbooks.js`
- Saved questions are keyed by `questionKey` (SHA-256 of `kind + promptForModel/text`) so the same question across interviews shares one row.
- `buildSnapshot`: thread (text only), latest code/language, assessment (score/summary/strengths/gaps), a reworded `readableReference` (root cause + ideal approach, never raw hidden facts while the interview is active), question status, interview date.
- `publicQuestion`: hides `reference` while the interview is active; once the interview is no longer active (or deleted/frozen), the reference is revealed.
- `freezeSavedQuestions(sessionId, userId)`: before deleting an interview, snapshots the final state of its saved questions so they survive deletion.
- Review endpoint: `again` → status `learning`; `got_it` → status `mastered`; increments `reviewCount`, sets `lastReviewedAt`.
- `removeOrphans`: deletes SavedQuestion rows no longer in any workbook.

### 8.3 `profile.js`
Aggregates `userInterviews(userId)` into profile statistics:
- totals (interviews, completed, in-progress, answers, practice minutes — capped at 2× round minutes to avoid counting abandoned rounds), streak days, active days.
- scores (average, best, latest, change vs earlier 3, communication average, WPM average, filler-rate average).
- trend (per completed interview: overall + communication), round-type averages, per-role averages, focus areas (improvement themes from latest reports).

---

## 9. Client Architecture (`apps/client/src/`)

React 19 + Vite, hash-based routing (`#/`), no router library. Dev server on port 5173 proxies `/api` to `http://localhost:4000` with `changeOrigin: false` (so the API's same-origin check sees matching Origin/Host). In production the Express server serves `client/dist` with SPA fallback.

### 9.1 `App.jsx` — routing
- `AuthProvider` wraps everything; `useAuth()` exposes `user` (`undefined`=loading, `null`=signed out, object=signed in).
- `useHashRoute()` reads `window.location.hash`.
- Routes:
  - `#/` — signed out: `Landing`; signed in: `Setup`.
  - `#/login`, `#/signup` — `Auth` (redirects to `next` or `/` if already signed in).
  - `#/profile/:tab` — `Profile` (overview/history/settings).
  - `#/interview/:id` — `Interview`.
  - `#/report/:id` — `Report`.
  - `#/workbooks` / `#/workbooks/:id` / `#/workbooks/:id/revise` — `Workbooks` / `Revise`.
- `Page` wrapper keys routes so enter transitions play once per page.

### 9.2 `lib/api.js`
Thin `fetch` wrapper (`credentials: 'same-origin'`, JSON body, error parsing). Exposes `api.me`, `signup`, `login`, `logout`, `updateMe`, `changePassword`, `deleteAccount`, `stats`, `roles`, `llmStatus`, `resetLlm`, `parseResumeFile`/`parseResumeText`, `sessions`, `createSession`, `session`, `deleteSession`, `answer`, `skipQuestion`, `skipRound`, `end`, `pause`, `resume`, `report`, `workbooks`, `workbook`, `createWorkbook`, `updateWorkbook`, `deleteWorkbook`, `removeFromWorkbook`, `savedQuestions`, `updateQuestion`, `unsaveQuestion`, `reviewQuestion`, `sessionSaved`, `setSaved`.

### 9.3 `lib/auth.jsx`
`AuthProvider` calls `api.me()` on mount; listens to `auth:expired` window event (dispatched on 401 `UNAUTHENTICATED`) to sign out. Exposes `login`, `signup`, `logout`, `update`.

### 9.4 Pages
| Page | Purpose |
|---|---|
| `Landing.jsx` | Signed-out home |
| `Auth.jsx` | Login / signup |
| `Setup.jsx` | Resume upload/parse, role & level selection, loop configuration |
| `Interview.jsx` | The interview room (chat, voice, editor, timer, controls) |
| `Report.jsx` | Feedback report (overall, recommendation, per-round, communication, narrative, study plan) |
| `Profile.jsx` | Overview (stats, trend, round types, roles, focus), history (filter, resume/delete interviews), settings |
| `Workbooks.jsx` | Workbook list and detail (saved questions) |
| `Revise.jsx` | Flashcard revision (space=show answer, 1=again, 2=got_it) |

### 9.5 `Interview.jsx` — the core client page
- Loads session via `api.session(id)`; replays only new interviewer messages aloud (avoids re-speaking history).
- **Voice:** `useSpeechRecognition` (Web Speech API) for dictation; `speak()` (speech synthesis) for the interviewer, with `personaVoice()` selecting voice/pitch/rate per persona. Auto-opens the mic after TTS finishes (250ms tail gap) if voice is on and the candidate isn't typing.
- **Composer:** textarea (Ctrl/Cmd+Enter to send), mic button, send button. Captures `mode` (voice/text), `speakingSeconds`, `responseLatencySeconds` as `meta` for communication scoring.
- **Code editor** (`CodeEditor.jsx`, lazy-loaded): sandboxed Web Worker JS execution; per-round language options; `starterCode` for debugging rounds; `notes` mode (markdown) for design rounds. Auto-saves to `localStorage` keyed `code:<sessionId>:<questionId>`.
- **Timer:** round elapsed = now − startedAt − pausedMs; red bar when over the round's minute budget; pause overlay stops the clock.
- **Transcript panel:** messages grouped as mine/theirs, with kind tags (Question/Follow-up/Counter/Hint), communication meta (words, wpm, fillers), expandable submitted code, "Save to workbook" button on question messages.
- **Call bar:** pause/resume, mic, camera, captions, editor toggle, repeat question, skip question, skip round, end interview (two-step confirm), show/hide transcript.
- On `session.status === 'completed'` → auto-navigates to `/report/:id` after 3s.

### 9.6 Other client libs/components
- `lib/speech.js`: Web Speech recognition/synthesis wrappers, `cleanForSpeech`, `speechInputSupported`/`speechOutputSupported`.
- `lib/interviewers.js`: `personaVoice()` — voice/pitch/rate per interviewer persona.
- `lib/saved.js`: `useSessionSaved` hook for the save-to-workbook popover state.
- `lib/runJs.js`: Web Worker code runner.
- `lib/scroll.js`, `lib/motion.js`: UI helpers.
- `components/ui.jsx`: `Brand`, `Orb` (animated status orb: idle/speaking/thinking), etc.
- `components/VideoCall.jsx`: `InterviewerTile`, `SelfTile` (camera initials).
- `components/CodeEditor.jsx`, `RichText.jsx`, `CountUp.jsx`, `TrendChart.jsx`, `ProviderStatus.jsx`, `SaveToWorkbook.jsx`, `SavedQuestion.jsx`, `OrbScene.jsx`, `StoryLanding.jsx`.

---

## 10. Key User Flows (step by step)

### Flow A: Sign up / sign in
1. Client calls `api.signup`/`api.login` → server validates, hashes password (scrypt), creates a refresh-token family, and sets HttpOnly `ml_access`/`ml_refresh` cookies.
2. The client retries an unauthenticated request once after `POST /api/auth/refresh`; the server rotates the refresh token and issues a new 15-minute access token.
3. On signup, `claimOrphanInterviews` adopts any ownerless interviews.
4. `AuthProvider` polls `api.me()` to restore the user on refresh.

### Flow B: Resume → profile
1. Candidate uploads PDF/DOCX/TXT (≤8 MB) or pastes text → `POST /api/resume`.
2. Server extracts text → LLM parses to structured profile (keyword fallback on failure) → returns `profile` + character count.
3. Client stores profile in `Setup`; it's sent with `createSession` and becomes the interview's `profile` (used in prompts as `profileBrief`).

### Flow C: Create an interview
1. Candidate picks role + level (+ optional roundIds, questionsMode) → `POST /api/sessions`.
2. Server: `createSession` builds rounds (personas, planned questions), emits greeting, starts round 0, saves session.
3. Client loads session → round 0 intro spoken → first question shown.

### Flow D: One answer turn
1. Candidate speaks/types (+ optional code) → `POST /api/sessions/:id/answer` with `{text, code, language, meta}`.
2. Server `handleAnswer`:
   - analyzes communication, builds draft question with candidate turn appended,
   - calls LLM (`interview` task) → `{scores, summary, strengths, gaps, action, reply}`,
   - validates action against `allowedActions`, commits turn, scores question, increments follow-ups/hints,
   - if `next_question`/`end_round` and more questions remain → asks next question; else finishes round.
3. Returns `newMessages` (transcript slice) + session; client appends messages, speaks new interviewer lines, auto-opens mic.

### Flow E: End → report
1. Candidate ends (or last round finishes) → `session.status = 'completed'`; client navigates to `/report/:id`.
2. `GET /api/sessions/:id/report` → `buildReport`:
   - filters rounds with assessed questions, computes `roundScore`/`dimensionAverages`/`questionScore`,
   - weighted `overallTech` (ROUND_WEIGHTS), communication score (65% LLM + 35% measured),
   - `recommendation()` with bar-raiser cap,
   - LLM writes narrative (`report` task) with fallback if it fails.
3. Client displays overall, recommendation, per-round scores/dimensions, communication metrics, narrative, study plan.

### Flow F: Workbooks & revision
1. During an interview or from a report, click "Save to workbook" → `PUT /api/sessions/:id/saved` `{roundId, index, workbookIds}`.
2. Server upserts `SavedQuestion` (keyed by `questionKey`) with `snapshot`, links `WorkbookEntry`s.
3. `Workbooks` lists workbooks with mastered/learning counts; detail shows saved questions (reference hidden while the source interview is active).
4. `Revise`: flashcards ordered learning-first, then new, then longest-ago-reviewed; `1`=again (learning), `2`=got_it (mastered); mastered skipped unless included.

### Flow G: Profile
1. `GET /api/me/stats` → `profileStats` aggregates all interviews: totals, scores, trend, round types, roles, focus areas.
2. History page lists sessions (from `listSessions`) with open/report/resume/delete actions.
3. Settings: name, headline, targetRole, level, resume (re-upload), password change, delete account.

---

## 11. Developer File Review Flow (recommended reading order)

If you are a developer reviewing this codebase, read files in the following phases. Each phase builds on the previous one.

### Phase 1 — Orient yourself (no code execution needed)
1. `README.md` — product vision, quick start, command table, role/round matrix, security summary, project layout.
2. `package.json` (root) — root scripts (`dev`, `build`, `start`, `db:up`, `db:migrate`, `check:llm`).
3. `pnpm-workspace.yaml` — workspace globs.
4. `turbo.json` — task dependencies, caching, env pass-through (`NODE_ENV`, `PORT`, `DATABASE_URL`, `*_API_KEY`, `OLLAMA_*`).
5. `docker-compose.yml` — Postgres 17 on 127.0.0.1:5433, volume `pgdata`.
6. `apps/server/.env` — example keys (`GROQ_API_KEY`, `CEREBRAS_API_KEY`, `OPENROUTER_API_KEY`, `OLLAMA_MODEL`, `PORT`, `DATABASE_URL`).
7. `apps/server/llm.config.example.json` — provider config schema + example provider list.

### Phase 2 — Data layer
8. `packages/db/prisma/schema.prisma` — the source of truth: User, RefreshToken, Interview, Workbook, SavedQuestion, WorkbookEntry. Note the JSONB `data` column pattern.
9. `packages/db/prisma/migrations/` — `0_init`, `1_adopt_prisma`, `20261204104651_workbooks` (how schema changes are applied).
10. `packages/db/src/index.js` — `prisma` client (PrismaPg adapter), `toJson` (NUL stripping), `isUniqueViolation`, `claimOrphanInterviews`, `describeDatabase`.
11. `packages/db/package.json` + `prisma.config.js`.

### Phase 3 — Server entry & routing
12. `apps/server/src/index.js` — the whole Express app in one file: middleware (CORS, same-origin check, `loadUser`), every route, `withSession`/`notPaused` wrappers, production static serving, error handler, graceful shutdown. **Start here to understand request flow.**
13. `apps/server/package.json` — server dependencies (express 5, cors, multer, mammoth, unpdf, `@mockloop/db`).

### Phase 4 — Auth & security
14. `apps/server/src/auth.js` — scrypt hashing/verify, dummy-hash timing defense, signed access JWTs, rotating hashed refresh cookies, `loadUser`, `requireAuth`, brute-force map, `publicUser`, route routers (`authRouter`, `accountRouter`).

### Phase 5 — Interview core (the heart of the app)
15. `apps/server/src/interview/engine.js` — `createSession`, `startRound`, `buildQuestion` (per-type question construction), `askNextQuestion`, `handleAnswer` (the main turn loop), `skipQuestion`/`skipRound`, `pause`/`resume`/`endInterview`, `buildReport`, `publicSession`. **Read this twice.**
16. `apps/server/src/interview/scoring.js` — `RUBRICS` per round type, `analyzeCommunication`, `deliveryScore`, `aggregateCommunication`, `questionScore`/`roundScore`/`dimensionAverages`, `recommendation` (with bar-raiser rule).
17. `apps/server/src/interview/prompts.js` — `ACTIONS` descriptions, `interviewerSystem`, `turnPrompt`, `questionGenPrompt`, `reportPrompt`.

### Phase 6 — Roles & question banks
18. `apps/server/src/roles/index.js` — `LEVELS`, round templates, `ROLES` catalogue (7 roles × rounds), `getRole`, `roundsForLevel`, `publicRoles`. **To add a role, add an entry here.**
19. `apps/server/src/roles/banks/coding.js` — DSA/frontend/AI/SQL/DS/IaC coding items.
20. `apps/server/src/roles/banks/debugging.js` — bug items + troubleshooting scenarios.
21. `apps/server/src/roles/banks/conversational.js` — screen/behavioral/concepts/design question seeds.

### Phase 7 — LLM layer
22. `apps/server/src/llm/router.js` — `loadProviders`, `chat` (failover loop with cooldowns, budgets, RPM, context windows), `classify` (error kind mapping), `providerStatus`, `resetCooldowns`, `stripReasoning`.
23. `apps/server/src/llm/json.js` — `extractJson`, `repair`, `chatJson` (defensive JSON + one repair retry).
24. `apps/server/src/llm/check.js` — provider ping utility (`pnpm check:llm`).

### Phase 8 — Persistence & supporting modules
25. `apps/server/src/store.js` — `saveSession`/`getSession`/`listSessions`/`deleteSession`/`userInterviews` (JSONB row pattern).
26. `apps/server/src/workbooks.js` — workbook CRUD, saved-question CRUD, `buildSnapshot`, `publicQuestion`, `freezeSavedQuestions`, review endpoint.
27. `apps/server/src/profile.js` — `profileStats` aggregation.
28. `apps/server/src/resume/parse.js` — `extractResumeText` (PDF/DOCX/TXT), `parseResume` (LLM + keyword fallback), `profileBrief`.

### Phase 9 — Client
29. `apps/client/src/main.jsx` — React root + `installMotion`.
30. `apps/client/src/App.jsx` — hash routing + page mapping.
31. `apps/client/src/lib/auth.jsx` — `AuthProvider`/`useAuth`.
32. `apps/client/src/lib/api.js` — the full API client (one file; every endpoint).
33. `apps/client/src/pages/` — `Landing`, `Auth`, `Setup`, `Interview`, `Report`, `Profile`, `Workbooks`, `Revise`.
34. `apps/client/src/pages/Interview.jsx` — **the most complex client file** (voice, TTS, editor, timer, transcript, controls).
35. `apps/client/src/lib/speech.js`, `lib/interviewers.js`, `lib/saved.js`, `lib/runJs.js`.
36. `apps/client/src/components/` — `ui.jsx`, `VideoCall.jsx`, `CodeEditor.jsx`, `RichText.jsx`, `SaveToWorkbook.jsx`, `ProviderStatus.jsx`, `TrendChart.jsx`, `story/`.

### Phase 10 — Configuration & ops
37. `apps/server/.env` — runtime env (API keys, PORT, DATABASE_URL).
38. `apps/server/llm.config.json` — provider chain (copy from `.example`, set keys).
39. `apps/client/vite.config.js` — Vite dev server + `/api` proxy.
40. `apps/client/package.json` — client scripts & dependencies.

### Quick checklist for a first-time reviewer
- [ ] Run `pnpm install` (generates Prisma client).
- [ ] Run `pnpm db:up` (Postgres in Docker).
- [ ] Copy `.env` examples and set at least one LLM API key.
- [ ] Run `pnpm db:migrate` then `pnpm dev`.
- [ ] Open `http://localhost:5173`, sign up, upload a resume, run an interview, view the report.
- [ ] Hit `http://localhost:4000/api/health` and `/api/llm/status` to verify DB + providers.
- [ ] Open Prisma Studio: `pnpm db:studio`.

---

## 12. Key Design Decisions (and why)

| Decision | Rationale |
|---|---|
| **Single JSONB `data` column per interview** | The interview is a nested state machine (rounds → questions → turns → scores). Storing it as one JSONB document avoids schema churn and keeps reads/writes atomic; denormalized columns support listing/stats. Multiple API instances can share one DB because every request reads the row fresh. |
| **Hiring decision computed in code, not by the model** | Round scores are aggregated with fixed `ROUND_WEIGHTS`; the bar-raiser rule (core technical < 4 caps at Lean No Hire) is enforced in code. This makes the verdict stable across different/small models. The model only writes the narrative explanation. |
| **Turn-taking and action bounds in code** | `allowedActions()` enforces follow-up budgets, hint limits, turn caps, and move-on rules. The model only *chooses* among allowed actions — it cannot unilaterally extend a round forever. |
| **One LLM call per turn, defensive JSON** | Each call has a single job (interview turn / question / resume / report) with an explicit JSON schema. `chatJson` extracts/repairs JSON and retries once. If parsing fails, the candidate's answer is preserved and the UI offers Retry. |
| **Multi-provider failover with cooldowns** | Free/open-source models have rate limits and quotas. Providers are tried in priority order; a 429/402/5xx/timeout puts one on cooldown and the next answers the same request. Daily token/request budgets stop calls before the remote API refuses them. |
| **Resume condensed to a brief** | `profileBrief` truncates the resume to ~1.8k chars inside prompts to keep context small and cheap for 8B models. |
| **Same-origin sessions + CSRF check** | `HttpOnly SameSite=Lax` cookies plus an Origin/Host match check on state-changing POSTs defend against CSRF without a separate CSRF token. |
| **Web Worker code execution** | The editor runs JavaScript in a Worker so the UI never blocks; only JavaScript is runnable by default (other languages are for authoring/reading). |
| **Voice optional, TTS optional** | Web Speech API is Chrome/Edge-only; the app fully works in text mode. `settings.tts`/`settings.voice` toggle both. |

---

## 13. Security & Abuse Limits

| Area | Control |
|---|---|
| Password storage | scrypt N=16384/r=8/p=1, per-user salt, `timingSafeEqual` compare |
| Access token | HS256 signed JWT, 15 minutes, HttpOnly cookie; secret is `AUTH_ACCESS_TOKEN_SECRET` |
| Refresh token | 256-bit opaque token, HttpOnly cookie, 30 days, rotated on every refresh; only SHA-256 hash stored |
| Email enumeration | Dummy hash compared when email missing → constant-time regardless |
| Brute force | 8 failures per `email|IP` per 15 min → 429 |
| CSRF | Non-GET `/api` requests require `Origin` to match `Host` or `CLIENT_ORIGIN` |
| XSS | React auto-escapes; `RichText` renders plain text (no `dangerouslySetInnerHTML` from user content) |
| Upload limits | multer 8 MB, memory storage; resume types PDF/DOCX/TXT only |
| JSON injection | `toJson` strips NUL characters (Postgres/jsonb rejects them) |
| Interview isolation | `getSession` filters by `userId`; other users get 404 |
| Error handling | `LLM_UNAVAILABLE`/`BAD_JSON` → 503 with generic retry message; stack traces never returned to client |
| Token housekeeping | Expired `RefreshToken` rows purged hourly |
| Password change | Invalidates all other refresh-token families (sign out everywhere else) |
| Account deletion | Cascades to refresh tokens + interviews; saved questions keep `sessionId` NULL'd |

---

## 14. Deployment & Operations

### Development
```bash
pnpm install            # installs deps + generates Prisma client
pnpm db:up              # Postgres 17 in Docker on 127.0.0.1:5433
cp apps/server/.env.example apps/server/.env   # set LLM keys
cp apps/server/llm.config.example.json apps/server/llm.config.json
pnpm check:llm          # verify providers
pnpm dev                # API :4000 (node --watch) + Vite :5173 via Turbo
```

### Production
```bash
pnpm build              # builds client (Turbo-cached)
pnpm start              # Express serves API + built UI on :4000
```
Requires `DATABASE_URL` and `NODE_ENV=production` (cookie gets `Secure`; serve over HTTPS). If the client is on a different origin, set `CLIENT_ORIGIN` to enable CORS with credentials.

### Maintenance commands
- `pnpm db:migrate` — apply pending Prisma migrations (`prisma migrate deploy`).
- `pnpm db:migrate:dev --name <change>` — after editing `schema.prisma`: create + apply a migration, regenerate client.
- `pnpm db:generate` — regenerate Prisma client.
- `pnpm db:studio` — open Prisma Studio to browse data.
- `pnpm db:down` — stop Docker Postgres.

---

## 15. Glossary

| Term | Meaning |
|---|---|
| Round | One interview segment (screen, coding, debugging, scenario, design, concepts, behavioral) with its own persona, timebox, and question count. |
| Persona | The interviewer's identity for a round (name + title + voice), e.g. "Sofia, Technical Recruiter". |
| Action | What the interviewer does after an answer: follow_up / counter / hint / answer_candidate / next_question / end_round. |
| Turn | One interviewer↔candidate exchange on a question. |
| `data` column | The JSONB document holding an interview's full state machine. |
| `questionKey` | SHA-256 identifying the same question across interviews (used to dedupe saved questions). |
| `snapshot` | The saved-question's self-contained copy (thread, code, assessment, reference) so it outlives its interview. |
| Failover | Automatically switching to the next LLM provider when the current one is rate-limited, out of quota, or erroring. |
| Cooldown | A period during which a provider is skipped after an error; length derived from `Retry-After` or provider defaults. |
| Bar-raiser rule | If any core technical round scores < 4/10, the hire recommendation is capped at Lean No Hire. |

---

*Document generated from the MockLoop codebase at `/home/adish/Desktop/interview_platform`. For the authoritative implementation, always read the source files listed in Section 11.*
