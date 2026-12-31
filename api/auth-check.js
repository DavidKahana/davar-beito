import { json, hasSession } from "./_lib.js";
export default (req, res) => hasSession(req) ? json(res, { ok: true }) : json(res, { error: "נדרשת כניסת מנהל" }, 401);
