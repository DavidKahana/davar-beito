import {
  ENGLISH_PARSHIOT, datePlusDays, esc, estimateReadingMinutes, hebrewDate,
  highlightText, israelDate, normalizeSearchText, searchSnippet,
} from './hebrew.js';
import {
  books, favoriteId, getAllTopics, getFavorites, getLastReading,
  getLatestTeachings, getPersonalNote, getPersonalNotes, getTeachingAudio, getTeachingTags,
  getTeachingsMentioningScholar, getTeachingsWithAudio, isNewTeaching, isRead, markRead,
  orderTeachingsByVerse, scholarProfiles, sendEngagement, setPersonalNote, siteSettings,
  sortEntries, storageGet, storageSet, storedTeachingKey, teachings,
} from './state.js';
import { audioPlayer, formatAudioTime, getAudioProgress, getLastListenedId } from './audio-player.js';
import { getScholarsInText, linkScholarNames, openScholarDialog, setScholarTeachingHandler } from './scholars.js';
import { initShareCardDialog, openShareCard } from './share-card.js';
import { renderAdminView } from './admin.js';
import { cleanupKidsPlayer, renderKidsPage } from './kids.js';

const app = document.getElementById('app');
let activeReadingKey = null;
let scrollSaveTimer = null;
let cachedWeeklyReading = null;
let toastTimer = null;

