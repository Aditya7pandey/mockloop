// Real-world bug hunts. The candidate sees `context`, `symptom` and `code`; `bug` and `fix`
// stay hidden for the interviewer model.

export const SDE_BUGS = [
  {
    id: 'async-foreach', title: 'Order total is always 0', language: 'javascript',
    context: 'An Express endpoint computes the total price of a cart by fetching each product from the database.',
    symptom: 'The API always responds with total: 0, even though the cart has items and the DB queries succeed.',
    code: `async function cartTotal(cart) {
  let total = 0;
  cart.items.forEach(async (item) => {
    const product = await db.products.findById(item.productId);
    total += product.price * item.qty;
  });
  return total;
}`,
    bug: 'Array.forEach does not await async callbacks; the function returns before any await completes.',
    fix: 'Use for...of with await, or Promise.all(cart.items.map(async ...)) then sum. Better: one batched query (WHERE id IN (...)) to avoid N+1; use integer cents for money.',
  },
  {
    id: 'mutable-default', title: 'Tags leak between requests', language: 'python',
    context: 'A Python service builds notification objects. Each call should start with an empty tag list.',
    symptom: 'Notifications created later contain tags from earlier, unrelated notifications. It gets worse the longer the process runs.',
    code: `def build_notification(user_id, message, tags=[]):
    if message.startswith("URGENT"):
        tags.append("urgent")
    tags.append(f"user:{user_id}")
    return {"user": user_id, "message": message, "tags": tags}`,
    bug: 'Mutable default argument: the same list object is shared across all calls.',
    fix: 'Use tags=None and create a new list inside (tags = list(tags) if tags else []). Also do not mutate caller-provided lists.',
  },
  {
    id: 'binary-search', title: 'Search hangs in production', language: 'java',
    context: 'A helper finds the first index whose timestamp is >= a target in a sorted array of event timestamps.',
    symptom: 'For some inputs the request never returns and CPU spikes to 100%.',
    code: `int lowerBound(long[] ts, long target) {
    int lo = 0, hi = ts.length - 1;
    while (lo < hi) {
        int mid = (lo + hi) / 2;
        if (ts[mid] < target) {
            lo = mid;
        } else {
            hi = mid - 1;
        }
    }
    return lo;
}`,
    bug: 'lo = mid never advances when hi = lo + 1 -> infinite loop; hi = mid - 1 can also skip the answer; hi should start at length to allow "not found"; (lo+hi) overflow for huge arrays.',
    fix: 'lo = mid + 1 when ts[mid] < target, else hi = mid; hi = ts.length initially; mid = lo + (hi - lo) / 2. Test with empty array, all smaller, all larger, duplicates.',
  },
  {
    id: 'pagination', title: 'Users missing from the admin list', language: 'javascript',
    context: 'An admin dashboard pages through users. The UI calls ?page=1 for the first page.',
    symptom: 'The first 20 users never show up anywhere in the dashboard; the last page is sometimes empty.',
    code: `app.get('/admin/users', async (req, res) => {
  const page = parseInt(req.query.page) || 1;
  const size = 20;
  const users = await sql\`SELECT * FROM users ORDER BY created_at
                         LIMIT \${size} OFFSET \${page * size}\`;
  res.json(users);
});`,
    bug: 'Pages are 1-indexed but offset uses page * size, so page 1 skips the first 20 rows. Also ORDER BY created_at is not unique (ties reorder between pages) and SELECT * leaks columns like password hashes.',
    fix: 'OFFSET (page - 1) * size with validation (page >= 1, cap size); add a unique tiebreaker (ORDER BY created_at, id) or keyset pagination; select explicit columns.',
  },
  {
    id: 'race-withdraw', title: 'Wallet balance goes negative', language: 'python',
    context: 'A wallet service runs on several workers. Withdrawals can arrive concurrently for the same account.',
    symptom: 'Under load, some accounts end with a negative balance even though we check the balance first.',
    code: `def withdraw(account_id, amount):
    acct = db.query("SELECT balance FROM accounts WHERE id = %s", account_id)
    if acct.balance < amount:
        raise InsufficientFunds()
    db.execute("UPDATE accounts SET balance = %s WHERE id = %s",
               acct.balance - amount, account_id)`,
    bug: 'Check-then-act race (lost update): two requests read the same balance, both pass the check, both write.',
    fix: 'Atomic conditional update: UPDATE accounts SET balance = balance - %s WHERE id = %s AND balance >= %s and check rowcount; or SELECT ... FOR UPDATE inside a transaction; optimistic locking with version column; idempotency keys for retries; ledger table.',
  },
  {
    id: 'memo-key', title: 'Pricing cache returns the wrong price', language: 'javascript',
    context: 'An expensive price calculation is memoized to speed up checkout.',
    symptom: 'After the cache warms up, every customer gets the same price as the first customer, regardless of their options.',
    code: `const cache = {};
function memoPrice(options) {
  if (cache[options]) return cache[options];
  const price = computePrice(options); // slow
  cache[options] = price;
  return price;
}
// memoPrice({ plan: 'pro', seats: 5, coupon: 'X' })`,
    bug: 'Object used as a property key is stringified to "[object Object]", so all inputs share one cache slot. Also unbounded cache growth.',
    fix: 'Build a stable key (e.g. JSON.stringify with sorted keys or explicit fields) and use a Map; bound it with LRU/TTL; consider if prices should be cached per user at all.',
  },
];

