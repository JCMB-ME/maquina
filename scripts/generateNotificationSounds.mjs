// Synthesises Maquina's own notification sounds as WAV files: "agent-done" (an agent finished) and
// "agent-request" (an agent needs the user). Run: node scripts/generateNotificationSounds.mjs
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const RATE = 44100;
const out = join(dirname(fileURLToPath(import.meta.url)), "..", "src", "assets", "sounds");

/** A soft bell: a few harmonics with a quick attack and an exponential fade. */
function bell(samples, { at, freq, length, gain = 0.32, decay = 0.2, bright = 0.22 }) {
  const start = Math.round(at * RATE);
  const count = Math.round(length * RATE);
  for (let i = 0; i < count && start + i < samples.length; i++) {
    const t = i / RATE;
    const attack = Math.min(1, t / 0.006);
    const env = attack * Math.exp(-t / decay);
    const tone = Math.sin(2 * Math.PI * freq * t)
      + bright * Math.sin(2 * Math.PI * freq * 2 * t) * Math.exp(-t / (decay * 0.6))
      + bright * 0.35 * Math.sin(2 * Math.PI * freq * 3.01 * t) * Math.exp(-t / (decay * 0.35));
    samples[start + i] += gain * env * tone;
  }
}

function wav(samples) {
  const data = Buffer.alloc(samples.length * 2);
  // a gentle fade at the very end so it never clicks
  const tail = Math.round(0.02 * RATE);
  samples.forEach((value, i) => {
    const fade = i > samples.length - tail ? (samples.length - i) / tail : 1;
    data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, value * fade)) * 32767), i * 2);
  });
  const header = Buffer.alloc(44);
  header.write("RIFF", 0); header.writeUInt32LE(36 + data.length, 4); header.write("WAVE", 8);
  header.write("fmt ", 12); header.writeUInt32LE(16, 16); header.writeUInt16LE(1, 20); header.writeUInt16LE(1, 22);
  header.writeUInt32LE(RATE, 24); header.writeUInt32LE(RATE * 2, 28); header.writeUInt16LE(2, 32); header.writeUInt16LE(16, 34);
  header.write("data", 36); header.writeUInt32LE(data.length, 40);
  return Buffer.concat([header, data]);
}

// finished: two rising notes, a fifth apart, calm
const done = new Float32Array(Math.round(0.75 * RATE));
bell(done, { at: 0, freq: 659.25, length: 0.7, gain: 0.3, decay: 0.22 });
bell(done, { at: 0.12, freq: 987.77, length: 0.62, gain: 0.26, decay: 0.24 });
writeFileSync(join(out, "agent-done.wav"), wav(done));

// needs you: a brighter rising pair played twice, short enough not to nag
const request = new Float32Array(Math.round(0.82 * RATE));
for (const at of [0, 0.3]) {
  bell(request, { at, freq: 880, length: 0.4, gain: 0.26, decay: 0.12, bright: 0.3 });
  bell(request, { at: at + 0.09, freq: 1318.51, length: 0.4, gain: 0.24, decay: 0.13, bright: 0.3 });
}
writeFileSync(join(out, "agent-request.wav"), wav(request));
console.log("agent-done.wav, agent-request.wav →", out);
