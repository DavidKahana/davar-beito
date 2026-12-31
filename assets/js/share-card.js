let activeTeaching = null;
let activeTheme = 'olive';
let quoteParagraphs = [];
let quoteIndex = 0;

const CARD_THEMES = {
  olive: {
    bg: ['#182d22', '#233e30', '#12221a'],
    glow: 'rgba(228, 204, 152, 0.11)',
    borderOuter: 'rgba(222, 194, 136, 0.62)',
    borderInner: 'rgba(222, 194, 136, 0.24)',
    brand: '#e6cfa0',
    title: '#fbf8f0',
    quote: '#f1ece0',
    muted: '#c2cec4',
    gold: '#dfc48d',
    rule: 'rgba(223, 196, 141, 0.35)',
  },
  parchment: {
    bg: ['#fbf7ee', '#f5ecdb', '#efe3cb'],
    glow: 'rgba(165, 128, 67, 0.08)',
    borderOuter: 'rgba(154, 118, 56, 0.58)',
    borderInner: 'rgba(154, 118, 56, 0.22)',
    brand: '#274234',
    title: '#1b261e',
    quote: '#2b332c',
    muted: '#6d6554',
    gold: '#a37e40',
    rule: 'rgba(163, 126, 64, 0.35)',
  },
  night: {
    bg: ['#101512', '#171f1a', '#0c100e'],
    glow: 'rgba(213, 181, 118, 0.09)',
    borderOuter: 'rgba(213, 181, 118, 0.56)',
    borderInner: 'rgba(213, 181, 118, 0.22)',
    brand: '#d8ba7c',
    title: '#f5f0e5',
    quote: '#e5dfd3',
    muted: '#99a399',
    gold: '#d5b576',
    rule: 'rgba(213, 181, 118, 0.32)',
  },
};

