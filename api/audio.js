import { put } from "@vercel/blob";
import { json, readState, hasSession, sameOrigin, readBody, audioKey, teachingId } from "./_lib.js";
export default async function handler(req, res) {
  if (req.method !== "POST") return json(res, { error: "Method not allowed" }, 405);
  if (!sameOrigin(req)) return json(res, { error: "מקור הבקשה נדחה" }, 403);
  if (!hasSession(req)) return json(res, { error: "נדרשת כניסת מנהל לפני העלאת הקלטה" }, 401);
  const url = new URL(req.url, `https://${req.headers.host}`);
  const id = url.searchParams.get("teaching") || "";
  const state = await readState();
  const teaching = (state.teachings || []).find((t) => (t.id || teachingId(t)) === id);
  if (!teaching) return json(res, { error: "דבר התורה לא נמצא" }, 404);
  const mime = req.headers["content-type"] || "audio/mpeg";
  if (!/^audio\/(wav|x-wav|mpeg|mp3|mp4|x-m4a|aac|ogg|webm)$/i.test(mime)) return json(res, { error: "אפשר להעלות רק קובצי MP3, M4A, OGG או WAV" }, 415);
  let bytes;
  try { bytes = await readBody(req, 25 * 1024 * 1024); } catch { return json(res, { error: "קובץ השמע גדול מדי (מקסימום 25MB)" }, 413); }
  if (!bytes.length) return json(res, { error: "לא התקבל קובץ שמע" }, 400);
  const key = audioKey(id, mime);
  await put(`audio/${key}`, bytes, { access: "public", addRandomSuffix: false, allowOverwrite: true, contentType: mime });
  const label = String(req.headers["x-audio-label"] || key).slice(0, 180);
  return json(res, { id, section: teaching.section, item: teaching.item, title: teaching.title, label, file: key, mime });
}