export const FRONTEND_BUGS = [
  {
    id: 'stale-interval', title: 'Timer is stuck at 1', language: 'javascript',
    context: 'A React component shows how many seconds the user has been on the page.',
    symptom: 'The counter shows 1 and never increases, although the interval keeps running.',
    code: `function Timer() {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const id = setInterval(() => {
      setSeconds(seconds + 1);
    }, 1000);
  }, []);
  return <p>{seconds}s on page</p>;
}`,
    bug: 'Stale closure: the effect captured seconds = 0 forever because of the empty dependency array. Also no cleanup -> interval leak (doubled in StrictMode).',
    fix: 'Use functional update setSeconds(s => s + 1) and return () => clearInterval(id).',
  },
  {
    id: 'search-race', title: 'Search shows results for an old query', language: 'javascript',
    context: 'A search page fetches results whenever the query changes.',
    symptom: 'When typing quickly, the list sometimes shows results for "re" even though the box says "react".',
    code: `function Search({ query }) {
  const [results, setResults] = useState([]);
  useEffect(() => {
    fetch('/api/search?q=' + query)
      .then(r => r.json())
      .then(data => setResults(data.items));
  }, [query]);
  return <ResultList items={results} />;
}`,
    bug: 'Race condition: responses can arrive out of order; older response overwrites newer. Also query not URL-encoded, no error handling, no debounce.',
    fix: 'AbortController in effect cleanup (or ignore flag) so stale responses are dropped; encodeURIComponent; debounce; handle errors/loading.',
  },
  {
    id: 'mutate-state', title: 'Added todo does not appear', language: 'javascript',
    context: 'A todo list adds an item when the user presses Enter.',
    symptom: 'Pressing Enter does nothing visible, but the item appears later when something else re-renders.',
    code: `function Todos() {
  const [todos, setTodos] = useState([]);
  function add(text) {
    todos.push({ id: Date.now(), text });
    setTodos(todos);
  }
  return <TodoList items={todos} onAdd={add} />;
}`,
    bug: 'State mutated in place and the same array reference passed to setTodos, so React bails out of re-render (Object.is equality).',
    fix: 'setTodos(prev => [...prev, { id: crypto.randomUUID(), text }]); never mutate state; Date.now ids can collide.',
  },
  {
    id: 'index-key', title: 'Inputs show the wrong values after delete', language: 'javascript',
    context: 'An editable list of guests, each with an uncontrolled text input for notes.',
    symptom: 'Deleting the first guest makes the remaining rows show the wrong notes.',
    code: `{guests.map((g, i) => (
  <div key={i}>
    <span>{g.name}</span>
    <input defaultValue={g.note} />
    <button onClick={() => remove(i)}>Remove</button>
  </div>
))}`,
    bug: 'Using the array index as key: after removal React reuses DOM nodes/state by position, so uncontrolled inputs keep old values.',
    fix: 'Use a stable unique id as key (key={g.id}); or make inputs controlled.',
  },
];

