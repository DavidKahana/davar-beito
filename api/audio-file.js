import { list } from "@vercel/blob";
export default async function handler(req, res) {
  const url = new URL(req.url, `https://${req.headers.host}`);
  const key = url.searchParams.get("key") || "";
  if (!/^[A-Za-z0-9._-]+$/.test(key)) { res.statusCode = 404; return res.end("Not found"); }
  try {
    const { blobs } = await list({ prefix: `audio/${key}`, limit: 1 });
    const blob = blobs.find((b) => b.pathname === `audio/${key}`);
    if (!blob) { res.statusCode = 404; return res.end("Not found"); }
    res.statusCode = 302;
    res.setHeader("Location", blob.url);
    res.setHeader("Cache-Control", "public, max-age=3600");
    res.end();
  } catch { res.statusCode = 404; res.end("Not found"); }
}