export function showToast(message) {
  const toast = document.getElementById('toast');
  if (!toast) return;
  toast.textContent = message;
  toast.classList.add('visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('visible'), 2300);
}

// Theme & Accessibility
const THEMES = ['day', 'sepia', 'dark'];
const THEME_META = {
  day: { icon: '☀', label: 'יום', color: '#f7f4ec' },
  sepia: { icon: '◐', label: 'ספיה', color: '#efe5d1' },
  dark: { icon: '☾', label: 'לילה', color: '#121714' },
};

function applyTheme(theme) {
  const valid = THEMES.includes(theme) ? theme : 'day';
  document.documentElement.dataset.theme = valid;
  storageSet('divreiTorahTheme', valid);
  const btn = document.getElementById('themeCycleBtn');
  if (btn) {
    btn.textContent = THEME_META[valid].icon;
    btn.title = `מצב תצוגה: ${THEME_META[valid].label} (לחץ להחלפה)`;
    btn.setAttribute('aria-label', `מצב תצוגה: ${THEME_META[valid].label}`);
  }
  document.getElementById('metaThemeColor')?.setAttribute('content', THEME_META[valid].color);
}

function applyTypographySettings() {
  const size = Number(storageGet('divreiTorahFontSize', '20')) || 20;
  const leading = Number(storageGet('divreiTorahReadingLeading', '1.95')) || 1.95;
  document.documentElement.style.setProperty('--reading-size', `${Math.max(16, Math.min(28, size))}px`);
  document.documentElement.style.setProperty('--reading-leading', `${Math.max(1.5, Math.min(2.6, leading))}`);
  document.body.classList.toggle('high-contrast', storageGet('divreiTorahHighContrast', 'false') === 'true');
}

function adjustFontSize(delta) {
  const current = Number(storageGet('divreiTorahFontSize', '20')) || 20;
  const next = Math.max(16, Math.min(28, current + delta * 2));
  storageSet('divreiTorahFontSize', String(next));
  applyTypographySettings();
  showToast(`גודל טקסט: ${next}px`);
}

function adjustLeading(delta) {
  const current = Number(storageGet('divreiTorahReadingLeading', '1.95')) || 1.95;
  const next = Math.max(1.5, Math.min(2.6, Math.round((current + delta * 0.15) * 100) / 100));
  storageSet('divreiTorahReadingLeading', String(next));
  applyTypographySettings();
  showToast(`ריווח שורות: ${next.toFixed(2)}`);
}

function toggleHighContrast(btn) {
  const enabled = !document.body.classList.contains('high-contrast');
  storageSet('divreiTorahHighContrast', String(enabled));
  applyTypographySettings();
  btn?.setAttribute('aria-pressed', String(enabled));
  showToast(enabled ? 'ניגודיות גבוהה הופעלה' : 'ניגודיות גבוהה כובתה');
}

function enterReadingMode() {
  document.body.classList.add('reading-mode');
  const exit = document.getElementById('exitReading');
  if (exit) exit.hidden = false;
}

function exitReadingMode() {
  document.body.classList.remove('reading-mode');
  const exit = document.getElementById('exitReading');
  if (exit) exit.hidden = true;
}

function updateFavoriteCount() {
  const countEl = document.getElementById('favCount');
  if (!countEl) return;
  const n = getFavorites().length;
  countEl.textContent = n ? String(n) : '';
}

function setMobileNavActive(key) {
  document.querySelectorAll('[data-mobile-nav]').forEach(btn => {
    btn.classList.toggle('is-active', btn.dataset.mobileNav === key);
  });
  const map = { home: 'libraryNavLink', audio: 'audioNavLink', scholars: 'scholarsNavLink', topics: 'topicsNavLink', kids: 'kidsNavLink' };
  document.querySelectorAll('.top-nav .nav-item').forEach(a => {
    a.classList.toggle('is-active', a.id === map[key]);
  });
}

function articleUrl(section, item, title) {
  const url = new URL(location.href);
  url.hash = '';
  url.searchParams.set('section', section);
  url.searchParams.set('item', item);
  if (title) url.searchParams.set('title', title);
  else url.searchParams.delete('title');
  return url;
}

function clearArticleUrl() {
  const url = new URL(location.href);
  url.searchParams.delete('section');
  url.searchParams.delete('item');
  url.searchParams.delete('title');
  history.replaceState(null, '', url);
}

// Content coverage: empty books/items stay visible as part of the plan,
// clearly marked "בקרוב" until real teachings are added.
function teachingCount(section, item) {
  return teachings.filter(t => t.section === section && t.item === item).length;
}

function bookContentStats(book) {
  const count = teachings.filter(t => t.section === book.name).length;
  const populated = book.items.filter(item => teachingCount(book.name, item) > 0).length;
  return { count, populated, total: book.items.length };
}

function populatedSuggestions(section, item) {
  const ordered = books.flatMap(book => book.items.map(name => ({ section: book.name, item: name })));
  const current = ordered.findIndex(x => x.section === section && x.item === item);
  const picks = [];
  const add = candidate => {
    if (candidate && teachingCount(candidate.section, candidate.item) > 0
      && !picks.some(x => x.section === candidate.section && x.item === candidate.item)) picks.push(candidate);
  };
  if (current >= 0) {
    add([...ordered.slice(0, current)].reverse().find(x => teachingCount(x.section, x.item) > 0));
    add(ordered.slice(current + 1).find(x => teachingCount(x.section, x.item) > 0));
  }
  add({ section: 'חגים ומועדים', item: 'חנוכה' });
  add({ section: 'שמות', item: 'שמות' });
  add({ section: 'בראשית', item: 'בראשית' });
  return picks.slice(0, 3);
}

function emptyTeachingState(section, item) {
  const suggestions = populatedSuggestions(section, item);
  return `
    <div class="empty-state empty-teaching-state">
      <span class="coming-soon-pill">בקרוב</span>
      <h3>התוכן ל${esc(item)} עוד בדרך</h3>
      <p>עדיין לא נוספו כאן דברי תורה. הספרייה מתמלאת בהדרגה, והחלק הזה נשאר כאן כחלק מהתוכנית.</p>
      <p class="empty-teaching-note">בינתיים אפשר לקרוא מהתוכן שכבר עלה:</p>
      <div class="empty-teaching-actions">
        ${suggestions.map(x => `<button type="button" class="btn-outline" data-empty-s="${esc(x.section)}" data-empty-i="${esc(x.item)}">${esc(x.item)} · ${teachingCount(x.section, x.item)} דברי תורה</button>`).join('')}
        <button type="button" class="btn-outline" data-home>לספרייה</button>
        ${siteSettings.whatsappGroupUrl ? `<a class="btn-outline" href="${esc(siteSettings.whatsappGroupUrl)}" target="_blank" rel="noopener noreferrer">עדכונים בערוץ הוואטסאפ</a>` : ''}
      </div>
    </div>`;
}

// Weekly Reading via Hebcal
function resolveParsha(ev) {
  const raw = ev?.hebrew || ev?.name?.he || ev?.title || ev?.name?.en || '';
  const normalized = raw.replace(/\u05f3|\u05f4/g, '').replace(/[\u0591-\u05c7]/g, '').replace(/^פרשת\s*/, '').trim();
  const section = books.slice(0, 5).find(b => b.items.includes(normalized));
  if (section) return { section: section.name, item: normalized, title: normalized, kind: 'פרשת השבוע' };
  const en = ev?.name?.en || ev?.title || '';
  const mapped = ENGLISH_PARSHIOT[en.replace(/^Parashat\s+/, '')];
  if (mapped) {
    const b = books.slice(0, 5).find(x => x.items.includes(mapped));
    if (b) return { section: b.name, item: mapped, title: mapped, kind: 'פרשת השבוע' };
  }
  return null;
}

function resolveHoliday(ev) {
  const raw = ev?.hebrew || ev?.name?.he || ev?.title || ev?.name?.en || '';
  const events = books[5].items;
  const match = events.find(x => raw.includes(x)) || events.find(x => raw.includes(x.replace('יום הכיפורים', 'יום כיפור')));
  if (match) return { section: 'חגים ומועדים', item: match, title: match, kind: 'חג ומועד' };
  return null;
}

async function fetchWeeklyReading() {
  if (cachedWeeklyReading) return cachedWeeklyReading;
  const today = israelDate();
  const dow = new Date(`${today}T12:00:00Z`).getUTCDay();
  const shabbat = datePlusDays(today, (6 - dow + 7) % 7);
  try {
    const url = `https://www.hebcal.com/hebcal?cfg=json&start=${shabbat}&end=${shabbat}&i=on&s=on&maj=on&min=off&mod=off&nx=off&mf=off&ss=off&lg=he`;
    const response = await fetch(url);
    if (!response.ok) throw new Error('calendar unavailable');
    const data = await response.json();
    const items = (data.items || []).filter(x => x.date === shabbat);
    const holiday = items.find(x => x.category === 'holiday' && resolveHoliday(x));
    const reading = holiday ? resolveHoliday(holiday) : resolveParsha(items.find(x => x.category === 'parashat') || items.find(x => x.parshaNum));
    if (!reading) throw new Error('reading not found');
    cachedWeeklyReading = { ...reading, shabbatHeb: hebrewDate(shabbat) };
    return cachedWeeklyReading;
  } catch {
    return null;
  }
}

async function hydrateWeeklyCard() {
  const titleEl = document.getElementById('weeklyTitle');
  const metaEl = document.getElementById('weeklyMeta');
  const openBtn = document.getElementById('weeklyOpenBtn');
  const printBtn = document.getElementById('weeklyPrintBtn');
  const badge = document.getElementById('weeklyChanged');
  if (!titleEl || !metaEl || !openBtn) return;

  const reading = await fetchWeeklyReading();
  if (!reading) {
    titleEl.textContent = 'פרשת השבוע';
    metaEl.textContent = 'בחרו חומש או פרשה לעיון בדברי התורה';
    openBtn.onclick = () => showBook(books[0]);
    if (printBtn) printBtn.hidden = true;
    return;
  }

  const count = teachingCount(reading.section, reading.item);
  titleEl.textContent = `${reading.kind === 'פרשת השבוע' ? 'פרשת ' : ''}${reading.title}`;
  metaEl.textContent = `${reading.shabbatHeb} · ישראל · ${count ? `${count} דברי תורה זמינים` : 'התוכן עוד בדרך · בקרוב'}`;
  openBtn.textContent = count ? 'לקריאה בפרשה ←' : 'למה שכבר עלה ←';

  const key = `${reading.section}|${reading.item}`;
  const prev = storageGet('divreiTorahWeeklyReading');
  if (badge) {
    badge.hidden = !prev || prev === key;
    badge.textContent = `התחלפה ל${reading.kind === 'חג ומועד' ? 'חג' : 'פרשת'} ${reading.title}`;
  }
  storageSet('divreiTorahWeeklyReading', key);

  openBtn.onclick = () => showTeaching(reading.section, reading.item);
  if (printBtn) {
    printBtn.hidden = count === 0;
    printBtn.onclick = () => {
      showTeaching(reading.section, reading.item);
      setTimeout(() => printShabbatBulletin(), 180);
    };
  }
}

// Navigation helpers
function nextParsha(section, item) {
  const idx = books.findIndex(b => b.name === section && b.name !== 'חגים ומועדים' && b.name !== 'אירועים מיוחדים');
  if (idx < 0) return null;
  const cur = books[idx], itemIdx = cur.items.indexOf(item);
  if (itemIdx < 0) return null;
  if (itemIdx < cur.items.length - 1) return { section: cur.name, item: cur.items[itemIdx + 1] };
  const nextBook = books[idx + 1];
  return nextBook && nextBook.name !== 'חגים ומועדים' ? { section: nextBook.name, item: nextBook.items[0] } : null;
}

function previousParsha(section, item) {
  const idx = books.findIndex(b => b.name === section && b.name !== 'חגים ומועדים' && b.name !== 'אירועים מיוחדים');
  if (idx < 0) return null;
  const cur = books[idx], itemIdx = cur.items.indexOf(item);
  if (itemIdx < 0) return null;
  if (itemIdx > 0) return { section: cur.name, item: cur.items[itemIdx - 1] };
  const prevBook = books[idx - 1];
  return prevBook ? { section: prevBook.name, item: prevBook.items.at(-1) } : null;
}

// Print Helpers
function printSingleTeaching(articleEl, section, item) {
  document.querySelectorAll('.teaching-card').forEach(el => el.classList.remove('print-target'));
  articleEl.classList.add('print-target');
  const sub = document.querySelector('.shabbat-print-header p');
  const originalSub = sub ? sub.textContent : '';
  if (sub) sub.textContent = `דבר תורה מתוך ${section} · ${item}`;
  document.body.classList.remove('print-shabbat');
  document.body.classList.add('print-single');
  const cleanup = () => {
    articleEl.classList.remove('print-target');
    document.body.classList.remove('print-single');
    if (sub && originalSub) sub.textContent = originalSub;
  };
  window.addEventListener('afterprint', cleanup, { once: true });
  setTimeout(cleanup, 12000);
  window.print();
}

function printShabbatBulletin() {
  document.body.classList.remove('print-single');
  document.body.classList.add('print-shabbat');
  const cleanup = () => document.body.classList.remove('print-shabbat');
  window.addEventListener('afterprint', cleanup, { once: true });
  setTimeout(cleanup, 12000);
  window.print();
}

// HOME VIEW
export function home() {
  exitReadingMode();
  activeReadingKey = null;
  clearArticleUrl();
  setMobileNavActive('home');
  updateFavoriteCount();

  const todayIso = israelDate();
  const todayHeb = hebrewDate(todayIso);
  const last = getLastReading();
  const audioList = getTeachingsWithAudio();
  const topicsCount = getAllTopics().length;
  const activeScholarsCount = Object.values(scholarProfiles).filter(s => s.enabled === true).length;

  app.innerHTML = `
    <section class="hero-card">
      <div class="hero-copy">
        <span class="hero-eyebrow"><span class="hero-eyebrow-dot"></span>${esc(todayHeb || 'לימוד תורה')}</span>
        <h1>דָּבָר בְּעִתּוֹ</h1>
        <div class="hero-ornament" aria-hidden="true">✦</div>
        <p>עיונים ודברי תורה לפרשות השבוע ולמעגל השנה — בקריאה רגועה ובהאזנה.</p>
        <div class="hero-quiet-links">
          <button type="button" class="quiet-link" id="randomTeaching"><span>✦</span> דבר תורה אקראי</button>
          ${audioList.length ? `<button type="button" class="quiet-link" id="openAudioBtn"><span>♪</span> האזנה (${audioList.length} הקלטות)</button>` : ''}
        </div>
      </div>

      <div class="search-box-wrap">
        <form class="search-form" id="searchForm" role="search" aria-label="חיפוש בדברי תורה">
          <span class="search-icon" aria-hidden="true">⌕</span>
          <input id="query" type="search" autocomplete="off" placeholder="חיפוש פרשה, נושא או מקור..." aria-label="חיפוש בדברי תורה">
          <button type="submit" class="search-submit">חיפוש</button>
        </form>
        <div class="search-meta-row">
          <label class="exact-toggle"><input id="exactSearch" type="checkbox"> התאמה מדויקת</label>
          <span class="shortcut-hint">קיצור: <kbd>/</kbd></span>
        </div>
        <div class="instant-results" id="instantResults" hidden role="listbox" aria-label="תוצאות מהירות"></div>
      </div>
    </section>

    ${last && teachings.some(t => t.section === last.section && t.item === last.item) ? `
      <section class="resume-banner">
        <span>להמשיך מאיפה שעצרת: <strong>${esc(last.title || last.item)}</strong></span>
        <button type="button" id="resumeBtn">המשך קריאה ←</button>
      </section>
    ` : ''}

    <section class="spotlight-grid">
      <div class="weekly-feature">
        <div class="weekly-main">
          <span class="weekly-kicker">✦ פרשת השבוע · לפי הלוח העברי</span>
          <h2 id="weeklyTitle">פרשת השבוע</h2>
          <p class="weekly-meta-line" id="weeklyMeta">טוען את לוח הקריאה…</p>
          <span class="weekly-changed" id="weeklyChanged" hidden></span>
        </div>
        <div class="weekly-actions">
          <button type="button" class="weekly-cta" id="weeklyOpenBtn">לקריאה בפרשה ←</button>
          <button type="button" class="weekly-secondary" id="weeklyPrintBtn" hidden>עלון שבת להדפסה</button>
        </div>
      </div>
    </section>

    <div class="section-head">
      <div class="section-head-title">
        <h2>הספרייה</h2>
        <span>בחרו חומש, חג או אירוע · התוכן מתווסף בהדרגה</span>
      </div>
    </div>

    <section class="shelf">
      ${books.map((b, i) => {
        const { count, populated } = bookContentStats(b);
        const pct = b.items.length ? Math.round((populated / b.items.length) * 100) : 0;
        const unit = i === 5 ? 'מועדים' : i === 6 ? 'אירועים' : 'פרשות';
        const coverage = `${populated} מתוך ${b.items.length} ${unit}`;
        return `
          <button type="button" class="book-card ${count === 0 ? 'is-coming-soon' : ''}" data-book="${i}" aria-label="${esc(b.name)}${count === 0 ? ' — בקרוב, התוכן יתווסף בהמשך' : ` — ${count} דברי תורה`}">
            <div class="book-card-top">
              <span class="book-name">${esc(b.name)}</span>
              ${count === 0 ? '<span class="coming-soon-pill">בקרוב</span>' : '<span class="book-chev" aria-hidden="true">←</span>'}
            </div>
            <div class="book-meta">
              ${count ? `<span class="book-count">${count}</span><span>דברי תורה · ${coverage}</span>` : `<span>התוכן יתווסף בהמשך · ${coverage}</span>`}
            </div>
            <div class="book-progress-track" aria-hidden="true">
              <div class="book-progress-fill" style="width:${pct}%"></div>
            </div>
          </button>
        `;
      }).join('')}
    </section>

    <section class="explore-strip" aria-label="מדורים נוספים">
      <button type="button" class="explore-tile" id="tileAudio">
        <strong>♪ פודקאסט והאזנה</strong>
        <small>${audioList.length} הקלטות לניגון ברצף</small>
      </button>
      <button type="button" class="explore-tile" id="tileScholars">
        <strong>✦ מילון רבנים וספרים</strong>
        <small>${activeScholarsCount} ערכים וביוגרפיות</small>
      </button>
      <button type="button" class="explore-tile" id="tileTopics">
        <strong>❖ עיון לפי נושאים</strong>
        <small>${topicsCount} נושאים מרכזיים</small>
      </button>
    </section>

    <section class="closing-band">
      <div class="closing-about">
        <h3>${esc(siteSettings.aboutTitle)}</h3>
        <p>${esc(siteSettings.aboutText)}</p>
      </div>
      <div class="closing-actions">
        ${siteSettings.whatsappGroupUrl
          ? `<a class="btn-outline" href="${esc(siteSettings.whatsappGroupUrl)}" target="_blank" rel="noopener noreferrer">ערוץ הוואטסאפ — דברי תורה לשבתות וחגים ←</a>`
          : `<button type="button" class="btn-outline" id="whatsappSoonBtn">ערוץ הוואטסאפ — דברי תורה לשבתות וחגים</button>`}
        <button class="support-donate" type="button" data-donation-open aria-haspopup="dialog">תמיכה בלימוד</button>
      </div>
    </section>

    <footer class="footer">
      <span>דָּבָר בְּעִתּוֹ</span>
      <a href="mailto:suhs17227@gmail.com">יצירת קשר</a>
    </footer>
  `;

  // Bind Home Events
  app.querySelectorAll('[data-book]').forEach(el => {
    el.onclick = () => showBook(books[Number(el.dataset.book)]);
  });

  document.getElementById('openAudioBtn')?.addEventListener('click', () => { location.hash = '#audio'; });
  document.getElementById('tileAudio')?.addEventListener('click', () => { location.hash = '#audio'; });
  document.getElementById('tileScholars')?.addEventListener('click', () => { location.hash = '#scholars'; });
  document.getElementById('tileTopics')?.addEventListener('click', () => { location.hash = '#topics'; });
  document.getElementById('whatsappSoonBtn')?.addEventListener('click', () => {
    showToast('אפשר להדביק את קישור ערוץ הוואטסאפ באזור הניהול ← קהילה ואודות');
  });

  document.getElementById('resumeBtn')?.addEventListener('click', () => {
    showTeaching(last.section, last.item, last.titleFilter || null);
  });

  document.getElementById('randomTeaching')?.addEventListener('click', () => {
    if (!teachings.length) { showToast('עדיין לא נוסף תוכן לאתר'); return; }
    const pick = teachings[Math.floor(Math.random() * teachings.length)];
    showTeaching(pick.section, pick.item, pick.title);
  });

  // Search + Instant Dropdown
  const queryInput = document.getElementById('query');
  const exactInput = document.getElementById('exactSearch');
  const instantBox = document.getElementById('instantResults');

  const runMatch = (q, exact) => {
    const normalizedQ = normalizeSearchText(q);
    if (!normalizedQ) return [];
    return teachings.filter(t => {
      const fields = [t.section, t.item, t.title, t.source, t.text, ...getTeachingTags(t)].map(normalizeSearchText);
      return exact
        ? fields.some(f => f.includes(normalizedQ))
        : normalizedQ.split(' ').every(term => fields.join(' ').includes(term));
    });
  };

  queryInput.addEventListener('input', () => {
    const q = queryInput.value.trim();
    if (q.length < 2) { instantBox.hidden = true; return; }
    const hits = runMatch(q, exactInput.checked).slice(0, 6);
    if (!hits.length) { instantBox.hidden = true; return; }
    instantBox.innerHTML = hits.map((t, idx) => `
      <button type="button" class="instant-item" data-instant="${idx}">
        <strong>${highlightText(t.title, q)}</strong>
        <small>${esc(t.section)} · ${esc(t.item)}${t.source ? ` · ${esc(t.source)}` : ''}</small>
      </button>
    `).join('');
    instantBox.hidden = false;
    instantBox.querySelectorAll('[data-instant]').forEach(btn => {
      btn.onclick = () => {
        const hit = hits[Number(btn.dataset.instant)];
        instantBox.hidden = true;
        showTeaching(hit.section, hit.item, hit.title);
      };
    });
  });

  document.addEventListener('click', e => {
    if (!e.target.closest('.search-box-wrap')) instantBox.hidden = true;
  }, { once: false });

  document.getElementById('searchForm').onsubmit = e => {
    e.preventDefault();
    const q = queryInput.value.trim();
    if (!q) return;
    instantBox.hidden = true;
    const exact = exactInput.checked;
    searchResults(runMatch(q, exact), q, 'order', 'all', exact);
  };

  hydrateWeeklyCard();
}

// BOOK VIEW
export function showBook(book) {
  if (!book) { home(); return; }
  exitReadingMode();
  activeReadingKey = null;
  setMobileNavActive('');

  let onlyWithContent = false;
  function render() {
    const populated = book.items.filter(item => teachings.some(t => t.section === book.name && t.item === item));
    const display = onlyWithContent ? populated : book.items;

    app.innerHTML = `
      <div class="page-head">
        <div class="page-head-copy">
          <nav class="breadcrumb" aria-label="מיקום"><button type="button" data-home>דף הבית</button> <span>←</span> <span>${esc(book.name)}</span></nav>
          <h2>${esc(book.name)}</h2>
        </div>
        <div class="page-head-actions">
          <button type="button" class="btn-outline" data-home>חזרה לדף הראשי</button>
        </div>
      </div>

      <div class="book-controls">
        <label style="display:inline-flex;align-items:center;gap:8px">
          מעבר מהיר:
          <select id="bookJump">
            ${books.map(b => `<option value="${esc(b.name)}" ${b.name === book.name ? 'selected' : ''}>${esc(b.name)}${bookContentStats(b).count === 0 ? ' · בקרוב' : ''}</option>`).join('')}
          </select>
        </label>
        <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap">
          <span>יש תוכן ב־<strong>${populated.length}</strong> מתוך ${book.items.length}${populated.length < book.items.length ? ' · השאר יתווסף בהמשך' : ''}</span>
          ${populated.length && populated.length < book.items.length ? `<button type="button" class="filter-toggle" id="filterContent" aria-pressed="${onlyWithContent}">
            ${onlyWithContent ? 'הצגת הכול' : 'רק עם תוכן'}
          </button>` : ''}
        </div>
      </div>

      ${populated.length === 0 ? `<div class="content-progress-note"><strong>בקרוב.</strong> החלק הזה עדיין בבנייה והתוכן יתווסף בהדרגה. בינתיים אפשר לחזור לספרייה ולקרוא מהחלקים שכבר עלו.</div>` : ''}
      <section class="items-grid">
        ${display.length ? display.map(item => {
          const count = teachingCount(book.name, item);
          const read = isRead(book.name, item);
          if (!count) return `
            <div class="item-card is-coming-soon" aria-label="${esc(item)} — בקרוב">
              <span class="item-card-title">${esc(item)}</span>
              <span class="item-card-meta"><span class="coming-soon-pill">בקרוב</span><span>עדיין אין דברי תורה</span></span>
            </div>`;
          return `
            <button type="button" class="item-card has-content" data-item="${esc(item)}">
              <span class="item-card-title">${esc(item)}</span>
              <span class="item-card-meta">
                <strong>${count} ${count === 1 ? 'דבר תורה' : 'דברי תורה'}</strong>
                ${read ? '<span class="read-badge">✓ נקראה</span>' : ''}
              </span>
            </button>
          `;
        }).join('') : '<div class="empty-state">עדיין לא נוספו דברי תורה לחלק זה.</div>'}
      </section>
    `;

    app.querySelectorAll('[data-home]').forEach(b => b.onclick = home);
    document.getElementById('bookJump').onchange = e => showBook(books.find(b => b.name === e.target.value));
    const filterBtn = document.getElementById('filterContent');
    if (filterBtn) filterBtn.onclick = () => { onlyWithContent = !onlyWithContent; render(); };
    app.querySelectorAll('[data-item]').forEach(el => {
      el.onclick = () => showTeaching(book.name, el.dataset.item);
    });
  }
  render();
  window.scrollTo({ top: 0 });
}

// TOPICS VIEW
const TOPIC_DESCRIPTIONS = {
  'אמונה וביטחון': 'השגחה פרטית, עמידה בניסיונות וביטחון בה׳ בחיי היום-יום.',
  'מידות ומוסר': 'תיקון המידות, ענווה, הכרת הטוב ועבודת הנפש.',
  'שבת ומועדים': 'קדושת השבת, חגי ישראל ומעגל השנה היהודי.',
  'משפחה וחינוך': 'חינוך ילדים, שלום בית, כיבוד הורים ואחווה בין אחים.',
  'תפילה ועבודה': 'כוונת התפילה, ברכות, שירה ועבודת ה׳ שבלב.',
  'חסד וצדקה': 'אהבת ישראל, הכנסת אורחים, נתינה ואחריות לזולת.',
  'תשובה ותיקון': 'התחדשות רוחנית, תיקון מעשים וקרבת ה׳.',
  'גאולה ועם ישראל': 'ייעודו של עם ישראל, חוסן בגלות וציפייה לגאולה.',
  'תורה ולימוד': 'עומק הלימוד, אור התורה ודרכי הפרשנות של רבותינו.',
};

export function showTopics(selectedTopic = 'all', q = '', sortMode = 'order') {
  exitReadingMode();
  activeReadingKey = null;
  setMobileNavActive('topics');
  const topics = getAllTopics();

  // Overview mode: clean curated Topic Collection Cards instead of dumping 95 cards
  if (selectedTopic === 'all' && !q) {
    app.innerHTML = `
      <section class="topics-hero">
        <div class="topics-hero-copy">
          <span class="hero-eyebrow">עיון ממוקד</span>
          <h2>עיון לפי נושאים</h2>
          <p>בחרו נושא מרכזי לעיון בדברי תורה נבחרים מתוך כלל פרשות השבוע והמועדים.</p>
        </div>
        <div class="topics-hero-meta">
          <strong>${topics.length}</strong>
          <span>נושאים מרכזיים</span>
        </div>
      </section>

      <section class="topic-collections-grid">
        ${topics.map(tp => {
          const matching = sortEntries(teachings.filter(t => getTeachingTags(t).includes(tp.name)), 'order');
          const samples = matching.slice(0, 2);
          const desc = TOPIC_DESCRIPTIONS[tp.name] || 'מבחר דברי תורה ורעיונות מרכזיים בנושא זה.';
          return `
            <article class="topic-collection-card" data-topic-card="${esc(tp.name)}">
              <div class="topic-collection-top">
                <div class="topic-collection-head">
                  <h3>${esc(tp.name)}</h3>
                  <span class="book-count">${tp.count}</span>
                </div>
                <p class="topic-collection-desc">${esc(desc)}</p>
              </div>
              <div class="topic-collection-samples">
                ${samples.map(s => `
                  <button type="button" class="topic-sample-link" data-ts-s="${esc(s.section)}" data-ts-i="${esc(s.item)}" data-ts-t="${esc(s.title)}">
                    <span>${esc(s.title)}</span>
                    <small>${esc(s.item)}</small>
                  </button>
                `).join('')}
              </div>
              <div class="topic-collection-foot">
                <button type="button" class="daily-open-btn" data-topic-pick="${esc(tp.name)}">לכל ${tp.count} דברי התורה בנושא ←</button>
              </div>
            </article>
          `;
        }).join('')}
      </section>
    `;

    app.querySelectorAll('[data-topic-pick]').forEach(b => {
      b.onclick = () => showTopics(b.dataset.topicPick);
    });
    app.querySelectorAll('[data-topic-card]').forEach(card => {
      card.addEventListener('click', e => {
        if (e.target.closest('button')) return;
        showTopics(card.dataset.topicCard);
      });
    });
    app.querySelectorAll('[data-ts-t]').forEach(b => {
      b.onclick = () => showTeaching(b.dataset.tsS, b.dataset.tsI, b.dataset.tsT);
    });
    window.scrollTo({ top: 0 });
    return;
  }

  // Focused Topic View
  const normQ = normalizeSearchText(q);
  const baseList = selectedTopic === 'all'
    ? teachings
    : teachings.filter(t => getTeachingTags(t).includes(selectedTopic));
  const filtered = sortEntries(
    baseList.filter(t => !normQ || normalizeSearchText(`${t.item} ${t.section} ${t.title} ${t.source || ''} ${t.text}`).includes(normQ)),
    sortMode
  );
  const desc = TOPIC_DESCRIPTIONS[selectedTopic] || '';

  app.innerHTML = `
    <div class="page-head">
      <div class="page-head-copy">
        <nav class="breadcrumb">
          <button type="button" data-home>דף הבית</button>
          <span>←</span>
          <button type="button" id="backAllTopics">נושאים</button>
          <span>←</span>
          <span>${esc(selectedTopic)}</span>
        </nav>
        <h2>${esc(selectedTopic)}</h2>
        ${desc ? `<p style="margin:4px 0 0;color:var(--muted);font-size:14.5px">${esc(desc)}</p>` : ''}
      </div>
      <button type="button" class="btn-outline" id="backAllTopicsBtn">← כל הנושאים</button>
    </div>

    <div class="filter-chips" role="group" aria-label="מעבר בין נושאים">
      ${topics.map(tp => `
        <button type="button" class="filter-chip" data-topic-pick="${esc(tp.name)}" aria-pressed="${selectedTopic === tp.name}">
          ${esc(tp.name)} (${tp.count})
        </button>
      `).join('')}
    </div>

    <div class="book-controls">
      <input id="topicSearch" type="search" value="${esc(q)}" placeholder="חיפוש בתוך „${esc(selectedTopic)}”…" style="flex:1;min-width:200px;border:1px solid var(--border-strong);border-radius:8px;padding:8px 12px;background:var(--bg-top)">
      <label style="display:inline-flex;align-items:center;gap:8px">
        מיון:
        <select id="topicSort">
          <option value="order" ${sortMode === 'order' ? 'selected' : ''}>לפי סדר הפרשות</option>
          <option value="newest" ${sortMode === 'newest' ? 'selected' : ''}>החדשים קודם</option>
        </select>
      </label>
      <span><strong>${filtered.length}</strong> דברי תורה</span>
    </div>

    <section class="topic-articles-grid">
      ${filtered.length ? filtered.map(t => {
        const hasAudio = Boolean(getTeachingAudio(t));
        return `
          <button type="button" class="item-card has-content" data-open-s="${esc(t.section)}" data-open-i="${esc(t.item)}" data-open-t="${esc(t.title)}">
            <span class="item-card-title">${esc(t.title)}</span>
            <span class="item-card-meta">
              <strong>${esc(t.item)}</strong> · ${esc(t.section)} · כ־${estimateReadingMinutes(t.text)} דק׳
              ${hasAudio ? '<span class="audio-mini-tag">♪ שמע</span>' : ''}
            </span>
            ${t.source ? `<span class="result-source">${esc(t.source)}</span>` : ''}
            <span class="card-teaser">${esc(getTeachingTeaser(t))}</span>
          </button>
        `;
      }).join('') : '<div class="empty-state">לא נמצאו דברי תורה תואמים בנושא זה.</div>'}
    </section>
  `;

  app.querySelectorAll('[data-home]').forEach(b => b.onclick = home);
  document.getElementById('backAllTopics')?.addEventListener('click', () => showTopics('all'));
  document.getElementById('backAllTopicsBtn')?.addEventListener('click', () => showTopics('all'));
  document.getElementById('topicSearch').oninput = e => showTopics(selectedTopic, e.target.value, sortMode);
  document.getElementById('topicSort').onchange = e => showTopics(selectedTopic, q, e.target.value);
  app.querySelectorAll('[data-topic-pick]').forEach(b => b.onclick = () => showTopics(b.dataset.topicPick, '', sortMode));
  app.querySelectorAll('[data-open-t]').forEach(b => {
    b.onclick = () => showTeaching(b.dataset.openS, b.dataset.openI, b.dataset.openT);
  });
  if (!q) window.scrollTo({ top: 0 });
}

function getTeachingTeaser(t) {
  const paras = String(t.text || '').trim().split(/\n\s*\n/).map(s => s.trim()).filter(Boolean);
  const normTitle = normalizeSearchText(t.title || '');
  const pick = paras.find(p => {
    const np = normalizeSearchText(p);
    return np && np !== normTitle && !np.startsWith(normTitle);
  }) || paras[0] || '';
  const flat = pick.replace(/\s+/g, ' ').trim();
  return flat.length > 115 ? `${flat.slice(0, 112).trimEnd()}…` : flat;
}

function getRelatedTeachings(current, excludeList = [], limit = 3) {
  const excluded = new Set([storedTeachingKey(current), ...excludeList.map(storedTeachingKey)]);
  const curTags = new Set(getTeachingTags(current));
  return teachings
    .filter(t => !excluded.has(storedTeachingKey(t)))
    .map(t => {
      let score = 0;
      if (t.section === current.section) score += 1;
      for (const tag of getTeachingTags(t)) {
        if (curTags.has(tag)) score += 2;
      }
      return { t, score };
    })
    .filter(x => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(x => x.t);
}

// READER VIEW
function renderBodyHtml(text = '', title = '') {
  const paras = String(text).trim().split(/\n\s*\n/).map(p => p.trim()).filter(Boolean);
  const normTitle = normalizeSearchText(title);

  // Omit duplicate opening line that repeats the title (+ source)
  let startIdx = 0;
  if (paras.length > 1 && normTitle) {
    const normFirst = normalizeSearchText(paras[0]);
    if (normFirst === normTitle || normFirst.startsWith(normTitle)) {
      startIdx = 1;
    }
  }

  let dropCapApplied = false;
  const bodyParas = paras.slice(startIdx).map(raw => {
    const isQuote = /^[״"„].+[״"”][.:!?]?$/.test(raw) && raw.length <= 260;
    if (isQuote) {
      return `<p class="body-quote">${linkScholarNames(raw).replace(/\n/g, '<br>')}</p>`;
    }
    if (!dropCapApplied && /^[\u05D0-\u05EA]/.test(raw) && raw.length > 60) {
      dropCapApplied = true;
      // Extract the first Hebrew letter + any nikud marks attached to it
      const match = raw.match(/^([\u05D0-\u05EA][\u0591-\u05C7]*)(.*)$/s);
      if (match) {
        const firstLetter = esc(match[1]);
        const rest = linkScholarNames(match[2]).replace(/\n/g, '<br>');
        return `<p class="has-drop-cap"><span class="drop-cap" aria-hidden="true">${firstLetter}</span><span class="visually-hidden">${firstLetter}</span>${rest}</p>`;
      }
    }
    return `<p>${linkScholarNames(raw).replace(/\n/g, '<br>')}</p>`;
  }).join('');

  return `<div class="body-ornament-top" aria-hidden="true"><span>✦</span></div><div class="teaching-body" role="document">${bodyParas}</div><div class="body-ornament-end" aria-hidden="true">✦</div>`;
}

export function showTeaching(section, item, titleFilter = null) {
  exitReadingMode();
  setMobileNavActive('');
  const allFound = orderTeachingsByVerse(teachings.filter(t => t.section === section && t.item === item));
  const found = titleFilter ? allFound.filter(t => t.title === titleFilter) : allFound;

  found.forEach(t => sendEngagement('view', t));
  if (found.length) {
    markRead(section, item);
    activeReadingKey = `divreiTorahRead:${section}:${item}:${titleFilter || 'all'}`;
    const savedScroll = Number(storageGet(activeReadingKey, '0')) || 0;
    storageSet('divreiTorahLastReading', JSON.stringify({
      section, item, title: found[0].title, titleFilter, scroll: savedScroll,
    }));
  } else {
    activeReadingKey = null;
  }

  if (found.length === 1) {
    history.replaceState(history.state, '', articleUrl(section, item, found[0].title));
  } else {
    history.replaceState(history.state, '', articleUrl(section, item, null));
  }

  const prev = previousParsha(section, item);
  const next = nextParsha(section, item);

  app.innerHTML = `
    <div class="shabbat-print-header">
      <div class="bsd">בס״ד</div>
      <h1>דָּבָר בְּעִתּוֹ — ${esc(item)}</h1>
      <p>${esc(section)} · עלון ללימוד ולשולחן שבת</p>
    </div>

    <div class="page-head">
      <div class="page-head-copy">
        <nav class="breadcrumb" aria-label="מיקום">
          <button type="button" data-home>דף הבית</button>
          <span>←</span>
          <button type="button" data-back-book>${esc(section)}</button>
          <span>←</span>
          <span>${esc(item)}</span>
        </nav>
        <h2>${esc(item)}</h2>
      </div>
      <div class="page-head-actions">
        ${found.length ? `<button type="button" class="btn-outline" id="printShabbatBtn">🖨 הדפסת עלון שבת</button>` : ''}
        <button type="button" class="btn-outline" data-back-book>חזרה אל ${esc(section)}</button>
      </div>
    </div>

    ${titleFilter && allFound.length ? `
      <div class="all-teachings-banner">
        <span>מוצג דבר תורה אחד מתוך ${allFound.length} בפרשת ${esc(item)}</span>
        <button type="button" id="showAllInParsha">הצגת כל דברי התורה בפרשה</button>
      </div>
    ` : ''}

    <section class="teachings-stack">
      ${found.length ? found.map((t, i) => {
        const position = allFound.indexOf(t);
        const fav = getFavorites().includes(favoriteId(t));
        const audio = getTeachingAudio(t);
        const note = getPersonalNote(t);
        const tags = getTeachingTags(t);
        const mentionedScholars = getScholarsInText(t.text);
        const mins = estimateReadingMinutes(t.text);
        const tid = storedTeachingKey(t);
        const playing = audioPlayer.isPlaying(t);

        return `
          <article class="teaching-card" data-article-idx="${i}">
            <header class="teaching-header">
              <div class="teaching-eyebrow">${esc(t.section)} · ${esc(t.item)}${isNewTeaching(t) ? ' · <span class="new-badge">חדש</span>' : ''}</div>
              <div class="teaching-title-row">
                <h3>${esc(t.title)}</h3>
              </div>
              <div class="teaching-meta-strip">
                ${t.source ? `<span class="teaching-source">${esc(t.source)}</span>` : ''}
                <span>כ־${mins} דק׳ קריאה</span>
                ${(t.updatedAt || t.createdAt) ? `<span>· עודכן ${esc(hebrewDate((t.updatedAt || t.createdAt).slice(0, 10)))}</span>` : ''}
              </div>
            </header>

            <div class="reading-tools" aria-label="כלי קריאה">
              <div class="tool-group">
                <button type="button" class="tool-btn" data-font="-1" aria-label="הקטנת טקסט" title="הקטנת טקסט">א−</button>
                <button type="button" class="tool-btn" data-font="1" aria-label="הגדלת טקסט" title="הגדלת טקסט">א+</button>
                <button type="button" class="tool-btn" data-leading="1" aria-label="ריווח שורות" title="הגדלת ריווח שורות">
                  <svg viewBox="0 0 24 24"><path d="M4 6h12M4 12h12M4 18h12M19 8v8M17 10l2-2 2 2M17 14l2 2 2-2"/></svg>
                </button>
                <button type="button" class="tool-btn" data-contrast aria-pressed="${storageGet('divreiTorahHighContrast', 'false') === 'true'}" aria-label="ניגודיות גבוהה" title="ניגודיות גבוהה">
                  <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 0 0 18z" fill="currentColor" stroke="none"/></svg>
                </button>
                <button type="button" class="tool-btn" data-focus-mode aria-label="מצב קריאה נקייה" title="מצב קריאה נקייה">
                  <svg viewBox="0 0 24 24"><path d="M2 5.5C5 4.5 8.5 5 12 7c3.5-2 7-2.5 10-1.5v13c-3-1-6.5-.5-10 1.5-3.5-2-7-2.5-10-1.5zM12 7v13"/></svg>
                </button>
              </div>
              <span class="tool-sep" aria-hidden="true"></span>
              <div class="tool-group">
                <button type="button" class="tool-btn ${fav ? 'is-favorite' : ''}" data-favorite="${i}" aria-pressed="${fav}" aria-label="${fav ? 'הסרה מהמועדפים' : 'שמירה במועדפים'}" title="${fav ? 'שמור במועדפים' : 'שמירה במועדפים'}">${fav ? '★' : '☆'}</button>
                <button type="button" class="tool-btn" data-copy-text="${i}" aria-label="העתקת הטקסט" title="העתקת הטקסט">
                  <svg viewBox="0 0 24 24"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
                </button>
                <button type="button" class="tool-btn" data-copy-link="${i}" aria-label="העתקת קישור" title="העתקת קישור לשיתוף">
                  <svg viewBox="0 0 24 24"><path d="M10 13a5 5 0 0 0 7.5.5l2.5-2.5a5 5 0 0 0-7.1-7.1L11.5 5.3M14 11a5 5 0 0 0-7.5-.5L4 13a5 5 0 0 0 7.1 7.1l1.4-1.4"/></svg>
                </button>
                <button type="button" class="tool-btn" data-share-card="${i}" aria-label="יצירת כרטיס לימוד לתמונה" title="כרטיס לימוד לתמונה">
                  <svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 9h10M7 13h10M7 17h6"/></svg>
                </button>
                <button type="button" class="tool-btn" data-whatsapp="${i}" aria-label="שיתוף בוואטסאפ" title="שיתוף בוואטסאפ">
                  <svg viewBox="0 0 24 24"><path d="M20.5 11.8a8.5 8.5 0 0 1-12.6 7.4L3.5 20.5l1.3-4.2A8.5 8.5 0 1 1 20.5 11.8z"/></svg>
                </button>
                <button type="button" class="tool-btn" data-print-single="${i}" aria-label="הדפסת דבר התורה" title="הדפסת דבר התורה">
                  <svg viewBox="0 0 24 24"><path d="M6 9V3h12v6M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2M6 14h12v7H6z"/></svg>
                </button>
              </div>
            </div>

            ${audio ? (() => {
              const prog = getAudioProgress(t);
              const pct = prog.dur > 0 ? Math.min(100, Math.round((prog.pos / prog.dur) * 100)) : (prog.done ? 100 : 0);
              const subText = prog.done
                ? '✓ הושמע במלואו · לחצו להאזנה חוזרת'
                : prog.pos > 5
                  ? `להמשיך מ־${formatAudioTime(prog.pos)} · נגן רציף`
                  : 'הקראה קולית לדבר התורה · כולל מהירות ושמירת מיקום';
              return `
                <div class="teaching-audio-box ${playing ? 'is-playing' : ''}">
                  <div class="teaching-audio-info">
                    <button type="button" class="audio-play-trigger" data-play-teaching="${esc(tid)}" data-play-idx="${i}" aria-pressed="${playing}" aria-label="האזנה לדבר התורה">${playing ? '⏸' : '▶'}</button>
                    <div class="teaching-audio-text">
                      <strong>
                        <span class="eq-bars" aria-hidden="true"><i></i><i></i><i></i></span>
                        להאזנה לדבר התורה
                      </strong>
                      <small>${esc(subText)}</small>
                      ${pct > 0 ? `<div class="audio-inline-progress"><span style="width:${pct}%"></span></div>` : ''}
                    </div>
                  </div>
                  <span class="audio-pill-badge">${prog.dur ? formatAudioTime(prog.dur) : '♪ שמע'}</span>
                </div>
              `;
            })() : ''}

            ${renderBodyHtml(t.text, t.title)}

            ${mentionedScholars.length ? `
              <div class="mentioned-scholars-box" aria-label="רבנים וספרים שהוזכרו בדבר התורה">
                <span class="mentioned-scholars-label">הוזכרו כאן (לחצו למידע):</span>
                <div class="mentioned-scholars-chips">
                  ${mentionedScholars.map(s => `<button type="button" class="mentioned-scholar-chip" data-scholar="${esc(s.id)}">${esc(s.profile.name)}</button>`).join('')}
                </div>
              </div>
            ` : ''}

            ${tags.length ? `
              <div class="teaching-tags teaching-tags-bottom">
                ${tags.map(tag => `<button type="button" class="teaching-tag" data-tag-click="${esc(tag)}"># ${esc(tag)}</button>`).join('')}
              </div>
            ` : ''}

            <div class="print-colophon" aria-hidden="true">✦ מתוך „דָּבָר בְּעִתּוֹ” · ללימוד ולשולחן שבת ✦</div>

            <details class="personal-note-box" ${note ? 'open' : ''}>
              <summary>✎ הערה אישית שלי ${note ? '(שמורה)' : ''}</summary>
              <div class="personal-note-editor">
                <textarea data-note-idx="${i}" placeholder="כתבו כאן חידוש, מחשבה או נקודה לדיון לשולחן שבת (נשמר במכשיר שלך)...">${esc(note)}</textarea>
                <span class="personal-note-status" data-note-status="${i}">${note ? 'ההערה שמורה במכשיר שלך' : 'נשמר אוטומטית עם הכתיבה'}</span>
              </div>
            </details>

            ${allFound.length > 1 ? `
              <nav class="article-nav" aria-label="מעבר בין דברי תורה בפרשה">
                <button type="button" data-nav-pos="${position - 1}" ${position <= 0 ? 'disabled' : ''}>→ הקודם</button>
                <span>${position + 1} מתוך ${allFound.length}</span>
                <button type="button" data-nav-pos="${position + 1}" ${position >= allFound.length - 1 ? 'disabled' : ''}>הבא ←</button>
              </nav>
            ` : ''}
          </article>
        `;
      }).join('') : allFound.length
        ? `<div class="empty-state">לא נמצא דבר התורה המבוקש ב${esc(item)}. אפשר להציג את כל דברי התורה שכבר עלו כאן.</div>`
        : emptyTeachingState(section, item)}
    </section>

    ${(prev || next) ? `
      <nav class="parsha-nav" aria-label="מעבר בין פרשות">
        ${prev ? `<button type="button" class="parsha-nav-btn" data-jump-s="${esc(prev.section)}" data-jump-i="${esc(prev.item)}"><small>הפרשה הקודמת${teachingCount(prev.section, prev.item) ? '' : ' · בקרוב'}</small><strong>→ ${esc(prev.item)}</strong></button>` : '<span></span>'}
        ${next ? `<button type="button" class="parsha-nav-btn next" data-jump-s="${esc(next.section)}" data-jump-i="${esc(next.item)}"><small>הפרשה הבאה${teachingCount(next.section, next.item) ? '' : ' · בקרוב'}</small><strong>${esc(next.item)} ←</strong></button>` : ''}
      </nav>
    ` : ''}

    ${found.length ? (() => {
      const related = getRelatedTeachings(found[0], found, 3);
      return related.length ? `
        <section class="related-section" aria-label="עוד דברי תורה קשורים">
          <h3>עוד דברי תורה שאולי יעניינו אותך</h3>
          <div class="related-grid">
            ${related.map(r => `
              <button type="button" class="item-card has-content" data-rel-s="${esc(r.section)}" data-rel-i="${esc(r.item)}" data-rel-t="${esc(r.title)}">
                <span class="item-card-title">${esc(r.title)}</span>
                <span class="item-card-meta"><strong>${esc(r.item)}</strong> · כ־${estimateReadingMinutes(r.text)} דק׳</span>
                <span class="card-teaser">${esc(getTeachingTeaser(r))}</span>
              </button>
            `).join('')}
          </div>
        </section>
      ` : '';
    })() : ''}
  `;

  // Bind Reader Events
  app.querySelectorAll('[data-home]').forEach(b => b.onclick = home);
  app.querySelectorAll('[data-back-book]').forEach(b => {
    b.onclick = () => showBook(books.find(bk => bk.name === section));
  });
  document.getElementById('printShabbatBtn')?.addEventListener('click', printShabbatBulletin);
  document.getElementById('showAllInParsha')?.addEventListener('click', () => showTeaching(section, item, null));
  app.querySelectorAll('[data-empty-s]').forEach(b => {
    b.onclick = () => showTeaching(b.dataset.emptyS, b.dataset.emptyI);
  });

  app.querySelectorAll('[data-tag-click]').forEach(b => {
    b.onclick = () => showTopics(b.dataset.tagClick);
  });

  app.querySelectorAll('[data-play-idx]').forEach(btn => {
    btn.onclick = () => audioPlayer.playTeaching(found[Number(btn.dataset.playIdx)], showToast);
  });

  app.querySelectorAll('[data-font]').forEach(b => b.onclick = () => adjustFontSize(Number(b.dataset.font)));
  app.querySelectorAll('[data-leading]').forEach(b => b.onclick = () => adjustLeading(Number(b.dataset.leading)));
  app.querySelectorAll('[data-contrast]').forEach(b => b.onclick = () => toggleHighContrast(b));
  app.querySelectorAll('[data-focus-mode]').forEach(b => b.onclick = enterReadingMode);

  app.querySelectorAll('[data-favorite]').forEach(btn => {
    btn.onclick = () => {
      const t = found[Number(btn.dataset.favorite)];
      const favs = getFavorites(), id = favoriteId(t);
      const exists = favs.includes(id);
      const nextFavs = exists ? favs.filter(x => x !== id) : [...favs, id];
      storageSet('divreiTorahFavorites', JSON.stringify(nextFavs));
      sendEngagement(exists ? 'unfavorite' : 'favorite', t);
      btn.classList.toggle('is-favorite', !exists);
      btn.setAttribute('aria-pressed', String(!exists));
      btn.textContent = !exists ? '★' : '☆';
      btn.title = !exists ? 'שמור במועדפים' : 'שמירה במועדפים';
      updateFavoriteCount();
      showToast(exists ? 'הוסר מהמועדפים' : 'נשמר במועדפים');
    };
  });

  app.querySelectorAll('[data-copy-text]').forEach(btn => {
    btn.onclick = async () => {
      const t = found[Number(btn.dataset.copyText)];
      try {
        await navigator.clipboard.writeText(`${t.title}\n${t.source ? `${t.source}\n` : ''}\n${t.text}`);
        showToast('דבר התורה הועתק');
      } catch {
        showToast('לא ניתן להעתיק בדפדפן זה');
      }
    };
  });

  app.querySelectorAll('[data-copy-link]').forEach(btn => {
    btn.onclick = async () => {
      const t = found[Number(btn.dataset.copyLink)];
      const url = articleUrl(t.section, t.item, t.title).toString();
      try {
        await navigator.clipboard.writeText(url);
        showToast('הקישור הועתק — כולל תצוגה מקדימה לשיתוף');
      } catch {
        window.prompt('העתיקו את הקישור:', url);
      }
    };
  });

  app.querySelectorAll('[data-share-card]').forEach(btn => {
    btn.onclick = () => openShareCard(found[Number(btn.dataset.shareCard)]);
  });

  app.querySelectorAll('[data-whatsapp]').forEach(btn => {
    btn.onclick = () => {
      const t = found[Number(btn.dataset.whatsapp)];
      const link = location.protocol === 'file:' ? '' : `\n\nלקריאה באתר: ${articleUrl(t.section, t.item, t.title)}`;
      const msg = `*${t.title}*${t.source ? ` ${t.source}` : ''}\n\n${t.text}${link}`;
      window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, '_blank', 'noopener,noreferrer');
    };
  });

  app.querySelectorAll('[data-print-single]').forEach(btn => {
    btn.onclick = () => printSingleTeaching(btn.closest('.teaching-card'), section, item);
  });

  app.querySelectorAll('[data-scholar]').forEach(btn => {
    btn.onclick = () => openScholarDialog(btn.dataset.scholar);
  });

  app.querySelectorAll('[data-note-idx]').forEach(textarea => {
    let timer;
    textarea.addEventListener('input', () => {
      const idx = Number(textarea.dataset.noteIdx);
      const statusEl = app.querySelector(`[data-note-status="${idx}"]`);
      if (statusEl) statusEl.textContent = 'שומר…';
      clearTimeout(timer);
      timer = setTimeout(() => {
        setPersonalNote(found[idx], textarea.value);
        if (statusEl) statusEl.textContent = textarea.value.trim() ? 'ההערה נשמרה במכשיר שלך' : 'ההערה נוקתה';
      }, 450);
    });
  });

  app.querySelectorAll('[data-nav-pos]').forEach(btn => {
    btn.onclick = () => {
      const target = allFound[Number(btn.dataset.navPos)];
      if (target) showTeaching(target.section, target.item, target.title);
    };
  });

  app.querySelectorAll('[data-jump-s]').forEach(btn => {
    btn.onclick = () => showTeaching(btn.dataset.jumpS, btn.dataset.jumpI);
  });

  app.querySelectorAll('[data-rel-t]').forEach(btn => {
    btn.onclick = () => showTeaching(btn.dataset.relS, btn.dataset.relI, btn.dataset.relT);
  });

  window.scrollTo({ top: savedScroll > 120 ? savedScroll : 0 });
}

// SEARCH RESULTS VIEW
function searchResults(found, q, mode = 'order', sectionFilter = 'all', exact = false) {
  exitReadingMode();
  activeReadingKey = null;
  setMobileNavActive('');

  const filtered = sectionFilter === 'all' ? found : found.filter(t => t.section === sectionFilter);
  const items = sortEntries(filtered, mode);

  app.innerHTML = `
    <div class="page-head">
      <div class="page-head-copy">
        <nav class="breadcrumb"><button type="button" data-home>דף הבית</button> <span>←</span> <span>חיפוש</span></nav>
        <h2>תוצאות עבור „${esc(q)}”</h2>
      </div>
      <button type="button" class="btn-outline" data-home>חזרה לדף הראשי</button>
    </div>

    <div class="results-toolbar">
      <span>נמצאו <strong>${items.length}</strong> תוצאות${exact ? ' · התאמה מדויקת' : ''}</span>
      <label>מיון:
        <select id="sortResults">
          <option value="order" ${mode === 'order' ? 'selected' : ''}>לפי סדר הפרשות</option>
          <option value="newest" ${mode === 'newest' ? 'selected' : ''}>החדשים קודם</option>
        </select>
      </label>
    </div>

    <div class="filter-chips" role="group" aria-label="סינון לפי חומש או מועד">
      <button type="button" class="filter-chip" data-section-filter="all" aria-pressed="${sectionFilter === 'all'}">הכול (${found.length})</button>
      ${books.map(b => {
        const c = found.filter(t => t.section === b.name).length;
        return c ? `<button type="button" class="filter-chip" data-section-filter="${esc(b.name)}" aria-pressed="${sectionFilter === b.name}">${esc(b.name)} (${c})</button>` : '';
      }).join('')}
    </div>

    <section class="items-grid">
      ${items.length ? items.map(t => `
        <button type="button" class="item-card has-content" data-rs="${esc(t.section)}" data-ri="${esc(t.item)}" data-rt="${esc(t.title)}">
          <span class="item-card-title">${highlightText(t.title, q)}</span>
          <span class="item-card-meta"><strong>${highlightText(t.item, q)}</strong> · ${highlightText(t.section, q)}</span>
          ${t.source ? `<span class="result-source">${highlightText(t.source, q)}</span>` : ''}
          <span class="result-snippet">${highlightText(searchSnippet(t.text || '', q), q)}</span>
        </button>
      `).join('') : `<div class="empty-state">לא נמצאו דברי תורה עבור „${esc(q)}”. נסו מילה אחרת או הסירו את ההתאמה המדויקת.</div>`}
    </section>
  `;

  app.querySelectorAll('[data-home]').forEach(b => b.onclick = home);
  document.getElementById('sortResults').onchange = e => searchResults(found, q, e.target.value, sectionFilter, exact);
  app.querySelectorAll('[data-section-filter]').forEach(b => {
    b.onclick = () => searchResults(found, q, mode, b.dataset.sectionFilter, exact);
  });
  app.querySelectorAll('[data-rt]').forEach(b => {
    b.onclick = () => showTeaching(b.dataset.rs, b.dataset.ri, b.dataset.rt);
  });
  window.scrollTo({ top: 0 });
}

// FAVORITES & PERSONAL NOTES VIEW
export function showFavorites() {
  exitReadingMode();
  activeReadingKey = null;
  setMobileNavActive('favorites');
  const ids = getFavorites();
  const favItems = teachings.filter(t => ids.includes(favoriteId(t)));
  const notesMap = getPersonalNotes();
  const notedItems = teachings.filter(t => Boolean(notesMap[favoriteId(t)]));

  app.innerHTML = `
    <div class="page-head">
      <div class="page-head-copy">
        <nav class="breadcrumb"><button type="button" data-home>דף הבית</button> <span>←</span> <span>הספרייה האישית</span></nav>
        <h2>מועדפים והערות אישיות</h2>
      </div>
      <button type="button" class="btn-outline" data-home>חזרה לדף הראשי</button>
    </div>

    <div class="section-head">
      <div class="section-head-title">
        <h2>דברי תורה שמורים</h2>
        <span>${favItems.length} פריטים</span>
      </div>
    </div>
    <section class="items-grid" style="margin-bottom:36px">
      ${favItems.length ? favItems.map(t => `
        <button type="button" class="item-card has-content" data-fs="${esc(t.section)}" data-fi="${esc(t.item)}" data-ft="${esc(t.title)}">
          <span class="item-card-title">${esc(t.title)}</span>
          <span class="item-card-meta"><strong>${esc(t.item)}</strong> · ${esc(t.section)}</span>
        </button>
      `).join('') : '<div class="empty-state">עוד לא שמרת דברי תורה במועדפים. לחצו על ☆ ליד כל דבר תורה כדי לשמור אותו כאן.</div>'}
    </section>

    <div class="section-head">
      <div class="section-head-title">
        <h2>ההערות האישיות שלי</h2>
        <span>${notedItems.length} הערות שמורות במכשיר</span>
      </div>
    </div>
    <section class="items-grid">
      ${notedItems.length ? notedItems.map(t => `
        <button type="button" class="item-card has-content" data-fs="${esc(t.section)}" data-fi="${esc(t.item)}" data-ft="${esc(t.title)}">
          <span class="item-card-title">${esc(t.title)}</span>
          <span class="item-card-meta"><strong>${esc(t.item)}</strong> · ${esc(t.section)}</span>
          <span class="result-snippet">✎ ${esc(notesMap[favoriteId(t)].slice(0, 140))}</span>
        </button>
      `).join('') : '<div class="empty-state">אפשר לכתוב הערות אישיות ורעיונות לשולחן שבת בתחתית כל דבר תורה.</div>'}
    </section>
  `;

  app.querySelectorAll('[data-home]').forEach(b => b.onclick = home);
  app.querySelectorAll('[data-ft]').forEach(b => {
    b.onclick = () => showTeaching(b.dataset.fs, b.dataset.fi, b.dataset.ft);
  });
  window.scrollTo({ top: 0 });
}

// PODCAST / AUDIO LIBRARY VIEW
export function showAudioLibrary(sectionFilter = 'all', q = '', onlyUnplayed = false) {
  exitReadingMode();
  activeReadingKey = null;
  setMobileNavActive('audio');

  const allAudio = getTeachingsWithAudio();
  const lastId = getLastListenedId();
  const lastTeaching = allAudio.find(t => storedTeachingKey(t) === lastId) || null;
  const normQ = normalizeSearchText(q);

  const filtered = allAudio.filter(t => {
    if (sectionFilter !== 'all' && t.section !== sectionFilter) return false;
    if (onlyUnplayed && getAudioProgress(t).done) return false;
    if (!normQ) return true;
    return normalizeSearchText(`${t.section} ${t.item} ${t.title} ${t.source || ''}`).includes(normQ);
  });

  // Group filtered episodes by Parsha / Item cleanly
  const groups = [];
  const groupMap = new Map();
  for (const t of filtered) {
    const key = `${t.section}|${t.item}`;
    if (!groupMap.has(key)) {
      const g = { section: t.section, item: t.item, episodes: [] };
      groupMap.set(key, g);
      groups.push(g);
    }
    groupMap.get(key).episodes.push(t);
  }

  const listenedCount = allAudio.filter(t => getAudioProgress(t).done).length;

  app.innerHTML = `
    <section class="podcast-hero">
      <div class="podcast-hero-copy">
        <span class="weekly-kicker">♪ פודקאסט · האזנה ברצף</span>
        <h2>האזנה לדברי התורה</h2>
        <p>האזנה רגועה לפרשות השבוע ולמועדים — בנסיעה, בהליכה או בהכנה לשבת. עם מעבר אוטומטי מפרק לפרק, מהירות השמעה וטיימר שינה.</p>
        <div class="podcast-hero-actions">
          ${filtered.length ? `<button type="button" class="weekly-cta" id="playAllAudioBtn">▶ הפעלה רצופה (${filtered.length} פרקים)</button>` : ''}
          ${lastTeaching ? `<button type="button" class="weekly-secondary" id="resumeLastAudioBtn">המשך: ${esc(lastTeaching.item)} ←</button>` : ''}
        </div>
      </div>
      <div class="podcast-hero-stats">
        <div class="podcast-stat"><strong>${allAudio.length}</strong><span>פרקים זמינים</span></div>
        <div class="podcast-stat"><strong>${groups.length}</strong><span>פרשות</span></div>
        <div class="podcast-stat"><strong>${listenedCount}</strong><span>הושמעו</span></div>
      </div>
    </section>

    <div class="book-controls">
      <input id="audioLibSearch" type="search" value="${esc(q)}" placeholder="חיפוש פרק לפי פרשה, כותרת או מקור…" style="flex:1;min-width:200px;border:1px solid var(--border-strong);border-radius:8px;padding:8px 12px;background:var(--bg-top)">
      <button type="button" class="filter-toggle" id="toggleUnplayed" aria-pressed="${onlyUnplayed}">
        ${onlyUnplayed ? 'מציג רק שלא הושמעו' : 'סינון: טרם הושמעו'}
      </button>
    </div>

    <div class="filter-chips" role="group" aria-label="סינון לפי חומש">
      <button type="button" class="filter-chip" data-asec="all" aria-pressed="${sectionFilter === 'all'}">הכול (${allAudio.length})</button>
      ${books.map(b => {
        const c = allAudio.filter(t => t.section === b.name).length;
        return c ? `<button type="button" class="filter-chip" data-asec="${esc(b.name)}" aria-pressed="${sectionFilter === b.name}">${esc(b.name)} (${c})</button>` : '';
      }).join('')}
    </div>

    <div class="podcast-groups">
      ${groups.length ? groups.map((g, gIdx) => `
        <section class="podcast-group">
          <div class="podcast-group-head">
            <div>
              <h3>${esc(g.item)}</h3>
              <small>${esc(g.section)} · ${g.episodes.length} ${g.episodes.length === 1 ? 'פרק' : 'פרקים'}</small>
            </div>
            <button type="button" class="btn-outline" data-play-group="${gIdx}">▶ נגן פרשה</button>
          </div>
          <div class="podcast-episode-list">
            ${g.episodes.map((t, eIdx) => {
              const tid = storedTeachingKey(t);
              const playing = audioPlayer.isPlaying(t);
              const prog = getAudioProgress(t);
              const pct = prog.dur > 0 ? Math.min(100, Math.round((prog.pos / prog.dur) * 100)) : (prog.done ? 100 : 0);
              const flatIdx = filtered.indexOf(t);
              return `
                <article class="episode-row ${playing ? 'is-playing' : ''} ${prog.done ? 'is-done' : ''}">
                  <button type="button" class="audio-play-trigger" data-play-teaching="${esc(tid)}" data-lib-play="${flatIdx}" aria-pressed="${playing}" aria-label="האזנה ל${esc(t.title)}">${playing ? '⏸' : '▶'}</button>
                  <div class="episode-main">
                    <div class="episode-title-line">
                      <span class="eq-bars" aria-hidden="true"><i></i><i></i><i></i></span>
                      <strong>${esc(t.title)}</strong>
                    </div>
                    <div class="episode-meta-line">
                      ${t.source ? `<span>${esc(t.source)}</span>` : ''}
                      ${prog.done ? '<span class="read-badge">✓ הושמע</span>' : prog.pos > 5 ? `<span style="color:var(--gold)">נעצר ב־${formatAudioTime(prog.pos)}</span>` : `<span>כ־${estimateReadingMinutes(t.text)} דק׳</span>`}
                      ${prog.dur ? `<span>· ${formatAudioTime(prog.dur)}</span>` : ''}
                    </div>
                    ${pct > 0 && !prog.done ? `<div class="audio-inline-progress"><span style="width:${pct}%"></span></div>` : ''}
                  </div>
                  <button type="button" class="audio-open-text" data-lib-s="${esc(t.section)}" data-lib-i="${esc(t.item)}" data-lib-t="${esc(t.title)}">לקריאה</button>
                </article>
              `;
            }).join('')}
          </div>
        </section>
      `).join('') : '<div class="empty-state">לא נמצאו פרקים תואמים לסינון שבחרת.</div>'}
    </div>
  `;

  document.getElementById('playAllAudioBtn')?.addEventListener('click', () => {
    if (filtered.length) audioPlayer.playTeaching(filtered[0], showToast, filtered);
  });
  document.getElementById('resumeLastAudioBtn')?.addEventListener('click', () => {
    if (lastTeaching) audioPlayer.playTeaching(lastTeaching, showToast, allAudio);
  });
  document.getElementById('audioLibSearch').oninput = e => showAudioLibrary(sectionFilter, e.target.value, onlyUnplayed);
  document.getElementById('toggleUnplayed').onclick = () => showAudioLibrary(sectionFilter, q, !onlyUnplayed);
  app.querySelectorAll('[data-asec]').forEach(b => b.onclick = () => showAudioLibrary(b.dataset.asec, q, onlyUnplayed));
  app.querySelectorAll('[data-play-group]').forEach(b => {
    b.onclick = () => {
      const g = groups[Number(b.dataset.playGroup)];
      if (g?.episodes.length) audioPlayer.playTeaching(g.episodes[0], showToast, g.episodes);
    };
  });
  app.querySelectorAll('[data-lib-play]').forEach(b => {
    b.onclick = () => audioPlayer.playTeaching(filtered[Number(b.dataset.libPlay)], showToast, filtered);
  });
  app.querySelectorAll('[data-lib-t]').forEach(b => {
    b.onclick = () => showTeaching(b.dataset.libS, b.dataset.libI, b.dataset.libT);
  });
  if (!q) window.scrollTo({ top: 0 });
}

// SCHOLARS & BOOKS GLOSSARY VIEW
const HEB_ALPHABET = [...'אבגדהוזחטיכלמנסעפצקרשת'];

function scholarInitialLetter(name = '') {
  const clean = String(name).replace(/^(?:הרב |רבי |רבנו |רבינו |הגאון |האדמו״ר |בעל |ספר |מדרש |ה)/, '').trim();
  const match = clean.match(/[א-ת]/);
  return match ? match[0] : (String(name).match(/[א-ת]/)?.[0] || 'א');
}

export function showScholarsGlossary(kindFilter = 'all', q = '', letterFilter = 'all', sortMode = 'mentions') {
  exitReadingMode();
  activeReadingKey = null;
  setMobileNavActive('scholars');

  const normQ = normalizeSearchText(q);
  const allActive = Object.entries(scholarProfiles)
    .filter(([, p]) => p.enabled === true)
    .map(([id, p]) => {
      const mentions = getTeachingsMentioningScholar(p);
      return { id, p, mentions, letter: scholarInitialLetter(p.name) };
    });

  const lettersPresent = new Set(allActive.map(x => x.letter));

  const totalPersons = allActive.filter(x => x.p.kind !== 'book').length;
  const totalBooks = allActive.length - totalPersons;
  const totalCited = allActive.filter(x => x.mentions.length > 0).length;

  const filtered = allActive
    .filter(({ p, mentions, letter }) => {
      if (kindFilter === 'person' && p.kind === 'book') return false;
      if (kindFilter === 'book' && p.kind !== 'book') return false;
      if (kindFilter === 'cited' && mentions.length === 0) return false;
      if (letterFilter !== 'all' && letter !== letterFilter) return false;
      if (!normQ) return true;
      return normalizeSearchText([p.name, p.bio, p.author, ...(p.aliases || [])].join(' ')).includes(normQ);
    })
    .sort((a, b) => {
      if (sortMode === 'mentions') {
        return b.mentions.length - a.mentions.length || a.p.name.localeCompare(b.p.name, 'he');
      }
      return a.p.name.localeCompare(b.p.name, 'he');
    });

  app.innerHTML = `
    <div class="page-head">
      <div class="page-head-copy">
        <nav class="breadcrumb"><button type="button" data-home>דף הבית</button> <span>←</span> <span>מילון האתר</span></nav>
        <h2>אוצר הרבנים והספרים</h2>
        <p style="margin:6px 0 0;font-size:14px;color:var(--muted)">${allActive.length} ערכים פעילים · ${totalPersons} רבנים ופרשנים · ${totalBooks} ספרים וחיבורים · ${totalCited} מוזכרים בדברי התורה</p>
      </div>
      <button type="button" class="btn-outline" id="randomScholarBtn">✦ ערך אקראי</button>
    </div>

    <div class="book-controls">
      <input id="glossarySearch" type="search" value="${esc(q)}" placeholder="חיפוש רב, פרשן, ספר או כינוי…" style="flex:1;min-width:200px;border:1px solid var(--border-strong);border-radius:8px;padding:8px 12px;background:var(--bg-top)">
      <label style="display:inline-flex;align-items:center;gap:8px">
        מיון:
        <select id="glossarySort">
          <option value="mentions" ${sortMode === 'mentions' ? 'selected' : ''}>הכי מוזכרים באתר</option>
          <option value="alpha" ${sortMode === 'alpha' ? 'selected' : ''}>לפי סדר א״ב</option>
        </select>
      </label>
      <span><strong>${filtered.length}</strong> מתוך ${allActive.length}</span>
    </div>

    <div class="filter-chips" role="group" aria-label="סינון לפי סוג">
      <button type="button" class="filter-chip" data-gkind="all" aria-pressed="${kindFilter === 'all'}">הכול (${allActive.length})</button>
      <button type="button" class="filter-chip" data-gkind="person" aria-pressed="${kindFilter === 'person'}">רבנים ופרשנים (${totalPersons})</button>
      <button type="button" class="filter-chip" data-gkind="book" aria-pressed="${kindFilter === 'book'}">ספרים וחיבורים (${totalBooks})</button>
      <button type="button" class="filter-chip" data-gkind="cited" aria-pressed="${kindFilter === 'cited'}">מוזכרים בדברי התורה (${totalCited})</button>
    </div>

    <div class="alefbet-bar" role="group" aria-label="סינון לפי אות">
      <button type="button" class="alefbet-btn" data-gletter="all" aria-pressed="${letterFilter === 'all'}" style="font-family:var(--font-sans);font-size:13px">הכול</button>
      ${HEB_ALPHABET.map(ch => `
        <button type="button" class="alefbet-btn" data-gletter="${ch}" aria-pressed="${letterFilter === ch}" ${lettersPresent.has(ch) ? '' : 'disabled'}>${ch}</button>
      `).join('')}
    </div>

    <section class="glossary-grid">
      ${filtered.length ? filtered.map(({ id, p, mentions, letter }) => {
        const isBook = p.kind === 'book';
        const sampleMentions = mentions.slice(0, 3);
        return `
          <article class="glossary-card">
            <div>
              <div class="glossary-card-top">
                <span class="glossary-monogram ${isBook ? 'is-book' : ''}" aria-hidden="true">${esc(letter)}</span>
                <div style="flex:1;min-width:0">
                  <div class="glossary-card-head">
                    <h3>${esc(p.name)}</h3>
                    <span class="coming-soon-pill">${isBook ? 'ספר' : 'רב / פרשן'}</span>
                  </div>
                  ${isBook && p.author ? `<div class="glossary-author-line">מחבר: ${esc(p.author)}</div>` : ''}
                </div>
              </div>
              <p>${esc(p.bio || '')}</p>
            </div>

            ${sampleMentions.length ? `
              <div class="glossary-parsha-pills">
                ${sampleMentions.map((t) => `<button type="button" class="glossary-parsha-pill" data-gp-s="${esc(t.section)}" data-gp-i="${esc(t.item)}" data-gp-t="${esc(t.title)}">${esc(t.item)}</button>`).join('')}
                ${mentions.length > 3 ? `<span class="coming-soon-pill">+${mentions.length - 3}</span>` : ''}
              </div>
            ` : ''}

            <div class="glossary-card-foot">
              <span>${mentions.length ? `מוזכר ב־<strong>${mentions.length}</strong> דברי תורה` : 'ערך רקע במילון'}</span>
              <div style="display:flex;gap:8px">
                <button type="button" class="audio-open-text" data-gopen="${esc(id)}">למידע המלא</button>
                ${mentions.length ? `<button type="button" class="audio-open-text" data-gsearch="${esc(id)}">כל ההופעות ←</button>` : ''}
              </div>
            </div>
          </article>
        `;
      }).join('') : '<div class="empty-state">לא נמצאו ערכים תואמים במילון.</div>'}
    </section>
  `;

  app.querySelectorAll('[data-home]').forEach(b => b.onclick = home);
  document.getElementById('randomScholarBtn')?.addEventListener('click', () => {
    const pool = filtered.length ? filtered : allActive;
    if (!pool.length) return;
    const pick = pool[Math.floor(Math.random() * pool.length)];
    openScholarDialog(pick.id);
  });
  const searchInput = document.getElementById('glossarySearch');
  if (searchInput) {
    searchInput.oninput = e => {
      const val = e.target.value;
      const pos = e.target.selectionStart ?? val.length;
      showScholarsGlossary(kindFilter, val, letterFilter, sortMode);
      const nextInput = document.getElementById('glossarySearch');
      if (nextInput) {
        nextInput.focus();
        try { nextInput.setSelectionRange(pos, pos); } catch {}
      }
    };
  }
  document.getElementById('glossarySort').onchange = e => showScholarsGlossary(kindFilter, q, letterFilter, e.target.value);
  app.querySelectorAll('[data-gkind]').forEach(b => b.onclick = () => showScholarsGlossary(b.dataset.gkind, q, letterFilter, sortMode));
  app.querySelectorAll('[data-gletter]').forEach(b => b.onclick = () => showScholarsGlossary(kindFilter, q, b.dataset.gletter, sortMode));
  app.querySelectorAll('[data-gopen]').forEach(b => b.onclick = () => openScholarDialog(b.dataset.gopen));
  app.querySelectorAll('[data-gp-t]').forEach(b => {
    b.onclick = () => showTeaching(b.dataset.gpS, b.dataset.gpI, b.dataset.gpT);
  });
  app.querySelectorAll('[data-gsearch]').forEach(b => {
    b.onclick = () => {
      const profile = scholarProfiles[b.dataset.gsearch];
      if (profile) searchResults(getTeachingsMentioningScholar(profile), profile.name, 'order', 'all', false);
    };
  });
  if (!q && letterFilter === 'all' && kindFilter === 'all') window.scrollTo({ top: 0 });
}

// ADMIN ROUTE
async function openAdminRoute() {
  try {
    const auth = await fetch('/api/analytics', { cache: 'no-store' });
    if (!auth.ok) { location.assign('/admin'); return; }
  } catch {
    location.assign('/admin');
    return;
  }
  exitReadingMode();
  activeReadingKey = null;
  setMobileNavActive('');
  renderAdminView(app, { home, showTeaching, showToast });
}

export function showKids(parsha = null) {
  exitReadingMode();
  activeReadingKey = null;
  clearArticleUrl();
  setMobileNavActive('kids');
  document.title = 'הפרשה לילדים · דָּבָר בְּעִתּוֹ';
  renderKidsPage(app, parsha, () => { location.hash = ''; home(); });
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

// ROUTER
function renderRoute() {
  cleanupKidsPlayer();
  if (location.hash === '#admin') {
    openAdminRoute();
  } else if (location.hash === '#favorites') {
    showFavorites();
  } else if (location.hash === '#topics') {
    showTopics();
  } else if (location.hash === '#audio') {
    showAudioLibrary();
  } else if (location.hash === '#scholars') {
    showScholarsGlossary();
  } else if (location.hash === '#kids' || location.hash.startsWith('#kids/')) {
    const parsha = location.hash.startsWith('#kids/') ? decodeURIComponent(location.hash.slice(6)) : null;
    showKids(parsha);
  } else {
    const params = new URLSearchParams(location.search);
    if (params.has('section') && params.has('item')) {
      showTeaching(params.get('section'), params.get('item'), params.get('title') || null);
    } else {
      home();
    }
  }
}

// Global Event Listeners & Init
document.getElementById('themeCycleBtn')?.addEventListener('click', () => {
  const cur = document.documentElement.dataset.theme || 'day';
  const next = THEMES[(THEMES.indexOf(cur) + 1) % THEMES.length];
  applyTheme(next);
  showToast(`מצב תצוגה: ${THEME_META[next].label}`);
});

document.getElementById('libraryNavLink')?.addEventListener('click', e => {
  e.preventDefault();
  location.hash = '';
  home();
});

document.addEventListener('click', event => {
  if (event.target.closest('[data-donation-open]')) {
    document.getElementById('donationDialog')?.showModal();
  }
  const closeBtn = event.target.closest('[data-dialog-close]');
  if (closeBtn) closeBtn.closest('dialog')?.close();

  const adminLink = event.target.closest('a[href="/admin"]');
  if (adminLink) {
    event.preventDefault();
    if (location.hash !== '#admin') history.pushState({}, '', `${location.pathname}${location.search}#admin`);
    openAdminRoute();
  }
});