export const AI_BUGS = [
  {
    id: 'argsort', title: 'RAG retrieves the least relevant chunks', language: 'python',
    context: 'A retrieval function returns the k most similar chunks for a question.',
    symptom: 'Answers became nonsense after a refactor; logging shows retrieved chunks are unrelated to the question.',
    code: `def retrieve(query, chunks, chunk_vecs, k=5):
    q = embed(query)
    sims = chunk_vecs @ q
    idx = np.argsort(sims)[:k]
    return [chunks[i] for i in idx]`,
    bug: 'np.argsort is ascending, so [:k] takes the LEAST similar chunks. Also dot product without normalization is not cosine similarity unless embeddings are normalized.',
    fix: 'np.argsort(-sims)[:k] or argpartition then sort descending; normalize vectors (or confirm the embedding model returns unit vectors); add a retrieval eval (recall@k) to catch regressions.',
  },
  {
    id: 'chunk-tail', title: 'Answers ignore the end of documents', language: 'python',
    context: 'Documents are chunked before embedding for a RAG index.',
    symptom: 'Questions about the conclusion sections of reports are never answered correctly. Short documents produce no chunks at all.',
    code: `def chunk(words, size=200, overlap=50):
    chunks = []
    for start in range(0, len(words) - size, size):
        chunks.append(words[start:start + size])
    return chunks`,
    bug: 'range stops at len(words) - size, dropping the tail (and everything when len < size); step uses size so overlap is ignored.',
    fix: 'step = size - overlap; for start in range(0, len(words), step) ... break when start + size >= len(words); assert overlap < size; unit tests for short docs.',
  },
  {
    id: 'leakage', title: 'Model is great offline, bad in production', language: 'python',
    context: 'A churn classifier reported 0.97 AUC offline but performs near random after deployment.',
    symptom: 'Offline metrics are excellent; online precision is very low.',
    code: `df = load_customers()  # includes 'cancellation_reason' column
X = df.drop(columns=["churned"])
y = df["churned"]
X = StandardScaler().fit_transform(pd.get_dummies(X))
X_tr, X_te, y_tr, y_te = train_test_split(X, y, test_size=0.2)
model = GradientBoostingClassifier().fit(X_tr, y_tr)
print(roc_auc_score(y_te, model.predict_proba(X_te)[:, 1]))`,
    bug: 'Target leakage: cancellation_reason only exists after churn. Scaler/dummies fit on full data before the split (preprocessing leakage). Random split instead of time-based split for a temporal problem.',
    fix: 'Drop post-outcome features; Pipeline with preprocessing fit on train only; time-based split; same feature code offline/online; monitor drift.',
  },
  {
    id: 'history-truncate', title: 'Chatbot forgets its rules mid-conversation', language: 'python',
    context: 'A support chatbot keeps the conversation history and trims it to fit the context window.',
    symptom: 'After ~30 turns the bot starts ignoring its safety and tone instructions and sometimes reveals internal notes.',
    code: `def build_messages(system_prompt, history, max_tokens=8000):
    messages = [{"role": "system", "content": system_prompt}] + history
    while count_tokens(messages) > max_tokens:
        messages.pop(0)
    return messages`,
    bug: 'Trimming pops index 0, which is the system prompt, so the instructions are dropped first. Can also split tool-call/result pairs.',
    fix: 'Always keep the system prompt; drop oldest user/assistant turns (in pairs) or summarize them; reserve tokens for the response; test long conversations.',
  },
];

