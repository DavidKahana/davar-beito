import { readState } from "./_lib.js";
export default async function handler(req, res) {
  const state = await readState();
  const esc = (v) => String(v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
  const origin = `https://${req.headers.host}`;
  const entries = new Map([[`${origin}/`, ""]]);
  for (const t of state.teachings || []) {
    const page = new URL("/", origin);
    page.searchParams.set("section", String(t.section || ""));
    page.searchParams.set("item", String(t.item || ""));
    page.searchParams.set("title", String(t.title || ""));
    const raw = t.updatedAt || t.createdAt || "";
    const parsed = raw ? new Date(raw) : null;
    entries.set(page.href, parsed && !Number.isNaN(parsed.getTime()) ? parsed.toISOString().slice(0, 10) : "");
  }
  const rows = [...entries].map(([loc, lastmod]) => `<url><loc>${esc(loc)}</loc>${lastmod ? `<lastmod>${lastmod}</lastmod>` : ""}</url>`).join("");
  res.statusCode = 200;
  res.setHeader("Content-Type", "application/xml; charset=utf-8");
  res.setHeader("Cache-Control", "public, max-age=300");
  res.end(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${rows}</urlset>`);
}
