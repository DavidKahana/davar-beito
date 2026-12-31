const MAX_BODY = 80 * 1024 * 1024;
const SESSION_SECONDS = 7 * 24 * 60 * 60;

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
});

function b64url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function unb64url(value) {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(normalized + "=".repeat((4 - normalized.length % 4) % 4));
  return Uint8Array.from(binary, char => char.charCodeAt(0));
}

async function hmac(value, password) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64url(new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value))));
}

function cookie(request, name) {
  const source = request.headers.get("Cookie") || "";
  const match = source.split(";").map(value => value.trim()).find(value => value.startsWith(`${name}=`));
  return match ? match.slice(name.length + 1) : "";
}

function timingSafeEqualStr(a, b) {
  const enc = new TextEncoder();
  const ba = enc.encode(String(a || ""));
  const bb = enc.encode(String(b || ""));
  const len = Math.max(ba.length, bb.length);
  let diff = ba.length ^ bb.length;
  for (let i = 0; i < len; i++) {
    diff |= (ba[i] || 0) ^ (bb[i] || 0);
  }
  return diff === 0;
}

async function hasSession(request, env) {
  if (!env.ADMIN_USERNAME || !env.ADMIN_PASSWORD) return false;
  const token = cookie(request, "davar_admin");
  const [payload, signature, extra] = token.split(".");
  if (!payload || !signature || extra) return false;
  try {
    const decoded = new TextDecoder().decode(unb64url(payload));
    const [username, expires] = decoded.split("|");
    if (!timingSafeEqualStr(username, env.ADMIN_USERNAME) || Number(expires) < Math.floor(Date.now() / 1000)) return false;
    return timingSafeEqualStr(signature, await hmac(payload, env.ADMIN_PASSWORD));
  } catch {
    return false;
  }
}