export const DATA_BUGS = [
  {
    id: 'left-join-where', title: 'Customers without orders disappear', language: 'sql',
    context: 'A report should list every customer with their 2026 order count, including customers with zero orders.',
    symptom: 'Customers with no 2026 orders are missing entirely from the report.',
    code: `SELECT c.id, c.name, COUNT(o.id) AS orders_2026
FROM customers c
LEFT JOIN orders o ON o.customer_id = c.id
WHERE o.created_at >= '2026-01-01'
GROUP BY c.id, c.name;`,
    bug: 'The WHERE filter on the right table removes NULL-extended rows, turning the LEFT JOIN into an inner join.',
    fix: "Move the date condition into the ON clause (LEFT JOIN orders o ON o.customer_id = c.id AND o.created_at >= '2026-01-01'). COUNT(o.id) then yields 0.",
  },
  {
    id: 'fanout', title: 'Revenue is inflated in the dashboard', language: 'sql',
    context: 'Finance noticed dashboard revenue is roughly 2-3x the actual billed amount.',
    symptom: 'SUM(amount) is too high, but only for orders that have shipments.',
    code: `SELECT DATE(o.created_at) AS day, SUM(o.amount) AS revenue,
       COUNT(s.id) AS shipments
FROM orders o
LEFT JOIN shipments s ON s.order_id = o.id
GROUP BY 1;`,
    bug: 'Join fan-out: an order with multiple shipments is repeated, so its amount is summed multiple times.',
    fix: 'Aggregate shipments per order in a subquery/CTE first (or COUNT DISTINCT and sum at order grain); add tests reconciling totals against the source.',
  },
  {
    id: 'watermark', title: 'Incremental load silently drops rows', language: 'python',
    context: 'An hourly job copies new rows from the OLTP orders table to the warehouse using a high-water mark.',
    symptom: 'A few orders per day never reach the warehouse. Re-running the job does not fix it.',
    code: `last = state.get("last_ts")
rows = src.query("SELECT * FROM orders WHERE updated_at > %s ORDER BY updated_at", last)
warehouse.insert("orders", rows)
state.set("last_ts", max(r["updated_at"] for r in rows))`,
    bug: 'Rows committed late with an updated_at <= watermark (long transactions, clock skew) or sharing the same timestamp as the watermark are skipped; empty batch makes max() fail; plain insert creates duplicates on retry and does not apply updates.',
    fix: 'Use a lookback window (updated_at > last - interval) with idempotent MERGE/upsert on primary key; handle empty batch; or use CDC from the WAL/binlog; reconciliation counts.',
  },
];

