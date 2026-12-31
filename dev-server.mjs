import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 4173);
const DATA_DIR = path.join(__dirname, "local-data");
const DB_FILE = path.join(DATA_DIR, "database.json");
const ANALYTICS_FILE = path.join(DATA_DIR, "analytics.json");
const AUDIO_DIR = path.join(__dirname, "audio");

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(AUDIO_DIR, { recursive: true });

const SAMPLE_STATE = {
  version: 1,
  teachings: [
    {
      id: "sample-bereshit-1",
      section: "בראשית",
      item: "בראשית",
      title: "אור ראשון שנגנז לצדיקים",
      source: "(בראשית א, ג–ד)",
      tags: ["אמונה", "אור ותורה", "בריאה"],
      createdAt: "2026-10-12T08:00:00.000Z",
      updatedAt: "2026-12-18T10:00:00.000Z",
      text: "״וַיֹּאמֶר אֱלֹהִים יְהִי אוֹר וַיְהִי אוֹר. וַיַּרְא אֱלֹהִים אֶת הָאוֹר כִּי טוֹב״.\n\nמובא ברש״י על פי דברי חז״ל במסכת חגיגה שראה הקדוש ברוך הוא שאין העולם כדאי להשתמש באור הגנוז של שבעת ימי בראשית, ועמד וגנזו לצדיקים לעתיד לבוא.\n\nושואל בעל השפת אמת: היכן נגנז אותו אור מופלא? ומבאר שנגנז בתורה עצמה. בכל פעם שאדם יושב ועוסק בדברי תורה לשמה, מאיר עליו ניצוץ מאותו אור ראשון שברא הקדוש ברוך הוא ביום הראשון, ומאיר לו את דרכו גם בזמנים של הסתר.\n\nמכאן למדנו שאין האור הגנוז רק הבטחה לעתיד רחוק, אלא מתנה שניתן לגלותה כבר היום — בפסוק, במדרש ובמעשה טוב של יום יום."
    },
    {
      id: "sample-lech-lecha-1",
      section: "בראשית",
      item: "לך לך",
      title: "לך לך — המסע פנימה אל עצמך",
      source: "(בראשית יב, א)",
      tags: ["מוסר", "אמונה", "עבודת המידות"],
      createdAt: "2026-10-25T08:00:00.000Z",
      updatedAt: "2026-12-15T10:00:00.000Z",
      text: "״וַיֹּאמֶר ה׳ אֶל אַבְרָם לֶךְ לְךָ מֵאַרְצְךָ וּמִמּוֹלַדְתְּךָ וּמִבֵּית אָבִיךָ״.\n\nמפרש רש״י: ״לך לך — להנאתך ולטובתך״. ותמהו המפרשים: מדוע נזקקה התורה להדגיש כבר בציווי הראשון שהיציאה מן המוכר היא לטובתו של אברהם?\n\nבספר חובות הלבבות וברבים מגדולי המוסר ביארו כי האדם מטבעו נאחז בהרגלים ובסביבה המוכרת, ולעיתים דווקא ההרגל הוא המסתיר ממנו את כוחות הנפש הגנוזים בו. הציווי ״לך לך״ משמעו: לך אל עצמך, אל השליחות האמיתית שלך.\n\nכל שינוי מבורך בחיים מתחיל בצעד אחד של אמון — לצאת מעט מן ההרגל כדי לגלות קומה חדשה של אמונה וצמיחה."
    },
    {
      id: "sample-miketz-1",
      section: "בראשית",
      item: "מקץ",
      title: "מקץ שנתיים ימים — ישועת ה׳ כהרף עין",
      source: "(בראשית מא, א)",
      tags: ["ביטחון", "אמונה", "השגחה"],
      createdAt: "2026-12-10T08:00:00.000Z",
      updatedAt: "2026-12-20T09:00:00.000Z",
      text: "״וַיְהִי מִקֵּץ שְׁנָתַיִם יָמִים וּפַרְעֹה חֹלֵם״.\n\nבבוקר אחד יוצא יוסף מן הבור, מתגלח ומחליף שמלותיו, ובו ביום מתמנה למשנה למלך מצרים. מדגיש הרמב״ן כי ההשגחה העליונה סובבה כל פרט — החלום, שכחת שר המשקים ושנתיים של המתנה — בדיוק עד לרגע שבו הכל הבשיל.\n\nוהחיד״א מוסיף רמז יפה: ״מקץ״ — כשמגיע הקץ והגבול שקבע הקדוש ברוך הוא, אין שום מניעה בעולם שיכולה לעכב את הישועה אפילו רגע אחד.\n\nזהו יסוד הביטחון: גם כשהדרך נראית ארוכה וחסומה, השעה של הישועה מתבשלת מאחורי הקלעים, ובבוא עתה היא מאירה בבת אחת."
    },
    {
      id: "sample-shemot-1",
      section: "שמות",
      item: "שמות",
      title: "הסנה בוער באש ואיננו אוכל",
      source: "(שמות ג, ב)",
      tags: ["תפילה", "ענווה", "עם ישראל"],
      createdAt: "2026-11-10T08:00:00.000Z",
      updatedAt: "2026-12-14T11:00:00.000Z",
      text: "״וְהִנֵּה הַסְּנֶה בֹּעֵר בָּאֵשׁ וְהַסְּנֶה אֵינֶנּוּ אֻכָּל״.\n\nמדוע נגלה הקדוש ברוך הוא למשה רבנו דווקא מתוך הסנה הנמוך והקוצני ולא מתוך ארז גבוה ומרשים? מביא רש״י את דברי המדרש: ״עמו אנכי בצרה״ — להראות שגם בשפל ובצרה השכינה שורה עמנו.\n\nוביאר המהר״ל מפראג כי הסנה מסמל את ענוותו של עם ישראל: דווקא מי שאינו מתגאה בכוחו העצמי, מסוגל לשאת בתוכו את אש הקדושה מבלי להישרף ומבלי להתבטל."
    },
    {
      id: "sample-chanukah-1",
      section: "חגים ומועדים",
      item: "חנוכה",
      title: "מעט מן האור דוחה הרבה מן החושך",
      source: "(שבת כא ע״ב)",
      tags: ["אור ותורה", "מוסר", "שמחה"],
      createdAt: "2026-12-01T08:00:00.000Z",
      updatedAt: "2026-12-19T12:00:00.000Z",
      text: "מצוות נר חנוכה היא ״נר איש וביתו״, והמהדרין מן המהדרין מוסיפים והולכים מיום ליום.\n\nכתב בספר חובות הלבבות כי האדם אינו נדרש לגרש את כל החושך שבעולם בבת אחת; די לו שידליק נר אחד קטן של אמת, של חסד ושל תורה בפתח ביתו, והחושך נסוג מאליו.\n\nוהתוספת של עוד נר בכל ערב מלמדת יסוד גדול בעבודת ה׳: לא להסתפק באור של אתמול, אלא להוסיף בכל יום עוד מעט אור, עוד מילה טובה ועוד לימוד."
    }
  ],
  audio: [],
  events: [
    { name: "שבת חתן", date: "" },
    { name: "סיום מסכת", date: "" }
  ],
  scholars: {
    rashi: {
      name: "רש״י",
      kind: "person",
      enabled: true,
      bio: "רבי שלמה יצחקי (1040–1105), מגדולי מפרשי המקרא והתלמוד בכל הדורות. פירושו לתורה משלב פשט מדויק עם מדרשי חז״ל ומהווה יסוד ללימוד הפרשה בכל תפוצות ישראל.",
      aliases: ["רש\"י", "רשי"],
      source: "https://he.wikipedia.org/wiki/%D7%A8%D7%A9%22%D7%99",
      sourceLabel: "ויקיפדיה"
    },
    ramban: {
      name: "הרמב״ן",
      kind: "person",
      enabled: true,
      bio: "רבי משה בן נחמן (1194–1270), מגדולי חכמי ספרד בראשונים — פוסק, פרשן, מקובל ורופא. פירושו לתורה מעמיק ברעיונות היסוד של האמונה וההשגחה.",
      aliases: ["רמב\"ן", "הרמב\"ן", "רמב״ן"],
      source: "https://he.wikipedia.org/wiki/%D7%A8%D7%9E%D7%91%22%D7%9F",
      sourceLabel: "ויקיפדיה"
    },
    maharal: {
      name: "המהר״ל מפראג",
      kind: "person",
      enabled: true,
      bio: "רבי יהודה ליווא בן בצלאל (1525–1609), מגדולי ההוגים והפוסקים באשכנז. חיבר שורה ארוכה של ספרים במחשבת ישראל, אגדה ופירוש על רש״י (גור אריה).",
      aliases: ["מהר״ל", "המהר״ל", "מהר\"ל"],
      source: "https://he.wikipedia.org/wiki/%D7%94%D7%9E%D7%94%D7%A8%22%D7%9C_%D7%9E%D7%A4%D7%A8%D7%90%D7%92",
      sourceLabel: "ויקיפדיה"
    },
    chida: {
      name: "החיד״א",
      kind: "person",
      enabled: true,
      bio: "רבי חיים יוסף דוד אזולאי (1724–1806), מגדולי חכמי ירושלים, פוסק, ביבליוגרף ומחבר עשרות ספרים בתורה, הלכה ואגדה.",
      aliases: ["חיד״א", "החיד\"א", "חיד\"א"],
      source: "https://he.wikipedia.org/wiki/%D7%97%D7%99%D7%99%D7%9D_%D7%99%D7%95%D7%A1%D7%A3_%D7%93%D7%95%D7%93_%D7%90%D7%96%D7%95%D7%9C%D7%90%D7%99",
      sourceLabel: "ויקיפדיה"
    },
    sfatEmet: {
      name: "בעל השפת אמת",
      kind: "person",
      enabled: true,
      bio: "רבי יהודה אריה ליב אלתר (1847–1905), האדמו״ר מגור. ספרו ״שפת אמת״ על התורה והמועדים הוא מנכסי צאן ברזל של המחשבה החסידית.",
      aliases: ["השפת אמת", "שפת אמת"],
      source: "https://he.wikipedia.org/wiki/%D7%99%D7%94%D7%95%D7%93%D7%94_%D7%90%D7%A8%D7%99%D7%94_%D7%9C%D7%99%D7%91_%D7%90%D7%9C%D7%AA%D7%A8",
      sourceLabel: "ויקיפדיה"
    },
    bookChovotHaLevavot: {
      name: "חובות הלבבות",
      kind: "book",
      author: "רבנו בחיי אבן פקודה",
      enabled: true,
      bio: "ספר מוסר ומחשבה יסודי שנכתב במאה ה־11 בספרד, ועוסק בתיקון המידות, הייחוד, הביטחון ואהבת ה׳.",
      aliases: ["חובות הלבבות"],
      source: "https://he.wikipedia.org/wiki/%D7%97%D7%95%D7%91%D7%95%D7%AA_%D7%94%D7%9C%D7%91%D7%91%D7%95%D7%AA",
      sourceLabel: "ויקיפדיה"
    }
  }
};

