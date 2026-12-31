/**
 * הפקת קריינות עברית מנוקדת לפרשות הילדים (Gemini TTS בלבד — קול טבעי וחם, אפס הוראות!).
 * שומר לכל סצנה קובץ WAV מאוסטרד ב־audio/kids/<id>-<1..4>.wav
 * ומעדכן את assets/js/kids.js אוטומטית רק עבור פרשות שכל 4 הקטעים שלהן קיימים (ללא שגיאות 404).
 *
 * שימוש:
 *   $env:GEMINI_API_KEY="YOUR_KEY"
 *   node scripts/generate-kids-tts.mjs --only-missing --model gemini-3.8-flash-lite-tts
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const KIDS_JS_PATH = path.join(ROOT, 'assets', 'js', 'kids.js');
const OUT_DIR = path.join(ROOT, 'audio', 'kids');

fs.mkdirSync(OUT_DIR, { recursive: true });

const API_KEY = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '';
const args = process.argv.slice(2);
const getArg = name => {
  const idx = args.indexOf(name);
  return idx >= 0 && args[idx + 1] ? args[idx + 1] : null;
};

const modelName = getArg('--model') || 'gemini-3.8-flash-lite-tts';
const voiceName = getArg('--voice') || 'Charon';
const parshaFilter = getArg('--parsha');
const onlyMissing = args.includes('--only-missing');
const linkOnly = args.includes('--link-only');
const limit = Number(getArg('--limit') || 0);

if (!API_KEY && !linkOnly) {
  console.error('חסר מפתח GEMINI_API_KEY.');
  process.exit(1);
}

// Shim window so browser modules import cleanly in Node
globalThis.window = globalThis.window || { SITE_DATABASE: { version: 1, teachings: [], audio: [], events: [], scholars: {}, settings: {} } };
globalThis.localStorage = globalThis.localStorage || { getItem: () => null, setItem: () => {}, removeItem: () => {} };
const kidsModule = await import(`file:///${KIDS_JS_PATH.replace(/\\/g, '/')}`);
const episodes = kidsModule.DEFAULT_KIDS_EPISODES || [];

const LEAKED_INSTRUCTION_RX = /(?:הנחיית סגנון|Style Instructions|קריין עברי רגוע|פרומפט|SYSTEM\s*:|PROMPT\s*:|כללים מחייבים)/i;
function assertPureHebrewCaption(text) {
  const clean = String(text || '')
    .replace(/ה׳/g, 'הַשֵּׁם')
    .replace(/הקב״ה/g, 'הַקָּדוֹשׁ בָּרוּךְ הוּא')
    .trim();
  if (!clean) throw new Error('SAFETY_BLOCK: Empty kids caption');
  const hit = clean.match(LEAKED_INSTRUCTION_RX);
  if (hit) throw new Error(`SAFETY_BLOCK: Leaked instruction "${hit[0]}"`);
  return clean;
}

function pcmToWav(pcmBuffer, sampleRate = 24000, channels = 1, bitDepth = 16) {
  const header = Buffer.alloc(44);
  const byteRate = sampleRate * channels * (bitDepth / 8);
  const blockAlign = channels * (bitDepth / 8);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcmBuffer.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitDepth, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcmBuffer.length, 40);
  return Buffer.concat([header, pcmBuffer]);
}

function extractPcm(raw, mime = '') {
  if (raw.subarray(0, 4).toString('ascii') === 'RIFF') {
    const idx = raw.indexOf(Buffer.from('data'));
    if (idx >= 0 && idx + 8 <= raw.length) {
      const size = raw.readUInt32LE(idx + 4);
      return raw.subarray(idx + 8, Math.min(raw.length, idx + 8 + size));
    }
    return raw.subarray(44);
  }
  return raw;
}

function masterPcm(rawPcm, sampleRate = 24000) {
  const len = Math.floor(rawPcm.length / 2);
  if (len < 100) return rawPcm;
  const samples = new Float32Array(len);
  let mean = 0;
  for (let i = 0; i < len; i++) {
    const s = rawPcm.readInt16LE(i * 2) / 32768;
    samples[i] = s;
    mean += s;
  }
  mean /= len;
  for (let i = 0; i < len; i++) samples[i] -= mean;

  // Trim leading/trailing silence
  const thr = 0.008;
  let start = 0;
  while (start < len - 1 && Math.abs(samples[start]) < thr) start++;
  let end = len - 1;
  while (end > start && Math.abs(samples[end]) < thr) end--;
  const pad = Math.floor(sampleRate * 0.04);
  start = Math.max(0, start - pad);
  end = Math.min(len - 1, end + pad);

  const trimmed = samples.subarray(start, end + 1);
  let sumSq = 0;
  for (let i = 0; i < trimmed.length; i++) sumSq += trimmed[i] * trimmed[i];
  const rms = Math.sqrt(sumSq / Math.max(1, trimmed.length)) || 1;
  const gain = Math.min(3.0, 0.14 / rms);

  // Smooth cosine fades
  const fadeLen = Math.min(Math.floor(sampleRate * 0.05), Math.floor(trimmed.length / 6));
  const out = new Float32Array(trimmed.length);
  for (let i = 0; i < trimmed.length; i++) {
    let g = gain;
    if (i < fadeLen) g *= 0.5 * (1 - Math.cos((Math.PI * i) / fadeLen));
    if (i >= trimmed.length - fadeLen) g *= 0.5 * (1 - Math.cos((Math.PI * (trimmed.length - 1 - i)) / fadeLen));
    out[i] = Math.max(-0.98, Math.min(0.98, trimmed[i] * g));
  }

  const lead = Buffer.alloc(Math.floor(sampleRate * 0.2) * 2);
  const tail = Buffer.alloc(Math.floor(sampleRate * 0.35) * 2);
  const body = Buffer.alloc(out.length * 2);
  for (let i = 0; i < out.length; i++) body.writeInt16LE(Math.round(out[i] * 32767), i * 2);
  return Buffer.concat([lead, body, tail]);
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function synthesizeScene(text) {
  const safeText = assertPureHebrewCaption(text);
  for (let attempt = 1; attempt <= 4; attempt++) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${API_KEY}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ parts: [{ text: safeText }] }],
            generationConfig: {
              responseModalities: ['AUDIO'],
              speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName } } },
            },
          }),
          signal: AbortSignal.timeout(120000),
        }
      );
      const data = await res.json();
      if (res.ok) {
        const part = data.candidates?.[0]?.content?.parts?.find(p => p.inlineData?.data);
        if (!part) throw new Error('No audio returned');
        const raw = Buffer.from(part.inlineData.data, 'base64');
        const pcm = masterPcm(extractPcm(raw, part.inlineData.mimeType || ''));
        return pcmToWav(pcm, 24000, 1, 16);
      }
      if (res.status === 429 || res.status === 503) {
        const msg = String(data.error?.message || '');
        if (/per day|daily/i.test(msg)) {
          const err = new Error('DAILY_QUOTA_REACHED');
          err.isDailyQuota = true;
          throw err;
        }
        const waitSec = attempt * 20;
        console.log(`   (מגבלת קצב — ממתין ${waitSec} שניות...)`);
        await sleep(waitSec * 1000);
        continue;
      }
      throw new Error(`${modelName}: ${data.error?.message || res.status}`);
    } catch (err) {
      if (err.isDailyQuota || attempt === 4) throw err;
      await sleep(6000);
    }
  }
}

function linkCompletedAudioIntoKidsJs() {
  let src = fs.readFileSync(KIDS_JS_PATH, 'utf8');
  let linkedCount = 0;

  for (const ep of episodes) {
    for (let i = 0; i < ep.scenes.length; i++) {
      const fileRel = `./audio/kids/${ep.id}-${i + 1}.wav`;
      const fileAbs = path.join(OUT_DIR, `${ep.id}-${i + 1}.wav`);
      if (!fs.existsSync(fileAbs)) continue;

      const imgLine = `image: '${ep.scenes[i].image}',`;
      const audioLine = `audio: '${fileRel}',`;
      if (src.includes(audioLine)) {
        linkedCount++;
        continue;
      }
      if (src.includes(imgLine)) {
        src = src.replace(imgLine, `${imgLine}\n        ${audioLine}`);
        linkedCount++;
      }
    }
  }
  fs.writeFileSync(KIDS_JS_PATH, src, 'utf8');
  console.log(`קושרו ${linkedCount} קטעי קריינות ב־assets/js/kids.js.`);
}

if (linkOnly) {
  linkCompletedAudioIntoKidsJs();
  process.exit(0);
}

let produced = 0;
let hitQuota = false;

for (const ep of episodes) {
  if (parshaFilter && ep.parsha !== parshaFilter && ep.id !== parshaFilter) continue;
  for (let i = 0; i < ep.scenes.length; i++) {
    if (limit > 0 && produced >= limit) break;
    const outFile = path.join(OUT_DIR, `${ep.id}-${i + 1}.wav`);
    if (onlyMissing && fs.existsSync(outFile) && fs.statSync(outFile).size > 10000) continue;

    process.stdout.write(`[${ep.parsha} · סצנה ${i + 1}/4] מפיק עם ${modelName}... `);
    try {
      const wav = await synthesizeScene(ep.scenes[i].caption);
      fs.writeFileSync(outFile, wav);
      produced++;
      console.log(`OK (${(wav.length / 1024 / 1024).toFixed(2)} MB)`);
      // Link immediately so progress is saved live
      linkCompletedAudioIntoKidsJs();
      await sleep(1500);
    } catch (err) {
      if (err.isDailyQuota) {
        console.log(`\nהגענו למכסה היומית של ${modelName} לאחר ${produced} קטעים חדשים.`);
        hitQuota = true;
        break;
      }
      console.log(`שגיאה: ${err.message}`);
    }
  }
  if (hitQuota || (limit > 0 && produced >= limit)) break;
}

linkCompletedAudioIntoKidsJs();
console.log(`סיכום: הופקו ${produced} קטעי קריינות לילדים.`);
