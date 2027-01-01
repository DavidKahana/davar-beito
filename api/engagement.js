import { json, readState, readAnalytics, writeAnalytics, readBody, teachingId } from "./_lib.js";
export default async function handler(req, res) {
  if (req.method !== "POST") return json(res, { error: "Method not allowed" }, 405);
  let payload;
  try { payload = JSON.parse((await readBody(req, 4096)).toString()); } catch { return json(res, { error: "נתוני מדידה לא תקינים" }, 400); }
  const teaching = String(payload.teaching || "").slice(0, 200);
  const visitor = String(payload.visitor || "").slice(0, 80);
  const action = payload.action;
  if (!/^[A-Za-z0-9-]{16,80}$/.test(visitor) || !["view", "favorite", "unfavorite"].includes(action)) return json(res, { error: "נתוני מדידה לא תקינים" }, 400);
  const state = await readState();
  if (!(state.teachings || []).some((t) => (t.id || teachingId(t)) === teaching)) return json(res, { error: "דבר התורה לא נמצא" }, 404);
  const data = await readAnalytics();
  data.views = data.views || {}; data.favorites = data.favorites || {};
  if (action === "view") data.views[teaching] = (data.views[teaching] || 0) + 1;
  else {
    const list = new Set(data.favorites[teaching] || []);
    if (action === "favorite") list.add(visitor); else list.delete(visitor);
    data.favorites[teaching] = [...list];
  }
  await writeAnalytics(data);
  return json(res, { ok: true });
}