function readState() {
  if (!fs.existsSync(DB_FILE)) {
    fs.writeFileSync(DB_FILE, JSON.stringify(SAMPLE_STATE, null, 2), "utf8");
    return structuredClone(SAMPLE_STATE);
  }
  try {
    return JSON.parse(fs.readFileSync(DB_FILE, "utf8"));
  } catch {
    return structuredClone(SAMPLE_STATE);
  }
}

function writeState(state) {
  fs.writeFileSync(DB_FILE, JSON.stringify(state, null, 2), "utf8");
}

function readAnalytics() {
  if (!fs.existsSync(ANALYTICS_FILE)) return { views: {}, favorites: {} };
  try { return JSON.parse(fs.readFileSync(ANALYTICS_FILE, "utf8")); }
  catch { return { views: {}, favorites: {} }; }
}

function writeAnalytics(data) {
  fs.writeFileSync(ANALYTICS_FILE, JSON.stringify(data, null, 2), "utf8");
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
  const ext = audioExtension(mime);
  const hash = Array.from(new TextEncoder().encode(id)).reduce((h, v) => Math.imul(h ^ v, 16777619) >>> 0, 2166136261);
  return `torah-${hash.toString(16).padStart(8, "0")}.${ext}`;
}

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".wav": "audio/wav",
  ".mp3": "audio/mpeg",
  ".m4a": "audio/mp4",
  ".ogg": "audio/ogg",
  ".webm": "audio/webm",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
};

