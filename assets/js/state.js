import { hebrewNumberValue, normalizeSearchText } from './hebrew.js';

export const siteDatabase = window.SITE_DATABASE || { version: 1, teachings: [], audio: [], events: [], scholars: {}, settings: {} };
export const specialEvents = [...(siteDatabase.events || [])];
export const scholarProfiles = siteDatabase.scholars || {};
export const WHATSAPP_CHANNEL_URL = 'https://whatsapp.com/channel/0029Va9U4rNDZ4LZgnAvbX20';
export const siteSettings = {
  whatsappGroupUrl: WHATSAPP_CHANNEL_URL,
  aboutTitle: 'על המיזם — דָּבָר בְּעִתּוֹ',
  aboutText: '״דבר בעתו״ נולד מתוך רצון להנגיש דברי תורה קצרים, בהירים ומעמיקים לפרשות השבוע, לחגים ולמעגל השנה — לשולחן השבת, לנסיעה וללימוד יומי רגוע.',
  ...(siteDatabase.settings || {}),
};
if (!siteSettings.whatsappGroupUrl) siteSettings.whatsappGroupUrl = WHATSAPP_CHANNEL_URL;

export const books = [
  { name: 'בראשית', items: ['בראשית', 'נח', 'לך לך', 'וירא', 'חיי שרה', 'תולדות', 'ויצא', 'וישלח', 'וישב', 'מקץ', 'ויגש', 'ויחי'] },
  { name: 'שמות', items: ['שמות', 'וארא', 'בא', 'בשלח', 'יתרו', 'משפטים', 'תרומה', 'תצוה', 'כי תשא', 'ויקהל', 'פקודי'] },
  { name: 'ויקרא', items: ['ויקרא', 'צו', 'שמיני', 'תזריע', 'מצורע', 'אחרי מות', 'קדושים', 'אמור', 'בהר', 'בחוקותי'] },
  { name: 'במדבר', items: ['במדבר', 'נשא', 'בהעלותך', 'שלח', 'קרח', 'חקת', 'בלק', 'פינחס', 'מטות', 'מסעי'] },
  { name: 'דברים', items: ['דברים', 'ואתחנן', 'עקב', 'ראה', 'שופטים', 'כי תצא', 'כי תבוא', 'נצבים', 'וילך', 'האזינו', 'וזאת הברכה'] },
  { name: 'חגים ומועדים', items: ['ראש השנה', 'יום הכיפורים', 'סוכות', 'שמיני עצרת', 'חנוכה', 'ט״ו בשבט', 'פורים', 'פסח', 'יום העצמאות', 'שבועות'] },
  { name: 'אירועים מיוחדים', items: specialEvents.map(e => e.name) },
];

export const teachingKey = t => JSON.stringify([t.section, t.item, t.title]);
export const storedTeachingKey = t => String(t.id || teachingKey(t));

export const teachings = [...new Map((siteDatabase.teachings || []).map(t => [storedTeachingKey(t), t])).values()];
export let databaseAudioMap = [...new Map((siteDatabase.audio || []).map(a => [a.id || teachingKey(a), a])).values()];

export function setAudioMap(next) {
  databaseAudioMap = next;
}

export function getTeachingAudio(t) {
  const id = storedTeachingKey(t);
  return databaseAudioMap.find(x => x.id === id || (!x.id && x.section === t.section && x.item === t.item && x.title === t.title)) || null;
}