export const INFRA_BUGS = [
  {
    id: 'svc-selector', title: 'Service has no endpoints', language: 'yaml',
    context: 'A new deployment was applied. Pods are Running and Ready, but calls to the Service time out.',
    symptom: 'curl http://web.default.svc from another pod hangs; kubectl get endpoints web shows <none>.',
    code: `apiVersion: apps/v1
kind: Deployment
metadata: { name: web }
spec:
  replicas: 2
  selector: { matchLabels: { app: webapp } }
  template:
    metadata: { labels: { app: webapp } }
    spec:
      containers:
      - name: web
        image: nginx:1.27
        ports: [{ containerPort: 80 }]
---
apiVersion: v1
kind: Service
metadata: { name: web }
spec:
  selector: { app: web }
  ports: [{ port: 80, targetPort: 8080 }]`,
    bug: 'Service selector app: web does not match pod label app: webapp, so no endpoints; targetPort 8080 does not match containerPort 80.',
    fix: 'selector app: webapp and targetPort: 80 (or a named port). Verify with kubectl get endpoints / describe svc.',
  },
  {
    id: 'rm-rf', title: 'Cleanup script wiped a server', language: 'bash',
    context: 'A nightly cron job cleans up old build artifacts.',
    symptom: 'On one host the script deleted most of the filesystem after a config change removed BUILD_DIR from the environment.',
    code: `#!/bin/bash
cd $BUILD_DIR
rm -rf $BUILD_DIR/*
echo "cleaned"`,
    bug: 'BUILD_DIR unset -> cd goes to $HOME (or fails but script continues) and rm -rf /* runs. No set -euo pipefail, unquoted variables.',
    fix: 'set -euo pipefail; : "${BUILD_DIR:?BUILD_DIR not set}"; quote "$BUILD_DIR"; cd "$BUILD_DIR" || exit 1; validate path prefix; use find with -mtime for old files only.',
  },
  {
    id: 'ci-needs', title: 'Broken code reached production', language: 'yaml',
    context: 'The team’s GitHub Actions pipeline is supposed to deploy only when tests pass.',
    symptom: 'A commit with failing tests was deployed to production.',
    code: `on: { push: { branches: [main] } }
jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - run: npm ci && npm test || true
  deploy:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - run: ./deploy.sh prod
        env: { AWS_SECRET_ACCESS_KEY: \${{ secrets.AWS_KEY }} }`,
    bug: 'deploy has no needs: test so it runs in parallel; "|| true" masks test failures. Long-lived AWS keys instead of OIDC.',
    fix: 'needs: test, remove || true, environment protection for prod, OIDC role, concurrency control.',
  },
  {
    id: 'docker-bind', title: 'Container runs but is unreachable', language: 'dockerfile',
    context: 'A Python API is containerized. It works with `python app.py` on a laptop.',
    symptom: 'docker run -p 8000:8000 api starts fine and logs "Running on http://127.0.0.1:8000", but curl localhost:8000 from the host gets connection reset. Image is also 1.4GB.',
    code: `FROM python:3.12
COPY . /app
WORKDIR /app
RUN pip install -r requirements.txt
EXPOSE 8000
CMD ["python", "app.py"]   # app.run(host="127.0.0.1", port=8000)`,
    bug: 'The app binds 127.0.0.1 inside the container, so traffic from the Docker bridge cannot reach it. COPY . before pip install breaks layer caching; full image; runs as root.',
    fix: 'Bind 0.0.0.0 (or gunicorn -b 0.0.0.0:8000); python:3.12-slim; copy requirements first then install with --no-cache-dir; .dockerignore; non-root user.',
  },
];

