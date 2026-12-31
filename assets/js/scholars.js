import { esc, escapeRegex, normalizeSearchText, normalizeSearchWithMap } from './hebrew.js';
import { getTeachingsMentioningScholar, scholarProfiles, teachings } from './state.js';

let onOpenTeachingFromDialog = null;
export function setScholarTeachingHandler(fn) {
  onOpenTeachingFromDialog = fn;
}

export const scholarAuthorIds = {
  bookTosefetBeracha: 'baruchEpstein', bookTorahTemimah: 'baruchEpstein', bookNezerHaKodesh: 'yechielMichel',
  bookPardesYosef: 'yosefPatzanovsky', bookMeshechChochma: 'meirSimchaDvinsk', bookSfatEmet: 'yehudaAryehLeibAlter',
  bookGurAryeh: 'maharal', bookChovotHaLevavot: 'bahya', bookMorUketzia: 'yaavetz', bookPneiDavid: 'chida',
  bookYalkutHaGershuni: 'gershonStern', bookShaarBatRabim: 'chaimFenster', bookKehilatMoshe: 'mosheElyakim',
  bookPeninimYekarim: 'shimonNeumann', bookMeinaShelTorah: 'alexanderFriedman', bookPneiAryeh: 'aryehLeibushHorowitz',
  bookAgraDkala: 'tzviElimelechDinov', bookShiyareiKnessetHagedola: 'chaimBenveniste',
};

export function getEntityAliases() {
  const best = new Map();
  const add = (name, id, rank) => {
    const key = normalizeSearchText(name);
    if (!key || !scholarProfiles[id]) return;
    const old = best.get(key);
    if (!old || old.rank < rank) best.set(key, { name, id, key, rank });
  };
  Object.entries(scholarProfiles).forEach(([id, profile]) => {
    if (profile.enabled !== true) return;
    add(profile.name, id, 100);
    (Array.isArray(profile.aliases) ? profile.aliases : []).forEach(alias => add(alias, id, 80));
  });
  return [...best.values()].sort((a, b) => b.key.length - a.key.length);
}

function buildScholarExpression(entries) {
  const keys = entries.map(e => escapeRegex(e.key)).join('|');
  // Match optional Hebrew prefix letters (ו, ב, כ, ל, מ, ה, ש) attached to scholar/book names (e.g. ברש״י, לרמב״ן, מהמהר״ל)
  return new RegExp(`(?<![\\p{L}\\p{N}])([ובכלמהש]{0,2})(${keys})(?![\\p{L}\\p{N}])`, 'gu');
}

export function linkScholarNames(text = '') {
  const original = String(text);
  const entries = getEntityAliases();
  if (!entries.length) return esc(original);
  const normalized = normalizeSearchWithMap(original);
  const expression = buildScholarExpression(entries);
  let html = '', last = 0;
  for (const match of normalized.text.matchAll(expression)) {
    const prefix = match[1] || '';
    const core = match[2];
    const entry = entries.find(item => item.key === core);
    // Avoid false positives when prefix attaches to very short 2-letter keys
    if (!entry || (prefix && core.length < 3)) continue;
    const coreIdx = match.index + prefix.length;
    const start = normalized.starts[coreIdx];
    const end = normalized.ends[coreIdx + core.length - 1];
    if (start === undefined || end === undefined || start < last) continue;
    const label = original.slice(start, end);
    const profile = scholarProfiles[entry.id];
    const preview = profile?.bio ? `${profile.name} — ${profile.bio.slice(0, 110)}…` : profile?.name || label;
    html += `${esc(original.slice(last, start))}<button type="button" class="scholar-link" data-scholar="${esc(entry.id)}" title="${esc(preview)}" aria-haspopup="dialog">${esc(label)}</button>`;
    last = end;
  }
  return html + esc(original.slice(last));
}

export function getScholarsInText(text = '') {
  const entries = getEntityAliases();
  if (!entries.length) return [];
  const normalized = normalizeSearchWithMap(String(text));
  const expression = buildScholarExpression(entries);
  const seen = new Set();
  const result = [];
  for (const match of normalized.text.matchAll(expression)) {
    const prefix = match[1] || '';
    const core = match[2];
    const entry = entries.find(item => item.key === core);
    if (!entry || (prefix && core.length < 3) || seen.has(entry.id)) continue;
    seen.add(entry.id);
    result.push({ id: entry.id, profile: scholarProfiles[entry.id] });
  }
  return result;
}

