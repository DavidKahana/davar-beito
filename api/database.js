import { put } from "@vercel/blob";
import { json, readState, writeState, stateForRequest, hasSession, sameOrigin, readBody, audioKey, teachingId } from "./_lib.js";

async function normalizeAudio(entries) {
  const result = [];
  for (const item of Array.isArray(entries) ? entries : []) {
    if (!item || typeof item !== "object") continue;
    const row = { ...item, id: String(item.id || teachingId(item)) };
    if (typeof row.dataUrl === "string") {
      const match = /^data:(audio\/[A-Za-z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/.exec(row.dataUrl);
      if (!match) throw new Error("קובץ שמע לא תקין");
      const bytes = Buffer.from(match[2].replace(/\s/g, ""), "base64");
      if (bytes.byteLength > 25 * 1024 * 1024) throw new Error("קובץ שמע גדול מדי");
      const mime = row.mime || match[1];
      const key = audioKey(row.id, mime);
      await put(`audio/${key}`, bytes, { access: "public", addRandomSuffix: false, allowOverwrite: true, contentType: mime });
      row.file = key; row.mime = mime; delete row.dataUrl;
    }
    if (row.file && !/^[A-Za-z0-9._-]+$/.test(row.file)) throw new Error("שם קובץ שמע לא תקין");
    result.push(row);
  }
  return result;
}

export default async function handler(req, res) {
  const url = new URL(req.url, `https://${req.headers.host}`);
  if (req.method === "GET") {
    const state = stateForRequest(req, await readState());
    if (url.searchParams.get("format") === "js" || url.pathname.endsWith(".js")) {
      res.statusCode = 200;
      res.setHeader("Content-Type", "application/javascript; charset=utf-8");
      res.setHeader("Cache-Control", "no-store");
      return res.end(`window.SITE_DATABASE=${JSON.stringify(state).replace(/</g, "\\u003c")};`);
    }
    return json(res, state);
  }
  if (req.method !== "POST") return json(res, { error: "Method not allowed" }, 405);
  if (!sameOrigin(req)) return json(res, { error: "מקור הבקשה נדחה" }, 403);
  if (!hasSession(req)) return json(res, { error: "נדרשת כניסת מנהל לפני שמירת שינויים" }, 401);
  let payload;
  try { payload = JSON.parse((await readBody(req, 80 * 1024 * 1024)).toString()); }
  catch { return json(res, { error: "הנתונים לא תקינים" }, 400); }
  if (!payload || !Array.isArray(payload.teachings) || !Array.isArray(payload.events) || !payload.scholars || typeof payload.scholars !== "object") {
    return json(res, { error: "מבנה הנתונים לא תקין" }, 400);
  }
  try {
    payload.audio = await normalizeAudio(payload.audio || []);
    payload.version = 1;
    payload.contentRevision = Number((await readState()).contentRevision || 0);
    await writeState(payload);
    return json(res, await readState());
  } catch (error) {
    return json(res, { error: String(error?.message || "לא ניתן לשמור את התוכן") }, 400);
  }
}
