/* ── mobile.js — phone (portrait) layout ───────────────────────────
 * Active while <html> carries the class "m", i.e. while the viewport
 * matches window.__MOBILE_MQ (set in index.html <head> so the very
 * first paint is already right). On every other screen this file only
 * builds a few hidden elements — the desktop UI is untouched.
 *
 * Why a different time control: the desktop ruler lays 14 000 years
 * across the screen width. On a 390 px phone that is ~35 years per
 * pixel — a 100-year window is a ~10 px sliver whose edge grab-zones
 * overlap, so it cannot be dragged, resized or read. The phone gets
 * three layers instead, all driving the same Timeline model
 * (timeline.center / timeline.width):
 *
 *  1. Overview bar — the whole history on the era-stretched scale.
 *     Slide along it to cross millennia; tap to jump.
 *  2. Time tape — the golden window is a FIXED lens in the middle and
 *     the tape scrolls under it: drag, flick (momentum), tap a year to
 *     go there, tap a coloured bar to open that entry. The tape scale
 *     always follows the window width, so precision is the same at 10
 *     or 2000 years. Pinch the tape to narrow / widen the window.
 *  3. "Go to a year" sheet — tap the big year in the header: type a
 *     year (BC/AD), pick a window span or a whole period.
 *
 * Plus: one-row header (🔍 / 📋 / ☰), the toolbar as a dropdown, the
 * popup as a bottom sheet, and map fly-tos that keep the pin above it.
 * ───────────────────────────────────────────────────────────────── */
