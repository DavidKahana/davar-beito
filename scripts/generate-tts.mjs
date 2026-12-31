/**
 * הפקת הקלטות דברי תורה ברמת שידור (אפס קפיצות, דקדוק וניקוד מדויקים):
 *   שלב 1: ניקוד עברי מלא + הגהה דקדוקית באמצעות Gemini 3.1 Pro
 *   שלב 2: פירוק למקטעים קצרים (~450 תווים), הפקה עם systemInstruction נפרד (בלי להקריא הוראות!)
 *          וחיבור PCM חלק עם הפסקת נשימה טבעית בין מקטעים.
 *
 * שימוש:
 *   $env:GEMINI_API_KEY="YOUR_KEY"
 *   node scripts/generate-tts.mjs --parsha "בראשית" --limit 1 --force
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DB_PATH = path.join(ROOT, 'local-data', 'database.json');
const AUDIO_DIR = path.join(ROOT, 'audio');
const NARRATION_DIR = path.join(__dirname, 'narration');

fs.mkdirSync(AUDIO_DIR, { recursive: true });
fs.mkdirSync(NARRATION_DIR, { recursive: true });

const API_KEY = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '';
const args = process.argv.slice(2);
const getArg = name => {
  const idx = args.indexOf(name);
  return idx >= 0 && args[idx + 1] ? args[idx + 1] : null;
};

const parshaFilter = getArg('--parsha');
const limit = Number(getArg('--limit') || 0);
const force = args.includes('--force');
const skipDone = args.includes('--skip-done');
const onlyMissing = args.includes('--only-missing');
const onlyScripts = args.includes('--only-scripts');
const voiceName = getArg('--voice') || 'Charon';

if (!API_KEY) {
  console.error('חסר מפתח GEMINI_API_KEY.');
  process.exit(1);
}

const TEXT_MODELS = ['gemini-3.1-flash-lite', 'gemini-3.6-flash', 'gemini-3.8-flash'];
const TTS_MODEL = getArg('--model') || 'gemini-2.5-flash-preview-tts'; // מודל אחד קבוע לשמירה על אותו קול בדיוק לכל אורך ההקלטה

function teachingId(entry) {
  return String(entry.id || JSON.stringify([entry.section, entry.item, entry.title]));
}

function audioFileKey(id) {
  const hash = Array.from(new TextEncoder().encode(id))
    .reduce((h, v) => Math.imul(h ^ v, 16777619) >>> 0, 2166136261)
    .toString(16)
    .padStart(8, '0');
  return `torah-${hash}.wav`;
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

function extractPcmFromAudio(raw, mime) {
  if (mime.includes('wav') && raw.length > 44 && raw.subarray(0, 4).toString('ascii') === 'RIFF') {
    const dataIdx = raw.indexOf(Buffer.from('data'));
    if (dataIdx > 0 && dataIdx + 8 < raw.length) {
      return raw.subarray(dataIdx + 8);
    }
    return raw.subarray(44);
  }
  return raw;
}

function masterPcmChunk(pcmBuffer, sampleRate = 24000, targetRms = 4200) {
  const sampleCount = Math.floor(pcmBuffer.length / 2);
  if (sampleCount < 200) return pcmBuffer;

  // 1. Read samples and remove DC offset
  const samples = new Float32Array(sampleCount);
  let mean = 0;
  for (let i = 0; i < sampleCount; i++) {
    const v = pcmBuffer.readInt16LE(i * 2);
    samples[i] = v;
    mean += v;
  }
  mean /= sampleCount;
  for (let i = 0; i < sampleCount; i++) samples[i] -= mean;

  // 2. Trim leading & trailing low-level hiss/silence cleanly
  const threshold = 260;
  let start = 0;
  while (start < sampleCount - 1 && Math.abs(samples[start]) < threshold) start++;
  let end = sampleCount - 1;
  while (end > start && Math.abs(samples[end]) < threshold) end--;
  const pad = Math.floor(sampleRate * 0.04); // 40ms natural margin
  start = Math.max(0, start - pad);
  end = Math.min(sampleCount - 1, end + pad);

  const trimmedLen = Math.max(1, end - start + 1);
  const trimmed = samples.subarray(start, end + 1);

  // 3. Soft noise gate on ultra-quiet breath hiss (<120) and RMS loudness match
  let sumSq = 0;
  let activeCount = 0;
  for (let i = 0; i < trimmedLen; i++) {
    const a = Math.abs(trimmed[i]);
    if (a > 220) {
      sumSq += trimmed[i] * trimmed[i];
      activeCount++;
    }
  }
  const rms = activeCount > 0 ? Math.sqrt(sumSq / activeCount) : targetRms;
  const gain = Math.max(0.65, Math.min(1.6, targetRms / Math.max(rms, 400)));

  // 4. Apply gain + smooth 60ms raised-cosine fade-in / fade-out
  const fadeSamples = Math.min(Math.floor(sampleRate * 0.06), Math.floor(trimmedLen / 4));
  const out = Buffer.alloc(trimmedLen * 2);
  for (let i = 0; i < trimmedLen; i++) {
    let v = trimmed[i] * gain;
    if (i < fadeSamples) {
      v *= 0.5 * (1 - Math.cos((Math.PI * i) / fadeSamples));
    } else if (i >= trimmedLen - fadeSamples) {
      const k = trimmedLen - 1 - i;
      v *= 0.5 * (1 - Math.cos((Math.PI * k) / fadeSamples));
    }
    const clamped = Math.max(-32767, Math.min(32767, Math.round(v)));
    out.writeInt16LE(clamped, i * 2);
  }
  const leadSilence = Buffer.alloc(Math.floor(sampleRate * 0.25) * 2);
  const tailSilence = Buffer.alloc(Math.floor(sampleRate * 0.4) * 2);
  return Buffer.concat([leadSilence, out, tailSilence]);
}

function splitIntoChunks(text, maxChars = 480) {
  const paras = String(text).trim().split(/\n\s*\n/).map(p => p.trim()).filter(Boolean);
  const chunks = [];
  let current = '';
  for (const para of paras) {
    if (current && (current.length + para.length + 2) > maxChars) {
      chunks.push(current);
      current = para;
    } else {
      current = current ? `${current}\n\n${para}` : para;
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

async function callWithFallback(models, bodyBuilder, timeoutMs = 60000) {
  let lastErr = null;
  for (const model of models) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${API_KEY}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(bodyBuilder(model)),
          signal: AbortSignal.timeout(timeoutMs),
        }
      );
      const data = await res.json();
      if (res.ok) return { model, data };
      lastErr = new Error(`${model}: ${data.error?.message || res.status}`);
      console.log(`   (${model}: ${data.error?.message || res.status})`);
    } catch (err) {
      lastErr = err;
      console.log(`   (${model}: ${err.message})`);
    }
  }
  throw lastErr || new Error('All models failed');
}

async function vocalizeForNarration(teaching) {
  const prompt = `אתה נקדן עברי בכיר ומומחה ללשון המקרא, חז״ל והלכה, המכין טקסט להקראה קולית ברמת שידור.
נקד את דבר התורה הבא בניקוד עברי תקני, מלא ומדויק להפליא, והכן אותו להקראה חלקה וטבעית ללא אף שגיאת דקדוק או תחביר:

כללים מחייבים:
1. ניקוד מלא ומדויק של כל מילה — במיוחד פסוקים (לפי המסורה), מילות קישור, בניינים וזמנים, שמות שבתות וחגים (שַׁבַּת זָכוֹר, שַׁבַּת שׁוּבָה, שַׁבַּת פָּרָה), מילים תורניות (מָצִינוּ, דַּוְקָא, אֵפוֹא, הַלָּלוּ), ומילים דו-משמעיות (דְּבַר/דָּבָר, לֵךְ/לְךָ, אֶת/אַתְּ, שֵׁם/שָׁם).
2. פתח את כל ראשי התיבות ומראי המקומות למילים מדוברות מלאות ומנוקדות:
   - ה׳ / ד׳ -> הַשֵּׁם
   - הקב״ה -> הַקָּדוֹשׁ בָּרוּךְ הוּא
   - חז״ל -> חֲכָמֵינוּ זִכְרוֹנָם לִבְרָכָה (או חֲזַ״ל רק אם ברור)
   - ע״פ -> עַל פִּי | ע״י -> עַל יְדֵי | א״כ -> אִם כֵּן | ר״ל -> רוֹצֶה לוֹמַר
   - (בראשית א, א) -> סֵפֶר בְּרֵאשִׁית, פֶּרֶק אָלֶף, פָּסוּק אָלֶף.
   - (קכ ע״א) -> דַּף קוּף כָּף, עַמּוּד אָלֶף.
   - שמות רבנים מפורסמים נקד להגייה מדויקת: רַשִׁ״י, הָרַמְבַּ״ן, הַמַּהֲרַ״ל, הַחִידָ״א, הָאַדְמוֹ״ר מִבֶּעלְז.
3. תקן רק פליטות מקלדת ברורות (אם יש) בלי לשנות את הרעיון או הסגנון, ושמור על פסקאות ברורות וסימני פיסוק טבעיים.
4. החזר **אך ורק** את הטקסט המנוקד המוכן להקראה — ללא כותרות הסבר, ללא כוכביות, ללא מרכאות מיותרות וללא הערות מקדימות.

תוכן דבר התורה:
${teaching.text}`;

  const { model, data } = await callWithFallback(TEXT_MODELS, () => ({
    contents: [{ parts: [{ text: prompt }] }],
  }), 90000);
  const draft = (data.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || teaching.text)
    .replace(/^```[\s\S]*?\n|```$/g, '')
    .trim();

  // מעבר הגהה שני: וידוא שלא נשארו ראשי תיבות, סוגריים של מראי מקומות או טעויות ניקוד
  const proofPrompt = `בצע הגהה דקדוקית קפדנית לטקסט המנוקד הבא לקראת הקראה קולית:
- ודא שאין אף קיצור או ראשי תיבות שלא נפתחו (הקב״ה -> הַקָּדוֹשׁ בָּרוּךְ הוּא, ה׳ -> הַשֵּׁם, ע״א/ע״ב -> עַמּוּד אָלֶף/בֵּית, ע״פ -> עַל פִּי).
- ודא שאין מראי מקומות בסוגריים כמו (בראשית יב, א) — הפוך אותם לדיבור טבעי מנוקד.
- תקן כל שגיאת ניקוד או הטעמה.
- החזר אך ורק את הטקסט המנוקד הסופי, ללא שום הערה או הסבר.

${draft}`;
  const proof = await callWithFallback(TEXT_MODELS, () => ({
    contents: [{ parts: [{ text: proofPrompt }] }],
  }), 90000);
  console.log(`   נוקד והוגה פעמיים באמצעות ${model}`);
  return (proof.data.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || draft)
    .replace(/^```[\s\S]*?\n|```$/g, '')
    .trim();
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function synthesizeChunk(chunkText) {
  for (let attempt = 1; attempt <= 4; attempt++) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${TTS_MODEL}:generateContent?key=${API_KEY}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ parts: [{ text: chunkText }] }],
            generationConfig: {
              responseModalities: ['AUDIO'],
              speechConfig: {
                voiceConfig: { prebuiltVoiceConfig: { voiceName } },
              },
            },
          }),
          signal: AbortSignal.timeout(180000),
        }
      );
      const data = await res.json();
      if (res.ok) {
        const part = data.candidates?.[0]?.content?.parts?.find(p => p.inlineData?.data);
        if (!part) throw new Error('No audio returned from Gemini TTS');
        const raw = Buffer.from(part.inlineData.data, 'base64');
        const mime = part.inlineData.mimeType || 'audio/L16;rate=24000';
        return { model: TTS_MODEL, pcm: masterPcmChunk(extractPcmFromAudio(raw, mime)) };
      }
      if (res.status === 429 || res.status === 503) {
        const msg = String(data.error?.message || '');
        if (/per day|daily/i.test(msg)) {
          const err = new Error('DAILY_QUOTA_REACHED');
          err.isDailyQuota = true;
          throw err;
        }
        const waitSec = attempt * 25;
        console.log(`   (מגבלת קצב / עומס — ממתין ${waitSec} שניות...)`);
        await sleep(waitSec * 1000);
        continue;
      }
      throw new Error(`${TTS_MODEL}: ${data.error?.message || res.status}`);
    } catch (err) {
      if (attempt === 4) throw err;
      await sleep(8000);
    }
  }
  throw new Error('TTS failed after retries');
}

const LEAKED_INSTRUCTION_RX = /(?:הנחיית סגנון|Style Instructions|קריין עברי רגוע|פרומפט|SYSTEM\s*:|PROMPT\s*:|החזר\s+\*?\*?אך ורק|כללים מחייבים|תוכן דבר התורה\s*:)/i;

function assertPureNarrationText(text) {
  const clean = String(text || '').trim();
  if (!clean) throw new Error('SAFETY_BLOCK: Empty narration text');
  const hit = clean.match(LEAKED_INSTRUCTION_RX);
  if (hit) {
    throw new Error(`SAFETY_BLOCK: Possible leaked instruction detected ("${hit[0]}") — skipping TTS to protect audio quality and quota.`);
  }
  return clean;
}

async function synthesizeFullTeaching(vocalizedText) {
  const safeText = assertPureNarrationText(vocalizedText);
  const chunks = splitIntoChunks(safeText, 2600); // קריאה אחת למאמרים רגילים, 2 מקטעים לארוכים במיוחד
  const silenceBetween = Buffer.alloc(Math.floor(24000 * 0.42) * 2);
  const pcmParts = [];
  let usedModel = TTS_MODEL;

  for (let idx = 0; idx < chunks.length; idx++) {
    process.stdout.write(`   מקטע ${idx + 1}/${chunks.length}... `);
    const { model, pcm } = await synthesizeChunk(chunks[idx]);
    usedModel = model;
    console.log(`OK (${model})`);
    pcmParts.push(pcm);
    if (idx < chunks.length - 1) pcmParts.push(silenceBetween);
  }
  return { model: usedModel, wav: pcmToWav(Buffer.concat(pcmParts), 24000, 1, 16) };
}

const BOOK_ORDER = ['בראשית', 'שמות', 'ויקרא', 'במדבר', 'דברים', 'חגים ומועדים', 'אירועים מיוחדים'];
const PARSHA_ORDER = [
  'בראשית','נח','לך לך','וירא','חיי שרה','תולדות','ויצא','וישלח','וישב','מקץ','ויגש','ויחי',
  'שמות','וארא','בא','בשלח','יתרו','משפטים','תרומה','תצוה','כי תשא','ויקהל','פקודי',
  'ויקרא','צו','שמיני','תזריע','מצורע','אחרי מות','קדושים','אמור','בהר','בחוקותי',
  'במדבר','נשא','בהעלותך','שלח','קרח','חקת','בלק','פינחס','מטות','מסעי',
  'דברים','ואתחנן','עקב','ראה','שופטים','כי תצא','כי תבוא','נצבים','וילך','האזינו','וזאת הברכה',
];

const db = JSON.parse(fs.readFileSync(DB_PATH, 'utf8'));
let targets = [...(db.teachings || [])].sort((a, b) => {
  const bs = BOOK_ORDER.indexOf(a.section) - BOOK_ORDER.indexOf(b.section);
  if (bs !== 0) return bs;
  const pi = PARSHA_ORDER.indexOf(a.item) - PARSHA_ORDER.indexOf(b.item);
  return pi;
});
if (parshaFilter) {
  const byItem = targets.filter(t => t.item === parshaFilter);
  targets = byItem.length ? byItem : targets.filter(t => t.section === parshaFilter);
}
if (onlyMissing) {
  const hasAnyAudio = new Set((db.audio || []).filter(a => a.file).map(a => a.id));
  targets = targets.filter(t => !hasAnyAudio.has(teachingId(t)));
}
if (skipDone) {
  const doneIds = new Set((db.audio || []).filter(a => String(a.label || '').includes('הקראה מנוקדת')).map(a => a.id));
  targets = targets.filter(t => !doneIds.has(teachingId(t)));
}
if (limit > 0) targets = targets.slice(0, limit);

console.log(`מעבד ${targets.length} דברי תורה (קול: ${voiceName})...`);

let completed = 0;
for (let i = 0; i < targets.length; i++) {
  const t = targets[i];
  const id = teachingId(t);
  const key = audioFileKey(id);
  const scriptPath = path.join(NARRATION_DIR, key.replace('.wav', '.txt'));

  console.log(`[${i + 1}/${targets.length}] ${t.item} — ${t.title}`);
  try {
    const vocalized = (!force && fs.existsSync(scriptPath))
      ? fs.readFileSync(scriptPath, 'utf8')
      : await vocalizeForNarration(t);
    fs.writeFileSync(scriptPath, vocalized, 'utf8');

    if (onlyScripts) { completed++; await sleep(1500); continue; }

    const { wav } = await synthesizeFullTeaching(vocalized);
    fs.writeFileSync(path.join(AUDIO_DIR, key), wav);

    db.audio = (db.audio || []).filter(a => a.id !== id);
    db.audio.push({
      id,
      section: t.section,
      item: t.item,
      title: t.title,
      label: `${t.item} — ${t.title} (הקראה מנוקדת)`,
      file: key,
      mime: 'audio/wav',
    });
    fs.writeFileSync(DB_PATH, JSON.stringify(db, null, 2), 'utf8');
    completed++;
    console.log(`   נשמר -> audio/${key} (${(wav.length / 1024 / 1024).toFixed(2)} MB)`);
    if (i < targets.length - 1) await sleep(22000);
  } catch (err) {
    if (err.isDailyQuota) {
      console.log(`\nהגענו למכסה היומית של Free Tier לאחר ${completed} הקלטות חדשות. כל מה שהופק כבר נשמר באתר!`);
      console.log('להמשך מאותה נקודה מחר (או אחרי חיבור חיוב): node scripts/generate-tts.mjs --skip-done');
      process.exit(0);
    }
    console.error(`   שגיאה בדבר התורה הזה (${err.message}) — מדלג להבא.`);
  }
}

console.log(`הסתיים בהצלחה! הופקו ${completed} הקלטות חדשות.`);
