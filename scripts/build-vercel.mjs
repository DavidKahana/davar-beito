// Vercel build: copy the site to dist/, converting WAV recordings to MP3
// inside dist so each deployment stores ~75% less audio. The repository
// keeps the original WAV files as the rollback/backup source.
import { cpSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const ROOT = process.cwd();
const DIST = path.join(ROOT, 'dist');
const EXCLUDE = new Set(['.git', 'node_modules', 'dist', 'scripts', 'local-data', '.github', 'tools', '.venv']);

rmSync(DIST, { recursive: true, force: true });
mkdirSync(DIST, { recursive: true });

for (const entry of ['index.html', 'assets', 'audio', 'data', 'icons', 'manifest.webmanifest', 'robots.txt', 'sw.js', 'google4a6704ccee99b926.html', 'DESIGN.md', 'AGENTS.md']) {
  const src = path.join(ROOT, entry);
  if (existsSync(src)) cpSync(src, path.join(DIST, entry), { recursive: true });
}
// api/ functions are deployed by Vercel from the repository root; they read
// data/state.json, which is also copied into dist above.

execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'convert-audio-mp3.mjs')], {
  cwd: DIST,
  stdio: 'inherit',
  env: { ...process.env, NODE_PATH: path.join(ROOT, 'node_modules') },
});
console.log('Build output ready in dist/ with MP3 audio.');