document.querySelectorAll('dialog').forEach(dlg => {
  dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });
});

document.getElementById('homeLink')?.addEventListener('click', e => {
  e.preventDefault();
  location.hash = '';
  home();
});

document.getElementById('topicsNavLink')?.addEventListener('click', e => {
  e.preventDefault();
  if (location.hash !== '#topics') location.hash = '#topics';
  else showTopics();
});

document.getElementById('audioNavLink')?.addEventListener('click', e => {
  e.preventDefault();
  if (location.hash !== '#audio') location.hash = '#audio';
  else showAudioLibrary();
});

document.getElementById('scholarsNavLink')?.addEventListener('click', e => {
  e.preventDefault();
  if (location.hash !== '#scholars') location.hash = '#scholars';
  else showScholarsGlossary();
});

document.getElementById('kidsNavLink')?.addEventListener('click', e => {
  e.preventDefault();
  if (location.hash !== '#kids') location.hash = '#kids';
  else showKids();
});

document.querySelectorAll('[data-mobile-nav]').forEach(btn => {
  btn.addEventListener('click', async () => {
    const target = btn.dataset.mobileNav;
    if (target === 'home') { location.hash = ''; home(); }
    else if (target === 'audio') { if (location.hash !== '#audio') location.hash = '#audio'; else showAudioLibrary(); }
    else if (target === 'kids') { if (location.hash !== '#kids') location.hash = '#kids'; else showKids(); }
    else if (target === 'scholars') { if (location.hash !== '#scholars') location.hash = '#scholars'; else showScholarsGlossary(); }
    else if (target === 'favorites') { if (location.hash !== '#favorites') location.hash = '#favorites'; else showFavorites(); }
    else if (target === 'weekly') {
      const reading = await fetchWeeklyReading();
      if (reading) showTeaching(reading.section, reading.item);
      else showBook(books[0]);
    }
  });
});