function wrapCanvasText(ctx, text, maxWidth) {
  const words = String(text).replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  const lines = [];
  let line = '';
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (line && ctx.measureText(candidate).width > maxWidth) {
      lines.push(line);
      line = word;
    } else {
      line = candidate;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function drawOrnamentRule(ctx, y, color, width = 260) {
  const cx = 540;
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(cx - width / 2, y);
  ctx.lineTo(cx - 18, y);
  ctx.moveTo(cx + 18, y);
  ctx.lineTo(cx + width / 2, y);
  ctx.stroke();

  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(cx, y - 6);
  ctx.lineTo(cx + 6, y);
  ctx.lineTo(cx, y + 6);
  ctx.lineTo(cx - 6, y);
  ctx.closePath();
  ctx.fill();
}

function drawCornerOrnaments(ctx, pad, color) {
  const s = 22;
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.5;
  const corners = [
    [pad, pad, 1, 1],
    [1080 - pad, pad, -1, 1],
    [pad, 1350 - pad, 1, -1],
    [1080 - pad, 1350 - pad, -1, -1],
  ];
  for (const [x, y, dx, dy] of corners) {
    ctx.beginPath();
    ctx.moveTo(x, y + dy * s);
    ctx.lineTo(x, y);
    ctx.lineTo(x + dx * s, y);
    ctx.stroke();
  }
}

export function drawShareCard() {
  const teaching = activeTeaching;
  const canvas = document.getElementById('shareCardCanvas');
  if (!teaching || !canvas) return;

  const t = CARD_THEMES[activeTheme] || CARD_THEMES.olive;
  const ctx = canvas.getContext('2d');
  const W = 1080, H = 1350;
  canvas.width = W;
  canvas.height = H;
  ctx.direction = 'rtl';
  ctx.textAlign = 'center';

  // Rich atmospheric background
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, t.bg[0]);
  bg.addColorStop(0.5, t.bg[1]);
  bg.addColorStop(1, t.bg[2]);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Subtle warm radial spotlight in center
  const glow = ctx.createRadialGradient(W / 2, H * 0.48, 40, W / 2, H * 0.48, 620);
  glow.addColorStop(0, t.glow);
  glow.addColorStop(1, 'transparent');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);

  // Elegant double architectural frame + corner accents
  ctx.strokeStyle = t.borderOuter;
  ctx.lineWidth = 2;
  ctx.strokeRect(48, 48, W - 96, H - 96);

  ctx.strokeStyle = t.borderInner;
  ctx.lineWidth = 1;
  ctx.strokeRect(62, 62, W - 124, H - 124);

  drawCornerOrnaments(ctx, 48, t.gold);

  // Top Masthead
  ctx.fillStyle = t.gold;
  ctx.font = '600 26px "Frank Ruhl Libre", Georgia, serif';
  ctx.fillText('✦', W / 2, 134);

  ctx.fillStyle = t.brand;
  ctx.font = '700 34px "Frank Ruhl Libre", Georgia, serif';
  ctx.fillText('דָּבָר בְּעִתּוֹ', W / 2, 184);

  ctx.fillStyle = t.muted;
  ctx.font = '500 22px Heebo, Arial, sans-serif';
  ctx.fillText(`${teaching.section}  ·  ${teaching.item}`, W / 2, 224);

  drawOrnamentRule(ctx, 260, t.gold, 220);

  // Teaching Title (centered, balanced 1-3 lines)
  const maxTextW = 790;
  const cleanTitle = String(teaching.title || '').replace(/\s+/g, ' ').trim();
  let titleSize = 56;
  ctx.font = `700 ${titleSize}px "Frank Ruhl Libre", Georgia, serif`;
  let titleLines = wrapCanvasText(ctx, cleanTitle, maxTextW);
  while (titleLines.length > 3 && titleSize > 34) {
    titleSize -= 4;
    ctx.font = `700 ${titleSize}px "Frank Ruhl Libre", Georgia, serif`;
    titleLines = wrapCanvasText(ctx, cleanTitle, maxTextW);
  }
  const shownTitle = titleLines.slice(0, 3);
  if (titleLines.length > 3) shownTitle[2] = `${shownTitle[2].slice(0, -1)}…`;

  let y = 340;
  ctx.fillStyle = t.title;
  const titleLH = Math.round(titleSize * 1.28);
  for (const line of shownTitle) {
    ctx.fillText(line, W / 2, y);
    y += titleLH;
  }

  // Source line
  const source = String(teaching.source || '').trim();
  if (source) {
    ctx.fillStyle = t.gold;
    ctx.font = '500 24px Heebo, Arial, sans-serif';
    ctx.fillText(source, W / 2, y + 12);
    y += 52;
  } else {
    y += 16;
  }

  // Quote Area (dynamically centered vertically between header and footer!)
  const quoteTopBound = y + 36;
  const quoteBottomBound = 1135;
  const availH = quoteBottomBound - quoteTopBound;

  const quote = document.getElementById('shareCardQuote').value.trim() || 'בחרו קטע קצר מתוך דבר התורה';
  let quoteSize = 42;
  let quoteLH = Math.round(quoteSize * 1.56);
  ctx.font = `400 ${quoteSize}px "Frank Ruhl Libre", Georgia, serif`;
  let quoteLines = wrapCanvasText(ctx, quote, maxTextW - 30);

  while (quoteLines.length * quoteLH > availH - 70 && quoteSize > 27) {
    quoteSize -= 2;
    quoteLH = Math.round(quoteSize * 1.54);
    ctx.font = `400 ${quoteSize}px "Frank Ruhl Libre", Georgia, serif`;
    quoteLines = wrapCanvasText(ctx, quote, maxTextW - 30);
  }

  const maxLines = Math.max(1, Math.floor((availH - 70) / quoteLH));
  const shownQuote = quoteLines.slice(0, maxLines);
  if (quoteLines.length > maxLines) shownQuote[maxLines - 1] = `${shownQuote[maxLines - 1].slice(0, -1)}…`;

  const blockH = shownQuote.length * quoteLH;
  const blockTop = quoteTopBound + Math.max(20, (availH - blockH) / 2);

  // Subtle horizontal hairlines framing the quote block
  ctx.strokeStyle = t.rule;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(W / 2 - 120, blockTop - 38);
  ctx.lineTo(W / 2 + 120, blockTop - 38);
  ctx.moveTo(W / 2 - 120, blockTop + blockH + 14);
  ctx.lineTo(W / 2 + 120, blockTop + blockH + 14);
  ctx.stroke();

  ctx.fillStyle = t.quote;
  ctx.font = `400 ${quoteSize}px "Frank Ruhl Libre", Georgia, serif`;
  let qy = blockTop + quoteSize * 0.85;
  for (const line of shownQuote) {
    ctx.fillText(line, W / 2, qy);
    qy += quoteLH;
  }

  // Bottom Footer
  drawOrnamentRule(ctx, 1188, t.rule, 340);
  ctx.fillStyle = t.muted;
  ctx.font = '400 21px Heebo, Arial, sans-serif';
  ctx.fillText('דברי תורה לפרשות השבוע ולמועדים  ·  לקריאה ולהאזנה', W / 2, 1244);
}

