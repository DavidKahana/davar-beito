export const ENGLISH_PARSHIOT = {
  Bereshit: 'בראשית', Noach: 'נח', 'Lech-Lecha': 'לך לך', Vayera: 'וירא', 'Chayei Sara': 'חיי שרה',
  Toldot: 'תולדות', Vayetzei: 'ויצא', Vayishlach: 'וישלח', Vayeshev: 'וישב', Miketz: 'מקץ',
  Vayigash: 'ויגש', Vayechi: 'ויחי', Shemot: 'שמות', Vaera: 'וארא', Bo: 'בא', Beshalach: 'בשלח',
  Yitro: 'יתרו', Mishpatim: 'משפטים', Terumah: 'תרומה', Tetzaveh: 'תצוה', 'Ki Tisa': 'כי תשא',
  Vayakhel: 'ויקהל', Pekudei: 'פקודי', Vayikra: 'ויקרא', Tzav: 'צו', Shmini: 'שמיני', Tazria: 'תזריע',
  Metzora: 'מצורע', 'Achrei Mot': 'אחרי מות', Kedoshim: 'קדושים', Emor: 'אמור', Behar: 'בהר',
  Bechukotai: 'בחוקותי', Bamidbar: 'במדבר', Nasso: 'נשא', Behaalotcha: 'בהעלותך', "Sh'lach": 'שלח',
  Korach: 'קרח', Chukat: 'חקת', Balak: 'בלק', Pinchas: 'פינחס', Matot: 'מטות', Masei: 'מסעי',
  Devarim: 'דברים', Vaetchanan: 'ואתחנן', Eikev: 'עקב', Reeh: 'ראה', Shoftim: 'שופטים',
  'Ki Teitzei': 'כי תצא', 'Ki Tavo': 'כי תבוא', Nitzavim: 'נצבים', Vayelech: 'וילך',
  Haazinu: 'האזינו', 'Vezot Haberakhah': 'וזאת הברכה',
};

export function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, ch => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[ch]));
}

export function escapeRegex(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function israelDate() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date());
  const p = Object.fromEntries(parts.map(x => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}

export function datePlusDays(iso, days) {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function hebrewNumeral(value) {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1 || n > 999) return String(value);
  if (n === 15) return 'ט״ו';
  if (n === 16) return 'ט״ז';
  const letters = [
    ['תתק', 900], ['ת', 400], ['ש', 300], ['ר', 200], ['ק', 100],
    ['צ', 90], ['פ', 80], ['ע', 70], ['ס', 60], ['נ', 50], ['מ', 40], ['ל', 30], ['כ', 20], ['י', 10],
    ['ט', 9], ['ח', 8], ['ז', 7], ['ו', 6], ['ה', 5], ['ד', 4], ['ג', 3], ['ב', 2], ['א', 1],
  ];
  let left = n, result = '';
  for (const [letter, val] of letters) {
    while (left >= val) { result += letter; left -= val; }
  }
  return result.length === 1 ? `${result}׳` : `${result.slice(0, -1)}״${result.slice(-1)}`;
}

export function hebrewDate(iso) {
  try {
    const parts = new Intl.DateTimeFormat('en-US-u-ca-hebrew-nu-latn', {
      timeZone: 'Asia/Jerusalem', day: 'numeric', month: 'long', year: 'numeric',
    }).formatToParts(new Date(`${iso}T12:00:00Z`));
    const p = Object.fromEntries(parts.map(x => [x.type, x.value]));
    const months = {
      Tishri: 'תשרי', Heshvan: 'חשוון', Cheshvan: 'חשוון', Kislev: 'כסלו', Tevet: 'טבת',
      Shevat: 'שבט', 'Adar I': 'אדר א׳', Adar: 'אדר', 'Adar II': 'אדר ב׳',
      Nisan: 'ניסן', Iyyar: 'אייר', Sivan: 'סיוון', Tammuz: 'תמוז', Av: 'אב', Elul: 'אלול',
    };
    const month = months[p.month] || p.month;
    return `${hebrewNumeral(p.day)} ב${month} ${hebrewNumeral(Number(p.year) % 1000)}`;
  } catch {
    return '';
  }
}

export function hebrewNumberValue(value) {
  const raw = String(value ?? '').trim();
  if (/^\d+$/.test(raw)) return Number(raw);
  const values = {
    א: 1, ב: 2, ג: 3, ד: 4, ה: 5, ו: 6, ז: 7, ח: 8, ט: 9,
    י: 10, כ: 20, ל: 30, מ: 40, נ: 50, ס: 60, ע: 70, פ: 80, צ: 90,
    ק: 100, ר: 200, ש: 300, ת: 400,
  };
  let total = 0;
  for (const ch of raw.replace(/[^א-ת]/g, '')) total += values[ch] || 0;
  return total || null;
}

export function estimateReadingMinutes(text = '') {
  const words = String(text).trim().split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.round(words / 170));
}