document.getElementById('exitReading')?.addEventListener('click', exitReadingMode);
document.getElementById('toTop')?.addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));

// Scroll Progress + Save Scroll
window.addEventListener('scroll', () => {
  const toTop = document.getElementById('toTop');
  if (toTop) toTop.hidden = window.scrollY < 350;

  const progress = document.getElementById('readingProgress');
  if (progress) {
    const docH = document.documentElement.scrollHeight - window.innerHeight;
    const pct = docH > 0 && activeReadingKey ? Math.min(100, (window.scrollY / docH) * 100) : 0;
    progress.style.width = `${pct}%`;
  }

  if (activeReadingKey) {
    clearTimeout(scrollSaveTimer);
    scrollSaveTimer = setTimeout(() => {
      storageSet(activeReadingKey, String(Math.floor(window.scrollY)));
      const last = getLastReading();
      if (last) storageSet('divreiTorahLastReading', JSON.stringify({ ...last, scroll: Math.floor(window.scrollY) }));
    }, 200);
  }
}, { passive: true });

// Keyboard Shortcuts
window.addEventListener('keydown', e => {
  if (e.key === 'Escape' && document.body.classList.contains('reading-mode')) {
    exitReadingMode();
    return;
  }
  if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'a') {
    e.preventDefault();
    if (location.hash !== '#admin') history.pushState({}, '', `${location.pathname}${location.search}#admin`);
    openAdminRoute();
    return;
  }
  const editing = e.target?.matches?.('input,textarea,select,[contenteditable="true"]');
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    if (!document.getElementById('query')) home();
    document.getElementById('query')?.focus();
    return;
  }
  if (editing) return;
  if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey) {
    e.preventDefault();
    if (!document.getElementById('query')) home();
    document.getElementById('query')?.focus();
  }
});