export function audioFileName(t) {
  const audio = getTeachingAudio(t);
  if (audio?.dataUrl) return audio.dataUrl;
  if (audio?.file) return `./audio/${audio.file.replace(/\.wav$/i, '.mp3')}`;
  let hash = 2166136261;
  for (const ch of JSON.stringify([t.section, t.item, t.title])) {
    hash ^= ch.charCodeAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return `./audio/torah-${(hash >>> 0).toString(16).padStart(8, '0')}.mp3`;
}

// Persistence & Save Queue
let saveChain = Promise.resolve();

export function databaseSnapshot() {
  return JSON.parse(JSON.stringify({
    teachings,
    audio: databaseAudioMap,
    events: specialEvents,
    scholars: scholarProfiles,
    settings: siteSettings,
  }));
}

export async function saveDatabaseNow(snapshot = databaseSnapshot()) {
  const response = await fetch('/api/database', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(snapshot),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'שמירת בסיס הנתונים נכשלה');
  databaseAudioMap = result.audio || [];
  return result;
}

export function queueDatabaseSave(onError) {
  const snapshot = databaseSnapshot();
  saveChain = saveChain.catch(() => {}).then(() => saveDatabaseNow(snapshot));
  return saveChain.then(() => true).catch(error => {
    console.error(error);
    if (onError) onError(error);
    return false;
  });
}

// LocalStorage helpers
export function storageGet(key, fallback = null) {
  try {
    const v = localStorage.getItem(key);
    return v === null ? fallback : v;
  } catch {
    return fallback;
  }
}

export function storageSet(key, value) {
  try {
    localStorage.setItem(key, String(value));
    return true;
  } catch {
    return false;
  }
}

// Favorites, Read Marks, Personal Notes
export const favoriteId = t => JSON.stringify([t.section, t.item, t.title]);

export function getFavorites() {
  try { return JSON.parse(storageGet('divreiTorahFavorites', '[]')); }
  catch { return []; }
}

export function getReadItems() {
  try { return JSON.parse(storageGet('divreiTorahReadParshiot', '[]')); }
  catch { return []; }
}

export function isRead(section, item) {
  return getReadItems().includes(JSON.stringify([section, item]));
}

export function markRead(section, item) {
  const list = getReadItems();
  const key = JSON.stringify([section, item]);
  if (!list.includes(key)) {
    list.push(key);
    storageSet('divreiTorahReadParshiot', JSON.stringify(list));
  }
}

export function getPersonalNotes() {
  try { return JSON.parse(storageGet('divreiTorahNotes', '{}')); }
  catch { return {}; }
}

export function getPersonalNote(t) {
  return getPersonalNotes()[favoriteId(t)] || '';
}

export function setPersonalNote(t, text) {
  const notes = getPersonalNotes();
  const id = favoriteId(t);
  const trimmed = String(text || '').trim();
  if (trimmed) notes[id] = trimmed;
  else delete notes[id];
  storageSet('divreiTorahNotes', JSON.stringify(notes));
}

export function getLastReading() {
  try { return JSON.parse(storageGet('divreiTorahLastReading', 'null')); }
  catch { return null; }
}

// Engagement Analytics
function analyticsVisitorId() {
  let id = storageGet('divreiTorahAnalyticsVisitor');
  if (!id) {
    id = crypto.randomUUID?.() || (`visitor-${Date.now()}-${Math.random().toString(36).slice(2)}`);
    storageSet('divreiTorahAnalyticsVisitor', id);
  }
  return id;
}

export function sendEngagement(action, teaching) {
  const id = teaching?.id || (teaching ? teachingKey(teaching) : '');
  if (!id) return;
  fetch('/api/engagement', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, teaching: id, visitor: analyticsVisitorId() }),
    keepalive: true,
  }).catch(() => {});
}

