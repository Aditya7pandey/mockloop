// Kokoro JS latency benchmark (Node, CPU).
//
// Usage:
//   node bench.mjs [--dtype q8|q4|fp16|fp32] [--voice af_heart] [--runs 5] [--concurrency 4] [--save]
//
// Measures:
//   1. Cold load time of the model
//   2. Per-sentence generate() latency + real-time factor (RTF = gen time / audio duration)
//   3. Streaming: time-to-first-audio-chunk when text arrives token-by-token like an LLM
//   4. Concurrency: N parallel generate() calls in one process (simulates N interviews speaking)

import { KokoroTTS, TextSplitterStream } from "kokoro-js";
import { performance } from "node:perf_hooks";
import os from "node:os";

// ---------- args ----------
const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, arr) => {
    if (a.startsWith("--")) {
      const next = arr[i + 1];
      acc.push([a.slice(2), next && !next.startsWith("--") ? next : true]);
    }
    return acc;
  }, []),
);
const DTYPE = args.dtype ?? "q8";
const VOICE = args.voice ?? "af_heart";
const RUNS = Number(args.runs ?? 5);
const CONCURRENCY = Number(args.concurrency ?? 4);
const SAVE = Boolean(args.save);
const MODEL_ID = "onnx-community/Kokoro-82M-v1.0-ONNX";

// Interviewer-style test sentences, including technical terms.
const SENTENCES = {
  short: "Great, let's get started.",
  medium:
    "Can you walk me through how you would design a rate limiter for a public API?",
  long:
    "That's a reasonable approach. Now suppose the service runs on twenty instances behind a load balancer, and Redis becomes unavailable for thirty seconds; how would your design behave, and what would you change?",
  technical:
    "What is the time complexity of your solution, O of n log n or O of n squared, and how does useEffect cleanup interact with the SQL connection pool?",
};

const PARAGRAPH =
  "Thanks for that answer. I liked how you considered the edge cases around empty input. " +
  "Let's move on to the next question. Imagine you're building a URL shortener that needs to handle ten thousand writes per second. " +
  "How would you generate the short codes, and how would you store them?";

// ---------- helpers ----------
const ms = (n) => `${n.toFixed(0)} ms`;
const stats = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  const p = (q) => s[Math.min(s.length - 1, Math.floor(q * s.length))];
  return {
    min: s[0],
    p50: p(0.5),
    p95: p(0.95),
    mean: s.reduce((a, b) => a + b, 0) / s.length,
  };
};
const audioSeconds = (raw) => raw.audio.length / raw.sampling_rate;

// ---------- run ----------
console.log("Kokoro JS benchmark");
console.log(
  `node ${process.version} | ${os.cpus()[0].model} x${os.cpus().length} | dtype=${DTYPE} voice=${VOICE} runs=${RUNS}\n`,
);

// 1. Cold load
let t0 = performance.now();
const tts = await KokoroTTS.from_pretrained(MODEL_ID, { dtype: DTYPE, device: "cpu" });
console.log(`[load]  model loaded in ${ms(performance.now() - t0)} (first run includes download)\n`);

// Warmup (first inference allocates buffers / JITs kernels)
t0 = performance.now();
await tts.generate("Warm up.", { voice: VOICE });
console.log(`[warm]  first inference: ${ms(performance.now() - t0)}\n`);

// 2. Per-sentence latency
console.log("[generate] full-sentence latency (no streaming)");
console.log("  sentence    audio   p50       p95       mean      RTF(p50)");
for (const [name, text] of Object.entries(SENTENCES)) {
  const times = [];
  let dur = 0;
  for (let i = 0; i < RUNS; i++) {
    const s = performance.now();
    const raw = await tts.generate(text, { voice: VOICE });
    times.push(performance.now() - s);
    dur = audioSeconds(raw);
    if (SAVE && i === 0) await raw.save(`out-${name}.wav`);
  }
  const st = stats(times);
  console.log(
    `  ${name.padEnd(10)}  ${dur.toFixed(1).padStart(4)}s   ${ms(st.p50).padEnd(8)}  ${ms(st.p95).padEnd(8)}  ${ms(st.mean).padEnd(8)}  ${(st.p50 / 1000 / dur).toFixed(2)}x`,
  );
}
console.log("  (RTF < 1 means faster than real time)\n");

// 3. Streaming time-to-first-audio, simulating LLM tokens arriving
//    at ~40 tokens/s (25 ms per word).
console.log("[stream] simulated LLM token stream -> sentence-chunked TTS");
const TOKEN_DELAY = Number(args.tokenDelay ?? 25);
const ttfaRuns = [];
for (let r = 0; r < Math.max(3, Math.ceil(RUNS / 2)); r++) {
  const splitter = new TextSplitterStream();
  const stream = tts.stream(splitter, { voice: VOICE });
  const start = performance.now();

  // Producer: push words like an LLM would
  const producer = (async () => {
    for (const word of PARAGRAPH.split(/(\s+)/)) {
      splitter.push(word);
      await new Promise((res) => setTimeout(res, TOKEN_DELAY));
    }
    splitter.close();
  })();

  let first = null;
  let chunks = 0;
  let audioDur = 0;
  for await (const { audio } of stream) {
    if (first === null) first = performance.now() - start;
    chunks++;
    audioDur += audioSeconds(audio);
  }
  await producer;
  const total = performance.now() - start;
  ttfaRuns.push(first);
  console.log(
    `  run ${r + 1}: first audio @ ${ms(first)}, ${chunks} chunks, ${audioDur.toFixed(1)}s audio, all done @ ${ms(total)}`,
  );
}
const tt = stats(ttfaRuns);
console.log(
  `  time-to-first-audio p50=${ms(tt.p50)} (includes waiting ${TOKEN_DELAY}ms/token for the first sentence to arrive)\n`,
);

// 4. Concurrency
console.log(`[concurrency] ${CONCURRENCY} parallel generate() of the 'medium' sentence`);
for (const n of [1, 2, CONCURRENCY].filter((v, i, a) => a.indexOf(v) === i)) {
  const s = performance.now();
  const results = await Promise.all(
    Array.from({ length: n }, async () => {
      const ss = performance.now();
      await tts.generate(SENTENCES.medium, { voice: VOICE });
      return performance.now() - ss;
    }),
  );
  const st = stats(results);
  console.log(
    `  n=${n}: wall ${ms(performance.now() - s)}, per-request p50 ${ms(st.p50)}, max ${ms(Math.max(...results))}`,
  );
}
console.log(
  "  (single process; if per-request latency grows ~linearly with n, plan for worker threads / more instances)\n",
);

console.log("done.");