// Troubleshooting scenarios: the interviewer reveals hidden facts only when the candidate
// asks for the right signal (logs, metrics, commands) - like a real live debugging round.
export const SCENARIOS = [
  {
    id: 'crashloop', title: 'CrashLoopBackOff after a release', domain: 'k8s',
    opening: 'It is 2pm, we just rolled out version 3.8 of the payments-api on Kubernetes. Half the pods are in CrashLoopBackOff and error rates are climbing. Walk me through what you do. Tell me what you would check and I will tell you what you see.',
    hiddenFacts: `kubectl get pods: 6 pods, 3 Running (old ReplicaSet v3.7), 3 CrashLoopBackOff (v3.8), restarts 7.
kubectl describe pod: Last State Terminated, Reason: OOMKilled, Exit Code: 137. Limits: memory 256Mi, requests 128Mi.
kubectl logs --previous: app starts, logs "loading fraud model (310MB)", then nothing.
Release notes v3.8: added in-process fraud model loading at startup.
Node memory: plenty free. Readiness probe fine on old pods. No config/secret changes.`,
    rootCause: 'New version loads a 310MB model at startup and exceeds the 256Mi memory limit -> OOMKilled.',
    idealSteps: 'Mitigate first (pause/roll back rollout: kubectl rollout undo), check events/describe/exit codes, logs --previous, compare release diff, raise memory limits after profiling or load model lazily/externally, add alerts for OOMKills, canary releases.',
  },
  {
    id: 'alb-502', title: 'Website returns 502 Bad Gateway', domain: 'aws',
    opening: 'Customers report our website returns 502 Bad Gateway since this morning. The app runs on EC2 instances in an Auto Scaling group behind an Application Load Balancer. How do you approach this? Ask me for anything you want to look at.',
    hiddenFacts: `ALB target group: all 4 targets "unhealthy", health check path "/health", expected 200.
Instances: running, CPU 5%, app process up (systemctl status OK).
curl localhost:8080/health on instance -> 404. curl localhost:8080/healthz -> 200.
Last night's deploy changed the health endpoint from /health to /healthz.
Security groups: ALB SG allows 443 from world, instance SG allows 8080 from ALB SG - correct.
ALB access logs: elb_status_code 502/503, target_status_code "-".
ASG activity: instances replaced repeatedly in the last hours (ELB health check type).`,
    rootCause: 'Health-check path mismatch after deploy: /health returns 404, all targets unhealthy, ALB has no healthy targets (and ASG keeps replacing instances).',
    idealSteps: 'Check target health and reasons, verify app locally, check SGs/NACLs, review recent changes, fix health check path or restore route, stop ASG churn (suspend replacement), add deploy smoke tests and alerts on UnHealthyHostCount.',
  },
  {
    id: 'latency-9am', title: 'p99 latency spikes every morning', domain: 'sre',
    opening: 'Our orders API p99 latency jumps from 200 milliseconds to over 4 seconds every weekday at about 9am for roughly 20 minutes, then recovers on its own. Nobody deployed anything recently. How would you investigate?',
    hiddenFacts: `Dashboards: API CPU normal; request rate up ~20% at 9am (normal morning traffic).
DB (PostgreSQL): CPU 95% from 9:00-9:20, IOPS saturated, active connections hit pool max (100).
pg_stat_statements / slow query log: "SELECT ... FROM orders WHERE created_at > now() - interval '30 days' AND status = ..." from user "reporting", 4 minutes each, seq scan on 80M rows.
Cron: a finance reporting job scheduled 9:00 weekdays, runs on the primary DB.
No index on (status, created_at). No read replica in use.`,
    rootCause: 'A daily reporting job runs heavy full-table-scan queries on the primary DB at 9am, saturating CPU/IO and exhausting the connection pool.',
    idealSteps: 'Correlate timing, check DB metrics and slow queries, identify the job, mitigate (move to replica / off-peak / kill), add composite index, separate connection pool limits per workload, alert on DB saturation, OLAP warehouse for reporting.',
  },
  {
    id: 'disk-full', title: 'Disk full but nothing to delete', domain: 'linux',
    opening: 'A Linux VM running our ingestion service alerted "disk 100% full" and the service is failing to write. An engineer deleted a 40GB log file but the disk is still full. What do you do?',
    hiddenFacts: `df -h /: 100% used of 100G. du -sh / totals only ~55G.
lsof +L1 (or lsof | grep deleted): ingestd process holds /var/log/ingest/ingest.log (deleted) 41G open.
Logrotate config for ingest: missing. App writes logs with no rotation.
/var/lib/docker: 9G. /tmp: small. Inodes: fine.`,
    rootCause: 'The deleted log file is still held open by the running process, so space is not freed; logs had no rotation.',
    idealSteps: 'df vs du discrepancy -> lsof deleted files, truncate via /proc/<pid>/fd or restart the service gracefully, add logrotate (copytruncate or reopen signal) or ship logs to central logging, disk usage alerts at 80%.',
  },
  {
    id: 'nat', title: 'Private instances cannot install packages', domain: 'aws',
    opening: 'We created a new VPC with Terraform. Instances in the private subnets cannot reach the internet: apt-get update times out. Instances in public subnets are fine. Debug this with me.',
    hiddenFacts: `VPC 10.20.0.0/16, public subnets have route 0.0.0.0/0 -> igw, private subnets route table has only local route.
A NAT gateway exists in a public subnet with an Elastic IP, state available.
Private subnet NACLs: default allow all. SG egress: all allowed.
DNS resolution enabled in VPC. Terraform: aws_route for private RT to nat gateway was in a module with count = var.enable_nat ? 1 : 0 and enable_nat=false in this env.`,
    rootCause: 'Private route table has no 0.0.0.0/0 route to the NAT gateway (route resource disabled by a Terraform flag).',
    idealSteps: 'Check route tables per subnet, NAT gateway placement and EIP, SG/NACL egress, DNS; fix Terraform variable/route; consider VPC endpoints for S3/ECR to cut NAT cost; reachability analyzer.',
  },
  {
    id: 'image-pull', title: 'Deployment rollout stuck', domain: 'k8s',
    opening: 'A developer says their deployment has been "progressing" for 30 minutes and the new version never comes up, but the old version still serves traffic. They need it out today. Help them.',
    hiddenFacts: `kubectl rollout status: waiting for 1 new replica.
New pod status: ImagePullBackOff. Events: "Failed to pull image registry.internal/orders:v2.1: unauthorized: authentication required".
Old pods use image registry.internal/orders:v2.0 pulled long ago and cached on nodes.
Deployment in a new namespace "orders-v2" created yesterday; imagePullSecrets reference "regcred" which does not exist in that namespace.
Image v2.1 exists in the registry.`,
    rootCause: 'The pull secret is missing in the new namespace, so the private registry rejects the pull.',
    idealSteps: 'rollout status -> describe pod events -> identify auth failure, check secret exists in namespace, create/copy secret or use service account/IRSA-based registry auth, explain why old pods work (cached image), set progressDeadlineSeconds and alerts.',
  },
];