// PWA Install & Service Worker
let installPrompt = null;
window.addEventListener('beforeinstallprompt', event => {
  event.preventDefault();
  installPrompt = event;
  const btn = document.getElementById('installApp');
  if (btn) btn.hidden = false;
});

document.getElementById('installApp')?.addEventListener('click', async () => {
  if (!installPrompt) return;
  installPrompt.prompt();
  const choice = await installPrompt.userChoice;
  if (choice.outcome === 'accepted') showToast('האפליקציה הותקנה במכשיר');
  installPrompt = null;
  document.getElementById('installApp').hidden = true;
});

if ('serviceWorker' in navigator) {
  if (location.hostname === 'localhost' || location.hostname === '127.0.0.1') {
    navigator.serviceWorker.getRegistrations().then(regs => regs.forEach(r => r.unregister())).catch(() => {});
    if ('caches' in window) caches.keys().then(keys => keys.forEach(k => caches.delete(k))).catch(() => {});
  } else if (location.protocol === 'https:') {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
}

window.addEventListener('hashchange', renderRoute);
window.addEventListener('popstate', renderRoute);

// Boot
setScholarTeachingHandler((section, item, title) => showTeaching(section, item, title));
audioPlayer.setCallbacks({ onOpenTeaching: (s, i, t) => showTeaching(s, i, t), onToast: showToast });
applyTheme(storageGet('divreiTorahTheme', 'day'));
applyTypographySettings();
initShareCardDialog(showToast);
renderRoute();
