// Pre-render the landing page's "Hear Maya" line with Kokoro, so visitors get instant
// playback from a static file instead of downloading the model or waiting on a server.
//
// Usage (from scripts/tts-bench):
//   node render-landing.mjs                      # af_heart -> apps/client/public/voice/maya-intro.mp3
//   node render-landing.mjs --voice af_bella     # try another voice
//   node render-landing.mjs --all                # render a few female voices to compare (WAV, here)
//
// Keep MAYA_LINE in sync with MAYA_LINE in apps/client/src/components/story/StoryLanding.jsx.
// Needs ffmpeg on PATH for the MP3 encode.

import { KokoroTTS } from "kokoro-js";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const MAYA_LINE =
  "Hi, I'm Maya. I've read your resume, so let's start with the Kafka pipeline you built. " +
  "Walk me through why you chose Kafka over a simple queue, and what you would change if traffic grew ten times.";

const argv = process.argv.slice(2);
const flag = (name) => {
  const i = argv.indexOf(`--${name}`);
  return i === -1 ? undefined : argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[i + 1] : true;
};

const here = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.resolve(here, "../../apps/client/public/voice");
const voice = flag("voice") ?? "af_heart";
const speed = Number(flag("speed") ?? 1);

// fp32: rendering happens once, offline, so take the best quality.
const tts = await KokoroTTS.from_pretrained("onnx-community/Kokoro-82M-v1.0-ONNX", { dtype: "fp32", device: "cpu" });

if (flag("all")) {
  for (const v of ["af_heart", "af_bella", "af_nicole", "bf_emma", "af_sarah"]) {
    const raw = await tts.generate(MAYA_LINE, { voice: v, speed });
    await raw.save(path.join(here, `maya-${v}.wav`));
    console.log(`wrote maya-${v}.wav (${(raw.audio.length / raw.sampling_rate).toFixed(1)}s)`);
  }
  process.exit(0);
}

const t0 = performance.now();
const raw = await tts.generate(MAYA_LINE, { voice, speed });
console.log(`rendered ${(raw.audio.length / raw.sampling_rate).toFixed(1)}s of audio in ${((performance.now() - t0) / 1000).toFixed(1)}s (voice=${voice})`);

fs.mkdirSync(outDir, { recursive: true });
const wav = path.join(here, "maya-intro.wav");
const mp3 = path.join(outDir, "maya-intro.mp3");
await raw.save(wav);
// Mono 64 kbps is plenty for speech and keeps the file small.
execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", wav, "-ac", "1", "-codec:a", "libmp3lame", "-b:a", "64k", mp3]);
fs.rmSync(wav);
console.log(`wrote ${path.relative(process.cwd(), mp3)} (${(fs.statSync(mp3).size / 1024).toFixed(0)} KB)`);