(function () {
  'use strict';

  const A = window.__atlas;
  if (!A) return;
  const { timeline: tl, map, S } = A;
  const $ = (id) => document.getElementById(id);
  const t = (k, p) => I18N.t(k, p);
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
  const root = document.documentElement;
  const MQ = matchMedia(window.__MOBILE_MQ || '(max-width: 700px) and (orientation: portrait)');
  const isM = () => root.classList.contains('m');
  const ERAS = Timeline.ERAS;
  const capture = (el, id) => { try { el.setPointerCapture(id); } catch (e) { /* synthetic / dead pointer */ } };

  /* nice ruler step: the smallest "round" number of years ≥ want */
  const STEPS = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 2500, 5000];
  const niceStep = (want) => STEPS.find(s => s >= want) || 10000;

  /* entries sorted by start year — cached, invalidated by editor edits */
  let sorted = null, sortedRev = -1;
  function sortedEntries() {
    const rev = HIST_DATA.rev || 0;
    if (!sorted || sortedRev !== rev || sorted.length !== tl.entries.length) {
      sorted = [...tl.entries].sort((a, b) => a.y0 - b.y0);
      sortedRev = rev;
    }
    return sorted;
  }

  function sizeCanvas(cv, H) {
    const W = cv.parentElement.clientWidth;
    const dpr = window.devicePixelRatio || 1;
    cv.width = Math.max(1, Math.round(W * dpr));
    cv.height = Math.round(H * dpr);
    cv.style.height = H + 'px';
    const ctx = cv.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return W;
  }

  /* pause playback the moment the user grabs time by hand */
  const pausePlay = () => { if (S.playing) A.togglePlay(); };

  /* ══ DOM ═════════════════════════════════════════════════════════ */

  const hbtns = document.createElement('div');
  hbtns.className = 'm-hbtns m-only';
  hbtns.innerHTML =
    `<button id="mSearchBtn" class="iconbtn" data-i18n-title="mSearchTitle">🔍</button>` +
    `<button id="mListBtn" class="iconbtn" data-i18n-title="mListTitle">📋</button>` +
    `<button id="mMenuBtn" class="iconbtn" data-i18n-title="mMenuTitle">☰</button>`;
  $('topbar').appendChild(hbtns);

  const mt = document.createElement('div');
  mt.id = 'mtime';
  mt.className = 'm-only';
  mt.innerHTML =
    `<div class="m-cvwrap"><canvas id="mOverview"></canvas></div>` +
    `<div class="m-cvwrap"><canvas id="mTape"></canvas></div>` +
    `<div id="mCtl">
       <button id="mPrev" data-i18n-title="btnPrevTitle">⏪</button>
       <button id="mPlay" data-i18n-title="btnPlayTitle">▶</button>
       <button id="mNext" data-i18n-title="btnNextTitle">⏩</button>
       <span class="m-span">
         <button id="mNarrow" data-i18n-title="btnNarrowerTitle">−</button>
         <button id="mSpan" data-i18n-title="mSpanRow"></button>
         <button id="mWide" data-i18n-title="btnWiderTitle">＋</button>
       </span>
       <button id="mSpeed" data-i18n-title="btnSpeedTitle"></button>
     </div>`;
  $('timebar').appendChild(mt);

  const jump = document.createElement('div');
  jump.id = 'mJump';
  jump.innerHTML =
    `<div class="mj-card">
       <div class="mj-head"><b data-i18n="mJumpTitle"></b>
         <button id="mjClose" class="pp-x" data-i18n-title="closeTitle">×</button></div>
       <div class="mj-year">
         <input id="mjYear" type="text" inputmode="numeric" autocomplete="off" spellcheck="false"
                maxlength="6" data-i18n-placeholder="mYearPh">
         <div class="mj-seg"><button data-e="bc" data-i18n="mBC"></button><button data-e="ad" data-i18n="mAD"></button></div>
         <button id="mjGo" class="mj-go" data-i18n="mGo"></button>
       </div>
       <div class="mj-lbl" data-i18n="mSpanRow"></div>
       <div class="mj-chips" id="mjSpans"></div>
       <div class="mj-lbl" data-i18n="mEraRow"></div>
       <div class="mj-chips" id="mjEras"></div>
     </div>`;
  document.body.appendChild(jump);

  // first fill of the static labels — later language switches are applied
  // to them by I18N.setLang() like everything else in the document
  function i18nFill(el) {
    el.querySelectorAll('[data-i18n]').forEach(n => { n.textContent = t(n.dataset.i18n); });
    el.querySelectorAll('[data-i18n-title]').forEach(n => { n.title = t(n.dataset.i18nTitle); });
    el.querySelectorAll('[data-i18n-placeholder]').forEach(n => { n.placeholder = t(n.dataset.i18nPlaceholder); });
  }
  [hbtns, mt, jump].forEach(i18nFill);

  /* ══ time tape (fine control) ════════════════════════════════════ */

  class Tape {
    constructor(cv) {
      this.cv = cv;
      this.ctx = cv.getContext('2d');
      this.H = 80;
      this.W = 0;
      this._bars = [];
      this._ptrs = new Map();
      this._drag = null;
      this._pinch = null;
      this._afterPinch = false;
      this._fling = 0;
      this._flingV = 0;
      this._bind();
    }

    get winPx() { return Math.max(110, Math.round(this.W * 0.44)); }   // the fixed lens
    get ppy() { return this.winPx / tl.width; }                         // px per year
    xOf(y) { return this.W / 2 + (y - tl.center) * this.ppy; }
    yearAt(x) { return tl.center + (x - this.W / 2) / this.ppy; }

    resize() { this.W = sizeCanvas(this.cv, this.H); this.draw(); }

    draw() {
      const ctx = this.ctx, W = this.W, H = this.H;
      if (!W) return;
      const y0v = this.yearAt(0), y1v = this.yearAt(W);
      ctx.clearRect(0, 0, W, H);
      ctx.fillStyle = '#0a0f17';
      ctx.fillRect(0, 0, W, H);

      /* era tints with sticky names */
      ctx.textBaseline = 'middle';
      ctx.font = '600 9px system-ui, sans-serif';
      ctx.textAlign = 'left';
      for (const era of ERAS) {
        if (era.y1 < y0v || era.y0 > y1v) continue;
        const x0 = this.xOf(era.y0), x1 = this.xOf(era.y1);
        const a = Math.max(0, x0), b = Math.min(W, x1);
        ctx.fillStyle = era.color + '2a';
        ctx.fillRect(a, 0, b - a, H);
        if (x0 >= 0 && x0 <= W) { ctx.fillStyle = era.color + 'aa'; ctx.fillRect(x0, 0, 1.5, H); }
        const label = t('era_' + era.key);
        const lx = Math.max(x0 + 6, 6);
        if (lx + ctx.measureText(label).width < x1 - 4) {
          ctx.fillStyle = era.color + 'ee';
          ctx.fillText(label, lx, 8);
        }
      }
      /* beyond the dataset bounds */
      ctx.fillStyle = 'rgba(0,0,0,.55)';
      if (y0v < tl.minYear) ctx.fillRect(0, 0, this.xOf(tl.minYear), H);
      if (y1v > tl.maxYear) { const x = this.xOf(tl.maxYear); ctx.fillRect(x, 0, W - x, H); }

      /* event ribbon — real time scale, so every bar is tappable */
      const RT = 18, LANE = 6, NL = 6;
      const ws = tl.winStart, we = tl.winEnd;
      const lanes = [];
      this._bars.length = 0;
      for (const en of sortedEntries()) {
        if (en.y0 > y1v) break;                           // sorted: nothing later is visible
        if (en.y1 < y0v || !I18N.visibleInLang(en)) continue;
        let x0 = Math.max(-4, this.xOf(Math.max(en.y0, tl.minYear)));
        let x1 = Math.min(W + 4, this.xOf(Math.min(en.y1, tl.maxYear)));
        x1 = Math.max(x1, x0 + 3);
        let lane = lanes.findIndex(end => end + 3 < x0);
        if (lane === -1) lane = lanes.length;
        if (lane >= NL) lane %= NL;
        lanes[lane] = x1;
        const yy = RT + lane * LANE;
        const cat = HIST_DATA.CATS[en.cat];
        const inWin = en.y1 >= ws && en.y0 <= we;
        ctx.globalAlpha = inWin ? 0.95 : 0.32;
        ctx.fillStyle = cat ? cat.color : '#888';
        if (en.t === 'p') {
          ctx.fillRect(x0, yy + 0.5, x1 - x0, 3);
          if (en.y0 >= y0v) { ctx.fillStyle = '#ffe9b0'; ctx.fillRect(x0, yy - 0.5, 1.5, 5); }
        } else {
          ctx.fillRect(x0, yy, x1 - x0, 4);
        }
        if (S.selected === en) {
          ctx.globalAlpha = 1;
          ctx.strokeStyle = '#fff';
          ctx.lineWidth = 1;
          ctx.strokeRect(x0 - 1.5, yy - 1.5, x1 - x0 + 3, 7);
        }
        ctx.globalAlpha = 1;
        this._bars.push({ x0, x1, y: yy + 2, entry: en });
      }

      /* the lens: dim outside, golden inside, centre needle */
      const wp = this.winPx, lx0 = W / 2 - wp / 2, lx1 = W / 2 + wp / 2;
      ctx.fillStyle = 'rgba(6,9,14,.38)';
      ctx.fillRect(0, 0, lx0, H);
      ctx.fillRect(lx1, 0, W - lx1, H);
      const g = ctx.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, 'rgba(232,182,76,.07)');
      g.addColorStop(1, 'rgba(232,182,76,.22)');
      ctx.fillStyle = g;
      ctx.fillRect(lx0, 0, wp, H);
      ctx.fillStyle = 'rgba(232,182,76,.9)';
      for (const x of [lx0, lx1]) ctx.fillRect(x - 1, 0, 2, H);
      ctx.fillRect(lx0 - 1, 0, 9, 2); ctx.fillRect(lx1 - 8, 0, 9, 2);
      ctx.fillRect(lx0 - 1, H - 2, 9, 2); ctx.fillRect(lx1 - 8, H - 2, 9, 2);
      ctx.fillStyle = 'rgba(255,217,122,.95)';
      ctx.fillRect(W / 2 - 0.75, 14, 1.5, H - 34);

      /* ruler */
      const ppy = this.ppy, RY = H - 22;
      const step = niceStep(72 / ppy);
      const minor = step >= 5 ? step / 5 : step >= 2 ? 1 : 0;
      ctx.fillStyle = 'rgba(255,255,255,.18)';
      if (minor) for (let y = Math.ceil(y0v / minor) * minor; y <= y1v; y += minor)
        ctx.fillRect(this.xOf(y), RY, 1, 3);
      ctx.font = '10px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      let lastR = -1e9;
      for (let y = Math.ceil(y0v / step) * step; y <= y1v; y += step) {
        const x = this.xOf(y);
        ctx.fillStyle = 'rgba(255,255,255,.45)';
        ctx.fillRect(x, RY, 1, 6);
        const s = fmtYear(y), w = ctx.measureText(s).width;
        if (x - w / 2 > lastR + 8 && x - w / 2 > 2 && x + w / 2 < W - 2) {
          ctx.fillStyle = 'rgba(255,255,255,.78)';
          ctx.fillText(s, x, H - 5);
          lastR = x + w / 2;
        }
      }

      /* soft edges */
      for (const [x, dir] of [[0, 1], [W, -1]]) {
        const gr = ctx.createLinearGradient(x, 0, x + dir * 20, 0);
        gr.addColorStop(0, 'rgba(10,15,23,1)');
        gr.addColorStop(1, 'rgba(10,15,23,0)');
        ctx.fillStyle = gr;
        ctx.fillRect(dir > 0 ? 0 : W - 20, 0, 20, H);
      }
    }

    /* ── interaction ── */

    _bind() {
      const cv = this.cv;
      cv.addEventListener('pointerdown', (ev) => {
        ev.preventDefault();
        const carry = this.stopFling();
        pausePlay();
        this._ptrs.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
        capture(cv, ev.pointerId);
        if (this._ptrs.size === 2) {                       // second finger → pinch the window span
          const [a, b] = [...this._ptrs.values()];
          this._pinch = { d0: Math.max(20, Math.abs(a.x - b.x)), w0: tl.width };
          this._drag = null;
          return;
        }
        if (this._ptrs.size > 2) return;
        this._afterPinch = false;
        const now = performance.now();
        this._drag = { x0: ev.clientX, y0: ev.clientY, lastX: ev.clientX, t0: now,
                       moved: false, carry, samples: [{ x: ev.clientX, t: now }] };
      });

      cv.addEventListener('pointermove', (ev) => {
        if (!this._ptrs.has(ev.pointerId)) return;
        this._ptrs.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
        if (this._pinch && this._ptrs.size >= 2) {
          const [a, b] = [...this._ptrs.values()];
          const d = Math.max(20, Math.abs(a.x - b.x));
          // spread the fingers = zoom into time = narrower window
          tl.setWindow(tl.center, this._pinch.w0 * this._pinch.d0 / d);
          return;
        }
        const d = this._drag;
        if (!d || this._afterPinch) return;
        if (!d.moved && Math.abs(ev.clientX - d.x0) < 7) return;
        d.moved = true;
        const dx = ev.clientX - d.lastX;
        d.lastX = ev.clientX;
        const now = performance.now();
        d.samples.push({ x: ev.clientX, t: now });
        while (d.samples.length > 2 && now - d.samples[0].t > 100) d.samples.shift();
        if (dx) tl.setWindow(tl.center - dx / this.ppy, tl.width);
      });

      const up = (ev) => {
        if (!this._ptrs.has(ev.pointerId)) return;
        this._ptrs.delete(ev.pointerId);
        if (this._pinch) {
          if (this._ptrs.size < 2) { this._pinch = null; this._afterPinch = true; }
          return;
        }
        const d = this._drag;
        this._drag = null;
        if (!d || this._afterPinch) return;
        const r = cv.getBoundingClientRect();
        if (!d.moved) {
          if (performance.now() - d.t0 < 600) this.tap(ev.clientX - r.left, ev.clientY - r.top);
          return;
        }
        const s = d.samples, a = s[0], b = s[s.length - 1];
        const dt = b.t - a.t;
        if (dt < 8 || performance.now() - b.t > 80) return;  // held still before release: no flick
        let v = (b.x - a.x) / dt;                             // px per ms
        if (d.carry && Math.sign(d.carry) === Math.sign(v)) v += d.carry * 0.7;   // repeated flicks accelerate
        if (Math.abs(v) > 0.3) this.fling(clamp(v, -8, 8));
      };
      cv.addEventListener('pointerup', up);
      cv.addEventListener('pointercancel', (ev) => {
        this._ptrs.delete(ev.pointerId);
        if (this._ptrs.size < 2) this._pinch = null;
        this._drag = null;
      });

      // mouse / trackpad (a narrow desktop window): wheel = span, horizontal swipe = pan
      cv.addEventListener('wheel', (ev) => {
        ev.preventDefault();
        this.stopFling();
        const k = ev.deltaMode === 1 ? 33 : 1;
        if (Math.abs(ev.deltaX) > Math.abs(ev.deltaY))
          tl.setWindow(tl.center + ev.deltaX * k / this.ppy, tl.width);
        else
          tl.setWindow(tl.center, tl.width * Math.exp(ev.deltaY * k * 0.0016));
      }, { passive: false });
    }

    /** momentum after a flick; v in px/ms (positive = finger moved right = back in time) */
    fling(v) {
      this.stopFling();
      let last = null;
      this._flingV = v;
      const step = (now) => {
        // a frame timestamp can be older than performance.now(), so the first frame counts as 16 ms
        const dt = last === null ? 16 : Math.min(48, now - last);
        last = now;
        v *= Math.exp(-dt / 325);
        this._flingV = v;
        if (Math.abs(v) < 0.02) { this._fling = 0; this._flingV = 0; return; }
        const before = tl.center;
        tl.setWindow(tl.center - v * dt / this.ppy, tl.width);
        if (Math.abs(tl.center - before) < 1e-6) { this._fling = 0; this._flingV = 0; return; }   // hit the end of history
        this._fling = requestAnimationFrame(step);
      };
      this._fling = requestAnimationFrame(step);
    }

    /** stop any momentum; returns the velocity it had (for flick acceleration) */
    stopFling() {
      const v = this._fling ? this._flingV : 0;
      cancelAnimationFrame(this._fling);
      this._fling = 0;
      this._flingV = 0;
      return v;
    }

    tap(x, y) {
      // a coloured bar → open that entry (bring the window to it first)
      let best = null, bd = 1e9;
      for (const b of this._bars) {
        if (x < b.x0 - 7 || x > b.x1 + 7) continue;
        const dy = Math.abs(y - b.y);
        if (dy > 7) continue;
        const score = dy * 4 + Math.min(60, b.x1 - b.x0) * 0.1;   // closest lane, then the shorter bar
        if (score <= bd) { bd = score; best = b; }                // equal: the one painted on top
      }
      if (best) {
        const en = best.entry;
        if (en.y1 >= tl.winStart && en.y0 <= tl.winEnd) A.selectEntry(en, true);
        else {
          tl.animateCenterTo(clamp(this.yearAt(x), Math.max(en.y0, tl.minYear), Math.min(en.y1, tl.maxYear)));
          setTimeout(() => A.selectEntry(en, true), 420);
        }
        return;
      }
      tl.animateCenterTo(clamp(this.yearAt(x), tl.minYear, tl.maxYear));
    }
  }

  /* ══ overview bar (coarse control) ═══════════════════════════════ */

  const OPAD = 10;
  class Overview {
    constructor(cv) {
      this.cv = cv;
      this.ctx = cv.getContext('2d');
      this.H = 30;
      this.W = 0;
      this._densKey = '';
      this._bind();
    }
    xOf(y) { return OPAD + tl.yearToFrac(y) * (this.W - OPAD * 2); }
    yearAt(x) { return tl.fracToYear(clamp((x - OPAD) / Math.max(1, this.W - OPAD * 2), 0, 1)); }
    resize() { this.W = sizeCanvas(this.cv, this.H); this.draw(); }

    _density() {
      const key = this.W + '|' + (HIST_DATA.rev || 0) + '|' + I18N.lang + '|' + tl.entries.length;
      if (key === this._densKey) return this._dens;
      const n = Math.max(1, Math.round(this.W - OPAD * 2));
      const raw = new Float32Array(n);
      for (const en of tl.entries) {
        if (!I18N.visibleInLang(en)) continue;
        raw[clamp(Math.floor(tl.yearToFrac(Math.max(en.y0, tl.minYear)) * (n - 1)), 0, n - 1)]++;
      }
      const sm = new Float32Array(n);
      let mx = 0;
      for (let i = 0; i < n; i++) {
        let s = 0;
        for (let k = -2; k <= 2; k++) s += raw[clamp(i + k, 0, n - 1)];
        sm[i] = Math.sqrt(s);
        if (sm[i] > mx) mx = sm[i];
      }
      this._densKey = key;
      this._dens = { v: sm, mx: mx || 1 };
      return this._dens;
    }

    draw() {
      const ctx = this.ctx, W = this.W, H = this.H;
      if (!W) return;
      ctx.clearRect(0, 0, W, H);
      ctx.fillStyle = '#080c13';
      ctx.fillRect(0, 0, W, H);
      const top = 7, bot = H - 5;

      ctx.font = '600 8.5px system-ui, sans-serif';
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'center';
      for (const era of ERAS) {
        const x0 = this.xOf(era.y0), x1 = this.xOf(era.y1);
        ctx.fillStyle = era.color + '4a';
        ctx.fillRect(x0, top, x1 - x0, bot - top);
        ctx.fillStyle = era.color + 'bb';
        ctx.fillRect(x0, top, 1, bot - top);
      }
      /* where the dataset is dense */
      const d = this._density();
      ctx.fillStyle = 'rgba(255,233,176,.22)';
      for (let i = 0; i < d.v.length; i++) {
        const h = d.v[i] / d.mx * (bot - top - 2);
        if (h > 0.4) ctx.fillRect(OPAD + i, bot - h, 1, h);
      }
      for (const era of ERAS) {
        const x0 = this.xOf(era.y0), x1 = this.xOf(era.y1);
        const label = t('era_' + era.key);
        if (ctx.measureText(label).width < x1 - x0 - 8) {
          ctx.fillStyle = era.color + 'ff';
          ctx.fillText(label, (x0 + x1) / 2, (top + bot) / 2 + 0.5);
        }
      }

      /* what the tape shows (bracket) and the window itself (gold) */
      if (tape.W) {
        const a = this.xOf(tape.yearAt(0)), b = this.xOf(tape.yearAt(tape.W));
        ctx.strokeStyle = 'rgba(255,255,255,.55)';
        ctx.lineWidth = 1;
        ctx.strokeRect(Math.round(a) + 0.5, 3.5, Math.max(3, b - a), H - 7);
      }
      const wa = this.xOf(tl.winStart), wb = this.xOf(tl.winEnd);
      const wc = this.xOf(tl.center);
      const ww = Math.max(4, wb - wa);
      ctx.fillStyle = 'rgba(232,182,76,.95)';
      ctx.fillRect(Math.min(wa, wc - ww / 2), top - 1, ww, bot - top + 2);
      ctx.beginPath();                                      // pointer
      ctx.moveTo(wc - 5, 0);
      ctx.lineTo(wc + 5, 0);
      ctx.lineTo(wc, 5);
      ctx.closePath();
      ctx.fill();
    }

    _bind() {
      const cv = this.cv;
      let drag = null;
      cv.addEventListener('pointerdown', (ev) => {
        ev.preventDefault();
        tape.stopFling();
        pausePlay();
        capture(cv, ev.pointerId);
        drag = { id: ev.pointerId, x0: ev.clientX, moved: false };
      });
      cv.addEventListener('pointermove', (ev) => {
        if (!drag || drag.id !== ev.pointerId) return;
        if (!drag.moved && Math.abs(ev.clientX - drag.x0) < 5) return;
        drag.moved = true;
        const r = cv.getBoundingClientRect();
        tl.setWindow(this.yearAt(ev.clientX - r.left), tl.width);
      });
      const end = (ev) => {
        if (!drag || drag.id !== ev.pointerId) return;
        if (!drag.moved && ev.type === 'pointerup') {
          const r = cv.getBoundingClientRect();
          tl.animateCenterTo(this.yearAt(ev.clientX - r.left));
        }
        drag = null;
      };
      cv.addEventListener('pointerup', end);
      cv.addEventListener('pointercancel', end);
    }
  }

  const tape = new Tape($('mTape'));
  const overview = new Overview($('mOverview'));

  /* ══ redraw plumbing ═════════════════════════════════════════════ */

  let raf = 0;
  function invalidate() {
    if (raf || !isM()) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      tape.draw();
      overview.draw();
      $('mSpan').textContent = t('spanShort', { n: Math.round(tl.width) });
    });
  }
  tl.onRender = invalidate;                // fires after every desktop-timeline draw:
                                           // scrub, play, tours, search jumps, editor edits…
  new ResizeObserver(() => {
    if (!isM()) return;
    tape.resize();
    overview.resize();
    invalidate();
  }).observe(mt);

  // header / time-bar heights → CSS vars for the dropdowns, tour bar and toast
  const setVars = () => {
    root.style.setProperty('--hdr', $('topbar').offsetHeight + 'px');
    root.style.setProperty('--tbh', $('timebar').offsetHeight + 'px');
  };
  const varRO = new ResizeObserver(setVars);
  varRO.observe($('topbar'));
  varRO.observe($('timebar'));

  /* ══ transport row — proxies the desktop buttons, so playback,
   *    speed and span logic stay in one place (app.js) ═══════════════ */

  const proxy = (mid, did) => { $(mid).onclick = () => { tape.stopFling(); $(did).click(); }; };
  proxy('mPrev', 'btnPrev');
  proxy('mNext', 'btnNext');
  proxy('mPlay', 'btnPlay');
  proxy('mNarrow', 'btnNarrower');
  proxy('mWide', 'btnWider');
  $('mSpeed').onclick = () => $('btnSpeed').click();
  $('mSpan').onclick = () => openJump();

  const syncPlay = () => {
    const on = $('btnPlay').classList.contains('playing');
    $('mPlay').textContent = on ? '⏸' : '▶';
    $('mPlay').classList.toggle('playing', on);
  };
  new MutationObserver(syncPlay).observe($('btnPlay'), { attributes: true, attributeFilter: ['class'] });
  syncPlay();
  const syncSpeed = () => { $('mSpeed').textContent = $('btnSpeed').textContent; };
  new MutationObserver(syncSpeed).observe($('btnSpeed'), { childList: true, characterData: true, subtree: true });
  syncSpeed();

  /* ══ header: 🔍 / 📋 / ☰ and the toolbar dropdown ═══════════════ */

  const tools = document.querySelector('#topbar .tools');
  const syncSearchBtn = () => $('mSearchBtn').classList.toggle('on', !!S.search);

  function openMenu(focusSearch) {
    closeJump();
    root.classList.add('m-menu');
    if (focusSearch) $('search').focus();
  }
  function closeMenu() {
    if (!root.classList.contains('m-menu')) return;
    root.classList.remove('m-menu');
    $('search').blur();
    const lm = document.querySelector('#langSwitch .lang-menu');
    if (lm) lm.classList.remove('open');
    syncSearchBtn();
  }
  $('mSearchBtn').onclick = () => {
    if (root.classList.contains('m-menu')) closeMenu(); else openMenu(true);
  };
  $('mMenuBtn').onclick = () => {
    if (root.classList.contains('m-menu')) closeMenu(); else openMenu(false);
  };
  $('mListBtn').onclick = () => { closeMenu(); closeJump(); $('btnPanel').click(); };
  const syncListBtn = () => $('mListBtn').classList.toggle('on', !$('sidepanel').classList.contains('closed'));
  new MutationObserver(syncListBtn).observe($('sidepanel'), { attributes: true, attributeFilter: ['class'] });
  syncListBtn();

  // a toolbar action (tours, share, editor, help) closes the dropdown;
  // the language switch closes it through 'langchange'
  tools.addEventListener('click', (ev) => {
    if (!isM()) return;
    const b = ev.target.closest('button');
    if (b && !b.closest('.langsw')) closeMenu();
  }, true);
  document.addEventListener('pointerdown', (ev) => {
    if (!root.classList.contains('m-menu')) return;
    if (ev.target.closest('.tools, #mSearchBtn, #mMenuBtn, #searchDrop')) {
      if (ev.target.closest('#searchDrop .sd-item')) setTimeout(closeMenu, 0);   // picked a search hit
      return;
    }
    closeMenu();
  }, true);
  $('search').addEventListener('input', syncSearchBtn);
  window.addEventListener('searchset', syncSearchBtn);
  syncSearchBtn();                         // a link may bring a search with it
  $('search').addEventListener('keydown', (ev) => {
    if (isM() && ev.key === 'Enter') setTimeout(() => { if (!$('search').value) closeMenu(); }, 0);
  });

  // the list sheet: picking an entry closes it so the popup sheet is visible
  $('list').addEventListener('click', (ev) => {
    if (isM() && ev.target.closest('.li') && !$('sidepanel').classList.contains('closed')) $('btnPanel').click();
  });
  // selecting an entry scrolls its list row into view (app.js); while the
  // sheet is closed that row sits below the map, and the browser would
  // scroll #main itself (overflow:hidden is still script-scrollable) —
  // pushing the map up under a black band. #main never scrolls on a phone.
  $('main').addEventListener('scroll', () => {
    if (!isM()) return;
    const m = $('main');
    if (m.scrollTop || m.scrollLeft) { m.scrollTop = 0; m.scrollLeft = 0; }
  });

  /* ══ "go to a year" sheet ═══════════════════════════════════════ */

  const SPANS = [10, 25, 50, 100, 250, 500, 1000, 2000];
  let jumpEra = 'ad';

  function syncSeg() {
    jump.querySelectorAll('.mj-seg button').forEach(b => b.classList.toggle('on', b.dataset.e === jumpEra));
  }
  function buildJumpChips() {
    const w = Math.round(tl.width);
    $('mjSpans').innerHTML = SPANS.map(n =>
      `<button data-n="${n}"${n === w ? ' class="on"' : ''}>${esc(t('spanShort', { n }))}</button>`).join('');
    $('mjEras').innerHTML =
      `<button data-era="__all">${esc(t('allHistory'))}</button>` +
      ERAS.map(e => `<button class="era" data-era="${e.key}" style="--c:${e.color}">${esc(t('era_' + e.key))}</button>`).join('');
  }
  function openJump() {
    closeMenu();
    const c = Math.round(tl.center);
    jumpEra = c <= 0 ? 'bc' : 'ad';
    $('mjYear').value = String(c <= 0 ? Math.max(1, -c) : c);
    buildJumpChips();
    syncSeg();
    jump.classList.add('open');
  }
  function closeJump() {
    if (!jump.classList.contains('open')) return;
    jump.classList.remove('open');
    $('mjYear').blur();
  }
  function goYear() {
    const n = parseInt($('mjYear').value.replace(/[^\d-]/g, ''), 10);
    if (!isFinite(n)) {
      $('mjYear').classList.remove('bad');
      void $('mjYear').offsetWidth;
      $('mjYear').classList.add('bad');
      return;
    }
    const y = n < 0 ? n : (jumpEra === 'bc' ? -n : n);     // a typed minus also means BC
    closeJump();
    tape.stopFling();
    tl.animateCenterTo(clamp(y, tl.minYear, tl.maxYear));
  }

  $('mjClose').onclick = closeJump;
  jump.addEventListener('click', (ev) => { if (ev.target === jump) closeJump(); });
  jump.querySelector('.mj-seg').addEventListener('click', (ev) => {
    const b = ev.target.closest('button');
    if (b) { jumpEra = b.dataset.e; syncSeg(); }
  });
  $('mjGo').onclick = goYear;
  $('mjYear').addEventListener('focus', () => $('mjYear').select());
  $('mjYear').addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter') goYear();
    else if (ev.key === 'Escape') closeJump();
    ev.stopPropagation();
  });
  $('mjSpans').addEventListener('click', (ev) => {
    const b = ev.target.closest('button');
    if (!b) return;
    tl.setWindow(tl.center, +b.dataset.n);
    $('mjSpans').querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
  });
  $('mjEras').addEventListener('click', (ev) => {
    const b = ev.target.closest('button');
    if (!b) return;
    if (b.dataset.era === '__all') {
      tl.setWindow((tl.minYear + tl.maxYear) / 2, tl.maxYear - tl.minYear);
      tl.animateViewTo(tl.minYear, tl.maxYear);
    } else {
      const era = ERAS.find(e => e.key === b.dataset.era);
      if (era) A.applyEra(era);
    }
    closeJump();
  });
  document.querySelector('#topbar .now').addEventListener('click', () => { if (isM()) openJump(); });

  /* ══ map: keep a flown-to pin above the bottom popup sheet ═══════ */

  const flyTo = map.flyTo.bind(map);
  map.flyTo = (lat, lon, zoom, dur) => {
    if (!isM()) return flyTo(lat, lon, zoom, dur);
    const n = PROJ.fromLatLon(lat, lon);
    const z = clamp(zoom, map._minZoom(), 7);
    const pp = $('popup');                 // centre the pin in what the sheet leaves free
    const sheet = pp.classList.contains('open') ? pp.offsetHeight + 8 : 0;
    const lift = sheet / 2 / (256 * Math.pow(2, z));
    map.setView(n.nx, n.ny + lift, z, true, dur || 900);
  };

  /* ══ mode switching (rotation, window resize) ═══════════════════ */

  function applyMode() {
    root.classList.toggle('m', MQ.matches);
    if (!isM()) { closeMenu(); closeJump(); tape.stopFling(); }
    requestAnimationFrame(() => {
      setVars();
      if (isM()) { tape.resize(); overview.resize(); invalidate(); }
    });
  }
  if (MQ.addEventListener) MQ.addEventListener('change', applyMode);
  else MQ.addListener(applyMode);
  applyMode();

  window.addEventListener('langchange', () => {
    closeMenu();
    if (jump.classList.contains('open')) buildJumpChips();
    syncSpeed();
    invalidate();
  });

  /* one-time gesture hint on the first phone visit */
  try {
    if (isM() && !localStorage.getItem('histmap.mhint') && !new URLSearchParams(location.search).has('selftest')) {
      localStorage.setItem('histmap.mhint', '1');
      setTimeout(() => {
        window.toast(t('mTapeHint'));
        clearTimeout(window.toast._t);
        window.toast._t = setTimeout(() => $('toast').classList.remove('show'), 6500);
      }, 1400);
    }
  } catch (e) { /* storage blocked */ }

  window.__mobile = { tape, overview, openJump, closeJump, openMenu, closeMenu, isM };   // selftest hook
})();
