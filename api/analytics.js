import { json, readState, readAnalytics, hasSession, teachingId } from "./_lib.js";
export default async function handler(req, res) {
  if (!hasSession(req)) return json(res, { error: "נדרשת כניסת מנהל" }, 401);
  const [state, data] = await Promise.all([readState(), readAnalytics()]);
  return json(res, { teachings: (state.teachings || []).map((t) => {
    const id = t.id || teachingId(t);
    return { id, section: t.section, item: t.item, title: t.title,
      views: data.views?.[id] || 0, favorites: (data.favorites?.[id] || []).length };
  }) });
}
