// Convert every WAV under audio/ to 96 kbps mono MP3, verify durations,
// update all site references, and only then remove the WAV files.
// The original WAV files remain recoverable from git history (parent commit).
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync, unlinkSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const AUDIO_DIR = path.join(ROOT, 'audio');
let FFMPEG = process.env.FFMPEG_PATH || 'ffmpeg';
try {
  const mod = await import('ffmpeg-static');
  if (mod.default) FFMPEG = mod.default;
} catch { /* system ffmpeg */ }

function walk(dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else if (entry.isFile() && entry.name.toLowerCase().endsWith('.wav')) out.push(full);
  }
  return out.sort();
}

function duration(file) {
  try {
    const out = execFileSync('ffprobe', [
      '-v', 'error', '-show_entries', 'format=duration',
      '-of', 'default=noprint_wrappers=1:nokey=1', file,
    ], { encoding: 'utf8' });
    const value = Number(out.trim());
    if (Number.isFinite(value) && value > 0) return value;
  } catch { /* fall through to ffmpeg parsing */ }
  try {
    execFileSync(FFMPEG, ['-i', file], { encoding: 'utf8' });
  } catch (error) {
    const text = `${error.stdout || ''}${error.stderr || ''}`;
    const match = /Duration:\s*(\d+):(\d+):([\d.]+)/.exec(text);
    if (match) return Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]);
  }
  return NaN;
}

const wavs = walk(AUDIO_DIR);
if (!wavs.length) {
  console.log('No WAV files found; nothing to do.');
  process.exit(0);
}

let beforeBytes = 0;
let afterBytes = 0;
const converted = [];

for (const wav of wavs) {
  const mp3 = wav.replace(/\.wav$/i, '.mp3');
  const wavSize = statSync(wav).size;
  const wavDuration = duration(wav);
  execFileSync(FFMPEG, [
    '-y', '-v', 'error', '-i', wav,
    '-vn', '-ac', '1', '-codec:a', 'libmp3lame', '-b:a', '96k',
    '-map_metadata', '-1', mp3,
  ], { stdio: 'inherit' });
  const mp3Size = statSync(mp3).size;
  const mp3Duration = duration(mp3);
  if (!mp3Size || !Number.isFinite(mp3Duration) || Math.abs(mp3Duration - wavDuration) > 1.5) {
    throw new Error(`Verification failed for ${path.relative(ROOT, wav)}: wav ${wavDuration}s, mp3 ${mp3Duration}s, ${mp3Size} bytes`);
  }
  beforeBytes += wavSize;
  afterBytes += mp3Size;
  converted.push({
    from: path.relative(ROOT, wav),
    to: path.relative(ROOT, mp3),
    beforeBytes: wavSize,
    afterBytes: mp3Size,
    durationSeconds: Math.round(mp3Duration * 100) / 100,
  });
  console.log(`${converted.length}/${wavs.length} ${path.relative(ROOT, wav)} ${(wavSize / 1048576).toFixed(1)}MB -> ${(mp3Size / 1048576).toFixed(2)}MB`);
}

// Update references before deleting any WAV.
function replaceInFile(rel, fn) {
  const full = path.join(ROOT, rel);
  if (!existsSync(full)) return;
  const before = readFileSync(full, 'utf8');
  const after = fn(before);
  if (after !== before) writeFileSync(full, after);
}

for (const rel of ['data/state.json', 'local-data/database.json']) {
  replaceInFile(rel, (text) => {
    const data = JSON.parse(text);
    for (const item of data.audio || []) {
      if (typeof item.file === 'string') item.file = item.file.replace(/\.wav$/i, '.mp3');
      if (typeof item.label === 'string') item.label = item.label.replace(/\.wav$/i, '.mp3');
      if (item.mime === 'audio/wav') item.mime = 'audio/mpeg';
    }
    if (rel === 'data/state.json') data.contentRevision = Number(data.contentRevision || 0) + 1;
    return JSON.stringify(data, null, 2) + '\n';
  });
}

replaceInFile('assets/js/kids.js', (text) => text.replace(/\.wav(['"])/g, '.mp3$1'));

// Fallback filename + normalize any stored .wav reference at runtime.
replaceInFile('assets/js/state.js', (text) => text
  .replace("if (audio?.file) return `./audio/${audio.file}`;",
           "if (audio?.file) return `./audio/${audio.file.replace(/\\.wav$/i, '.mp3')}`;")
  .replace('}.wav`', '}.mp3`'));

// Stored Blob state may still carry .wav names; normalize on read so it
// can never point at a removed file.
replaceInFile('api/_lib.js', (text) => {
  if (text.includes('normalizeAudioRefs')) return text;
  const helper = `
function normalizeAudioRefs(state) {
  if (!state || !Array.isArray(state.audio)) return state;
  for (const item of state.audio) {
    if (typeof item?.file === "string" && /\\.wav$/i.test(item.file)) {
      item.file = item.file.replace(/\\.wav$/i, ".mp3");
      if (item.mime === "audio/wav") item.mime = "audio/mpeg";
    }
  }
  return state;
}
`;
  return text
    .replace('export async function readState() {', helper + '\nexport async function readState() {')
    .replace('if (stored && Number(stored.contentRevision || 0) >= Number(bundledState.contentRevision || 0)) return stored;',
             'if (stored && Number(stored.contentRevision || 0) >= Number(bundledState.contentRevision || 0)) return normalizeAudioRefs(stored);')
    .replace('return bundledState;', 'return normalizeAudioRefs(bundledState);');
});

// Bump service-worker cache so returning visitors get the new references.
replaceInFile('sw.js', (text) => text.replace(/davar-beito-shell-v(\d+)/,
  (_, n) => `davar-beito-shell-v${Number(n) + 1}`));

// Future WAV uploads should not silently bloat deployments again.
replaceInFile('.gitignore', (text) => text.includes('audio/**/*.wav')
  ? text
  : text.replace(/\n*$/, '\n\n# Original recordings stay local; the site serves MP3\naudio/**/*.wav\n'));

// All converted and verified: now remove the WAV files from this branch.
// They remain in git history on the parent commit / main for rollback.
for (const wav of wavs) unlinkSync(wav);

mkdirSync(path.join(ROOT, 'docs'), { recursive: true });
writeFileSync(path.join(ROOT, 'docs', 'audio-mp3-conversion.json'), JSON.stringify({
  convertedAt: new Date().toISOString(),
  format: 'MP3, mono, 96 kbps',
  files: converted.length,
  torahFiles: converted.filter((f) => !f.from.includes('/kids/')).length,
  kidsFiles: converted.filter((f) => f.from.includes('/kids/')).length,
  beforeBytes,
  afterBytes,
  beforeMB: Math.round(beforeBytes / 104857.6) / 10,
  afterMB: Math.round(afterBytes / 104857.6) / 10,
  savedPercent: Math.round((1 - afterBytes / beforeBytes) * 1000) / 10,
  rollback: 'Original WAV files remain in git history on the parent commit of the conversion commit and on main before merge.',
  items: converted,
}, null, 2) + '\n');

console.log(`Done: ${converted.length} files, ${(beforeBytes / 1048576).toFixed(1)}MB -> ${(afterBytes / 1048576).toFixed(1)}MB`);
