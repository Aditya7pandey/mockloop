# MockLoop: AI Interview Platform

MockLoop parses a candidate's resume and then runs a realistic, multi-round technical interview loop for the selected role. Voice and text answers are supported. Each round has its own AI interviewer that asks follow-up questions, pushes back on weak answers, and reveals troubleshooting data only when the candidate asks for it. At the end, a hiring-committee-style report scores both technical answers and communication.

It runs on **free and open-source models** through any OpenAI-compatible API. You can configure several providers. When one runs out of tokens or hits a rate limit, the next one takes over automatically.

## Quick start

It's a Turborepo monorepo managed with pnpm, with Postgres for storage. You need Node 22.5+, pnpm, and Docker (or your own Postgres).

```bash
pnpm install
pnpm db:up                                                       # Postgres 17 in Docker on localhost:5433
cp packages/db/.env.example packages/db/.env                     # DATABASE_URL
cp apps/server/.env.example apps/server/.env                     # API keys
cp apps/server/llm.config.example.json apps/server/llm.config.json # order = fallback priority
pnpm check:llm                                                   # pings each model to check it works
pnpm dev                                                         # API :4000 + UI http://localhost:5173
```

`pnpm install` generates the Prisma client. `pnpm dev` and `pnpm start` apply pending migrations first. You can also run them alone with `pnpm db:migrate`.

For production, run `pnpm build && pnpm start`. The API then serves the built UI on port 4000. Set `DATABASE_URL` and `NODE_ENV=production`.

| Command | What it does |
|---|---|
| `pnpm dev` | runs the API (`node --watch`) and the Vite UI together through Turbo |
| `pnpm build` | builds the UI; Turbo caches it, so an unchanged rebuild is instant |
| `pnpm start` | builds the UI if needed, then serves API + UI on :4000 |
| `pnpm db:up` / `pnpm db:down` | start / stop the Docker Postgres (data persists in the `pgdata` volume) |
| `pnpm db:migrate` | applies pending Prisma migrations (`prisma migrate deploy`) |
| `pnpm db:migrate:dev --name <change>` | after editing `schema.prisma`: creates a migration, applies it, regenerates the client |
| `pnpm db:generate` | regenerates the Prisma client |
| `pnpm db:studio` | opens Prisma Studio to browse the data |
| `pnpm check:llm` | tests every configured model provider |

Voice answers need Chrome or Edge, which provide the Web Speech API. The interviewer's spoken voice uses the browser's built-in speech synthesis.

## Interview loops

Each role is modeled on how companies ran these loops in 2025–2026. You can turn rounds on or off. Some rounds are on by default only for certain levels.

| Role | Rounds |
|---|---|
| **SDE** | Screen → DSA coding → Debugging & code review → CS fundamentals (intern/junior) → System design (LLD for junior, HLD for mid/senior) → Behavioral |
| **Frontend** | Screen → JS/React fundamentals → Machine coding (debounce, Promise.all, React components) → UI debugging → Frontend system design → Behavioral |
| **AI / LLM Engineer** | Screen + AI project deep-dive → ML/LLM fundamentals → Applied AI coding (retrieval, chunking, attention, retries) → AI system design (RAG, agents, evals, gateways) → LLM system debugging scenario → AI code review (junior) → Behavioral |
| **Data Scientist / MLE** | Screen → Stats & ML fundamentals → SQL & Python → ML/product case study → Behavioral |
| **Data Engineer** | Screen → SQL deep dive → Python/DSA → Fundamentals (junior) → Data modeling & pipeline design → Pipeline/query debugging → Behavioral |
| **Cloud Engineer** | Screen → Cloud & networking fundamentals → Live troubleshooting (502s, NAT, CrashLoopBackOff…) → Hands-on IaC (Terraform/K8s/Docker) → Cloud architecture → Behavioral |
| **DevOps / SRE** | Screen → Linux/containers/CI-CD → Live incident troubleshooting → Scripting & automation → Config/script review → Reliability & platform design → Behavioral |

### What makes it feel like a real interview

- **A different interviewer per round.** Each round has its own persona and spoken voice, introduced with a round handover.
- **Questions drawn from the resume.** Conversational rounds refer to the candidate's real companies and projects. Technical rounds prefer problems in the languages and tools listed on the resume.
- **Adaptive conversation.** After every answer, the interviewer picks one of these moves:
  - *follow-up*: a deeper question about something the candidate just said
  - *counter*: a challenge such as an edge case, a failure, 10x scale, or a contradiction
  - *hint*: a nudge when the candidate is stuck (costs points)
  - *answer the candidate's clarifying question*
  - *move on*