export function normalizeSearchText(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0591-\u05C7]/g, '')
    .replace(/[ךםןףץ]/g, c => ({ ך: 'כ', ם: 'מ', ן: 'נ', ף: 'פ', ץ: 'צ' }[c]))
    .replace(/[״׳"'’‘”“„«»]/g, '')
    .toLocaleLowerCase('he')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

export function normalizeSearchWithMap(value) {
  const text = String(value ?? '');
  let normalized = '';
  const starts = [], ends = [];
  for (let i = 0; i < text.length;) {
    const start = i;
    const point = text.codePointAt(i);
    const raw = String.fromCodePoint(point);
    i += raw.length;
    const part = raw
      .normalize('NFD')
      .replace(/[\u0591-\u05C7]/g, '')
      .replace(/[ךםןףץ]/g, c => ({ ך: 'כ', ם: 'מ', ן: 'נ', ף: 'פ', ץ: 'צ' }[c]))
      .toLocaleLowerCase('he')
      .replace(/[״׳"'’‘”“„«»]/g, '');
    for (const ch of part) {
      if (/[\p{L}\p{N}]/u.test(ch)) {
        normalized += ch;
        starts.push(start);
        ends.push(i);
      } else if (normalized && !normalized.endsWith(' ')) {
        normalized += ' ';
        starts.push(start);
        ends.push(i);
      }
    }
  }
  let left = 0, right = normalized.length;
  while (left < right && normalized[left] === ' ') left++;
  while (right > left && normalized[right - 1] === ' ') right--;
  return {
    text: normalized.slice(left, right),
    starts: starts.slice(left, right),
    ends: ends.slice(left, right),
  };
}

export function highlightText(text, query) {
  const original = String(text ?? '');
  const normalized = normalizeSearchWithMap(original);
  const terms = normalizeSearchText(query).split(/\s+/).filter(Boolean);
  if (!terms.length) return esc(original);
  const pattern = new RegExp(terms.map(escapeRegex).join('|'), 'gu');
  let html = '', last = 0;
  for (const match of normalized.text.matchAll(pattern)) {
    const start = normalized.starts[match.index];
    const end = normalized.ends[match.index + match[0].length - 1];
    if (start === undefined || end === undefined || start < last) continue;
    html += `${esc(original.slice(last, start))}<mark>${esc(original.slice(start, end))}</mark>`;
    last = end;
  }
  return html + esc(original.slice(last));
}

export function searchSnippet(text, query) {
  const original = String(text ?? '');
  const normalized = normalizeSearchWithMap(original);
  const q = normalizeSearchText(query).split(/\s+/).find(Boolean) || '';
  const at = q ? normalized.text.indexOf(q) : 0;
  const originalAt = at >= 0 ? normalized.starts[at] : 0;
  const start = Math.max(0, (originalAt || 0) - 65);
  return `${start ? '…' : ''}${original.slice(start, start + 210)}${start + 210 < original.length ? '…' : ''}`;
}