// Sorting & Topics
export function torahReference(t) {
  const sources = [t.source, t.title, (t.text || '').slice(0, 300)];
  for (const source of sources) {
    if (!source) continue;
    const match = String(source).match(/(בראשית|שמות|ויקרא|במדבר|דברים)\s*(?:פרק\s*)?([א-ת0-9][א-ת0-9״׳"']*)\s*[,.:]\s*(?:פסוק\s*)?([א-ת0-9][א-ת0-9״׳"']*)/u);
    if (match) {
      const book = books.findIndex(b => b.name === match[1]);
      const chapter = hebrewNumberValue(match[2]);
      const verse = hebrewNumberValue(match[3]);
      if (book >= 0 && book < 5 && chapter && verse) return { book, chapter, verse };
    }
  }
  return null;
}

export function orderTeachingsByVerse(entries) {
  return entries
    .map((entry, index) => ({ entry, index, reference: torahReference(entry) }))
    .sort((a, b) => {
      if (a.reference && b.reference) {
        return a.reference.book - b.reference.book || a.reference.chapter - b.reference.chapter || a.reference.verse - b.reference.verse || a.index - b.index;
      }
      if (a.reference) return -1;
      if (b.reference) return 1;
      return a.index - b.index;
    })
    .map(x => x.entry);
}

export function sortEntries(entries, mode = 'order') {
  return entries
    .map((entry, index) => ({ entry, index }))
    .sort((a, b) => {
      if (mode === 'newest') {
        const ad = a.entry.updatedAt || a.entry.createdAt || '';
        const bd = b.entry.updatedAt || b.entry.createdAt || '';
        return bd.localeCompare(ad) || a.index - b.index;
      }
      const ab = books.findIndex(x => x.name === a.entry.section);
      const bb = books.findIndex(x => x.name === b.entry.section);
      if (ab !== bb) return ab - bb;
      const ai = books[ab]?.items.indexOf(a.entry.item) ?? -1;
      const bi = books[bb]?.items.indexOf(b.entry.item) ?? -1;
      if (ai !== bi) return ai - bi;
      const ar = torahReference(a.entry), br = torahReference(b.entry);
      if (ar && br) return ar.book - br.book || ar.chapter - br.chapter || ar.verse - br.verse || a.index - b.index;
      if (ar) return -1;
      if (br) return 1;
      return a.index - b.index;
    })
    .map(x => x.entry);
}

const AUTO_TOPICS = [
  ['אמונה וביטחון', ['אמונה', 'ביטחון', 'השגחה', 'מאמין']],
  ['מוסר ומידות', ['מוסר', 'מידות', 'ענווה', 'כעס', 'גאווה', 'תיקון']],
  ['תורה ולימוד', ['תורה', 'לימוד', 'חכמה', 'אור']],
  ['תפילה ועבודה', ['תפילה', 'ברכה', 'שכינה', 'מקדש']],
  ['שבת ומועדים', ['שבת', 'מועד', 'חג', 'נר']],
  ['חסד ומשפחה', ['חסד', 'צדקה', 'משפחה', 'שלום', 'אהבה']],
];

export function getTeachingTags(t) {
  if (Array.isArray(t.tags) && t.tags.length) {
    return t.tags.map(x => String(x).trim()).filter(Boolean);
  }
  const hay = normalizeSearchText(`${t.title} ${t.text}`);
  const inferred = [];
  for (const [label, keywords] of AUTO_TOPICS) {
    if (keywords.some(kw => hay.includes(normalizeSearchText(kw)))) inferred.push(label);
  }
  return inferred.slice(0, 3);
}

export function getAllTopics() {
  const counts = new Map();
  for (const t of teachings) {
    for (const tag of getTeachingTags(t)) {
      counts.set(tag, (counts.get(tag) || 0) + 1);
    }
  }
  return [...counts.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'he'));
}

export function isNewTeaching(t) {
  const date = Date.parse(t.updatedAt || t.createdAt || '');
  return Number.isFinite(date) && date <= Date.now() && Date.now() - date < 7 * 24 * 60 * 60 * 1000;
}

export function getDailyTeaching(isoDate) {
  if (!teachings.length) return null;
  let hash = 0;
  for (const ch of String(isoDate)) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return teachings[hash % teachings.length];
}

export function getTeachingsWithAudio() {
  return sortEntries(teachings.filter(t => Boolean(getTeachingAudio(t))), 'order');
}

export function getLatestTeachings(limit = 6) {
  return sortEntries(teachings, 'newest').slice(0, limit);
}

let _normalizedTeachingsCache = null;
const _scholarMentionsCache = new WeakMap();

export function invalidateScholarMentionsCache() {
  _normalizedTeachingsCache = null;
}

function getNormalizedTeachings() {
  if (!_normalizedTeachingsCache || _normalizedTeachingsCache.length !== teachings.length) {
    _normalizedTeachingsCache = sortEntries(teachings, 'order').map(t => ({
      t,
      hay: ` ${normalizeSearchText(`${t.title} ${t.source} ${t.text}`)} `,
    }));
  }
  return _normalizedTeachingsCache;
}

export function getTeachingsMentioningScholar(profile) {
  if (!profile) return [];
  const list = getNormalizedTeachings();
  const cached = _scholarMentionsCache.get(profile);
  if (cached && cached.count === list.length && cached.ref === _normalizedTeachingsCache) {
    return cached.result;
  }
  const terms = [profile.name, ...(profile.aliases || [])].map(normalizeSearchText).filter(Boolean);
  if (!terms.length) return [];
  const padded = terms.map(term => ` ${term} `);
  const result = list
    .filter(({ hay }) => padded.some(p => hay.includes(p)))
    .map(({ t }) => t);
  _scholarMentionsCache.set(profile, { count: list.length, ref: _normalizedTeachingsCache, result });
  return result;
}
