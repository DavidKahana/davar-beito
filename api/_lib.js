import { put, list } from "@vercel/blob";
import { createHmac, timingSafeEqual } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";

export const json = (res, data, status = 200) => {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(data));
};

const STATE_KEY = "site/state.json";
const ANALYTICS_KEY = "site/analytics.json";
let bundledState = null;

async function readBlobJson(key) {
  if (!process.env.BLOB_READ_WRITE_TOKEN) return null;
  try {
    const { blobs } = await list({ prefix: key, limit: 1 });
    const blob = blobs.find((b) => b.pathname === key);
    if (!blob) return null;
    const response = await fetch(blob.url, { cache: "no-store" });
    if (!response.ok) return null;
    return await response.json();
  } catch { return null; }
}

async function writeBlobJson(key, data) {
  await put(key, JSON.stringify(data), {
    access: "public", addRandomSuffix: false, allowOverwrite: true,
    contentType: "application/json", cacheControlMaxAge: 0,
  });
}


function normalizeAudioRefs(state) {
  if (!state || !Array.isArray(state.audio)) return state;
  for (const item of state.audio) {
    if (typeof item?.file === "string" && /\.wav$/i.test(item.file)) {
      item.file = item.file.replace(/\.wav$/i, ".mp3");
      if (item.mime === "audio/wav") item.mime = "audio/mpeg";
    }
  }
  return state;
}

export async function readState() {
  if (!bundledState) {
    const file = path.join(process.cwd(), "data", "state.json");
    bundledState = JSON.parse(await readFile(file, "utf8"));
  }
  const stored = await readBlobJson(STATE_KEY);
  if (stored && Number(stored.contentRevision || 0) >= Number(bundledState.contentRevision || 0)) return normalizeAudioRefs(stored);
  if (stored) writeState(bundledState).catch(() => {});
  return normalizeAudioRefs(bundledState);
}

export async function writeState(state) { await writeBlobJson(STATE_KEY, state); }

export async function readAnalytics() {
  return (await readBlobJson(ANALYTICS_KEY)) || { views: {}, favorites: {} };
}
export async function writeAnalytics(data) { await writeBlobJson(ANALYTICS_KEY, data); }

export function teachingId(entry) {
  return JSON.stringify([String(entry.section || ""), String(entry.item || ""), String(entry.title || "")]);
}

function safeEqual(a, b) {
  const ba = Buffer.from(String(a || "")), bb = Buffer.from(String(b || ""));
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

function cookie(req, name) {
  const match = (req.headers.cookie || "").split(";").map((v) => v.trim()).find((v) => v.startsWith(`${name}=`));
  return match ? match.slice(name.length + 1) : "";
}

export function hasSession(req) {
  const { ADMIN_USERNAME, ADMIN_PASSWORD } = process.env;
  if (!ADMIN_USERNAME || !ADMIN_PASSWORD) return false;
  const [payload, signature, extra] = cookie(req, "davar_admin").split(".");
  if (!payload || !signature || extra) return false;
  try {
    const [username, expires] = Buffer.from(payload, "base64url").toString().split("|");
    if (!safeEqual(username, ADMIN_USERNAME) || Number(expires) < Math.floor(Date.now() / 1000)) return false;
    const expected = createHmac("sha256", ADMIN_PASSWORD).update(payload).digest("base64url");
    return safeEqual(signature, expected);
  } catch { return false; }
}

export function stateForRequest(req, state) {
  if (hasSession(req)) return state;
  return { ...state, scholars: Object.fromEntries(Object.entries(state.scholars || {}).filter(([, p]) => p?.enabled === true)) };
}

export function sameOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  try { return new URL(origin).host === req.headers.host; } catch { return false; }
}

export async function readBody(req, limit) {
  const chunks = []; let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new Error("too-large");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

export function audioKey(id, mime) {
  const ext = /mpeg|mp3/i.test(mime) ? "mp3" : /mp4|m4a|aac/i.test(mime) ? "m4a" : /ogg|opus/i.test(mime) ? "ogg" : /webm/i.test(mime) ? "webm" : "wav";
  const hash = Array.from(Buffer.from(id)).reduce((h, v) => Math.imul(h ^ v, 16777619) >>> 0, 2166136261).toString(16).padStart(8, "0");
  return `torah-${hash}.${ext}`;
}