async function beginAdminSession(request, env) {
  const credentials = request.headers.get("Authorization") || "";
  const match = /^Basic\s+([A-Za-z0-9+/=]+)$/i.exec(credentials);
  if (!env.ADMIN_USERNAME || !env.ADMIN_PASSWORD) {
    return new Response("Admin secrets are not configured.", { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  }
  if (!match) return new Response("Authentication required", {
    status: 401,
    headers: { "WWW-Authenticate": 'Basic realm="DavarBeito", charset="UTF-8"', "Cache-Control": "no-store" },
  });
  let userpass = "";
  try { userpass = atob(match[1]); } catch {}
  const split = userpass.indexOf(":");
  const username = split < 0 ? "" : userpass.slice(0, split);
  const password = split < 0 ? "" : userpass.slice(split + 1);
  if (!timingSafeEqualStr(username, env.ADMIN_USERNAME) || !timingSafeEqualStr(password, env.ADMIN_PASSWORD)) {
    return new Response("Authentication required", {
      status: 401,
      headers: { "WWW-Authenticate": 'Basic realm="DavarBeito", charset="UTF-8"', "Cache-Control": "no-store" },
    });
  }
  const expires = Math.floor(Date.now() / 1000) + SESSION_SECONDS;
  const payload = b64url(new TextEncoder().encode(`${username}|${expires}`));
  const signature = await hmac(payload, env.ADMIN_PASSWORD);
  return new Response(null, {
    status: 302,
    headers: {
      Location: "/#admin",
      "Set-Cookie": `davar_admin=${payload}.${signature}; Path=/; Max-Age=${SESSION_SECONDS}; HttpOnly; Secure; SameSite=Strict`,
      "Cache-Control": "no-store",
    },
  });
}

async function readState(env) {
  if (!env.DB) return { version: 1, teachings: [], audio: [], events: [], scholars: {} };
  const result = await env.DB.prepare("SELECT payload FROM site_state_chunks ORDER BY chunk_no").all();
  const payload = (result.results || []).map(row => row.payload).join("");
  if (!payload) return { version: 1, teachings: [], audio: [], events: [], scholars: {} };
  try { return JSON.parse(payload); }
  catch { return { version: 1, teachings: [], audio: [], events: [], scholars: {} }; }
}

async function stateForRequest(request, env) {
  const state = await readState(env);
  if (await hasSession(request, env)) return state;
  return {
    ...state,
    scholars: Object.fromEntries(Object.entries(state.scholars || {}).filter(([, profile]) => profile?.enabled === true)),
  };
}

function teachingId(entry) {
  return JSON.stringify([String(entry.section || ""), String(entry.item || ""), String(entry.title || "")]);
}

function audioExtension(mime) {
  if (/mpeg|mp3/i.test(mime)) return "mp3";
  if (/mp4|m4a|aac/i.test(mime)) return "m4a";
  if (/ogg|opus/i.test(mime)) return "ogg";
  if (/webm/i.test(mime)) return "webm";
  return "wav";
}

function audioKey(id, mime) {
  const extension = audioExtension(mime);
  return `torah-${Array.from(new TextEncoder().encode(id)).reduce((hash, value) => Math.imul(hash ^ value, 16777619) >>> 0, 2166136261).toString(16).padStart(8, "0")}.${extension}`;
}

async function normalizeAudio(entries, env) {
  const result = [];
  for (const item of Array.isArray(entries) ? entries : []) {
    if (!item || typeof item !== "object") continue;
    const row = { ...item, id: String(item.id || teachingId(item)) };
    if (typeof row.dataUrl === "string") {
      const match = /^data:(audio\/[A-Za-z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/.exec(row.dataUrl);
      if (!match) throw new Error("קובץ שמע לא תקין");
      const bytes = Uint8Array.from(atob(match[2].replace(/\s/g, "")), char => char.charCodeAt(0));
      if (bytes.byteLength > 25 * 1024 * 1024) throw new Error("קובץ שמע גדול מדי");
      const mime = row.mime || match[1];
      const key = audioKey(row.id, mime);
      await env.AUDIO.put(key, bytes, { httpMetadata: { contentType: mime } });
      row.file = key;
      row.mime = mime;
      delete row.dataUrl;
    }
    if (row.file && !/^[A-Za-z0-9._-]+$/.test(row.file)) throw new Error("שם קובץ שמע לא תקין");
    result.push(row);
  }
  return result;
}

function sameOrigin(request) {
  const origin = request.headers.get("Origin");
  if (!origin) return true;
  try { return new URL(origin).host === new URL(request.url).host; }
  catch { return false; }
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

async function handleApi(request, env, path) {
  if (path === "/api/health") return json({ ok: true });
  if (path === "/api/auth-check") return hasSession(request, env) ? json({ ok: true }) : json({ error: "נדרשת כניסת מנהל" }, 401);

  if (path === "/api/audio") {
    if (request.method !== "POST") return new Response("Method not allowed", { status: 405 });
    if (!sameOrigin(request)) return json({ error: "מקור הבקשה נדחה" }, 403);
    if (!await hasSession(request, env)) return json({ error: "נדרשת כניסת מנהל לפני העלאת הקלטה" }, 401);
    const length = Number(request.headers.get("X-Audio-Size") || request.headers.get("Content-Length") || 0);
    if (length > 25 * 1024 * 1024) return json({ error: "קובץ השמע גדול מדי (מקסימום 25MB)" }, 413);
    if (!request.body) return json({ error: "לא התקבל קובץ שמע" }, 400);
    const url = new URL(request.url);
    const id = url.searchParams.get("teaching") || "";
    const state = await readState(env);
    const teaching = (state.teachings || []).find(item => (item.id || teachingId(item)) === id);
    if (!teaching) return json({ error: "דבר התורה לא נמצא" }, 404);
    const mime = request.headers.get("Content-Type") || "audio/mpeg";
    if (!/^audio\/(wav|x-wav|mpeg|mp3|mp4|x-m4a|aac|ogg|webm)$/i.test(mime)) {
      return json({ error: "אפשר להעלות רק קובצי MP3, M4A, OGG או WAV" }, 415);
    }
    const key = audioKey(id, mime);
    const label = (request.headers.get("X-Audio-Label") || key).slice(0, 180);
    await env.AUDIO.put(key, request.body, { httpMetadata: { contentType: mime } });
    return json({ id, section: teaching.section, item: teaching.item, title: teaching.title, label, file: key, mime });
  }

  if (path === "/api/database" || path === "/api/database.json") {
    if (request.method === "GET") return json(await stateForRequest(request, env));
    if (request.method !== "POST") return new Response("Method not allowed", { status: 405 });
    if (!sameOrigin(request)) return json({ error: "מקור הבקשה נדחה" }, 403);
    if (!await hasSession(request, env)) return json({ error: "נדרשת כניסת מנהל לפני שמירת שינויים" }, 401);
    const length = Number(request.headers.get("Content-Length") || 0);
    if (!length || length > MAX_BODY) return json({ error: "גודל הבקשה אינו תקין" }, 413);
    let payload;
    try { payload = await request.json(); }
    catch { return json({ error: "הנתונים לא תקינים" }, 400); }
    if (!payload || !Array.isArray(payload.teachings) || !Array.isArray(payload.events) || !payload.scholars || typeof payload.scholars !== "object") {
      return json({ error: "מבנה הנתונים לא תקין" }, 400);
    }
    try {
      payload.audio = await normalizeAudio(payload.audio || [], env);
      payload.version = 1;
      const serialized = JSON.stringify(payload);
      const chunks = [];
      let chunk = "", bytes = 0;
      for (const character of serialized) {
        const size = character.length + (character.codePointAt(0) > 0x7f ? 2 : 0);
        if (bytes + size > 50000 && chunk) { chunks.push(chunk); chunk = ""; bytes = 0; }
        chunk += character;
        bytes += size;
      }
      if (chunk || !chunks.length) chunks.push(chunk);
      const statements = [env.DB.prepare("DELETE FROM site_state_chunks")];
      chunks.forEach((value, index) => statements.push(env.DB.prepare("INSERT INTO site_state_chunks(chunk_no,payload) VALUES(?,?)").bind(index, value)));
      await env.DB.batch(statements);
      return json(await readState(env));
    } catch (error) {
      return json({ error: String(error?.message || "לא ניתן לשמור את התוכן") }, 400);
    }
  }

  if (path === "/api/migrate") {
    if (request.method !== "POST") return new Response("Method not allowed", { status: 405 });
    return json({ error: "העברת התוכן מתבצעת בקובצי ההקמה המאובטחים" }, 410);
  }

  if (path === "/api/database.js") {
    const state = await stateForRequest(request, env);
    return new Response(`window.SITE_DATABASE=${JSON.stringify(state).replace(/</g, "\\u003c")};`, {
      headers: { "Content-Type": "application/javascript; charset=utf-8", "Cache-Control": "no-store" },
    });
  }

  if (path === "/api/analytics") {
    if (!await hasSession(request, env)) return json({ error: "נדרשת כניסת מנהל" }, 401);
    const state = await readState(env);
    const [views, favorites] = await Promise.all([
      env.DB.prepare("SELECT teaching_id,COUNT(*) AS count FROM teaching_views GROUP BY teaching_id").all(),
      env.DB.prepare("SELECT teaching_id,COUNT(*) AS count FROM teaching_favorites GROUP BY teaching_id").all(),
    ]);
    const viewMap = new Map((views.results || []).map(row => [row.teaching_id, Number(row.count)]));
    const favoriteMap = new Map((favorites.results || []).map(row => [row.teaching_id, Number(row.count)]));
    return json({ teachings: (state.teachings || []).map(t => ({
      id: t.id || teachingId(t), section: t.section, item: t.item, title: t.title,
      views: viewMap.get(t.id || teachingId(t)) || 0, favorites: favoriteMap.get(t.id || teachingId(t)) || 0,
    })) });
  }

  if (path === "/api/engagement") {
    if (request.method !== "POST") return new Response("Method not allowed", { status: 405 });
    const length = Number(request.headers.get("Content-Length") || 0);
    if (!length || length > 4096) return json({ error: "בקשה לא תקינה" }, 413);
    let payload;
    try { payload = await request.json(); } catch { return json({ error: "נתוני מדידה לא תקינים" }, 400); }
    const teaching = String(payload.teaching || "").slice(0, 200);
    const visitor = String(payload.visitor || "").slice(0, 80);
    const action = payload.action;
    if (!/^[A-Za-z0-9-]{16,80}$/.test(visitor) || !["view", "favorite", "unfavorite"].includes(action)) return json({ error: "נתוני מדידה לא תקינים" }, 400);
    const state = await readState(env);
    if (!(state.teachings || []).some(item => (item.id || teachingId(item)) === teaching)) return json({ error: "דבר התורה לא נמצא" }, 404);
    if (action === "view") await env.DB.prepare("INSERT INTO teaching_views(teaching_id,visitor_id) VALUES(?,?)").bind(teaching, visitor).run();
    else if (action === "favorite") await env.DB.prepare("INSERT OR IGNORE INTO teaching_favorites(visitor_id,teaching_id) VALUES(?,?)").bind(visitor, teaching).run();
    else await env.DB.prepare("DELETE FROM teaching_favorites WHERE visitor_id=? AND teaching_id=?").bind(visitor, teaching).run();
    return json({ ok: true });
  }
  return json({ error: "הנתיב לא נמצא" }, 404);
}

async function serveHtmlWithOpenGraph(request, env, url) {
  const response = await env.ASSETS.fetch(request);
  const contentType = response.headers.get("Content-Type") || "";
  if (!response.ok || !contentType.includes("text/html")) return response;

  const section = url.searchParams.get("section");
  const item = url.searchParams.get("item");
  const title = url.searchParams.get("title");
  if (!section && !item && !title) return response;

  try {
    const state = await readState(env);
    const teachings = state.teachings || [];
    const match = teachings.find(t =>
      (!section || t.section === section) &&
      (!item || t.item === item) &&
      (!title || t.title === title)
    );
    if (!match) return response;

    const pageTitle = `${match.title} — ${match.item} | דָּבָר בְּעִתּוֹ`;
    const rawExcerpt = String(match.text || "").replace(/\s+/g, " ").trim();
    const excerpt = rawExcerpt.length > 175 ? `${rawExcerpt.slice(0, 172).trimEnd()}…` : rawExcerpt;
    const ogDescription = match.source ? `${match.source} · ${excerpt}` : excerpt;
    const ogUrl = url.href;
    const ogImage = new URL("/icons/icon-512.png", url.origin).href;

    const articleLd = {
      "@context": "https://schema.org",
      "@type": "Article",
      headline: match.title,
      articleSection: `${match.section} - ${match.item}`,
      inLanguage: "he",
      description: ogDescription,
      url: ogUrl,
      image: ogImage,
      ...(match.createdAt ? { datePublished: match.createdAt } : {}),
      ...(match.updatedAt ? { dateModified: match.updatedAt } : {}),
      publisher: { "@type": "Organization", name: "דָּבָר בְּעִתּוֹ" },
    };

    const ogBlock = [
      `<title>${escapeHtml(pageTitle)}</title>`,
      `<meta name="description" content="${escapeHtml(ogDescription)}">`,
      `<link rel="canonical" href="${escapeHtml(ogUrl)}">`,
      `<meta property="og:type" content="article">`,
      `<meta property="og:locale" content="he_IL">`,
      `<meta property="og:site_name" content="דָּבָר בְּעִתּוֹ">`,
      `<meta property="og:title" content="${escapeHtml(pageTitle)}">`,
      `<meta property="og:description" content="${escapeHtml(ogDescription)}">`,
      `<meta property="og:url" content="${escapeHtml(ogUrl)}">`,
      `<meta property="og:image" content="${escapeHtml(ogImage)}">`,
      `<meta name="twitter:card" content="summary_large_image">`,
      `<meta name="twitter:title" content="${escapeHtml(pageTitle)}">`,
      `<meta name="twitter:description" content="${escapeHtml(ogDescription)}">`,
      `<script type="application/ld+json">${JSON.stringify(articleLd).replace(/</g, "\\u003c")}</script>`,
    ].join("\n  ");

    let html = await response.text();
    html = html
      .replace(/<title>[\s\S]*?<\/title>/i, "")
      .replace(/<meta\s+name="description"[^>]*>/i, "")
      .replace(/<meta\s+property="og:[^"]+"[^>]*>\s*/gi, "")
      .replace(/<meta\s+name="twitter:[^"]+"[^>]*>\s*/gi, "")
      .replace("</head>", `  ${ogBlock}\n</head>`);

    const headers = new Headers(response.headers);
    headers.delete("Content-Length");
    headers.set("Cache-Control", "public, max-age=120");
    return new Response(html, { status: response.status, headers });
  } catch {
    return response;
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/app.html") {
      return Response.redirect(new URL(`/${url.search}`, url.origin), 301);
    }
    if (url.pathname === "/sitemap.xml") {
      const state = await readState(env);
      const xmlEscape = value => String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
      const entries = new Map();
      const home = new URL("/", url.origin).href;
      entries.set(home, "");
      for (const teaching of state.teachings || []) {
        const page = new URL("/", url.origin);
        page.searchParams.set("section", String(teaching.section || ""));
        page.searchParams.set("item", String(teaching.item || ""));
        page.searchParams.set("title", String(teaching.title || ""));
        const lastmodValue = teaching.updatedAt || teaching.createdAt || "";
        const parsedLastmod = lastmodValue ? new Date(lastmodValue) : null;
        const lastmod = parsedLastmod && !Number.isNaN(parsedLastmod.getTime()) ? parsedLastmod.toISOString().slice(0, 10) : "";
        entries.set(page.href, lastmod);
      }
      const rows = Array.from(entries, ([loc, lastmod]) => `<url><loc>${xmlEscape(loc)}</loc>${lastmod ? `<lastmod>${lastmod}</lastmod>` : ""}</url>`).join("");
      return new Response(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${rows}</urlset>`, {
        headers: { "Content-Type": "application/xml; charset=utf-8", "Cache-Control": "public, max-age=300" },
      });
    }
    if (url.pathname === "/robots.txt") return new Response(`User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /api/\n\nSitemap: ${url.origin}/sitemap.xml\n`, {
      headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=3600" },
    });
    if (url.pathname === "/admin" || url.pathname === "/admin/") return beginAdminSession(request, env);
    if (url.pathname === "/admin/logout") return new Response(null, {
      status: 302,
      headers: { Location: "/", "Set-Cookie": "davar_admin=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict", "Cache-Control": "no-store" },
    });
    if (url.pathname.startsWith("/api/")) return handleApi(request, env, url.pathname);
    if (url.pathname.startsWith("/audio/")) {
      const key = decodeURIComponent(url.pathname.slice("/audio/".length));
      if (!/^[A-Za-z0-9._-]+$/.test(key)) return new Response("Not found", { status: 404 });
      if (request.method !== "GET" && request.method !== "HEAD") return new Response("Method not allowed", { status: 405, headers: { Allow: "GET, HEAD" } });
      if (!env.AUDIO) return env.ASSETS.fetch(request);
      if (request.method === "HEAD") {
        const head = await env.AUDIO.head(key);
        if (!head) return env.ASSETS.fetch(request);
        const headers = new Headers({ "Cache-Control": "public, max-age=31536000, immutable", "Accept-Ranges": "bytes", "Content-Length": String(head.size), ETag: head.httpEtag });
        head.writeHttpMetadata(headers);
        return new Response(null, { headers });
      }
      let object;
      try {
        object = await env.AUDIO.get(key, { range: request.headers.has("If-Range") ? undefined : request.headers });
      } catch (error) {
        if (error instanceof Error && error.message.endsWith("(10039)")) {
          const head = await env.AUDIO.head(key);
          return head ? new Response("Range not satisfiable", { status: 416, headers: { "Content-Range": `bytes */${head.size}` } }) : new Response("Not found", { status: 404 });
        }
        throw error;
      }
      if (!object) return env.ASSETS.fetch(request);
      const headers = new Headers({ "Cache-Control": "public, max-age=31536000, immutable", "Accept-Ranges": "bytes" });
      object.writeHttpMetadata(headers);
      headers.set("ETag", object.httpEtag);
      const range = object.range;
      if (range && typeof range.offset === "number" && typeof range.length === "number" && range.length > 0 && range.length < object.size) {
        headers.set("Content-Range", `bytes ${range.offset}-${range.offset + range.length - 1}/${object.size}`);
        headers.set("Content-Length", String(range.length));
        return new Response(object.body, { status: 206, headers });
      }
      headers.set("Content-Length", String(object.size));
      return new Response(object.body, { headers });
    }
    if ((url.pathname === "/" || url.pathname === "/index.html") && (url.searchParams.has("section") || url.searchParams.has("title"))) {
      return serveHtmlWithOpenGraph(request, env, url);
    }
    return env.ASSETS.fetch(request);
  },
};