function sendJson(res, data, status = 200) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(data));
}

function readBody(req, limit = 80 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on("data", chunk => {
      total += chunk.length;
      if (total > limit) { reject(new Error("Payload too large")); req.destroy(); return; }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || `127.0.0.1:${PORT}`}`);
  const pathname = decodeURIComponent(url.pathname);

  if (pathname === "/admin" || pathname === "/admin/") {
    res.writeHead(302, { Location: "/#admin", "Cache-Control": "no-store" });
    res.end();
    return;
  }
  if (pathname === "/admin/logout") {
    res.writeHead(302, { Location: "/", "Cache-Control": "no-store" });
    res.end();
    return;
  }

  if (pathname === "/api/health" || pathname === "/api/auth-check") {
    sendJson(res, { ok: true, local: true });
    return;
  }

  if (pathname === "/api/database.js") {
    const state = readState();
    res.writeHead(200, { "Content-Type": "application/javascript; charset=utf-8", "Cache-Control": "no-store" });
    res.end(`window.SITE_DATABASE=${JSON.stringify(state).replace(/</g, "\\u003c")};`);
    return;
  }

  if (pathname === "/api/database" || pathname === "/api/database.json") {
    if (req.method === "GET") {
      sendJson(res, readState());
      return;
    }
    if (req.method === "POST") {
      try {
        const raw = await readBody(req);
        const payload = JSON.parse(raw.toString("utf8"));
        if (!payload || !Array.isArray(payload.teachings) || !Array.isArray(payload.events) || !payload.scholars) {
          sendJson(res, { error: "מבנה הנתונים לא תקין" }, 400);
          return;
        }
        payload.version = 1;
        writeState(payload);
        sendJson(res, payload);
      } catch (err) {
        sendJson(res, { error: err.message || "שגיאה בשמירת הנתונים" }, 400);
      }
      return;
    }
  }

  if (pathname === "/api/audio" && req.method === "POST") {
    try {
      const id = url.searchParams.get("teaching") || "";
      const state = readState();
      const teaching = (state.teachings || []).find(t => (t.id || teachingId(t)) === id);
      if (!teaching) { sendJson(res, { error: "דבר התורה לא נמצא" }, 404); return; }
      const mime = req.headers["content-type"] || "audio/mpeg";
      const key = audioKey(id, mime);
      const label = String(req.headers["x-audio-label"] || key).slice(0, 180);
      const buffer = await readBody(req, 30 * 1024 * 1024);
      fs.writeFileSync(path.join(AUDIO_DIR, key), buffer);
      sendJson(res, { id, section: teaching.section, item: teaching.item, title: teaching.title, label, file: key, mime });
    } catch (err) {
      sendJson(res, { error: err.message || "העלאת ההקלטה נכשלה" }, 400);
    }
    return;
  }

  if (pathname === "/api/analytics") {
    const state = readState();
    const analytics = readAnalytics();
    sendJson(res, {
      teachings: (state.teachings || []).map(t => {
        const id = t.id || teachingId(t);
        return {
          id,
          section: t.section,
          item: t.item,
          title: t.title,
          views: analytics.views[id] || 0,
          favorites: Array.isArray(analytics.favorites[id]) ? analytics.favorites[id].length : 0,
        };
      }),
    });
    return;
  }

  if (pathname === "/api/engagement" && req.method === "POST") {
    try {
      const payload = JSON.parse((await readBody(req, 8192)).toString("utf8"));
      const analytics = readAnalytics();
      const id = String(payload.teaching || "");
      const visitor = String(payload.visitor || "");
      if (payload.action === "view") {
        analytics.views[id] = (analytics.views[id] || 0) + 1;
      } else if (payload.action === "favorite") {
        const list = new Set(analytics.favorites[id] || []);
        list.add(visitor);
        analytics.favorites[id] = [...list];
      } else if (payload.action === "unfavorite") {
        analytics.favorites[id] = (analytics.favorites[id] || []).filter(v => v !== visitor);
      }
      writeAnalytics(analytics);
      sendJson(res, { ok: true });
    } catch {
      sendJson(res, { error: "שגיאה" }, 400);
    }
    return;
  }

  // Static files + Range support for audio
  const safePath = path.normalize(pathname === "/" ? "/index.html" : pathname).replace(/^(\.\.[/\\])+/, "");
  const fullPath = path.join(__dirname, safePath);
  if (!fullPath.startsWith(__dirname) || !fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Not found");
    return;
  }

  const ext = path.extname(fullPath).toLowerCase();
  const contentType = MIME[ext] || "application/octet-stream";
  const stat = fs.statSync(fullPath);

  if (req.headers.range) {
    const match = /bytes=(\d*)-(\d*)/.exec(req.headers.range);
    if (match) {
      const start = match[1] ? Number(match[1]) : 0;
      const end = match[2] ? Math.min(Number(match[2]), stat.size - 1) : stat.size - 1;
      if (start <= end && start < stat.size) {
        res.writeHead(206, {
          "Content-Type": contentType,
          "Accept-Ranges": "bytes",
          "Content-Range": `bytes ${start}-${end}/${stat.size}`,
          "Content-Length": String(end - start + 1),
        });
        fs.createReadStream(fullPath, { start, end }).pipe(res);
        return;
      }
    }
  }

  const noCache = [".html", ".css", ".js", ".mjs"].includes(ext);
  res.writeHead(200, {
    "Content-Type": contentType,
    "Content-Length": String(stat.size),
    "Accept-Ranges": "bytes",
    ...(noCache ? { "Cache-Control": "no-store" } : {}),
  });
  if (req.method === "HEAD") { res.end(); return; }
  fs.createReadStream(fullPath).pipe(res);
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`Davar Beito local server running at http://127.0.0.1:${PORT}`);
});