- **Interactive troubleshooting rounds.** The interviewer holds hidden facts, such as `kubectl describe` output, metrics, or logs, and reveals each one only when the candidate asks for that specific signal.
- **A real-bug debugging round.** The code contains genuine production bugs, such as an async `forEach`, a lost-update race, a LEFT JOIN turned into an inner join, or a Service selector mismatch. The candidate must explain the root cause, the fix, and how to prevent it.
- **A code editor or notes pad** for coding, debugging and design rounds. JavaScript runs in a sandboxed Web Worker. Code is sent to the interviewer along with the candidate's next message.

### How candidates are judged

- Every answer is scored against a **rubric for its round type**. For example, coding uses problem solving, correctness, code quality, complexity and communication. Design uses requirements, architecture, trade-offs, scalability and communication.
- **Communication** combines two parts:
  - the interviewer's rating of clarity and structure
  - delivery metrics measured from the answers: words per minute, filler words, hedging, answer length, and time before answering
- **The final decision is calculated in code, not chosen by the model.** Round scores are combined with weights to give an overall score, which maps to Strong Hire, Hire, Lean Hire, Lean No Hire or No Hire. One rule acts like a bar raiser: if any core technical round scores below 4, the result cannot be better than Lean No Hire. The model then writes the explanation, strengths, improvement areas and a study plan.

## Accounts & profiles

Every user signs up with email + password. Each person has a profile page with:

- **Overview:** interviews taken, average/best score, practice time, a streak, an overall vs communication trend chart, averages by round type, roles practiced, and focus areas pulled from their reports.
- **History:** every interview, with filters. Open a report, resume one that's in progress, or delete it.
- **Settings:** name, headline, target role and level (these become the defaults on the practice page); saved resume (upload once, reused for every interview); change password; delete account.

How it is stored and secured:

| | |
|---|---|
| Database | PostgreSQL through Prisma (`@mockloop/db` in `packages/db`, using the `pg` driver adapter), configured by `DATABASE_URL` in `packages/db/.env` or the environment. For hosted Postgres (Neon, Supabase, RDS) add `?sslmode=require`. Interviews are stored as `jsonb` plus indexed columns, and every request reads fresh rows, so several API instances can share one database. |
| Passwords | scrypt with a per-user salt. Plain passwords are never stored. |
| Tokens | 15-minute signed access token and 30-day rotating opaque refresh token, both in httpOnly cookies. Only refresh-token hashes are stored. |
| Isolation | each interview belongs to one user. Another user's interview returns 404. |
| Abuse limits | 8 failed logins per email+IP per 15 minutes. Cross-site POSTs are rejected. |
| Password change | signs out every other device while preserving the current device. |
| Account deletion | deletes the user's interviews and refresh-token records too. |

For production, set `NODE_ENV=production` and a random `AUTH_ACCESS_TOKEN_SECRET` of at least 32 bytes (cookies get `Secure`, so serve over HTTPS). If the client is hosted on a different origin, set `CLIENT_ORIGIN`; use `AUTH_COOKIE_SAME_SITE=none` only for cross-site HTTPS deployments. Existing sessions are invalidated by the migration and users must sign in again.

Interviews with no owner (left over from before accounts existed) go to the first account that signs up.

The schema is `packages/db/prisma/schema.prisma`. To change it, edit the schema, then run `pnpm db:migrate:dev --name <change>`. That writes a migration to `packages/db/prisma/migrations/` and applies it. Any app can use the database with `import { prisma } from '@mockloop/db'` once it lists `"@mockloop/db": "workspace:*"` as a dependency.

## Workbooks

Press **Save** next to a question during an interview, or on any question in a report, and pick one or more workbooks (or create one from the same popover). A saved question keeps:

- the question as it was asked,
- your answer and code,
- the interviewer's feedback and score,
- the model answer and key points, which stay hidden until that interview has ended.

It is stored once per user. Your notes and revision progress are shared by every workbook it is in, and it survives deleting the interview it came from.

**Revise** turns a workbook (or *All saved questions*) into flashcards:

