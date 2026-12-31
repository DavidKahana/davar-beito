import { createHmac } from "node:crypto";
const SESSION_SECONDS = 7 * 24 * 60 * 60;
export default function handler(req, res) {
  const url = new URL(req.url, `https://${req.headers.host}`);
  if (url.searchParams.get("logout") === "1") {
    res.statusCode = 302;
    res.setHeader("Location", "/");
    res.setHeader("Set-Cookie", "davar_admin=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict");
    return res.end();
  }
  const { ADMIN_USERNAME, ADMIN_PASSWORD } = process.env;
  if (!ADMIN_USERNAME || !ADMIN_PASSWORD) {
    res.statusCode = 503; res.setHeader("Content-Type", "text/plain; charset=utf-8");
    return res.end("Admin secrets are not configured.");
  }
  const match = /^Basic\s+([A-Za-z0-9+/=]+)$/i.exec(req.headers.authorization || "");
  let username = "", password = "";
  if (match) {
    const decoded = Buffer.from(match[1], "base64").toString();
    const split = decoded.indexOf(":");
    if (split >= 0) { username = decoded.slice(0, split); password = decoded.slice(split + 1); }
  }
  if (username !== ADMIN_USERNAME || password !== ADMIN_PASSWORD) {
    res.statusCode = 401;
    res.setHeader("WWW-Authenticate", 'Basic realm="DavarBeito", charset="UTF-8"');
    res.setHeader("Cache-Control", "no-store");
    return res.end("Authentication required");
  }
  const expires = Math.floor(Date.now() / 1000) + SESSION_SECONDS;
  const payload = Buffer.from(`${username}|${expires}`).toString("base64url");
  const signature = createHmac("sha256", ADMIN_PASSWORD).update(payload).digest("base64url");
  res.statusCode = 302;
  res.setHeader("Location", "/#admin");
  res.setHeader("Set-Cookie", `davar_admin=${payload}.${signature}; Path=/; Max-Age=${SESSION_SECONDS}; HttpOnly; Secure; SameSite=Strict`);
  res.setHeader("Cache-Control", "no-store");
  res.end();
}