export const AI_SCENARIOS = [
  {
    id: 'rag-regression', title: 'RAG answer quality dropped after migration', domain: 'llm',
    opening: 'Our internal documentation assistant uses retrieval-augmented generation. Last week we migrated infrastructure, and since then users say answers are vague or wrong, and the bot often says it cannot find the information. Nothing about the documents changed. How would you debug this? Ask me for whatever you want to see.',
    hiddenFacts: `Retrieval logs: top-5 chunks for most questions look random/unrelated; similarity scores dropped from ~0.8 to ~0.2.
LLM prompt template: unchanged. LLM model: unchanged.
The vector index was NOT rebuilt during migration (copied over).
The query service config now uses embedding model "text-embed-v3" (new default in the upgraded SDK); the index was built with "text-embed-v2" (different vector space, same dimension 1024).
Offline eval set exists (200 Q&A) but was not run after migration.`,
    rootCause: 'Query embeddings now come from a different embedding model than the stored document embeddings, so similarity search returns noise.',
    idealSteps: 'Separate retrieval vs generation (inspect retrieved chunks/scores), check what changed (models, versions, config), compare embedding model ids, re-embed corpus or pin the old model, run offline eval (recall@k, answer faithfulness), add version metadata to index and eval gating in CI.',
  },
  {
    id: 'llm-cost', title: 'LLM bill tripled overnight', domain: 'llm',
    opening: 'Our customer-support agent built on an LLM API went from about 300 dollars a day to over 900 dollars a day starting Tuesday. Traffic is flat. Find out why, and tell me what you would look at first.',
    hiddenFacts: `Request count per day: flat (~40k).
Average input tokens per request: 2.1k -> 9.8k since Tuesday. Output tokens unchanged.
Tuesday release: agent now includes the full conversation history plus all tool results (order lookups return ~6k tokens of raw JSON) on every turn.
Prompt caching: not enabled. Model unchanged.
Some sessions loop calling the same tool 10+ times (no max-iterations guard).`,
    rootCause: 'Input tokens per request ballooned because raw tool outputs and full histories are resent each turn, plus runaway tool loops.',
    idealSteps: 'Break cost into requests x tokens x price, find the change in tokens per request, correlate with release, trim/summarize tool outputs, limit history, enable prompt caching, cap agent iterations, per-feature cost dashboards and alerts.',
  },
];
