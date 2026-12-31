"""
הפקת הקלטות MP3 קלות ומהירות באמצעות Microsoft Neural Hebrew (he-IL-AvriNeural) — חינמי וללא מגבלה!
משתמש בטקסטים המנוקדים והמוגהים ב-scripts/narration/ (אם קיימים).

שימוש:
  tools\\BlueTTS\\.venv\\Scripts\\python.exe scripts\\generate-edge-tts.py --parsha "לך לך" --title "לֶךְ לְךָ" --limit 1
  tools\\BlueTTS\\.venv\\Scripts\\python.exe scripts\\generate-edge-tts.py --skip-done
"""
import argparse
import asyncio
import json
from pathlib import Path
import edge_tts

ROOT = Path(__file__).resolve().parent.parent
DB_PATH = ROOT / "local-data" / "database.json"
AUDIO_DIR = ROOT / "audio"
NARRATION_DIR = ROOT / "scripts" / "narration"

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


def audio_base_key(tid: str) -> str:
    h = 2166136261
    for b in tid.encode("utf-8"):
        h = ((h ^ b) * 16777619) & 0xFFFFFFFF
    return f"torah-{h:08x}"


def sort_key(t: dict):
    b_idx = BOOK_ORDER.index(t["section"]) if t.get("section") in BOOK_ORDER else 99
    p_idx = PARSHA_ORDER.index(t["item"]) if t.get("item") in PARSHA_ORDER else 999
    return (b_idx, p_idx)


import re

def clean_for_edge(text: str) -> str:
    # הסרת ניקוד כבד וגרשיים מיוחדים שה-SSML של Edge דוחה — משאיר את פתיחת ראשי התיבות שלנו (הקדוש ברוך הוא, השם, ספר בראשית פרק...)!
    t = re.sub(r"[\u0591-\u05C7]", "", text)
    t = t.replace("״", "").replace("׳", "").replace('"', "").replace("“", "").replace("”", "")
    t = t.replace("(", ", ").replace(")", "")
    return re.sub(r"[ \t]+", " ", t).strip()


async def run():
    parser = argparse.ArgumentParser()
    parser.add_argument("--voice", default="he-IL-AvriNeural")
    parser.add_argument("--rate", default="-8%")
    parser.add_argument("--parsha", default=None)
    parser.add_argument("--title", default=None)
    parser.add_argument("--limit", type=int, default=0)
    parser.add_argument("--skip-done", action="store_true")
    args = parser.parse_args()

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
            if "הקראה מנוקדת" in str(a.get("label", "")) and "BlueV3" not in str(a.get("label", ""))
        }
        targets = [t for t in targets if teaching_id(t) not in done_ids]

    if args.limit > 0:
        targets = targets[: args.limit]

    print(f"מעבד {len(targets)} דברי תורה עם {args.voice} (קצב {args.rate})...", flush=True)
    AUDIO_DIR.mkdir(parents=True, exist_ok=True)

    for idx, t in enumerate(targets, 1):
        tid = teaching_id(t)
        base = audio_base_key(tid)
        mp3_name = f"{base}.mp3"
        script_path = NARRATION_DIR / f"{base}.txt"
        text = script_path.read_text(encoding="utf-8").strip() if script_path.exists() else str(t.get("text", "")).strip()
        text = clean_for_edge(text)

        print(f"[{idx}/{len(targets)}] {t.get('item')} — {t.get('title')}", flush=True)
        out_path = AUDIO_DIR / mp3_name
        communicate = edge_tts.Communicate(text, voice=args.voice, rate=args.rate)
        await communicate.save(str(out_path))

        db["audio"] = [a for a in db.get("audio", []) if a.get("id") != tid]
        db["audio"].append({
            "id": tid,
            "section": t.get("section", ""),
            "item": t.get("item", ""),
            "title": t.get("title", ""),
            "label": f"{t.get('item', '')} — {t.get('title', '')} (הקראה מנוקדת · MP3)",
            "file": mp3_name,
            "mime": "audio/mpeg",
        })
        DB_PATH.write_text(json.dumps(db, ensure_ascii=False, indent=2), encoding="utf-8")
        kb = out_path.stat().st_size / 1024
        print(f"   נשמר -> audio/{mp3_name} ({kb:.0f} KB)", flush=True)

    print("הסתיים בהצלחה!", flush=True)


if __name__ == "__main__":
    asyncio.run(run())
