"""
הפקת הקלטות מקומית ובלתי מוגבלת באמצעות BlueV3 (BlueTTS ONNX) בעברית!
משתמש בטקסטים המנוקדים והמוגהים ב-scripts/narration/ (אם קיימים) או בטקסט המקורי.

שימוש:
  tools\\BlueTTS\\.venv\\Scripts\\python.exe scripts\\generate-bluev3.py --skip-done --limit 1
  tools\\BlueTTS\\.venv\\Scripts\\python.exe scripts\\generate-bluev3.py --skip-done --voice david
"""
import argparse
import json
import os
import sys
from pathlib import Path
import numpy as np
import soundfile as sf

ROOT = Path(__file__).resolve().parent.parent
DB_PATH = ROOT / "local-data" / "database.json"
AUDIO_DIR = ROOT / "audio"
NARRATION_DIR = ROOT / "scripts" / "narration"
BLUE_DIR = ROOT / "tools" / "BlueTTS" / "bluev3_onnx"

BOOK_ORDER = ["בראשית", "שמות", "ויקרא", "במדבר", "דברים", "חגים ומועדים", "אירועים מיוחדים"]
PARSHA_ORDER = [
    "בראשית", "נח", "לך לך", "וירא", "חיי שרה", "תולדות", "ויצא", "וישלח", "וישב", "מקץ", "ויגש", "ויחי",
    "שמות", "וארא", "בא", "בשלח", "יתרו", "משפטים", "תרומה", "תצוה", "כי תשא", "ויקהל", "פקודי",
    "ויקרא", "צו", "שמיני", "תזריע", "מצורע", "אחרי מות", "קדושים", "אמור", "בהר", "בחוקותי",
    "במדבר", "נשא", "בהעלותך", "שלח", "קרח", "חקת", "בלק", "פינחס", "מטות", "מסעי",
    "דברים", "ואתחנן", "עקב", "ראה", "שופטים", "כי תצא", "כי תבוא", "נצבים", "וילך", "האזינו", "וזאת הברכה",
]


def teaching_id(entry: dict) -> str:
    return str(entry.get("id") or json.dumps([entry.get("section", ""), entry.get("item", ""), entry.get("title", "")], ensure_ascii=False))


def audio_file_key(tid: str) -> str:
    h = 2166136261
    for b in tid.encode("utf-8"):
        h = ((h ^ b) * 16777619) & 0xFFFFFFFF
    return f"torah-{h:08x}.wav"


def sort_key(t: dict):
    b_idx = BOOK_ORDER.index(t["section"]) if t.get("section") in BOOK_ORDER else 99
    p_idx = PARSHA_ORDER.index(t["item"]) if t.get("item") in PARSHA_ORDER else 999
    return (b_idx, p_idx)


def clean_for_bluev3(text: str) -> str:
    # מסיר גרשיים/מרכאות מיותרים וסוגריים כדי ש-RenikudPlus יקרא כל ניקוד בצורה נקייה וחלקה
    t = text.replace("״", "").replace("׳", "").replace('"', "").replace("“", "").replace("”", "")
    t = t.replace("(", ", ").replace(")", "")
    t = t.replace("–", " — ").replace("  ", " ")
    return t.strip()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--voice", default="david", help="Voice name (david, adam, daniel, michael, jonathan, ariel, noa)")
    parser.add_argument("--parsha", default=None)
    parser.add_argument("--title", default=None)
    parser.add_argument("--limit", type=int, default=0)
    parser.add_argument("--skip-done", action="store_true")
    parser.add_argument("--speed", type=float, default=0.94)
    parser.add_argument("--steps", type=int, default=16)
    parser.add_argument("--precision", default="fp32")
    args = parser.parse_args()

    from blue_onnx import BlueTTS

    voice_path = BLUE_DIR / "voices" / f"{args.voice}.json"
    if not voice_path.exists():
        voice_path = ROOT / "tools" / "BlueTTS" / "voices" / f"{args.voice}.json"

    print(f"טוען מודל BlueV3 (קול: {args.voice}, דיוק: {args.precision}, צעדים: {args.steps})...", flush=True)
    tts = BlueTTS(onnx_dir=str(BLUE_DIR / "onnx"), style_json=str(voice_path), precision=args.precision)

    db = json.loads(DB_PATH.read_text(encoding="utf-8"))
    targets = sorted(db.get("teachings", []), key=sort_key)

    if args.parsha:
        by_item = [t for t in targets if t.get("item") == args.parsha]
        targets = by_item if by_item else [t for t in targets if t.get("section") == args.parsha]

    if args.title:
        targets = [t for t in targets if args.title in str(t.get("title", ""))]

    if args.skip_done:
        done_ids = {
            a["id"] for a in db.get("audio", [])
            if "הקראה מנוקדת" in str(a.get("label", "")) or "BlueV3" in str(a.get("label", ""))
        }
        targets = [t for t in targets if teaching_id(t) not in done_ids]

    if args.limit > 0:
        targets = targets[: args.limit]

    print(f"מעבד {len(targets)} דברי תורה מקומית ב-BlueV3...", flush=True)
    AUDIO_DIR.mkdir(parents=True, exist_ok=True)

    for idx, t in enumerate(targets, 1):
        tid = teaching_id(t)
        key = audio_file_key(tid)
        script_path = NARRATION_DIR / key.replace(".wav", ".txt")
        text = script_path.read_text(encoding="utf-8").strip() if script_path.exists() else str(t.get("text", "")).strip()
        text = clean_for_bluev3(text)

        print(f"[{idx}/{len(targets)}] {t.get('item')} — {t.get('title')}", flush=True)
        paragraphs = [p.strip() for p in text.split("\n\n") if p.strip()]

        audio_parts = []
        sr_out = 24000
        for p_idx, para in enumerate(paragraphs):
            samples, sr_out = tts.synthesize(para, lang="he", speed=args.speed, total_step=args.steps)
            arr = np.asarray(samples, dtype=np.float32).flatten()
            audio_parts.append(arr)
            if p_idx < len(paragraphs) - 1:
                audio_parts.append(np.zeros(int(sr_out * 0.42), dtype=np.float32))

        if not audio_parts:
            continue

        lead = np.zeros(int(sr_out * 0.25), dtype=np.float32)
        tail = np.zeros(int(sr_out * 0.40), dtype=np.float32)
        full = np.concatenate([lead, *audio_parts, tail])

        # Peak normalize cleanly to -1 dB
        peak = float(np.max(np.abs(full))) if full.size else 0.0
        if peak > 0.01:
            full = full * (0.89 / peak)

        out_path = AUDIO_DIR / key
        sf.write(str(out_path), full, sr_out, subtype="PCM_16")

        db["audio"] = [a for a in db.get("audio", []) if a.get("id") != tid]
        db["audio"].append({
            "id": tid,
            "section": t.get("section", ""),
            "item": t.get("item", ""),
            "title": t.get("title", ""),
            "label": f"{t.get('item', '')} — {t.get('title', '')} (הקראה מנוקדת · BlueV3)",
            "file": key,
            "mime": "audio/wav",
        })
        DB_PATH.write_text(json.dumps(db, ensure_ascii=False, indent=2), encoding="utf-8")
        mb = out_path.stat().st_size / (1024 * 1024)
        print(f"   נשמר -> audio/{key} ({mb:.2f} MB)", flush=True)

    print("הסתיים בהצלחה!", flush=True)


if __name__ == "__main__":
    main()