function extractCandidateQuotes(teaching) {
  const paras = String(teaching.text || '')
    .split(/\n\s*\n/)
    .map(p => p.replace(/\s+/g, ' ').trim())
    .filter(p => p.length >= 35);
  // Skip first paragraph if it just repeats the title
  const cleanTitle = String(teaching.title || '').slice(0, 18);
  const filtered = paras.filter((p, i) => !(i === 0 && cleanTitle && p.includes(cleanTitle)));
  const pool = filtered.length ? filtered : paras;
  return pool.map(p => (p.length > 235 ? `${p.slice(0, 232).trimEnd()}…` : p));
}

export function openShareCard(teaching) {
  activeTeaching = teaching;
  const dialog = document.getElementById('shareCardDialog');
  const quoteEl = document.getElementById('shareCardQuote');
  if (!teaching || !dialog || !quoteEl) return;

  quoteParagraphs = extractCandidateQuotes(teaching);
  quoteIndex = 0;
  quoteEl.value = quoteParagraphs[0] || teaching.title;
  document.getElementById('shareCardCount').textContent = `${quoteEl.value.length} / 240`;
  document.getElementById('shareCardTitle').textContent = teaching.title;
  dialog.showModal();
  drawShareCard();
  document.fonts.ready.then(drawShareCard);
}

function canvasBlob(canvas) {
  return new Promise((resolve, reject) => canvas.toBlob(b => (b ? resolve(b) : reject(new Error('blob'))), 'image/png'));
}

export function initShareCardDialog(showToast) {
  const quoteEl = document.getElementById('shareCardQuote');
  quoteEl?.addEventListener('input', () => {
    document.getElementById('shareCardCount').textContent = `${quoteEl.value.length} / 240`;
    drawShareCard();
  });

  document.getElementById('cycleShareQuote')?.addEventListener('click', () => {
    if (!quoteParagraphs.length || !quoteEl) return;
    quoteIndex = (quoteIndex + 1) % quoteParagraphs.length;
    quoteEl.value = quoteParagraphs[quoteIndex];
    document.getElementById('shareCardCount').textContent = `${quoteEl.value.length} / 240`;
    drawShareCard();
  });

  document.querySelectorAll('[data-card-theme]').forEach(btn => {
    btn.addEventListener('click', () => {
      activeTheme = btn.dataset.cardTheme;
      document.querySelectorAll('[data-card-theme]').forEach(b => b.setAttribute('aria-pressed', String(b === btn)));
      drawShareCard();
    });
  });

  document.getElementById('downloadShareCard')?.addEventListener('click', async () => {
    try {
      await document.fonts.ready;
      drawShareCard();
      const blob = await canvasBlob(document.getElementById('shareCardCanvas'));
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'davar-beito-card.png';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      showToast('כרטיס הלימוד נשמר כתמונה');
    } catch {
      showToast('לא ניתן ליצור את כרטיס התמונה כרגע');
    }
  });

  document.getElementById('shareCardImage')?.addEventListener('click', async () => {
    try {
      await document.fonts.ready;
      drawShareCard();
      const blob = await canvasBlob(document.getElementById('shareCardCanvas'));
      const file = new File([blob], 'davar-beito-card.png', { type: 'image/png' });
      if (navigator.canShare?.({ files: [file] }) && navigator.share) {
        await navigator.share({ title: activeTeaching?.title || 'דָּבָר בְּעִתּוֹ', text: 'כרטיס לימוד מתוך דבר בעתו', files: [file] });
      } else {
        document.getElementById('downloadShareCard').click();
      }
    } catch (err) {
      if (err.name !== 'AbortError') showToast('השיתוף אינו זמין בדפדפן זה — אפשר לשמור כתמונה');
    }
  });
}
