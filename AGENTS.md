# AGENTS.md — דָּבָר בְּעִתּוֹ

## 1. Where the project lives
- Static Hebrew RTL web app (`dir="rtl"`, `lang="he"`) compatible with **Cloudflare Pages + `_worker.js` + D1 (`env.DB`) + R2 (`env.AUDIO`)**.
- Local preview server: `node dev-server.mjs` → `http://127.0.0.1:4173` (no-store cache).
- Source of truth (local): `local-data/database.json` (teachings, audio map, 129 active scholars/books, settings).
- Frontend modules: `index.html`, `assets/styles/{tokens,main,admin}.css`, `assets/js/{hebrew,state,audio-player,scholars,share-card,kids,admin,main}.js`.
- Kids Parsha page: `assets/js/kids.js` + watercolor illustrations in `assets/images/kids/` (Bereshit 12/12 + Shemot 1/11).
- Audio pipeline: `scripts/generate-tts.mjs` + vocalized scripts in `scripts/narration/torah-*.txt` + audio files in `audio/`.

## 2. How to verify changes
- Syntax check JS modules: `node --check assets/js/<file>.js` and `node --check scripts/generate-tts.mjs`.
- Local visual/functional check: verify in browser on `http://127.0.0.1:4173` (0 console errors, 0 failed network requests).
- Keep `dist/davar-beito-cloudflare.zip` and backup JSON aligned only when preparing to deploy.

## 3. Model / tool split
- Complex architecture, UX design, or debugging: stronger reasoning model.
- Repetitive checks, script runs, and batch summaries: fast/light model.
- Kids illustrations: parallel `image-generator` calls (watercolor/gouache, 16:9, no text/faces/people).
- Hebrew narration: `scripts/generate-tts.mjs` locked to a single Gemini TTS model per recording (`--only-missing`).

## 4. Non-negotiable rules
- **User-facing language:** Hebrew (`RTL`), clean and concise.
- **Authentic content only:** NEVER generate AI-written Divrei Torah or fake filler teachings. Preserve only the user's real teachings.
- **Audio safety:** Send ONLY pure vocalized Hebrew text inside TTS `contents` — zero instructions/prompts. Sanity-check before calling TTS so quota is never wasted.
- **Security:** NEVER save API keys in project files. Do NOT expose public admin links in the UI (admin stays behind `/admin` / `Ctrl+Shift+A` + server-side auth). Never upload `.env` or passwords to GitHub.
- **Git workflow:** After every change in the project, automatically commit and push to `main` on GitHub without asking.
- **UI taste:** Clean editorial layout — no cluttered badges/watermarks on library cards, no "חזרה לספרייה" clutter buttons, subtle inline scholar links, clean print sheets without browser English URL/date footers.
- **Backward compatibility:** Preserve Cloudflare `_worker.js` / D1 / R2 API contract at all times.
