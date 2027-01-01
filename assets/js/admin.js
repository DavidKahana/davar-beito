import { esc, hebrewDate, normalizeSearchText } from './hebrew.js';
import {
  books, databaseAudioMap, getTeachingAudio, queueDatabaseSave, scholarProfiles,
  setAudioMap, siteSettings, sortEntries, specialEvents, storedTeachingKey, teachingKey, teachings,
} from './state.js';
import { discoverEntityCandidates } from './scholars.js';

let editingIndex = null;
let editingScholarId = null;
const panelState = {};
let candidateCache = null;

export function renderAdminView(app, { home, showTeaching, showToast }) {
  const current = editingIndex === null ? null : teachings[editingIndex];
  if (editingIndex !== null && !current) editingIndex = null;

  const populatedItems = new Set(teachings.map(t => `${t.section}|${t.item}`)).size;
  const totalTargets = books.reduce((sum, b) => sum + b.items.length, 0);
  const coveragePct = totalTargets ? Math.round((populatedItems / totalTargets) * 100) : 0;
  const sourceCount = teachings.filter(t => String(t.source || '').trim()).length;
  const missingSource = teachings.length - sourceCount;
  const audioCount = teachings.filter(t => Boolean(getTeachingAudio(t))).length;
  const missingAudio = teachings.length - audioCount;
  const bookStats = books.map(book => {
    const items = new Set(teachings.filter(t => t.section === book.name).map(t => t.item));
    const count = items.size;
    const missing = book.items.filter(i => !items.has(i));
    return {
      book, count, missing,
      records: teachings.filter(t => t.section === book.name).length,
      percent: book.items.length ? Math.round((count / book.items.length) * 100) : 0,
    };
  });

  const entityCount = Object.keys(scholarProfiles).length;
  const activeEntityCount = Object.values(scholarProfiles).filter(p => p.enabled === true).length;

  app.innerHTML = `
    <div class="page-head">
      <div class="page-head-copy">
        <span class="admin-eyebrow">מרכז ניהול</span>
        <h2>ניהול תוכן האתר</h2>
      </div>
      <div class="page-head-actions">
        <a class="btn-outline" href="/admin/logout">יציאה מהניהול</a>
        <button type="button" class="btn-outline" id="adminBackHome">חזרה לאתר</button>
      </div>
    </div>

    <section class="admin-dashboard">
      <div class="admin-welcome">
        <div>
          <span class="admin-eyebrow">לוח בקרה</span>
          <h3>כל ניהול האתר במקום אחד</h3>
          <p>הוספת דברי תורה ותגיות, ניהול הקלטות, מילון רבנים וספרים, דוחות וגיבוי מלא.</p>
        </div>
        <div class="admin-tools">
          <button type="button" class="admin-primary" id="newTeachingBtn">＋ דבר תורה חדש</button>
          <button type="button" class="admin-tool" data-open-panel="audio">הקלטות</button>
          <button type="button" class="admin-tool" data-open-panel="entities">רבנים וספרים</button>
          <button type="button" class="admin-tool" data-open-panel="events">אירועים מיוחדים</button>
          <button type="button" class="admin-tool" data-open-panel="community">קהילה ואודות</button>
          <button type="button" class="admin-tool" data-open-panel="analytics">דוחות</button>
          <button type="button" class="admin-tool" id="backupBtn">גיבוי JSON</button>
          <button type="button" class="admin-tool" id="restoreBtn">שחזור JSON</button>
          <input id="backupFileInput" type="file" accept=".json,application/json" hidden>
        </div>
      </div>

      <div class="admin-stats">
        <div class="admin-stat"><span>דברי תורה באתר</span><strong>${teachings.length}</strong></div>
        <div class="admin-stat"><span>עם מקור</span><strong>${sourceCount}</strong></div>
        <div class="admin-stat"><span>עם הקלטה</span><strong>${audioCount}</strong></div>
        <div class="admin-stat"><span>פרשות עם תוכן</span><strong>${populatedItems} / ${totalTargets}</strong></div>
      </div>

      <div class="admin-health-row">
        <strong>מה דורש השלמה?</strong>
        <button type="button" class="admin-health-chip" data-health="missing-source">מקור חסר <b>${missingSource}</b></button>
        <button type="button" class="admin-health-chip" data-health="missing-audio">הקלטה חסרה <b>${missingAudio}</b></button>
        <span class="admin-db-status" id="adminDbStatus"><i></i> בודק חיבור לשרת…</span>
      </div>

      <!-- Community & About Settings Panel -->
      <details class="admin-collapsible" id="communityPanel" data-panel="community" ${panelState.community ? 'open' : ''}>
        <summary>
          <span><strong>הגדרות קהילה, וואטסאפ ואודות</strong><small>קישור לערוץ הוואטסאפ וטקסט ״על המיזם״ בדף הבית</small></span>
          <span>⌄</span>
        </summary>
        <div class="admin-panel-body">
          <form id="communitySettingsForm" class="admin-form">
            <div class="admin-form-grid">
              <label class="admin-field-wide">קישור לערוץ הוואטסאפ (רשות)
                <input id="settingWhatsappUrl" type="url" value="${esc(siteSettings.whatsappGroupUrl || '')}" placeholder="https://whatsapp.com/channel/0029Va9U4rNDZ4LZgnAvbX20">
              </label>
              <label class="admin-field-wide">כותרת ״אודות״ בדף הבית
                <input id="settingAboutTitle" maxlength="100" value="${esc(siteSettings.aboutTitle || '')}">
              </label>
              <label class="admin-field-wide">תיאור קצר על האתר והמיזם
                <textarea id="settingAboutText" rows="3" maxlength="600">${esc(siteSettings.aboutText || '')}</textarea>
              </label>
            </div>
            <div class="admin-form-actions">
              <button type="submit" class="admin-primary">שמירת הגדרות קהילה</button>
            </div>
          </form>
        </div>
      </details>

      <!-- Analytics Panel -->
      <details class="admin-collapsible" id="analyticsPanel" data-panel="analytics" ${panelState.analytics ? 'open' : ''}>
        <summary>
          <span><strong>דוחות, כיסוי וצפיות</strong><small>${coveragePct}% כיסוי · ${populatedItems} פרשות ומועדים עם תוכן</small></span>
          <span>⌄</span>
        </summary>
        <div class="admin-panel-body">
          <div class="admin-analytics-grid">
            ${bookStats.map(s => `
              <article class="admin-book-stat">
                <div class="admin-book-stat-head"><strong>${esc(s.book.name)}</strong><span>${s.count}/${s.book.items.length} · ${s.records} ד״ת</span></div>
                <div class="admin-coverage-track"><span style="--coverage:${s.percent}%"></span></div>
                ${s.missing.length ? `<small style="color:var(--muted)">חסרים: ${esc(s.missing.slice(0, 6).join(' · '))}${s.missing.length > 6 ? '…' : ''}</small>` : '<small style="color:var(--success)">✓ כיסוי מלא</small>'}
              </article>
            `).join('')}
          </div>
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px">
            <strong>צפיות ומועדפים לפי דבר תורה</strong>
            <button type="button" class="admin-tool" id="refreshAnalyticsBtn">רענון</button>
          </div>
          <div class="admin-engagement-list" id="engagementList"><div class="admin-empty">טוען נתונים…</div></div>
        </div>
      </details>

      <!-- Special Events Panel -->
      <details class="admin-collapsible" id="eventsPanel" data-panel="events" ${panelState.events ? 'open' : ''}>
        <summary>
          <span><strong>אירועים מיוחדים</strong><small>${specialEvents.length} אירועים מוגדרים</small></span>
          <span>⌄</span>
        </summary>
        <div class="admin-panel-body">
          <form id="specialEventForm" class="special-event-form">
            <label>שם האירוע<input id="specialEventName" maxlength="80" placeholder="לדוגמה: שבת חתן / אזכרה" required></label>
            <label>תאריך (רשות)<input id="specialEventDate" type="date"></label>
            <button type="submit" class="admin-primary">הוספת אירוע</button>
          </form>
          <div id="specialEventList"></div>
        </div>
      </details>

      <!-- Scholars & Books Panel -->
      <details class="admin-collapsible" id="entitiesPanel" data-panel="entities" ${panelState.entities ? 'open' : ''}>
        <summary>
          <span><strong>מילון רבנים וספרים</strong><small>${entityCount} ערכים · ${activeEntityCount} קישורים פעילים</small></span>
          <span>⌄</span>
        </summary>
        <div class="admin-panel-body">
          <form id="entityForm" class="entity-editor-form admin-form-grid" style="margin-bottom:16px">
            <label>סוג הערך
              <select id="entityKind">
                <option value="person">רב או מחבר</option>
                <option value="book">ספר או חיבור</option>
              </select>
            </label>
            <label>שם להצגה<input id="entityName" maxlength="100" required placeholder="למשל: רש״י / חובות הלבבות"></label>
            <label class="admin-field-wide">הסבר קצר<textarea id="entityBio" rows="3" maxlength="1200" placeholder="תקציר קצר שיוצג לקוראים בלחיצה על השם"></textarea></label>
            <label>כינויים נוספים (מופרדים בפסיק)<input id="entityAliases" placeholder="רש״י, רשי"></label>
            <label>קישור למקור (רשות)<input id="entitySource" type="url" placeholder="https://..."></label>
            <div class="admin-field-wide admin-form-actions">
              <button type="submit" class="admin-primary" id="entitySaveBtn">שמירת ערך</button>
              <button type="button" class="admin-tool" id="entityCancelBtn" hidden>ביטול</button>
            </div>
          </form>
          <div class="entity-filter-row">
            <input id="entitySearch" type="search" placeholder="חיפוש במילון…">
            <select id="entityFilter">
              <option value="all">הכול</option>
              <option value="person">רבנים</option>
              <option value="book">ספרים</option>
              <option value="active">פעילים</option>
            </select>
          </div>
          <div class="entity-admin-columns">
            <div><h4>אזכורים שזוהו בטקסט</h4><div id="entityCandidates"></div></div>
            <div><h4>ערכים שמורים</h4><div id="entityProfiles"></div></div>
          </div>
        </div>
      </details>

      <!-- Audio Panel -->
      <details class="admin-collapsible" id="audioPanel" data-panel="audio" ${panelState.audio ? 'open' : ''}>
        <summary>
          <span><strong>ניהול הקלטות שמע</strong><small>${audioCount} משויכות · תמיכה ב־MP3, M4A, OGG ו־WAV</small></span>
          <span>⌄</span>
        </summary>
        <div class="admin-panel-body">
          <form id="audioForm" class="admin-audio-form">
            <label>קטגוריה<select id="audioSection">${books.map(b => `<option value="${esc(b.name)}">${esc(b.name)}</option>`).join('')}</select></label>
            <label>פרשה / מועד<select id="audioItem"></select></label>
            <label>דבר תורה<select id="audioTeaching"></select></label>
            <label class="admin-field-wide">קובץ שמע (מומלץ MP3 לטעינה מהירה)<input id="audioFile" type="file" accept="audio/*,.mp3,.m4a,.ogg,.wav" required></label>
            <button type="submit" class="admin-primary">העלאה ושיוך</button>
            <span id="audioStatus" style="font-size:13px;color:var(--accent)"></span>
          </form>
          <div class="admin-audio-filters">
            <input id="audioSearch" type="search" placeholder="חיפוש הקלטה…">
            <select id="audioFilter">
              <option value="all">הכול</option>
              <option value="has">עם הקלטה</option>
              <option value="missing">ללא הקלטה</option>
            </select>
          </div>
          <div id="adminAudioList"></div>
        </div>
      </details>

      <!-- Teaching Editor -->
      <details class="admin-collapsible" id="editorPanel" ${editingIndex !== null ? 'open' : ''}>
        <summary>
          <span><strong>${editingIndex === null ? '＋ הוספת דבר תורה חדש' : 'עריכת דבר תורה'}</strong><small>שמירה ישירה לבסיס הנתונים</small></span>
          <span>⌄</span>
        </summary>
        <div class="admin-panel-body">
          <form id="entryForm" class="admin-form">
            <div class="admin-form-grid">
              <label>חומש או קטגוריה
                <select id="entrySection" required>
                  ${books.map(b => `<option value="${esc(b.name)}" ${current && current.section === b.name ? 'selected' : ''}>${esc(b.name)}</option>`).join('')}
                </select>
              </label>
              <label>פרשה או מועד<select id="entryItem" required></select></label>
              <label class="admin-field-wide">כותרת דבר התורה<input id="entryTitle" required maxlength="180" value="${esc(current ? current.title : '')}" placeholder="כותרת ברורה ומזמינה"></label>
              <label>מקור (רשות)<input id="entrySource" value="${esc(current ? current.source || '' : '')}" placeholder="לדוגמה: (בראשית יב, א)"></label>
              <label>נושאים / תגיות (מופרד בפסיקים)<input id="entryTags" value="${esc(current && Array.isArray(current.tags) ? current.tags.join(', ') : '')}" placeholder="אמונה, מוסר, תפילה, משפחה"></label>
              <label class="admin-field-wide">תוכן דבר התורה<textarea id="entryText" required>${esc(current ? current.text : '')}</textarea><small id="entryCount" style="color:var(--muted)">0 תווים</small></label>
            </div>
            <div class="admin-form-actions">
              <button type="submit" class="admin-primary">${editingIndex === null ? 'שמירת דבר התורה' : 'שמירת שינויים'}</button>
              ${editingIndex !== null ? '<button type="button" class="admin-tool" id="cancelEditBtn">ביטול עריכה</button>' : ''}
            </div>
            <div id="entrySaveStatus" class="entry-save-status" hidden></div>
          </form>
        </div>
      </details>

      <!-- Teachings List -->
      <section class="admin-list-section">
        <div class="admin-list-heading">
          <div><h3>דברי תורה באתר</h3><small id="adminCountLabel" style="color:var(--muted)"></small></div>
          <div class="admin-filters">
            <input id="adminQuery" type="search" placeholder="חיפוש בכותרת, מקור או תוכן…">
            <select id="adminCategory">
              <option value="all">כל הקטגוריות</option>
              ${books.map(b => `<option value="${esc(b.name)}">${esc(b.name)}</option>`).join('')}
            </select>
            <select id="adminHealth">
              <option value="all">כל המצבים</option>
              <option value="missing-source">ללא מקור</option>
              <option value="missing-audio">ללא הקלטה</option>
              <option value="with-audio">עם הקלטה</option>
            </select>
          </div>
        </div>
        <div id="adminList"></div>
      </section>
    </section>
  `;

  const rerender = () => renderAdminView(app, { home, showTeaching, showToast });

  document.getElementById('adminBackHome').onclick = () => { location.hash = ''; home(); };

  // Panel open / toggle (Bug fixed: openAdminPanel -> openPanel!)
  app.querySelectorAll('[data-panel]').forEach(p => {
    p.addEventListener('toggle', () => {
      panelState[p.dataset.panel] = p.open;
      if (p.open && p.dataset.panel === 'entities') paintEntities();
    });
  });

  app.querySelectorAll('[data-open-panel]').forEach(btn => {
    btn.onclick = () => {
      const key = btn.dataset.openPanel;
      const panel = document.getElementById(`${key}Panel`);
      if (panel) {
        panel.open = true;
        panelState[key] = true;
        if (key === 'entities') paintEntities();
        panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    };
  });

  app.querySelectorAll('[data-health]').forEach(btn => {
    btn.onclick = () => {
      document.getElementById('adminHealth').value = btn.dataset.health;
      paintAdminList();
      document.querySelector('.admin-list-section').scrollIntoView({ behavior: 'smooth' });
    };
  });

  // DB connectivity status
  fetch('/api/database', { cache: 'no-store' })
    .then(r => { if (!r.ok) throw new Error(); })
    .then(() => {
      const el = document.getElementById('adminDbStatus');
      if (el) { el.classList.add('is-online'); el.innerHTML = '<i></i> מחובר לבסיס הנתונים'; }
    })
    .catch(() => {
      const el = document.getElementById('adminDbStatus');
      if (el) { el.classList.add('is-offline'); el.innerHTML = '<i></i> אין חיבור לשרת'; }
    });

  // Community & About Settings
  document.getElementById('communitySettingsForm').onsubmit = async e => {
    e.preventDefault();
    siteSettings.whatsappGroupUrl = document.getElementById('settingWhatsappUrl').value.trim();
    siteSettings.aboutTitle = document.getElementById('settingAboutTitle').value.trim() || 'על המיזם — דָּבָר בְּעִתּוֹ';
    siteSettings.aboutText = document.getElementById('settingAboutText').value.trim();
    if (await queueDatabaseSave(() => showToast('השמירה נכשלה'))) {
      showToast('הגדרות הקהילה והאודות נשמרו');
    }
  };

  // Analytics
  async function loadAnalytics() {
    const target = document.getElementById('engagementList');
    if (!target) return;
    try {
      const res = await fetch('/api/analytics', { cache: 'no-store' });
      if (!res.ok) throw new Error();
      const data = await res.json();
      const rows = (data.teachings || []).sort((a, b) => b.views - a.views || b.favorites - a.favorites);
      target.innerHTML = rows.length ? rows.map(r => `
        <article class="admin-engagement-row">
          <div><strong>${esc(r.title)}</strong><small style="display:block;color:var(--muted)">${esc(r.section)} · ${esc(r.item)}</small></div>
          <div class="admin-engagement-count"><b>${Number(r.views || 0).toLocaleString('he-IL')}</b><small>צפיות</small></div>
          <div class="admin-engagement-count favorite"><b>${Number(r.favorites || 0).toLocaleString('he-IL')}</b><small>מועדפים</small></div>
        </article>
      `).join('') : '<div class="admin-empty">אין עדיין נתוני צפיות.</div>';
    } catch {
      target.innerHTML = '<div class="admin-empty">נתוני הצפיות אינם זמינים כרגע.</div>';
    }
  }
  loadAnalytics();
  document.getElementById('refreshAnalyticsBtn').onclick = loadAnalytics;

  // Special Events
  function paintEvents() {
    const list = document.getElementById('specialEventList');
    if (!specialEvents.length) {
      list.innerHTML = '<div class="admin-empty">עדיין לא הוגדרו אירועים מיוחדים.</div>';
      return;
    }
    list.innerHTML = specialEvents.map((ev, idx) => {
      const attached = teachings.filter(t => t.section === 'אירועים מיוחדים' && t.item === ev.name).length;
      return `
        <div class="special-event-row">
          <div><strong>${esc(ev.name)}</strong> <small style="color:var(--muted)">· ${attached} דברי תורה</small></div>
          <button type="button" class="admin-tool" data-del-event="${idx}" ${attached ? 'disabled' : ''}>מחיקה</button>
        </div>
      `;
    }).join('');
    list.querySelectorAll('[data-del-event]:not(:disabled)').forEach(btn => {
      btn.onclick = async () => {
        const idx = Number(btn.dataset.delEvent);
        if (!confirm(`למחוק את האירוע „${specialEvents[idx].name}”?`)) return;
        specialEvents.splice(idx, 1);
        books[6].items = specialEvents.map(x => x.name);
        if (await queueDatabaseSave(() => showToast('השמירה נכשלה'))) { showToast('האירוע נמחק'); rerender(); }
      };
    });
  }
  paintEvents();

  document.getElementById('specialEventForm').onsubmit = async e => {
    e.preventDefault();
    const name = document.getElementById('specialEventName').value.trim();
    const date = document.getElementById('specialEventDate').value;
    if (!name) return;
    if (specialEvents.some(x => x.name === name)) { showToast('כבר קיים אירוע בשם זה'); return; }
    specialEvents.push({ name, date });
    books[6].items = specialEvents.map(x => x.name);
    if (await queueDatabaseSave(() => showToast('השמירה נכשלה'))) { showToast('האירוע נוסף'); rerender(); }
  };

  // Scholars / Entities
  function paintEntities() {
    const q = normalizeSearchText(document.getElementById('entitySearch').value);
    const filter = document.getElementById('entityFilter').value;
    const profilesEl = document.getElementById('entityProfiles');
    const candEl = document.getElementById('entityCandidates');

    const entries = Object.entries(scholarProfiles)
      .filter(([, p]) => filter === 'all' || (filter === 'book' && p.kind === 'book') || (filter === 'person' && p.kind !== 'book') || (filter === 'active' && p.enabled === true))
      .filter(([, p]) => !q || normalizeSearchText([p.name, p.bio, ...(p.aliases || [])].join(' ')).includes(q))
      .sort((a, b) => a[1].name.localeCompare(b[1].name, 'he'));

    profilesEl.innerHTML = entries.length ? entries.map(([id, p]) => `
      <article class="entity-row">
        <div>
          <strong>${esc(p.name)}</strong>
          <span class="entity-type-pill">${p.kind === 'book' ? 'ספר' : 'רב'}</span>
          <span class="entity-type-pill">${p.enabled ? 'פעיל' : 'מוסתר'}</span>
        </div>
        <div class="admin-actions">
          <button type="button" data-toggle-e="${esc(id)}">${p.enabled ? 'הסתר' : 'הפעל'}</button>
          <button type="button" data-edit-e="${esc(id)}">עריכה</button>
          <button type="button" class="delete" data-del-e="${esc(id)}">×</button>
        </div>
      </article>
    `).join('') : '<div class="admin-empty">אין ערכים תואמים.</div>';

    profilesEl.querySelectorAll('[data-toggle-e]').forEach(btn => {
      btn.onclick = async () => {
        const p = scholarProfiles[btn.dataset.toggleE];
        p.enabled = !p.enabled;
        await queueDatabaseSave(() => showToast('שמירה נכשלה'));
        paintEntities();
      };
    });
    profilesEl.querySelectorAll('[data-edit-e]').forEach(btn => {
      btn.onclick = () => {
        editingScholarId = btn.dataset.editE;
        const p = scholarProfiles[editingScholarId];
        document.getElementById('entityKind').value = p.kind || 'person';
        document.getElementById('entityName').value = p.name || '';
        document.getElementById('entityBio').value = p.bio || '';
        document.getElementById('entityAliases').value = (p.aliases || []).join(', ');
        document.getElementById('entitySource').value = p.source || '';
        document.getElementById('entityCancelBtn').hidden = false;
      };
    });
    profilesEl.querySelectorAll('[data-del-e]').forEach(btn => {
      btn.onclick = async () => {
        const id = btn.dataset.delE;
        if (!confirm(`למחוק את „${scholarProfiles[id].name}”?`)) return;
        delete scholarProfiles[id];
        candidateCache = null;
        await queueDatabaseSave(() => showToast('שמירה נכשלה'));
        paintEntities();
      };
    });

    if (!candidateCache) candidateCache = discoverEntityCandidates();
    const cands = candidateCache.filter(c => !q || normalizeSearchText(c.name).includes(q)).slice(0, 20);
    candEl.innerHTML = cands.length ? cands.map((c, idx) => `
      <article class="entity-row">
        <div><strong>${esc(c.name)}</strong><small style="display:block;color:var(--muted)">${c.occurrences} אזכורים</small></div>
        <button type="button" class="admin-tool" data-define-c="${idx}">הגדרה</button>
      </article>
    `).join('') : '<div class="admin-empty">לא נמצאו אזכורים חדשים.</div>';

    candEl.querySelectorAll('[data-define-c]').forEach(btn => {
      btn.onclick = () => {
        const c = cands[Number(btn.dataset.defineC)];
        editingScholarId = null;
        document.getElementById('entityKind').value = c.kind || 'person';
        document.getElementById('entityName').value = c.name;
        document.getElementById('entityBio').value = '';
        document.getElementById('entityAliases').value = '';
        document.getElementById('entitySource').value = '';
        document.getElementById('entityCancelBtn').hidden = false;
        document.getElementById('entityName').focus();
      };
    });
  }

  document.getElementById('entitySearch').oninput = paintEntities;
  document.getElementById('entityFilter').onchange = paintEntities;
  document.getElementById('entityCancelBtn').onclick = () => {
    editingScholarId = null;
    document.getElementById('entityForm').reset();
    document.getElementById('entityCancelBtn').hidden = true;
  };

  document.getElementById('entityForm').onsubmit = async e => {
    e.preventDefault();
    const name = document.getElementById('entityName').value.trim();
    if (!name) return;
    const id = editingScholarId || (`entity-${Date.now()}`);
    const aliases = document.getElementById('entityAliases').value.split(/[,،\n]+/).map(x => x.trim()).filter(Boolean);
    scholarProfiles[id] = {
      ...(scholarProfiles[id] || {}),
      name,
      kind: document.getElementById('entityKind').value,
      enabled: true,
      bio: document.getElementById('entityBio').value.trim(),
      aliases,
      source: document.getElementById('entitySource').value.trim(),
    };
    editingScholarId = null;
    candidateCache = null;
    document.getElementById('entityForm').reset();
    document.getElementById('entityCancelBtn').hidden = true;
    await queueDatabaseSave(() => showToast('שמירה נכשלה'));
    showToast('הערך נשמר במילון');
    paintEntities();
  };
  if (panelState.entities) paintEntities();

  // Audio Management
  const audioSection = document.getElementById('audioSection');
  const audioItem = document.getElementById('audioItem');
  const audioTeaching = document.getElementById('audioTeaching');

  function updateAudioItems() {
    const b = books.find(x => x.name === audioSection.value);
    audioItem.innerHTML = (b ? b.items : []).map(x => `<option value="${esc(x)}">${esc(x)}</option>`).join('');
    updateAudioTeachings();
  }
  function updateAudioTeachings() {
    const list = teachings.filter(t => t.section === audioSection.value && t.item === audioItem.value);
    audioTeaching.innerHTML = list.length
      ? list.map(t => `<option value="${esc(storedTeachingKey(t))}">${esc(t.title)}</option>`).join('')
      : '<option value="">אין דברי תורה בפרשה זו</option>';
  }
  audioSection.onchange = updateAudioItems;
  audioItem.onchange = updateAudioTeachings;
  updateAudioItems();

  function paintAudioList() {
    const q = normalizeSearchText(document.getElementById('audioSearch').value);
    const f = document.getElementById('audioFilter').value;
    const rows = sortEntries(teachings, 'order').filter(t => {
      const has = Boolean(getTeachingAudio(t));
      if (f === 'has' && !has) return false;
      if (f === 'missing' && has) return false;
      return !q || normalizeSearchText(`${t.section} ${t.item} ${t.title}`).includes(q);
    });
    const el = document.getElementById('adminAudioList');
    el.innerHTML = rows.length ? rows.map(t => {
      const audio = getTeachingAudio(t);
      const id = esc(storedTeachingKey(t));
      return `
        <article class="admin-audio-row">
          <div>
            <strong>${esc(t.title)}</strong>
            <small style="display:block;color:var(--muted)">${esc(t.section)} · ${esc(t.item)} · ${audio ? `✓ ${esc(audio.label || audio.file)}` : 'ללא הקלטה'}</small>
          </div>
          ${audio ? `<button type="button" class="admin-tool" data-rm-audio="${id}">הסרת שיוך</button>` : ''}
        </article>
      `;
    }).join('') : '<div class="admin-empty">לא נמצאו פריטים.</div>';

    el.querySelectorAll('[data-rm-audio]').forEach(btn => {
      btn.onclick = async () => {
        setAudioMap(databaseAudioMap.filter(x => x.id !== btn.dataset.rmAudio));
        await queueDatabaseSave(() => showToast('שמירה נכשלה'));
        showToast('שיוך ההקלטה הוסר');
        paintAudioList();
      };
    });
  }
  paintAudioList();
  document.getElementById('audioSearch').oninput = paintAudioList;
  document.getElementById('audioFilter').onchange = paintAudioList;

  document.getElementById('audioForm').onsubmit = async e => {
    e.preventDefault();
    const id = audioTeaching.value;
    const file = document.getElementById('audioFile').files?.[0];
    const status = document.getElementById('audioStatus');
    if (!id || !file) return;
    status.textContent = 'מעלה הקלטה…';
    try {
      const res = await fetch(`/api/audio?teaching=${encodeURIComponent(id)}`, {
        method: 'POST',
        headers: { 'Content-Type': file.type || 'audio/mpeg', 'X-Audio-Label': file.name, 'X-Audio-Size': String(file.size) },
        body: file,
      });
      const audio = await res.json();
      if (!res.ok) throw new Error(audio.error || 'העלאה נכשלה');
      setAudioMap([...databaseAudioMap.filter(x => x.id !== audio.id), audio]);
      await queueDatabaseSave(() => showToast('שמירה נכשלה'));
      status.textContent = 'ההקלטה הועלתה ושויכה בהצלחה!';
      document.getElementById('audioForm').reset();
      paintAudioList();
    } catch (err) {
      status.textContent = err.message || 'שגיאה בהעלאה';
    }
  };

  // Teaching Form
  const entrySection = document.getElementById('entrySection');
  const entryItem = document.getElementById('entryItem');
  const entryText = document.getElementById('entryText');
  const entryCount = document.getElementById('entryCount');

  function updateEntryItems(selected) {
    const b = books.find(x => x.name === entrySection.value);
    entryItem.innerHTML = (b ? b.items : []).map(x => `<option value="${esc(x)}">${esc(x)}</option>`).join('');
    if (selected && b?.items.includes(selected)) entryItem.value = selected;
  }
  updateEntryItems(current ? current.item : null);
  entrySection.onchange = () => updateEntryItems(null);

  const updateCount = () => { entryCount.textContent = `${entryText.value.length} תווים`; };
  updateCount();
  entryText.addEventListener('input', updateCount);

  document.getElementById('newTeachingBtn').onclick = () => {
    editingIndex = null;
    rerender();
    const ed = document.getElementById('editorPanel');
    ed.open = true;
    ed.scrollIntoView({ behavior: 'smooth' });
    document.getElementById('entryTitle').focus();
  };

  document.getElementById('cancelEditBtn')?.addEventListener('click', () => {
    editingIndex = null;
    rerender();
  });

  document.getElementById('entryForm').onsubmit = async e => {
    e.preventDefault();
    const title = document.getElementById('entryTitle').value.trim();
    const text = entryText.value.trim();
    const source = document.getElementById('entrySource').value.trim();
    const tags = document.getElementById('entryTags').value.split(/[,،]+/).map(x => x.trim()).filter(Boolean);
    const status = document.getElementById('entrySaveStatus');
    if (!title || !text) return;

    const now = new Date().toISOString();
    const prevEntry = editingIndex === null ? null : teachings[editingIndex];
    const entry = {
      id: prevEntry ? (prevEntry.id || teachingKey(prevEntry)) : (crypto.randomUUID?.() || `teaching-${Date.now()}`),
      section: entrySection.value,
      item: entryItem.value,
      title,
      source,
      tags,
      text,
      createdAt: prevEntry?.createdAt || now,
      updatedAt: now,
    };

    const backup = teachings.slice();
    if (editingIndex === null) teachings.unshift(entry);
    else teachings[editingIndex] = entry;

    status.hidden = false;
    status.className = 'entry-save-status';
    status.textContent = 'שומר בבסיס הנתונים…';

    const ok = await queueDatabaseSave();
    if (!ok) {
      teachings.splice(0, teachings.length, ...backup);
      status.className = 'entry-save-status is-error';
      status.textContent = 'השמירה נכשלה — ודאו שהשרת פועל.';
      return;
    }
    editingIndex = null;
    showToast('דבר התורה נשמר בהצלחה');
    rerender();
  };

  // Teachings List
  function paintAdminList() {
    const q = normalizeSearchText(document.getElementById('adminQuery').value);
    const cat = document.getElementById('adminCategory').value;
    const health = document.getElementById('adminHealth').value;
    const filtered = sortEntries(teachings.filter(t => {
      if (cat !== 'all' && t.section !== cat) return false;
      if (health === 'missing-source' && String(t.source || '').trim()) return false;
      if (health === 'missing-audio' && getTeachingAudio(t)) return false;
      if (health === 'with-audio' && !getTeachingAudio(t)) return false;
      if (!q) return true;
      return normalizeSearchText([t.section, t.item, t.title, t.source, t.text, ...(t.tags || [])].join(' ')).includes(q);
    }), 'order');

    document.getElementById('adminCountLabel').textContent = `${filtered.length} מתוך ${teachings.length}`;
    const listEl = document.getElementById('adminList');
    listEl.innerHTML = filtered.length ? filtered.map(t => {
      const idx = teachings.indexOf(t);
      const snippet = String(t.text || '').replace(/\s+/g, ' ').trim().slice(0, 170);
      return `
        <article class="admin-row">
          <div>
            <div class="admin-row-meta">
              <span>${esc(t.section)}</span>
              <span>${esc(t.item)}</span>
              ${(t.tags || []).map(tag => `<span>#${esc(tag)}</span>`).join('')}
            </div>
            <h4>${esc(t.title)}</h4>
            ${t.source ? `<small style="color:var(--gold)">${esc(t.source)}</small>` : ''}
            <p class="admin-snippet">${esc(snippet)}${snippet.length >= 170 ? '…' : ''}</p>
            ${t.updatedAt ? `<small style="color:var(--muted)">עודכן ${esc(hebrewDate(t.updatedAt.slice(0, 10)))}</small>` : ''}
          </div>
          <div class="admin-actions">
            <button type="button" data-preview="${idx}">תצוגה</button>
            <button type="button" data-edit="${idx}">עריכה</button>
            <button type="button" class="delete" data-del="${idx}">מחיקה</button>
          </div>
        </article>
      `;
    }).join('') : '<div class="admin-empty">לא נמצאו דברי תורה תואמים.</div>';

    listEl.querySelectorAll('[data-preview]').forEach(b => {
      b.onclick = () => {
        const t = teachings[Number(b.dataset.preview)];
        showTeaching(t.section, t.item, t.title);
      };
    });
    listEl.querySelectorAll('[data-edit]').forEach(b => {
      b.onclick = () => {
        editingIndex = Number(b.dataset.edit);
        rerender();
        document.getElementById('editorPanel').scrollIntoView({ behavior: 'smooth' });
      };
    });
    listEl.querySelectorAll('[data-del]').forEach(b => {
      b.onclick = async () => {
        const idx = Number(b.dataset.del);
        if (!confirm(`למחוק את „${teachings[idx].title}”?`)) return;
        teachings.splice(idx, 1);
        await queueDatabaseSave(() => showToast('שמירה נכשלה'));
        showToast('דבר התורה נמחק');
        rerender();
      };
    });
  }
  paintAdminList();
  document.getElementById('adminQuery').oninput = paintAdminList;
  document.getElementById('adminCategory').onchange = paintAdminList;
  document.getElementById('adminHealth').onchange = paintAdminList;

  // Backup & Restore JSON
  document.getElementById('backupBtn').onclick = () => {
    const data = { version: 3, exportedAt: new Date().toISOString(), teachings, events: specialEvents, audio: databaseAudioMap, scholars: scholarProfiles, settings: siteSettings };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `davar-beito-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast('קובץ הגיבוי הורד');
  };

  const fileInput = document.getElementById('backupFileInput');
  document.getElementById('restoreBtn').onclick = () => fileInput.click();
  fileInput.onchange = async e => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      const items = Array.isArray(data) ? data : data.teachings;
      if (!Array.isArray(items) || !items.length) throw new Error('empty');
      if (!confirm(`השחזור יחליף את התוכן הנוכחי (${teachings.length}) בתוכן מהגיבוי (${items.length} דברי תורה). להמשיך?`)) return;
      const next = items.filter(t => t && t.section && t.item && t.title && t.text).map(t => ({
        id: t.id || null, section: String(t.section), item: String(t.item), title: String(t.title),
        source: String(t.source || ''), tags: Array.isArray(t.tags) ? t.tags : [],
        text: String(t.text), createdAt: t.createdAt || null, updatedAt: t.updatedAt || null,
      }));
      teachings.splice(0, teachings.length, ...next);
      if (Array.isArray(data.events)) { specialEvents.splice(0, specialEvents.length, ...data.events); books[6].items = specialEvents.map(x => x.name); }
      if (Array.isArray(data.audio)) setAudioMap(data.audio);
      if (data.scholars && typeof data.scholars === 'object') {
        Object.keys(scholarProfiles).forEach(k => delete scholarProfiles[k]);
        Object.assign(scholarProfiles, data.scholars);
      }
      await queueDatabaseSave(() => showToast('שמירה נכשלה'));
      showToast('הגיבוי שוחזר בהצלחה!');
      rerender();
    } catch {
      showToast('קובץ הגיבוי אינו תקין');
    } finally {
      e.target.value = '';
    }
  };
}
