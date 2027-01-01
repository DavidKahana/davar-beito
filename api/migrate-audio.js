import { put, list } from "@vercel/blob";
import { json, readState } from "./_lib.js";
export default async function handler(req, res) {
  if (!process.env.MIGRATION_KEY || req.headers["x-migration-key"] !== process.env.MIGRATION_KEY) return json(res, { error: "forbidden" }, 403);
  const url = new URL(req.url, `https://${req.headers.host}`);
  const offset = Number(url.searchParams.get("offset") || 0);
  const count = Math.min(Number(url.searchParams.get("count") || 3), 5);
  const state = await readState();
  const files = [...new Set(state.audio.map((a) => a.file))].slice(offset, offset + count);
  const done = [];
  for (const file of files) {
    const { blobs } = await list({ prefix: `audio/${file}`, limit: 1 });
    if (blobs.some((b) => b.pathname === `audio/${file}`)) { done.push(file + " exists"); continue; }
    const source = await fetch(`https://davar-beito.pages.dev/audio/${file}`);
    if (!source.ok) return json(res, { error: `source ${file} ${source.status}`, done }, 502);
    const bytes = Buffer.from(await source.arrayBuffer());
    await put(`audio/${file}`, bytes, { access: "public", addRandomSuffix: false, allowOverwrite: true, contentType: "audio/wav" });
    done.push(`${file} ${bytes.length}`);
  }
  return json(res, { done, offset, total: [...new Set(state.audio.map((a) => a.file))].length });
}