1. Read the question and answer it in your head or out loud.
2. Show the answer (<kbd>Space</kbd>).
3. Mark it **Review again** (<kbd>1</kbd>) or **Got it** (<kbd>2</kbd>).

Questions you are still learning come first, then new ones, then the ones you reviewed longest ago. Mastered questions are skipped unless you include them. At the end you can go straight through the ones you marked *again*.

## Model configuration (free / open-source)

`apps/server/llm.config.json` lists providers in priority order. The fallback chain behaves like this:

- **Rate limits and quota.** A `429` (rate limit or daily quota), a `402` (no credits), or a "tokens per day" message puts that provider on cooldown. The cooldown length comes from the provider's `Retry-After` header or its "try again in 2m3s" message. The next provider answers the same request.
- **Errors.** Auth errors, a missing model, `5xx` responses and timeouts also trigger fallback. A context-length error moves on to a provider with a larger context window.
- **Local budgets.** You can set `dailyTokenLimit`, `dailyRequestLimit` and `requestsPerMinute` per provider. MockLoop then switches provider *before* the remote API starts refusing requests.
- **Per-task routing.** `"tasks": ["interview","question","resume","report"]` limits a model to certain jobs. For example, a small 8B model can generate questions but never write the final report.
- **Live status.** The status pill in the UI header shows which models are ready, which are cooling down, and how many tokens each has used today. `GET /api/llm/status` returns the same information.

Changes made for open-source models:

- Each LLM call has a single job and a short system prompt. Each call that returns JSON spells out the exact schema with an example.
- Turn-taking is controlled in code: how many follow-ups are allowed, when to move on, and the hint budget. The model only chooses among the actions it is allowed at that point.
- JSON output is parsed defensively. The parser handles code fences, trailing commas, curly quotes and truncated output. If parsing still fails, the model is asked once to repair its output. `<think>` blocks from reasoning models are removed.
- Prompts are kept small. The resume is condensed to a short summary, and the conversation history is trimmed.
- Questions, reference solutions, bugs and scenario facts come from curated banks in `apps/server/src/roles/banks/`. Even an 8B model can therefore judge answers against a known reference.
- If a call fails, the candidate's answer is kept. The UI shows a Retry button, and nothing is lost.

Model IDs change often. Check them against each provider's model list. `pnpm check:llm` tests every configured provider.

## Project layout

```
turbo.json, pnpm-workspace.yaml, docker-compose.yml
packages/db/                         @mockloop/db (shared Prisma client)
  prisma/schema.prisma models: User, RefreshToken, Interview, Workbook, SavedQuestion, WorkbookEntry
  prisma/migrations/   Prisma migrations
  prisma.config.js     Prisma CLI config (DATABASE_URL)
  src/index.js         prisma client + helpers (toJson, isUniqueViolation, ...)
  src/generated/       generated client (gitignored; `pnpm db:generate`)
apps/server/src/                     @mockloop/server (Express 5 API)
  index.js             routes, startup (check DB → listen)
  auth.js              signup/login/logout, access/refresh tokens, account settings
  profile.js           profile statistics
  workbooks.js         workbooks, saved questions, revision API
  store.js             interview persistence
  llm/router.js        provider chain, failover, cooldowns, usage tracking
  llm/json.js          robust JSON extraction + repair retry
  resume/parse.js      PDF/DOCX/TXT → structured profile (keyword fallback without LLM)
  roles/index.js       role loops and round definitions
  roles/banks/         DSA, machine coding, SQL, IaC, bugs, scenarios, design and behavioral banks
  interview/engine.js  session state machine (rounds, questions, turns, report)
  interview/prompts.js prompt builders
  interview/scoring.js rubrics, communication metrics, aggregation, hire decision
apps/client/src/                     @mockloop/client (React 19 + Vite)
  pages/Landing.jsx    signed-out home
  pages/Auth.jsx       login / signup
  pages/Setup.jsx      resume, role and loop selection
  pages/Interview.jsx  interview room (chat, voice, editor, timer)
  pages/Report.jsx     feedback report
  pages/Profile.jsx    overview, history, settings
  pages/Workbooks.jsx  workbook list and workbook detail
  pages/Revise.jsx     flashcard revision
  components/SaveToWorkbook.jsx  "Save to workbook" button and popover
  components/SavedQuestion.jsx   saved question views (prompt, answer, notes)
```

To add a role, add an entry to `ROLES` in `apps/server/src/roles/index.js`. To add questions, append to the banks.