export function openScholarDialog(id, previousId = null) {
  const dialog = document.getElementById('scholarDialog');
  const profile = scholarProfiles[id];
  if (!dialog || !profile) return;

  document.getElementById('scholarKind').textContent = profile.kind === 'book' ? '✦ על הספר' : '✦ על הרב והמחבר';
  document.getElementById('scholarName').textContent = profile.name;
  document.getElementById('scholarBio').textContent = profile.bio || 'המידע על ערך זה עדיין לא הושלם. ניתן להוסיף או לערוך אותו באזור הניהול.';

  const authorRow = document.getElementById('scholarAuthorRow');
  const authorName = document.getElementById('scholarAuthorName');
  const authorLink = document.getElementById('scholarAuthorLink');
  const authorId = profile.authorId || scholarAuthorIds[id];
  const resolvedAuthor = authorId && scholarProfiles[authorId];

  authorRow.hidden = profile.kind !== 'book' || !(profile.author || resolvedAuthor);
  authorName.textContent = resolvedAuthor?.name || profile.author || '';
  authorLink.hidden = !resolvedAuthor || resolvedAuthor.enabled !== true;
  authorLink.onclick = () => openScholarDialog(authorId, id);

  const backBtn = document.getElementById('scholarBackBtn');
  backBtn.hidden = !previousId;
  backBtn.onclick = () => { if (previousId) openScholarDialog(previousId, null); };

  const sourceLink = document.getElementById('scholarSourceLink');
  sourceLink.hidden = !profile.source;
  if (profile.source) sourceLink.href = profile.source;
  document.getElementById('scholarSourceLabel').textContent = profile.sourceLabel || 'מקור נוסף';

  const mentionsWrap = document.getElementById('scholarMentionsWrap');
  const mentionsList = document.getElementById('scholarMentionsList');
  if (mentionsWrap && mentionsList) {
    const mentions = getTeachingsMentioningScholar(profile).slice(0, 6);
    mentionsWrap.hidden = mentions.length === 0;
    mentionsList.innerHTML = mentions.map((t, i) => `
      <button type="button" class="scholar-mention-pill" data-sm="${i}">
        <strong>${esc(t.item)}</strong> · ${esc(t.title)}
      </button>
    `).join('');
    mentionsList.querySelectorAll('[data-sm]').forEach(btn => {
      btn.onclick = () => {
        const t = mentions[Number(btn.dataset.sm)];
        dialog.close();
        if (onOpenTeachingFromDialog && t) onOpenTeachingFromDialog(t.section, t.item, t.title);
      };
    });
  }

  if (!dialog.open) dialog.showModal();
}

export function discoverEntityCandidates() {
  const found = new Map();
  const known = new Set(Object.values(scholarProfiles).flatMap(p => [p.name, ...(p.aliases || [])].map(normalizeSearchText)));
  const stop = new Set('אמר אומר אומרים אמרו מבאר מביא מביאה מובא מובאת הקשה הקשו מקשה שואל מוסיף כתב כותב כותבת מסביר פירש פירושו שנאמר נאמר לפי על פי בשם בדרך כאשר אשר שגם כי זאת כך כאן שם הוא היא הם הן היה היתה היו זצ״ל זצ"ל שליט״א שליט"א ז״ל ז"ל זיע״א זיע"א'.split(' '));

  const add = (raw, kind, teaching) => {
    let value = String(raw || '')
      .replace(/[\u0591-\u05c7]/g, '')
      .replace(/(?:זצ[״"׳]?ל|שליט[״"׳]?א|זיע[״"׳]?א)/g, ' ')
      .replace(/^(?:הגאון|הרה״ג|הרה"ג|האדמו״ר|האדמו"ר)\s+(?=רבי|רבנו|רבינו)/, '')
      .replace(/[״׳“”„"'(),:;!?[\]{}]/g, ' ')
      .replace(/[–—־-]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    let words = value.split(' ').filter(Boolean);
    while (words.length && stop.has(words.at(-1))) words.pop();
    while (words.length && stop.has(words[0])) words.shift();
    value = words.slice(0, 6).join(' ').trim();
    const key = normalizeSearchText(value);
    if (key.length < 4 || known.has(key) || !/[\u0590-\u05ff]/.test(value)) return;
    const entry = found.get(key) || { name: value, kind, occurrences: 0, examples: [] };
    entry.occurrences++;
    const example = `${teaching.section} / ${teaching.item} · ${String(teaching.title || '').slice(0, 48)}`;
    if (!entry.examples.includes(example) && entry.examples.length < 3) entry.examples.push(example);
    if (kind === 'book') entry.kind = 'book';
    found.set(key, entry);
  };

  for (const teaching of teachings) {
    const text = [teaching.title, teaching.source, teaching.text].join('\n');
    for (const m of text.matchAll(/(?:בספר|בספרו|ספרו)\s*[״"“]([^״"”\n]{2,65})[״"”]/gu)) add(m[1], 'book', teaching);
    for (const m of text.matchAll(/(?:בספר|בספרו|ספרו)\s+([\u0590-\u05ff][\u0590-\u05ff״׳"'\- ]{2,65})/gu)) add(m[1], 'book', teaching);
    for (const m of text.matchAll(/(?:רבי|רבינו|רבנו|ר׳|ר'|הגאון|האדמו״ר|האדמו"ר|הרה״ג|הרה"ג|הגר״א|הגר"א)\s+([\u0590-\u05ff״׳"'\- ]{2,65})/gu)) add(m[0], 'person', teaching);
    for (const m of text.matchAll(/(?:רש״י|רש"י|רמב״ן|רמב"ן|רמב״ם|רמב"ם|אבן עזרא|אור החיים(?: הקדוש)?|הכלי יקר|כלי יקר|הגר״א|הגר"א|הגאון מווילנה|המהר״ל|המהר"ל|החיד״א|החיד"א|היעב״ץ|היעב"ץ|הרשב״ם|הרשב"ם|הרשב״א|הרשב"א|הספורנו|החזקוני|בעל הטורים)/gu)) add(m[0], 'person', teaching);
  }
  return [...found.values()].sort((a, b) => b.occurrences - a.occurrences || a.name.localeCompare(b.name, 'he'));
}
