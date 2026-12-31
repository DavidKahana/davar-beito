import { audioFileName, storedTeachingKey, storageGet, storageSet } from './state.js';

const SPEEDS = [1, 1.25, 1.5, 1.75, 2];
const SLEEP_MODES = [0, 15, 30];

export function formatAudioTime(sec) {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function getAudioProgress(teaching) {
  const id = storedTeachingKey(teaching);
  try {
    return JSON.parse(storageGet(`audioMeta:${id}`, 'null')) || { pos: Number(storageGet(`audioPos:${id}`, '0')) || 0, dur: 0, done: false };
  } catch {
    return { pos: 0, dur: 0, done: false };
  }
}

export function getLastListenedId() {
  return storageGet('divreiTorahLastAudioId', '');
}

class PersistentAudioPlayer {
  constructor() {
    this.audio = new Audio();
    this.audio.preload = 'metadata';
    this.currentId = null;
    this.currentTeaching = null;
    this.queue = [];
    this.queueIndex = -1;
    this.speedIndex = 0;
    this.sleepIndex = 0;
    this.sleepTimer = null;
    this.saveTimer = null;
    this.onOpenTeaching = null;
    this.onToast = null;

    this.dock = document.getElementById('audioDock');
    this.titleEl = document.getElementById('dockTitle');
    this.titleBtn = document.getElementById('dockTitleBtn');
    this.eqEl = document.getElementById('dockEq');
    this.playBtn = document.getElementById('dockPlayPause');
    this.prevBtn = document.getElementById('dockPrev');
    this.nextBtn = document.getElementById('dockNext');
    this.backBtn = document.getElementById('dockBack15');
    this.fwdBtn = document.getElementById('dockFwd15');
    this.speedBtn = document.getElementById('dockSpeed');
    this.sleepBtn = document.getElementById('dockSleep');
    this.closeBtn = document.getElementById('dockClose');
    this.rangeEl = document.getElementById('dockRange');
    this.curEl = document.getElementById('dockCurrent');
    this.durEl = document.getElementById('dockDuration');

    this.bindEvents();
  }

  setCallbacks({ onOpenTeaching, onToast }) {
    this.onOpenTeaching = onOpenTeaching;
    this.onToast = onToast;
  }

  bindEvents() {
    this.playBtn?.addEventListener('click', () => {
      if (this.audio.paused) this.audio.play().catch(() => {});
      else this.audio.pause();
    });

    this.prevBtn?.addEventListener('click', () => this.playRelative(-1));
    this.nextBtn?.addEventListener('click', () => this.playRelative(1));

    this.backBtn?.addEventListener('click', () => {
      this.audio.currentTime = Math.max(0, this.audio.currentTime - 15);
    });

    this.fwdBtn?.addEventListener('click', () => {
      this.audio.currentTime = Math.min(this.audio.duration || Infinity, this.audio.currentTime + 15);
    });

    this.speedBtn?.addEventListener('click', () => {
      this.speedIndex = (this.speedIndex + 1) % SPEEDS.length;
      const rate = SPEEDS[this.speedIndex];
      this.audio.playbackRate = rate;
      this.speedBtn.textContent = `${rate}x`;
      this.onToast?.(`מהירות השמעה: ${rate}x`);
    });

    this.sleepBtn?.addEventListener('click', () => {
      this.sleepIndex = (this.sleepIndex + 1) % SLEEP_MODES.length;
      const mins = SLEEP_MODES[this.sleepIndex];
      clearTimeout(this.sleepTimer);
      if (mins > 0) {
        this.sleepBtn.textContent = `${mins}׳`;
        this.sleepBtn.classList.add('is-active');
        this.sleepTimer = setTimeout(() => {
          this.audio.pause();
          this.sleepIndex = 0;
          this.sleepBtn.textContent = '🌙';
          this.sleepBtn.classList.remove('is-active');
          this.onToast?.('טיימר השינה עצר את ההשמעה');
        }, mins * 60 * 1000);
        this.onToast?.(`טיימר עצירה אוטומטית: ${mins} דקות`);
      } else {
        this.sleepBtn.textContent = '🌙';
        this.sleepBtn.classList.remove('is-active');
        this.onToast?.('טיימר השינה בוטל');
      }
    });

    this.titleBtn?.addEventListener('click', () => {
      if (this.currentTeaching && this.onOpenTeaching) {
        this.onOpenTeaching(this.currentTeaching.section, this.currentTeaching.item, this.currentTeaching.title);
      }
    });

    this.closeBtn?.addEventListener('click', () => {
      this.audio.pause();
      this.dock.hidden = true;
      document.body.classList.remove('has-audio-bar');
      this.syncUI();
    });

    this.rangeEl?.addEventListener('input', () => {
      if (Number.isFinite(this.audio.duration)) {
        this.audio.currentTime = (Number(this.rangeEl.value) / 100) * this.audio.duration;
      }
    });

    this.audio.addEventListener('play', () => {
      this.playBtn.textContent = '⏸';
      this.syncUI();
    });

    this.audio.addEventListener('pause', () => {
      this.playBtn.textContent = '▶';
      this.savePosition();
      this.syncUI();
    });

    this.audio.addEventListener('ended', () => {
      this.playBtn.textContent = '▶';
      this.savePosition(true);
      if (this.queue.length && this.queueIndex >= 0 && this.queueIndex < this.queue.length - 1) {
        this.playRelative(1);
        return;
      }
      this.syncUI();
    });

    this.audio.addEventListener('loadedmetadata', () => {
      this.durEl.textContent = formatAudioTime(this.audio.duration);
      const saved = this.currentTeaching ? getAudioProgress(this.currentTeaching) : { pos: 0 };
      if (saved.pos > 2 && saved.pos < (this.audio.duration - 5) && !saved.done) {
        this.audio.currentTime = saved.pos;
      }
      this.savePosition();
    });

    this.audio.addEventListener('timeupdate', () => {
      this.curEl.textContent = formatAudioTime(this.audio.currentTime);
      if (Number.isFinite(this.audio.duration) && this.audio.duration > 0) {
        const pct = (this.audio.currentTime / this.audio.duration) * 100;
        this.rangeEl.value = String(pct);
      }
      clearTimeout(this.saveTimer);
      this.saveTimer = setTimeout(() => this.savePosition(), 1200);
    });
  }

  playRelative(delta) {
    if (!this.queue.length || this.queueIndex < 0) return;
    const nextIdx = this.queueIndex + delta;
    if (nextIdx >= 0 && nextIdx < this.queue.length) {
      this.queueIndex = nextIdx;
      this.playTeaching(this.queue[nextIdx], this.onToast, this.queue);
    }
  }

  savePosition(forceDone = false) {
    if (!this.currentId || !Number.isFinite(this.audio.currentTime)) return;
    const dur = Number.isFinite(this.audio.duration) ? Math.floor(this.audio.duration) : 0;
    const pos = forceDone ? 0 : Math.floor(this.audio.currentTime);
    const prev = this.currentTeaching ? getAudioProgress(this.currentTeaching) : { done: false };
    const done = forceDone || prev.done || (dur > 20 && pos / dur >= 0.88);
    storageSet(`audioPos:${this.currentId}`, String(pos));
    storageSet(`audioMeta:${this.currentId}`, JSON.stringify({ pos, dur, done }));
  }

  updateMediaSession(teaching) {
    if (!('mediaSession' in navigator)) return;
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: teaching.title,
        artist: `${teaching.section} · ${teaching.item}`,
        album: 'דָּבָר בְּעִתּוֹ',
        artwork: [{ src: './icons/icon-512.png', sizes: '512x512', type: 'image/png' }],
      });
      navigator.mediaSession.setActionHandler('play', () => this.audio.play().catch(() => {}));
      navigator.mediaSession.setActionHandler('pause', () => this.audio.pause());
      navigator.mediaSession.setActionHandler('seekbackward', () => { this.audio.currentTime = Math.max(0, this.audio.currentTime - 15); });
      navigator.mediaSession.setActionHandler('seekforward', () => { this.audio.currentTime = Math.min(this.audio.duration || Infinity, this.audio.currentTime + 15); });
      navigator.mediaSession.setActionHandler('previoustrack', this.queueIndex > 0 ? () => this.playRelative(-1) : null);
      navigator.mediaSession.setActionHandler('nexttrack', (this.queueIndex >= 0 && this.queueIndex < this.queue.length - 1) ? () => this.playRelative(1) : null);
    } catch {}
  }

  playTeaching(teaching, onError, queueList = null) {
    if (Array.isArray(queueList) && queueList.length) {
      this.queue = queueList;
      this.queueIndex = queueList.findIndex(t => storedTeachingKey(t) === storedTeachingKey(teaching));
    }
    const id = storedTeachingKey(teaching);
    if (this.currentId === id && !this.dock.hidden) {
      if (this.audio.paused) this.audio.play().catch(() => {});
      else this.audio.pause();
      return;
    }

    const src = audioFileName(teaching);
    this.currentId = id;
    this.currentTeaching = teaching;
    storageSet('divreiTorahLastAudioId', id);
    this.titleEl.textContent = `${teaching.title} · ${teaching.item}`;
    this.dock.hidden = false;
    document.body.classList.add('has-audio-bar');

    this.audio.onerror = () => {
      if (onError) onError('קובץ ההקלטה עדיין לא זמין עבור דבר תורה זה.');
    };

    this.audio.src = src;
    this.audio.playbackRate = SPEEDS[this.speedIndex];
    this.updateMediaSession(teaching);
    this.audio.play().catch(() => {
      if (onError) onError('לא ניתן להפעיל את ההקלטה כרגע.');
    });
    this.syncUI();
  }

  isPlaying(teaching) {
    return this.currentId === storedTeachingKey(teaching) && !this.audio.paused && !this.dock.hidden;
  }

  syncUI() {
    const isActuallyPlaying = !this.audio.paused && !this.dock.hidden;
    this.eqEl?.classList.toggle('is-playing', isActuallyPlaying);
    if (this.prevBtn) this.prevBtn.disabled = !(this.queue.length > 1 && this.queueIndex > 0);
    if (this.nextBtn) this.nextBtn.disabled = !(this.queue.length > 1 && this.queueIndex >= 0 && this.queueIndex < this.queue.length - 1);

    document.querySelectorAll('[data-play-teaching]').forEach(btn => {
      const active = btn.dataset.playTeaching === this.currentId && isActuallyPlaying;
      btn.textContent = active ? '⏸' : '▶';
      btn.setAttribute('aria-pressed', String(active));
      btn.closest('.episode-row, .teaching-audio-box')?.classList.toggle('is-playing', active);
    });
  }
}

export const audioPlayer = new PersistentAudioPlayer();
