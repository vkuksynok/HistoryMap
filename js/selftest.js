/* ── selftest.js — built-in regression suite ───────────────────────
 * Open the app with ?selftest=1 to run every structural and
 * behavioural assertion in one pass. Results render in a panel and
 * in the console; the tab title becomes SELFTEST OK / FAIL.
 * Zero dependencies — same philosophy as the rest of the app.
 * ───────────────────────────────────────────────────────────────── */
(function () {
  'use strict';
  if (!new URLSearchParams(location.search).has('selftest')) return;

  const results = [];
  const t = (name, fn) => {
    try {
      const r = fn();
      if (r === false) throw new Error('returned false');
      results.push(['PASS', name, '']);
    } catch (e) {
      results.push(['FAIL', name, (e && e.message) || String(e)]);
    }
  };
  const assert = (cond, msg) => { if (!cond) throw new Error(msg || 'assertion failed'); };
  const approx = (a, b, eps, msg) => assert(Math.abs(a - b) <= eps, msg + ` (${a} vs ${b})`);

  // pins that left the window stay in the page for 350 ms to fade out; tests that
  // run back to back never give them that time and slow each other down
  const settle = () => new Promise(r => setTimeout(r, 400));

  async function run() {
    const { CATS, ENTRIES } = HIST_DATA;
    const ids = new Set(ENTRIES.map(e => e.id));

    /* ── on-demand translations ─────────────────────────────────────
     *    looked at before anything else: the tests below need every
     *    language, so all the files are loaded here */
    const textLangs = I18N.langMeta.map(m => m.code).filter(c => c !== 'en');
    const startLang = I18N.lang;
    const atStart = textLangs.filter(c => I18N.overlayReady(c));
    const [slow, last] = textLangs.filter(c => !atStart.includes(c));
    const askSlow = I18N.setLang(slow, false);       // not loaded yet …
    const langMeanwhile = I18N.lang;
    const askLast = I18N.setLang(last, false);       // … and a second choice before it arrives
    const switched = [await askSlow, await askLast, I18N.lang].join();
    const lastName = I18N.entryName(ENTRIES.find(e => e.id === 'sumer_writing'));
    I18N.setLang(startLang, false);
    const allLoaded = await I18N.loadAllOverlays();
    t('i18n: only the start language is loaded with the page', () => {
      assert(atStart.join() === (startLang === 'en' ? '' : startLang), 'loaded at start: ' + (atStart.join() || 'none'));
    });
    t('i18n: a switch waits for the texts, the last choice wins', () => {
      assert(langMeanwhile === startLang, 'language changed before its texts arrived');
      assert(switched === 'false,true,' + last, 'got ' + switched);
      assert(lastName === window['DATA_' + last.toUpperCase()].sumer_writing.n, 'names not translated after the switch');
      assert(I18N.lang === startLang, 'start language restored');
    });
    t('i18n: every translation file loads', () => assert(allLoaded, 'a data_xx.js file is missing'));

    /* ── data integrity ─────────────────────────────────────────── */
    t('data: unique ids', () => {
      const seen = new Set();
      for (const e of ENTRIES) {
        assert(!seen.has(e.id), 'duplicate id ' + e.id);
        seen.add(e.id);
      }
    });
    t('data: years ordered, coords & category valid', () => {
      for (const e of ENTRIES) {
        assert(e.y1 >= e.y0, e.id + ' y1 < y0');
        assert(e.lat >= -85 && e.lat <= 85 && e.lon >= -180 && e.lon <= 180, e.id + ' bad coords');
        assert(CATS[e.cat], e.id + ' unknown category');
        if (e.path) for (const p of e.path)
          assert(p.length === 2 && isFinite(p[0]) && isFinite(p[1]), e.id + ' bad path point');
      }
    });
    t('data: every tour step id resolves', () => {
      for (const tr of TOURS) for (const s of tr.steps)
        assert(!s.id || ids.has(s.id), tr.id + ' references missing ' + s.id);
    });
    t('data: city period names sorted, tiers valid', () => {
      for (const [lat, lon, tier, names] of CITIES) {
        for (let i = 1; i < names.length; i++)
          assert(names[i][0] > names[i - 1][0], names[0][1] + ' names unsorted');
        assert(tier === 1 || tier === 2, names[0][1] + ' bad tier');
        assert(lat >= -85 && lat <= 85 && lon >= -180 && lon <= 180, names[0][1] + ' bad coords');
      }
    });

    /* ── projection round-trips ─────────────────────────────────── */
    t('projection: lat/lon round-trip within 0.02°', () => {
      for (const lat of [-75, -60, -33, 0, 33, 60, 75]) {
        const n = PROJ.fromLatLon(lat, 37);
        const back = PROJ.toLatLon(n.nx, n.ny);
        approx(back.lat, lat, 0.02, 'lat ' + lat);
        approx(back.lon, 37, 0.001, 'lon');
      }
    });

    /* ── timeline maths ─────────────────────────────────────────── */
    t('timeline: year↔fraction round-trip', () => {
      const tl = window.__atlas.timeline;
      for (let f = 0; f <= 1.0001; f += 0.05)
        approx(tl.yearToFrac(tl.fracToYear(f)), f, 0.001, 'at f=' + f.toFixed(2));
    });
    t('timeline: fmtYear conventions', () => {
      const F = I18N.fmtYearLocale;
      assert(F(0, 'en') === '1 BC', 'year 0');
      assert(F(-44, 'en') === '44 BC', '44 BC');
      assert(F(800, 'en') === '800 AD', '800 AD');
      assert(F(1500, 'en') === '1500', '1500');
      assert(F(0, 'uk') === '1 до н. е.', 'uk year 0');
      assert(F(-44, 'uk') === '44 до н. е.', 'uk 44 BC');
      assert(F(800, 'uk') === '800', 'uk AD year is bare');
      assert(F(0, 'de') === '1 v. Chr.', 'de year 0');
      assert(F(-44, 'de') === '44 v. Chr.', 'de 44 BC');
      assert(F(800, 'de') === '800 n. Chr.', 'de 800 AD');
      assert(F(1500, 'de') === '1500', 'de 1500');
      assert(F(0, 'pt') === '1 a.C.', 'pt year 0');
      assert(F(-44, 'pt') === '44 a.C.', 'pt 44 BC');
      assert(F(800, 'pt') === '800 d.C.', 'pt 800 AD');
      assert(F(1500, 'pt') === '1500', 'pt 1500');
      assert(F(0, 'es') === '1 a. C.', 'es year 0');
      assert(F(-44, 'es') === '44 a. C.', 'es 44 BC');
      assert(F(800, 'es') === '800 d. C.', 'es 800 AD');
      assert(F(1500, 'es') === '1500', 'es 1500');
      assert(F(0, 'sv') === '1 f.Kr.', 'sv year 0');
      assert(F(-44, 'sv') === '44 f.Kr.', 'sv 44 BC');
      assert(F(800, 'sv') === '800 e.Kr.', 'sv 800 AD');
      assert(F(1500, 'sv') === '1500', 'sv 1500');
      assert(F(0, 'fi') === '1 eaa.', 'fi year 0');
      assert(F(-44, 'fi') === '44 eaa.', 'fi 44 BC');
      assert(F(800, 'fi') === '800', 'fi AD year is bare');
      assert(F(1500, 'fi') === '1500', 'fi 1500');
      assert(F(0, 'fr') === '1 av. J.-C.', 'fr year 0');
      assert(F(-44, 'fr') === '44 av. J.-C.', 'fr 44 BC');
      assert(F(800, 'fr') === '800 apr. J.-C.', 'fr 800 AD');
      assert(F(1500, 'fr') === '1500', 'fr 1500');
      assert(F(0, 'it') === '1 a.C.', 'it year 0');
      assert(F(-44, 'it') === '44 a.C.', 'it 44 BC');
      assert(F(800, 'it') === '800 d.C.', 'it 800 AD');
      assert(F(1500, 'it') === '1500', 'it 1500');
      assert(F(0, 'no') === '1 f.Kr.', 'no year 0');
      assert(F(-44, 'no') === '44 f.Kr.', 'no 44 BC');
      assert(F(800, 'no') === '800 e.Kr.', 'no 800 AD');
      assert(F(1500, 'no') === '1500', 'no 1500');
      assert(F(0, 'da') === '1 f.Kr.', 'da year 0');
      assert(F(-44, 'da') === '44 f.Kr.', 'da 44 BC');
      assert(F(800, 'da') === '800 e.Kr.', 'da 800 AD');
      assert(F(1500, 'da') === '1500', 'da 1500');
    });
    t('i18n: uk dataset covers every entry', () => {
      for (const e of ENTRIES) {
        const u = window.DATA_UK && window.DATA_UK[e.id];
        assert(u && typeof u.n === 'string' && typeof u.p === 'string' && typeof u.d === 'string',
          e.id + ' missing uk translation');
      }
    });
    t('i18n: de dataset covers every entry', () => {
      for (const e of ENTRIES) {
        const d = window.DATA_DE && window.DATA_DE[e.id];
        assert(d && typeof d.n === 'string' && typeof d.p === 'string' && typeof d.d === 'string',
          e.id + ' missing de translation');
      }
    });
    t('i18n: pt dataset covers every entry', () => {
      for (const e of ENTRIES) {
        const p = window.DATA_PT && window.DATA_PT[e.id];
        assert(p && typeof p.n === 'string' && typeof p.p === 'string' && typeof p.d === 'string',
          e.id + ' missing pt translation');
      }
    });
    t('i18n: es dataset covers every entry', () => {
      for (const e of ENTRIES) {
        const s = window.DATA_ES && window.DATA_ES[e.id];
        assert(s && typeof s.n === 'string' && typeof s.p === 'string' && typeof s.d === 'string',
          e.id + ' missing es translation');
      }
    });
    t('i18n: sv dataset covers every entry', () => {
      for (const e of ENTRIES) {
        const s = window.DATA_SV && window.DATA_SV[e.id];
        assert(s && typeof s.n === 'string' && typeof s.p === 'string' && typeof s.d === 'string',
          e.id + ' missing sv translation');
      }
    });
    t('i18n: fi dataset covers every entry', () => {
      for (const e of ENTRIES) {
        const f = window.DATA_FI && window.DATA_FI[e.id];
        assert(f && typeof f.n === 'string' && typeof f.p === 'string' && typeof f.d === 'string',
          e.id + ' missing fi translation');
      }
    });
    t('i18n: fr dataset covers every entry', () => {
      for (const e of ENTRIES) {
        const f = window.DATA_FR && window.DATA_FR[e.id];
        assert(f && typeof f.n === 'string' && typeof f.p === 'string' && typeof f.d === 'string',
          e.id + ' missing fr translation');
      }
    });
    t('i18n: it dataset covers every entry', () => {
      for (const e of ENTRIES) {
        const f = window.DATA_IT && window.DATA_IT[e.id];
        assert(f && typeof f.n === 'string' && typeof f.p === 'string' && typeof f.d === 'string',
          e.id + ' missing it translation');
      }
    });
    t('i18n: no dataset covers every entry', () => {
      for (const e of ENTRIES) {
        const f = window.DATA_NO && window.DATA_NO[e.id];
        assert(f && typeof f.n === 'string' && typeof f.p === 'string' && typeof f.d === 'string',
          e.id + ' missing no translation');
      }
    });
    t('i18n: da dataset covers every entry', () => {
      for (const e of ENTRIES) {
        const f = window.DATA_DA && window.DATA_DA[e.id];
        assert(f && typeof f.n === 'string' && typeof f.p === 'string' && typeof f.d === 'string',
          e.id + ' missing da translation');
      }
    });
    t('i18n: uk UI dictionary covers every en key', () => {
      for (const k of I18N.keys('en'))
        assert(I18N.keys('uk').includes(k), 'uk missing key ' + k);
    });
    t('i18n: de UI dictionary covers every en key', () => {
      for (const k of I18N.keys('en'))
        assert(I18N.keys('de').includes(k), 'de missing key ' + k);
    });
    t('i18n: pt UI dictionary covers every en key', () => {
      for (const k of I18N.keys('en'))
        assert(I18N.keys('pt').includes(k), 'pt missing key ' + k);
    });
    t('i18n: es UI dictionary covers every en key', () => {
      for (const k of I18N.keys('en'))
        assert(I18N.keys('es').includes(k), 'es missing key ' + k);
    });
    t('i18n: sv UI dictionary covers every en key', () => {
      for (const k of I18N.keys('en'))
        assert(I18N.keys('sv').includes(k), 'sv missing key ' + k);
    });
    t('i18n: fi UI dictionary covers every en key', () => {
      for (const k of I18N.keys('en'))
        assert(I18N.keys('fi').includes(k), 'fi missing key ' + k);
    });
    t('i18n: fr UI dictionary covers every en key', () => {
      for (const k of I18N.keys('en'))
        assert(I18N.keys('fr').includes(k), 'fr missing key ' + k);
    });
    t('i18n: it UI dictionary covers every en key', () => {
      for (const k of I18N.keys('en'))
        assert(I18N.keys('it').includes(k), 'it missing key ' + k);
    });
    t('i18n: no UI dictionary covers every en key', () => {
      for (const k of I18N.keys('en'))
        assert(I18N.keys('no').includes(k), 'no missing key ' + k);
    });
    t('i18n: da UI dictionary covers every en key', () => {
      for (const k of I18N.keys('en'))
        assert(I18N.keys('da').includes(k), 'da missing key ' + k);
    });
    t('i18n: inline per-language fields override overlay files', () => {
      const base = ENTRIES.find(e => e.id === 'sumer_writing');
      const fake = Object.assign({}, base, { name_uk: 'Тест назви', d_de: 'Testbeschreibung' });
      const prev = I18N.lang;
      try {
        I18N.setLang('uk', false);
        assert(I18N.entryName(fake) === 'Тест назви', 'inline name_uk wins over DATA_UK');
        assert(I18N.entryName(base) === DATA_UK[base.id].n, 'overlay name still used without inline');
        I18N.setLang('de', false);
        assert(I18N.entryDesc(fake) === 'Testbeschreibung', 'inline d_de wins over DATA_DE');
        assert(I18N.entryName(fake) === DATA_DE[base.id].n, 'overlay name used when no inline field');
      } finally {
        I18N.setLang(prev, false);
      }
    });
    t('i18n: visibleInLang — default all, langs restricts, [] = draft', () => {
      const e = ENTRIES.find(x => x.id === 'sumer_writing');
      for (const l of I18N.langMeta.map(m => m.code))
        assert(I18N.visibleInLang(e, l), 'base entry must be visible in ' + l);
      const restricted = Object.assign({}, e, { langs: ['uk', 'en'] });
      assert(I18N.visibleInLang(restricted, 'uk') && I18N.visibleInLang(restricted, 'en'),
        'listed languages visible');
      assert(!I18N.visibleInLang(restricted, 'de'), 'unlisted language hidden');
      const draft = Object.assign({}, e, { langs: [] });
      assert(!I18N.visibleInLang(draft, 'uk'), 'empty langs = draft pin hidden everywhere');
    });
    t('i18n: every tour step and city has a uk label', () => {
      for (const tr of TOURS) {
        assert(tr.name_uk && tr.desc_uk, tr.id + ' tour name/desc');
        for (const s of tr.steps) assert(s.note_uk, tr.id + ' step note');
      }
      for (const [, , , names] of CITIES)
        for (const [, nm] of names)
          assert(!window.CITY_UK || CITY_UK[nm], 'city missing uk label: ' + nm);
    });
    t('i18n: every tour step and city has a de label', () => {
      for (const tr of TOURS) {
        assert(tr.name_de && tr.desc_de, tr.id + ' tour name/desc');
        for (const s of tr.steps) assert(s.note_de, tr.id + ' step note');
      }
      for (const [, , , names] of CITIES)
        for (const [, nm] of names)
          assert(!window.CITY_DE || CITY_DE[nm], 'city missing de label: ' + nm);
    });
    t('i18n: every tour step and city has a pt label', () => {
      for (const tr of TOURS) {
        assert(tr.name_pt && tr.desc_pt, tr.id + ' tour name/desc');
        for (const s of tr.steps) assert(s.note_pt, tr.id + ' step note');
      }
      for (const [, , , names] of CITIES)
        for (const [, nm] of names)
          assert(!window.CITY_PT || CITY_PT[nm], 'city missing pt label: ' + nm);
    });
    t('i18n: every tour step and city has an es label', () => {
      for (const tr of TOURS) {
        assert(tr.name_es && tr.desc_es, tr.id + ' tour name/desc');
        for (const s of tr.steps) assert(s.note_es, tr.id + ' step note');
      }
      for (const [, , , names] of CITIES)
        for (const [, nm] of names)
          assert(!window.CITY_ES || CITY_ES[nm], 'city missing es label: ' + nm);
    });
    t('i18n: every tour step and city has an sv label', () => {
      for (const tr of TOURS) {
        assert(tr.name_sv && tr.desc_sv, tr.id + ' tour name/desc');
        for (const s of tr.steps) assert(s.note_sv, tr.id + ' step note');
      }
      for (const [, , , names] of CITIES)
        for (const [, nm] of names)
          assert(!window.CITY_SV || CITY_SV[nm], 'city missing sv label: ' + nm);
    });
    t('i18n: every tour step and city has an fi label', () => {
      for (const tr of TOURS) {
        assert(tr.name_fi && tr.desc_fi, tr.id + ' tour name/desc');
        for (const s of tr.steps) assert(s.note_fi, tr.id + ' step note');
      }
      for (const [, , , names] of CITIES)
        for (const [, nm] of names)
          assert(!window.CITY_FI || CITY_FI[nm], 'city missing fi label: ' + nm);
    });
    t('i18n: every tour step and city has an fr label', () => {
      for (const tr of TOURS) {
        assert(tr.name_fr && tr.desc_fr, tr.id + ' tour name/desc');
        for (const s of tr.steps) assert(s.note_fr, tr.id + ' step note');
      }
      for (const [, , , names] of CITIES)
        for (const [, nm] of names)
          assert(!window.CITY_FR || CITY_FR[nm], 'city missing fr label: ' + nm);
    });
    t('i18n: every tour step and city has an it label', () => {
      for (const tr of TOURS) {
        assert(tr.name_it && tr.desc_it, tr.id + ' tour name/desc');
        for (const s of tr.steps) assert(s.note_it, tr.id + ' step note');
      }
      for (const [, , , names] of CITIES)
        for (const [, nm] of names)
          assert(!window.CITY_IT || CITY_IT[nm], 'city missing it label: ' + nm);
    });
    t('i18n: every tour step and city has a no label', () => {
      for (const tr of TOURS) {
        assert(tr.name_no && tr.desc_no, tr.id + ' tour name/desc');
        for (const s of tr.steps) assert(s.note_no, tr.id + ' step note');
      }
      for (const [, , , names] of CITIES)
        for (const [, nm] of names)
          assert(!window.CITY_NO || CITY_NO[nm], 'city missing no label: ' + nm);
    });
    t('i18n: every tour step and city has a da label', () => {
      for (const tr of TOURS) {
        assert(tr.name_da && tr.desc_da, tr.id + ' tour name/desc');
        for (const s of tr.steps) assert(s.note_da, tr.id + ' step note');
      }
      for (const [, , , names] of CITIES)
        for (const [, nm] of names)
          assert(!window.CITY_DA || CITY_DA[nm], 'city missing da label: ' + nm);
    });
    t('timeline: window clamped to bounds', () => {
      const tl = window.__atlas.timeline;
      tl.setWindow(-99999, 100);
      assert(tl.center > tl.minYear - 200, 'center clamped low');
      tl.setWindow(99999, 100);
      assert(tl.center < tl.maxYear + 200, 'center clamped high');
      tl.setWindow(1500, 100);
    });
    t('timeline: view zoom clamps and keeps its anchor', () => {
      const tl = window.__atlas.timeline;
      tl.setViewRange(tl.minYear, tl.maxYear);
      const t0 = (1500 - tl.viewStart) / (tl.viewEnd - tl.viewStart);
      tl.zoomView(0.5, 1500);                        // zoom in ×2 around 1500
      approx(tl.viewEnd - tl.viewStart, (tl.maxYear - tl.minYear) / 2, 1, 'span halved');
      approx((1500 - tl.viewStart) / (tl.viewEnd - tl.viewStart), t0, 0.001, 'anchor kept');
      tl.zoomView(1e9, 1500);                        // zoom way out → full view
      approx(tl.viewStart, tl.minYear, 0.001, 'full view low edge');
      approx(tl.viewEnd, tl.maxYear, 0.001, 'full view high edge');
      tl.setViewRange(tl.minYear, tl.maxYear);
    });
    t('timeline: window changes keep the view containing the window', () => {
      const tl = window.__atlas.timeline;
      tl.setViewRange(1200, 1400);                   // narrow zoomed view
      tl.setWindow(1500, 100);                       // window right of the view
      assert(tl.viewStart <= tl.winStart + 0.01 && tl.viewEnd >= tl.winEnd - 0.01,
        'view must contain the window after a jump');
      assert(tl.viewEnd - tl.viewStart >= 100, 'view at least window-wide');
      tl.setViewRange(tl.minYear, tl.maxYear);
      tl.setWindow(1500, 100);
    });
    t('timeline: ruler step adapts to the zoomed span', () => {
      const tl = window.__atlas.timeline;
      if (tl._w() <= 0) return;                      // canvas hidden (phone layout) — no ruler to measure
      const sFull = tl._tickStep(tl.maxYear - tl.minYear);
      const sMid = tl._tickStep(300);
      const sDeep = tl._tickStep(30);
      assert(sFull > sMid && sMid > sDeep, 'step must grow with span: ' + sFull + '/' + sMid + '/' + sDeep);
      assert(sDeep <= 5, 'a 30-year view gets fine ticks, got ' + sDeep);
    });

    /* ── map behaviour ──────────────────────────────────────────── */
    t('map: dynamic zoom floor holds', () => {
      const m = window.__atlas.map;
      // 0 where the map is lower than the 256 px world of zoom 0 (phone held sideways)
      if (Math.min(m.container.clientWidth, m.container.clientHeight) > 256)
        assert(m._minZoom() > 0, 'floor must be positive on a sized viewport');
      m.zoomBy(-9);
      approx(m.zoom, m._minZoom(), 0.001, 'zoom pins to floor');
      assert(m.worldSize() >= Math.min(m.container.clientWidth, m.container.clientHeight) - 1,
        'world never smaller than the smaller viewport side');
    });

    /* ── app behaviour (async) ──────────────────────────────────── */
    const wait = (ms) => new Promise(r => setTimeout(r, ms));
    await wait(250);

    t('app: markers render for a populated window', () => {
      const A = window.__atlas;
      A.map.setView(0.55, 0.42, Math.max(A.map._minZoom(), 2));   // at the floor a small map has only a few bubbles
      A.timeline.setWindow(1500, 100);
      assert(A.S.active.size > 100, 'expected many entries at 1500, got ' + A.S.active.size);
      assert(document.querySelectorAll('.marker.on, .cluster').length > 5, 'pins or bubbles on the map');
    });
    t('app: clustering collapses stacks at low zoom', () => {
      const A = window.__atlas;
      A.map.setView(0.55, 0.42, Math.max(A.map._minZoom(), 1.4), false);
      A.onTimeChange(true);
      const clusters = document.querySelectorAll('.cluster').length;
      assert(clusters > 0, 'expected clusters at low zoom (Kyiv alone stacks 16 pins)');
      A.map.zoomBy(4);                       // drill above the cluster threshold
      A.onTimeChange(true);
      assert(document.querySelectorAll('.cluster').length === 0, 'no clusters above threshold');
    });
    t('app: Kyiv pile exists above cluster zoom', () => {
      const A = window.__atlas;
      A.timeline.setWindow(1000, 120);
      const n = PROJ.fromLatLon(50.45, 30.52);
      A.map.setView(n.nx, n.ny, 5.6, false);
      A.onTimeChange(true);
      const pile = [...A.S.markerEls.entries()].filter(([, el]) => {
        const e = ENTRIES.find(x => x.id === el.dataset.id);
        return e && Math.abs(e.lat - 50.45) < 0.03 && Math.abs(e.lon - 30.52) < 0.03;
      });
      assert(pile.length >= 3, 'expected a Kyiv pile at year 1000, got ' + pile.length);
      A._testPile = pile;
    });
    await wait(150);                          // markers fade in on next rAF ('on' class)

    t('app: hovering a pile fans every pin out', () => {
      const A = window.__atlas;
      if (!matchMedia('(hover: hover) and (pointer: fine)').matches) return;   // touch device — see the touch: tests
      const [, el] = A._testPile[0];
      el.dispatchEvent(new MouseEvent('mouseenter'));
      const fans = document.querySelectorAll('.marker.fan');
      assert(fans.length === A._testPile.length,
        'fanned ' + fans.length + ' of ' + A._testPile.length + ' pile pins');
      const poses = new Set([...fans].map(m => m.style.transform));
      assert(poses.size === fans.length, 'fan positions must be pairwise distinct');
      const off = (el.style.transform.match(/-?[\d.]+px/g) || []).map(v => parseFloat(v));
      assert(off.length === 2 && off.every(v => v === 0),
        'hovered pin keeps its true position — got "' + el.style.transform +
        '" id=' + el.dataset.id + ' connected=' + el.isConnected);
      // hovering a sibling keeps the same fan open (no refold/flicker)
      A._testPile[1][1].dispatchEvent(new MouseEvent('mouseenter'));
      assert(A.S.fan && A.S.fan.ids.size === A._testPile.length, 'fan survives pin-to-pin move');
      A._testPile[0][1].dispatchEvent(new MouseEvent('mouseleave'));
    });
    await wait(450);                          // FAN_CLOSE_MS fold-back delay

    t('app: fan folds back after the pointer leaves', () => {
      assert(document.querySelectorAll('.marker.fan').length === 0, 'fan should be folded');
      assert(window.__atlas.S.fan === null, 'fan state cleared');
      window.__atlas.timeline.setWindow(1500, 100);
    });

    /* ── touch: no hover, so a tap on a pile (its pin or its count badge)
     *    fans it out; the next tap picks a pin ─────────────────────── */
    {
      const A = window.__atlas;
      A.timeline.setWindow(1000, 120);
      const n = PROJ.fromLatLon(50.45, 30.52);
      A.map.setView(n.nx, n.ny, 5.6, false);
      A.onTimeChange(true);
    }
    await wait(300);                          // badge pops in (scale transition)
    const touchTap = (el) => {
      const r = el.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
      const o = { bubbles: true, pointerType: 'touch', isPrimary: true, clientX: x, clientY: y };
      el.dispatchEvent(new PointerEvent('pointerdown', o));
      el.dispatchEvent(new PointerEvent('pointerup', o));
      el.dispatchEvent(new MouseEvent('mouseenter'));        // the browser's emulated hover — ignored
      el.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: x, clientY: y }));
    };
    // markers exist for every active entry worldwide — take the counted pile
    // nearest the map centre (Kyiv), not the first one in the DOM
    const pileTop = (() => {
      const c = document.getElementById('map').getBoundingClientRect();
      const cx = c.left + c.width / 2, cy = c.top + c.height / 2;
      let best = null, bd = 1e9;
      for (const m of document.querySelectorAll('.marker.piled')) {
        const r = m.getBoundingClientRect(), d = Math.hypot(r.left + r.width / 2 - cx, r.top + r.height / 2 - cy);
        if (d < bd) { bd = d; best = m; }
      }
      return best;
    })();
    const selBefore = window.__atlas.S.selected;
    t('touch: a finger on the pile count badge lands on its pin, not the map', () => {
      assert(pileTop, 'expected a counted pile at Kyiv, year 1000');
      const b = pileTop.querySelector('.pile-n').getBoundingClientRect();
      const hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
      assert(hit && hit.closest('.marker') === pileTop,
        'the badge centre hits ' + (hit ? (hit.id || hit.className) : 'nothing'));
    });
    if (pileTop) touchTap(pileTop.querySelector('.pile-n'));
    await wait(450);                          // a pile near the edge first glides into view
    t('touch: tapping the count badge fans the pile out', () => {
      const S = window.__atlas.S;
      assert(S.fan && S.fan.ids.size >= 3, 'no fan after the tap');
      assert(document.querySelectorAll('.marker.fan').length === S.fan.ids.size, 'every pin of the pile fanned');
      assert(S.selected === selBefore, 'the first tap must not open a popup');
    });
    t('touch: touching the map folds the fan back', () => {
      const m = document.getElementById('map');
      const o = { bubbles: true, pointerType: 'touch', isPrimary: true, clientX: 5, clientY: 5 };
      m.dispatchEvent(new PointerEvent('pointerdown', o));
      m.dispatchEvent(new PointerEvent('pointerup', o));
      assert(window.__atlas.S.fan === null, 'fan still open');
    });
    if (pileTop) touchTap(pileTop);           // tapping the pin itself opens it too
    await wait(450);
    t('touch: the pin opens the pile too, and the next tap picks a fanned pin', () => {
      const A = window.__atlas;
      assert(A.S.fan, 'tapping the top pin should fan the pile');
      const sib = [...document.querySelectorAll('.marker.fan')].find(m => m !== pileTop);
      assert(sib, 'a fanned sibling');
      touchTap(sib);
      assert(A.S.selected && A.S.selected.id === sib.dataset.id,
        'picked ' + (A.S.selected && A.S.selected.id) + ', expected ' + sib.dataset.id);
      assert(A.S.fan === null, 'picking a pin folds the fan');
      A.closePopup();
    });
    for (let i = 0; i < 240 && window.__atlas.map._anim; i++)   // the pick above still flies to its pin
      await new Promise(r => requestAnimationFrame(() => r()));
    if (pileTop && pileTop.isConnected) {
      touchTap(pileTop);
      await wait(450);
      t('touch: the top pin of an opened pile opens on the second tap', () => {
        const A = window.__atlas;
        assert(A.S.fan, 'pile open');
        touchTap(pileTop);
        assert(A.S.selected && A.S.selected.id === pileTop.dataset.id, 'picked ' + (A.S.selected && A.S.selected.id));
        A.closePopup();
      });
    }
    // a mouse press ends "touch mode" so later hover tests see real hovers
    document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'mouse' }));
    window.__atlas.timeline.setWindow(1500, 100);
    t('app: contemporaries mode filters to overlapping figures', () => {
      const A = window.__atlas;
      const anchor = ENTRIES.find(e => e.id === 'leonardo');
      A.timeline.setWindow(1500, 100);
      A.selectEntry(anchor, false);
      document.querySelector('.pp-ctmp').click();
      const shown = [...A.S.active.keys()];
      const expected = ENTRIES.filter(e => e.t === 'p' && e.y0 <= anchor.y1 && e.y1 >= anchor.y0);
      assert(shown.length === expected.length,
        'shown ' + shown.length + ' vs expected ' + expected.length);
      assert(expected.some(e => e.id === 'michelangelo'), 'sanity: Michelangelo expected');
      document.querySelector('.pp-ctmp').click();   // exit
      assert(A.S.contemp === null, 'mode exited');
    });
    t('app: pin with langs=["uk"] hidden in en, shown in uk', () => {
      const A = window.__atlas;
      const prev = I18N.lang;
      const probe = {
        id: 'selftest_probe', t: 'e', cat: 'culture', y0: 1500, y1: 1500,
        lat: 10, lon: 10, place: 'Testplace', name: 'Selftest probe',
        d: 'selftest probe pin', langs: ['uk'], name_uk: 'Тестовий пін'
      };
      try {
        ENTRIES.push(probe);
        HIST_DATA.rev = (HIST_DATA.rev || 0) + 1;
        I18N.setLang('en', false);
        A.timeline.setWindow(1500, 100);
        A.onTimeChange(true);
        assert(!A.S.active.has('selftest_probe'), 'probe must be hidden in en');
        I18N.setLang('uk', false);           // langchange rebuilds markers
        assert(A.S.active.has('selftest_probe'), 'probe must be visible in uk');
        I18N.setLang('en', false);
        assert(!A.S.active.has('selftest_probe'), 'probe hidden again after switching back');
      } finally {
        const i = ENTRIES.indexOf(probe);
        if (i !== -1) ENTRIES.splice(i, 1);
        HIST_DATA.rev = (HIST_DATA.rev || 0) + 1;
        I18N.setLang(prev, false);
        A.timeline.setWindow(1500, 100);
        A.onTimeChange(true);
      }
    });
    t('app: search dropdown offers all-time jumps', () => {
      const inp = document.getElementById('search');
      inp.value = 'Mansa Musa';
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      const items = document.querySelectorAll('#searchDrop .sd-item');
      assert(items.length > 0, 'dropdown has matches');
      const first = document.querySelector('#searchDrop .sd-item');
      first.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }));
      const A = window.__atlas;
      approx(A.timeline.center, 1312, 60, 'jumped near Mansa Musa era');
      assert(inp.value === '', 'search cleared after jump');
      assert(document.querySelectorAll('.marker.sel').length === 1, 'entry selected');
    });
    t('app: only pins that can be seen get an element, none is lost', () => {
      const A = window.__atlas, { S, map } = A;
      A.timeline.setWindow(1950, 100);
      for (const z of [3, 5.5]) {
        const n = PROJ.fromLatLon(49, 24);
        map.setView(n.nx, n.ny, z);
        const box = map.container.getBoundingClientRect(), ws = map.worldSize();
        const inView = [...S.active.values()].filter(e => {
          const p = PROJ.fromLatLon(e.lat, e.lon);
          return Math.abs(p.nx - map.cx) * ws < map.W / 2 && Math.abs(p.ny - map.cy) * ws < map.H / 2;
        });
        assert(S.markerEls.size < S.active.size / 2, 'z' + z + ': ' + S.markerEls.size + ' elements for ' + S.active.size);
        if (z > 5) for (const e of inView) assert(S.markerEls.has(e.id), e.id + ' is in view but has no pin');
        else {
          let sum = 0;
          for (const c of S.clusterEls.values()) sum += +c.textContent;
          assert(sum + S.markerEls.size >= inView.length, 'bubbles and pins hold everything in view');
        }
        assert(box.width > 0, 'map visible');
      }
      // pan step by step to the west: the pins there must appear on the way
      const far = PROJ.fromLatLon(48.86, 2.35);
      while (map.cx - far.nx > 1e-6) { map.cx = Math.max(far.nx, map.cx - 60 / map.worldSize()); map.cy = far.ny; map.layout(); }
      assert([...S.markerEls.values()].some(el => Math.abs(el._en.lat - 48.86) < 0.1 && Math.abs(el._en.lon - 2.35) < 0.1), 'Paris pins after the pan');
      A.timeline.setWindow(1500, 100);
    });
    {
      const A = window.__atlas, panel = document.getElementById('sidepanel'), list = document.getElementById('list');
      const wasClosed = panel.classList.contains('closed');
      if (wasClosed) document.getElementById('btnPanel').click();
      A.timeline.setWindow(1950, 100);
      A.onTimeChange(true);
      const rows = () => [...list.querySelectorAll('.li')].map(x => x.dataset.id);
      t('app: the list holds a part of its rows, whatever the scroll position', () => {
        list.scrollTop = 0;                  // earlier tests have scrolled it
        list.dispatchEvent(new Event('scroll'));
        const top = rows(), all = A.S.active.size;
        assert(top.length < 150 && top.length < all, 'a part: ' + top.length + ' of ' + all);
        const h = list.scrollHeight;
        list.scrollTop = h;
        list.dispatchEvent(new Event('scroll'));
        const end = rows();
        assert(end.length < 150 && end.length > 5, 'at the end: ' + end.length);
        assert(end[end.length - 1] !== top[top.length - 1], 'other rows at the end');
        assert(Math.abs(list.scrollHeight - h) < 3, 'height stays: ' + h + ' → ' + list.scrollHeight);
        const last = list.querySelectorAll('.li')[end.length - 1].getBoundingClientRect(), box = list.getBoundingClientRect();
        assert(last.bottom <= box.bottom + 2 && last.bottom > box.top, 'the last row is really on screen');
        list.scrollTop = 0;
        list.dispatchEvent(new Event('scroll'));
        assert(rows().join() === top.join(), 'back at the top');
      });
      if (wasClosed) document.getElementById('btnPanel').click();
      A.timeline.setWindow(1500, 100);
    }
    t('overlay: city names show at once when a link opens zoomed in', () => {
      const box = document.createElement('div'), o = new Overlay(box);
      o.layout(256 * 32, 5);
      o.update(1450, 1550, 1500, [], 5);
      assert(box.querySelectorAll('.ol-city.vis').length > 10, 'visible: ' + box.querySelectorAll('.ol-city.vis').length);
    });
    t('app: leaving contemporaries by moving in time restores everything', () => {
      const A = window.__atlas;
      A.jumpToEntry(ENTRIES.find(e => e.id === 'leonardo'));
      document.querySelector('.pp-ctmp').click();
      A.timeline.setWindow(1000, 100);
      assert(A.S.contemp === null, 'mode left');
      const sum = document.getElementById('countNow').textContent.match(/\d+/g).reduce((a, x) => a + +x, 0);
      assert(sum === A.S.active.size && sum > 0, 'header says ' + sum + ', active ' + A.S.active.size);
      A.timeline.setWindow(1500, 100);
    });
    await settle();
    t('app: search ignores apostrophe style and accents, best match first', () => {
      const inp = document.getElementById('search'), prev = I18N.lang;
      const hits = (q) => {
        inp.value = q;
        inp.dispatchEvent(new Event('input', { bubbles: true }));
        return [...document.querySelectorAll('#searchDrop .sd-item')].map(e => e.dataset.id);
      };
      try {
        I18N.setLang('uk', false);
        const straight = hits("В'ячеслав").join(), curly = hits('В’ячеслав').join();
        assert(straight && straight === curly, 'straight: ' + straight + ' / curly: ' + curly);
        assert(hits('Наполеон')[0] === 'napoleon', 'first hit: ' + hits('Наполеон')[0]);
        assert(hits('Zamosc').includes('ub_zamosc'), 'Zamosc finds Zamość');
        assert(I18N.fold('Їжак Йой') === 'їжак йой', 'ї and й stay letters');
      } finally { hits(''); I18N.setLang(prev, false); }
    });
    t('app: Space types in text fields and presses a focused button', () => {
      const A = window.__atlas;
      const press = (el, key, more) => el.dispatchEvent(new KeyboardEvent('keydown',
        Object.assign({ key, bubbles: true, cancelable: true }, more)));
      const ta = document.body.appendChild(document.createElement('textarea'));
      try {
        assert(press(ta, ' ') && !A.S.playing, 'textarea keeps its space');
        assert(press(document.getElementById('periodSel'), 'ArrowRight'), 'menu keeps its arrows');
        press(document.body, 'Tab');
        assert(press(document.getElementById('btnHelp'), ' ') && !A.S.playing, 'button reached by Tab');
        assert(press(document.body, 'ArrowLeft', { altKey: true }), 'Alt+← is the browser’s');
        press(document.body, ' ');
        assert(A.S.playing, 'Space elsewhere plays');
      } finally { ta.remove(); if (A.S.playing) A.togglePlay(); A.timeline.setWindow(1500, 100); }
    });
    t('timeline: a click on overlapping bars opens the visible one', () => {
      const tl = window.__atlas.timeline;
      if (!tl.canvas.clientWidth) return;    // phone layout: the tape has its own test
      tl.setViewRange(tl.minYear, tl.maxYear);
      tl.setWindow(1950, 100);
      let n = 0;
      for (const b of tl._bars) {
        const x = (b.x0 + b.x1) / 2;
        const pile = tl._bars.filter(o => o.y === b.y && x >= o.x0 && x <= o.x1);
        if (pile.length < 2) continue;
        const bright = pile.filter(o => o.inWin), top = (bright.length ? bright : pile).pop();
        if (tl._hit(x, b.y + 1.5).entry !== top.entry) throw new Error('at ' + b.entry.id);
        if (++n >= 300) break;
      }
      assert(n > 0, 'expected overlapping bars');
      tl.setWindow(1500, 100);
    });
    t('ui: the span label follows every window change', () => {
      const tl = window.__atlas.timeline;
      tl.width = 250; tl.onChange(tl.center, tl.width);        // what dragging an edge does
      assert(/250/.test(document.getElementById('spanLabel').textContent), document.getElementById('spanLabel').textContent);
      tl.setWindow(1500, 100);
    });
    t('ui: header era matches the timeline, every era has its note', () => {
      const tl = window.__atlas.timeline;
      for (const era of Timeline.ERAS) {
        tl.setWindow((era.y0 + era.y1) / 2, 20);
        window.__atlas.onTimeChange(true);
        assert(document.getElementById('eraNow').textContent === I18N.t('era_' + era.key), era.key);
        for (const m of I18N.langMeta)
          assert(I18N.keys(m.code).includes('eraNote_' + era.key), m.code + ' note: ' + era.key);
      }
      tl.setWindow(1500, 100);
    });
    await settle();
    t('i18n: header count is translated in every language', () => {
      const prev = I18N.lang, el = document.getElementById('countNow');
      window.__atlas.timeline.setWindow(-9000, 20);          // few pins: every switch redraws them all
      try {
        I18N.setLang('en', false);
        const en = el.textContent;
        for (const m of I18N.langMeta) if (m.code !== 'en') {
          I18N.setLang(m.code, false);
          assert(el.textContent !== en, m.code + ': ' + el.textContent);
        }
      } finally { I18N.setLang(prev, false); window.__atlas.timeline.setWindow(1500, 100); }
    });
    t('data: “present” only for what is still going on', () => {
      const A = window.__atlas, by = (id) => ENTRIES.find(e => e.id === id);
      const meta = (id) => {
        A.jumpToEntry(by(id));
        return document.querySelector('.pp-t small').textContent;
      };
      assert(meta('ub_kostiantynivka').includes(I18N.t('present')), 'unfinished battle');
      assert(!meta('no_harald_v').includes(I18N.t('present')), 'a reign that ended in 2026');
      for (const e of ENTRIES) assert(!e.ongoing || e.y1 >= 2026, e.id + ' is ongoing but ends in ' + e.y1);
      A.closePopup();
      A.timeline.setWindow(1500, 100);
    });
    await settle();
    t('overlay: travel paths diffed, not rebuilt per tick', () => {
      const A = window.__atlas;
      A.timeline.setWindow(1330, 100);
      const el1 = document.querySelector('.ol-path');
      assert(el1, 'paths present at 1330');
      A.timeline.setWindow(1360, 100);
      A.timeline.setWindow(1340, 100);
      assert(document.querySelector('.ol-path') === el1, 'same element reused across ticks');
      A.timeline.setWindow(2000, 30);
      assert(document.querySelectorAll('.ol-path').length === 0, 'removed when out of window');
      A.timeline.setWindow(1500, 100);
    });
    t('overlay: a route over the date line breaks at the map edge', () => {
      const d = Overlay.pathData([[0, 170], [10, -170], [10, -160]]);
      assert((d.match(/M/g) || []).length === 2, 'two pieces: ' + d);
      const xs = d.split(/(?=M)/).map(p => p.slice(1).split('L').map(q => +q.split(',')[0]));
      for (const p of xs) assert(Math.max(...p) - Math.min(...p) < 0.1, 'no leg across the map');
      assert(!/M.*M/.test(Overlay.pathData([[0, 10], [10, 20]])), 'plain route stays whole');
    });
    t('overlay: territories disabled (SHOW_TERRITORIES=false)', () => {
      assert(document.querySelectorAll('.ol-terr').length === 0, 'no polygons expected');
    });
    t('ui: from–to fields select an exact period', () => {
      const A = window.__atlas;
      const f = document.getElementById('yearFrom'), to = document.getElementById('yearTo');
      f.value = '-44'; to.value = '30';
      f.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      approx(A.timeline.center, -7, 2, 'window centred on 44 BC–30 AD');
      approx(A.timeline.width, 75, 2, 'window spans the typed years');
      f.value = ''; to.value = '';
      A.timeline._viewAnim = null;
      A.timeline.setWindow(1500, 100);
      A.timeline.setViewRange(A.timeline.minYear, A.timeline.maxYear);
    });
    document.getElementById('periodSel').value = 'middle';
    document.getElementById('periodSel').dispatchEvent(new Event('change'));
    {                                       // the view zoom animates via rAF — wait by state, not by clock
      const A = window.__atlas;
      // wait on frames, not timers — a headless run's virtual clock can fire
      // every timer before a single frame renders, which made this test flaky
      for (let i = 0; i < 240 && A.timeline._viewAnim; i++)
        await new Promise(r => requestAnimationFrame(() => r()));
    }
    t('ui: Period menu applies the era and zooms the view', () => {
      const A = window.__atlas;
      const sel = document.getElementById('periodSel');
      assert(sel.options.length === 9, 'placeholder + all + 7 eras, got ' + sel.options.length);
      approx(A.timeline.center, 975, 2, 'window centred on the Middle Ages');
      approx(A.timeline.width, 951, 2, 'era span becomes the window');
      assert(A.timeline.viewEnd - A.timeline.viewStart < 2000, 'view zoomed to the era');
      assert(sel.selectedIndex === 0, 'menu reset to its placeholder');
      A.timeline.setWindow(1500, 100);
      A.timeline.setViewRange(A.timeline.minYear, A.timeline.maxYear);
    });
    t('editor: pristine snapshot matches dataset size', () => {
      // no overrides in this session → reset state equals shipped data
      const ls = JSON.parse(localStorage.getItem('histmap.overrides') || '{"up":{},"del":[]}');
      assert(Object.keys(ls.up || {}).length === 0 && (ls.del || []).length === 0,
        'overrides present — run selftest with a clean profile');
    });
    t('runtime: zero uncaught errors this session', () => {
      const errs = window.__errs || [];
      assert(errs.length === 0, errs.slice(0, 3).join(' | '));
    });

    /* ── tags ───────────────────────────────────────────────────── */
    t('tags: registry valid, labels in all 11 languages', () => {
      const { TAGS, TAG_GROUPS } = HIST_DATA;
      const langs = I18N.langMeta.map(m => m.code);
      for (const [k, tg] of Object.entries(TAGS)) {
        assert(TAG_GROUPS[tg.group], k + ': bad group "' + tg.group + '"');
        for (const l of langs) {
          const v = l === 'en' ? tg.label : tg['label_' + l];   // en lives in the bare `label`, like CATS
          assert(typeof v === 'string' && v.length > 0, 'tag ' + k + ' missing label_' + l);
        }
      }
      for (const [k, g] of Object.entries(TAG_GROUPS))
        for (const l of langs) {
          const v = l === 'en' ? g.label : g['label_' + l];
          assert(typeof v === 'string' && v.length > 0, 'group ' + k + ' missing label_' + l);
        }
    });
    t('tags: entries reference registry keys, batches covered', () => {
      const c = (k) => ENTRIES.filter(e => (e.tags || []).includes(k)).length;
      assert(c('ww2') >= 80, 'ww2 >= 80, got ' + c('ww2'));
      assert(c('napoleonic') >= 55, 'napoleonic >= 55, got ' + c('napoleonic'));
      assert(c('ww1') >= 70, 'ww1 >= 70, got ' + c('ww1'));
      assert(c('alexander') >= 9, 'alexander >= 9, got ' + c('alexander'));
      assert(c('battle') >= 100, 'battle >= 100, got ' + c('battle'));
      for (const e of ENTRIES)
        for (const k of (e.tags || []))
          assert(HIST_DATA.TAGS[k], e.id + ': unknown tag "' + k + '"');
      const toulon = ENTRIES.find(e => e.id === 'nb_toulon');
      assert(toulon && toulon.tags.includes('siege') && toulon.tags.includes('napoleonic'),
        'nb_toulon must carry siege + napoleonic');
    });
    t('ui: tag chips render in both facet rows', () => {
      const kind = document.querySelectorAll('#chips .gchip').length;
      const ev = document.querySelectorAll('#chips .echip').length;
      assert(kind === 10, '10 kind chips, got ' + kind);
      assert(ev === 11, '11 event chips, got ' + ev);
      assert(document.querySelectorAll('#chips .tagrow-l').length === 2, 'two facet row labels');
    });
    t('app: tag chips filter markers facet-wise (OR in row, AND across)', () => {
      const A = window.__atlas;
      A.timeline.setWindow(1793, 20);        // Napoleon's rise — Toulon 1793 … Austerlitz 1805
      A.onTimeChange(true);
      const before = A.S.active.size;
      assert(before > 5, 'markers expected around 1805, got ' + before);
      const evChip = [...document.querySelectorAll('#chips .echip')]
        .find(c => c.dataset.k === 'tag:ev:napoleonic');
      assert(evChip, 'napoleonic chip present');
      evChip.click();
      assert(evChip.classList.contains('on'), 'chip toggled on');
      const napo = [...A.S.active.keys()];
      assert(napo.length > 0 && napo.length < before, 'napoleonic filter narrowed ' + before + ' → ' + napo.length);
      assert(napo.every(id => (ENTRIES.find(e => e.id === id).tags || []).includes('napoleonic')),
        'every shown pin carries the tag');
      const kindChip = [...document.querySelectorAll('#chips .gchip')]
        .find(c => c.dataset.k === 'tag:kind:siege');
      kindChip.click();
      const sieges = [...A.S.active.keys()];
      assert(sieges.length > 0 && sieges.length < napo.length, 'siege facet narrowed further');
      assert(sieges.every(id => {
        const tg = ENTRIES.find(e => e.id === id).tags || [];
        return tg.includes('napoleonic') && tg.includes('siege');
      }), 'facets AND-combined across rows');
      document.querySelector('#chips .allchip').click();
      assert(A.S.active.size === before, 'reset restores the unfiltered window');
      A.timeline.setWindow(1500, 100);
    });
    t('app: popup shows tag badges for the selected pin', () => {
      const A = window.__atlas;
      const prev = I18N.lang;
      try {
        I18N.setLang('en', false);
        A.timeline.setWindow(1793, 4);
        A.selectEntry(ENTRIES.find(e => e.id === 'nb_toulon'), false);
        const tags = [...document.querySelectorAll('#popup .pp-tag')].map(x => x.textContent.trim());
        assert(tags.some(x => x.toLowerCase().includes('napoleonic')), 'napoleonic badge, got: ' + tags.join(' | '));
        assert(tags.some(x => x.toLowerCase().includes('siege')), 'siege badge, got: ' + tags.join(' | '));
        document.querySelector('#popup .pp-close').click();
      } finally {
        I18N.setLang(prev, false);
      }
      A.timeline.setWindow(1500, 100);
    });
    t('app: the side panel never covers the map on wide screens', () => {
      if (innerWidth <= 980) return;
      const A = window.__atlas, sp = document.getElementById('sidepanel');
      const wasClosed = sp.classList.contains('closed');
      const width = () => document.getElementById('map').clientWidth;
      if (wasClosed) document.getElementById('btnPanel').click();
      const open = width();
      document.getElementById('btnPanel').click();
      const closed = width();
      A.timeline.setWindow(1793, 4);
      A.selectEntry(ENTRIES.find(e => e.id === 'nb_toulon'), false);
      const stayed = sp.classList.contains('closed');
      A.closePopup();
      if (!wasClosed) document.getElementById('btnPanel').click();
      A.timeline.setWindow(1500, 100);
      assert(closed - open === sp.offsetWidth, 'map narrows by the panel width: ' + open + ' / ' + closed);
      assert(stayed, 'selecting a pin must not reopen a closed panel');
    });
    t('app: selecting with the panel closed does not scroll the map away', () => {
      const A = window.__atlas, main = document.getElementById('main');
      const wasClosed = document.getElementById('sidepanel').classList.contains('closed');
      if (!wasClosed) document.getElementById('btnPanel').click();
      A.timeline.setWindow(1793, 60);
      A.selectEntry(ENTRIES.find(e => e.id === 'nb_toulon'), false);
      const off = document.getElementById('map').getBoundingClientRect().top - main.getBoundingClientRect().top;
      const moved = main.scrollTop || main.scrollLeft || off;
      A.closePopup();
      if (!wasClosed) document.getElementById('btnPanel').click();
      A.timeline.setWindow(1500, 100);
      assert(!moved, '#main scrolled by ' + moved);
    });
    t('app: contemporaries mode folds the popup into a strip', () => {
      const A = window.__atlas, pp = document.getElementById('popup');
      const en = ENTRIES.find(e => e.t === 'p' && e.y0 > 1400 && e.y1 < 1800 && I18N.visibleInLang(e, I18N.lang));
      A.timeline.setWindow((en.y0 + en.y1) / 2, 60);
      A.selectEntry(en, false);
      pp.querySelector('.pp-ctmp').click();
      try {
        assert(A.S.contemp === en && pp.classList.contains('docked'), 'popup docked');
        assert(pp.offsetHeight < 70, 'strip height, got ' + pp.offsetHeight);
        pp.querySelector('.pp-fold').click();
        assert(getComputedStyle(pp.querySelector('.pp-desc')).display !== 'none', 'unfolds');
        pp.querySelector('.pp-exit').click();
        assert(!A.S.contemp && A.S.selected === en && !pp.classList.contains('docked'), 'exit keeps the selection');
      } finally {
        A.closePopup();
        A.timeline.setWindow(1500, 100);
      }
    });
    /* ── links, Back, tours, card (address bar and history) ───────── */
    {
      const A = window.__atlas, byId = (id) => ENTRIES.find(e => e.id === id);
      const param = (k) => new URLSearchParams(location.search).get(k);
      const back = () => new Promise(r => { window.addEventListener('popstate', () => setTimeout(r, 0), { once: true }); history.back(); });
      const chip = (k) => document.querySelector('#chips [data-k="' + k + '"]');
      const langWas = I18N.lang;

      A.closePopup();
      A.timeline.setWindow(1500, 100);
      A.jumpToEntry(byId('leonardo'));
      const first = [param('e'), param('lang')];
      const y1 = A.timeline.center;
      chip('tag:kind:battle').click();
      A.jumpToEntry(byId('konotop'));
      const second = [param('e'), param('kind')];
      await back();
      const b1 = [A.S.selected && A.S.selected.id, Math.round(A.timeline.center), [...A.S.tagKinds].join()];
      await back();
      const b2 = [A.S.selected, Math.round(A.timeline.center), A.S.tagKinds.size];
      t('app: the address names the open entry, the filters and the language', () => {
        assert(first.join() === 'leonardo,' + langWas, 'after the first entry: ' + first);
        assert(second.join() === 'konotop,battle', 'after the second: ' + second);
      });
      t('app: Back returns to the previous entry, then to the map', () => {
        assert(b1[1] === Math.round(y1), 'year of the first entry: ' + b1[1] + ' / ' + y1);
        assert(b2[0] === null && b2[1] === 1500 && b2[2] === 0, 'start view: ' + b2);
        assert(!document.getElementById('popup').classList.contains('open'), 'card closed');
      });

      t('app: an entry asked for by name shows up in spite of the filters', () => {
        chip('war').click();
        A.jumpToEntry(byId('konotop'));
        assert(A.S.active.has('konotop') && A.S.markerEls.has('konotop'), 'its pin is on the map');
        assert(A.S.cats.has('war') && chip('war').classList.contains('on'), 'filter off, chip agrees');
      });
      t('app: filters fold away and count what is set', () => {
        const more = chip('__more'), box = document.getElementById('chipsMore'), wasOpen = !box.hidden;
        if (wasOpen) more.click();
        assert(box.hidden && chip('__all').hidden, 'folded, nothing to reset');
        chip('religion').click();
        const prev = I18N.lang;
        I18N.setLang(prev === 'de' ? 'fr' : 'de', false);
        assert(!chip('religion').classList.contains('on'), 'chip stays off after a language switch');
        I18N.setLang(prev, false);
        assert(/1/.test(chip('__more').textContent) && !chip('__all').hidden, 'one filter: ' + chip('__more').textContent);
        chip('__all').click();
        assert(A.S.cats.has('religion') && chip('__all').hidden, 'reset');
        chip('__more').click();
        assert(!document.getElementById('chipsMore').hidden && chip('__more').getAttribute('aria-expanded') === 'true', 'unfolds');
        if (!wasOpen) chip('__more').click();
      });
      t('app: the card links to related entries, sources and a report form', () => {
        A.jumpToEntry(byId('konotop'));
        const pp = document.getElementById('popup');
        const also = [...pp.querySelectorAll('.pp-also button')].map(b => b.dataset.id);
        assert(also.length > 0 && also.length <= 4 && !also.includes('konotop'), 'related: ' + also);
        const href = [...pp.querySelectorAll('.pp-links a')].map(a => a.href);
        assert(href[0].includes(I18N.lang + '.wikipedia.org'), href[0]);
        assert(/\/issues\/new\?title=/.test(href[1]) && href[1].includes('konotop'), href[1]);
        assert([...pp.querySelectorAll('a')].every(a => a.rel === 'noopener' && a.target === '_blank'), 'new tab');
        assert(getComputedStyle(pp.querySelector('.pp-desc')).userSelect === 'text', 'text can be selected');
        pp.querySelector('.pp-also button').click();
        assert(A.S.selected.id === also[0], 'opens the related entry');
        A.jumpToEntry(ENTRIES.find(e => /uk\.wikipedia «/.test(I18N.entrySrc(e)) && I18N.visibleInLang(e, I18N.lang)));
        assert(/uk\.wikipedia\.org/.test(pp.querySelector('.pp-src a').href), 'source is a link');
        A.closePopup();
      });
      t('app: a contemporaries link keeps whose contemporaries they are', () => {
        A.jumpToEntry(byId('leonardo'));
        document.querySelector('.pp-ctmp').click();
        A.selectEntry([...A.S.active.values()].find(e => e.id !== 'leonardo'), false);
        assert(param('ctmp') === 'leonardo' && param('e') !== 'leonardo', location.search);
        A.closePopup();
      });
      t('data: related entries exist and never repeat', () => {
        HIST_RELATED({ id: 'zz', t: 'e', cat: 'war', y0: 1500, y1: 1500, lat: 0, lon: 0 }, ENTRIES, HIST_DATA.TAGS, () => true);   // texts missing
        for (const e of ENTRIES.filter((x, i) => i % 40 === 0)) {
          const r = HIST_RELATED(e, ENTRIES, HIST_DATA.TAGS, () => true);
          assert(new Set(r).size === r.length && !r.includes(e) && r.length <= 4, e.id);
        }
      });
      t('ui: the Period menu says what it is', () => {
        assert(document.getElementById('periodSel').options[0].textContent === I18N.t('periodPh'), 'placeholder text');
      });
      t('tours: pause, back and the visitor’s own steps', () => {
        const $ = (id) => document.getElementById(id);
        A.startTour(TOURS[0]);
        try {
          assert(A.tour.i === 0 && $('tourPrev').disabled, 'starts at the first stop');
          $('tourNext').click(); $('tourNext').click(); $('tourPrev').click();
          assert(A.tour.i === 1 && /^2 /.test($('tourStep').textContent), 'one stop back: ' + $('tourStep').textContent);
          $('tourPause').click();
          assert(A.tour.paused, 'paused');
          $('tourPause').click();
          assert(!A.tour.paused, 'resumed');
          document.getElementById('main').dispatchEvent(new Event('pointerdown'));
          assert(A.tour.paused && A.tour.i === 1, 'touching the map pauses');
        } finally { $('tourStop').click(); }
        assert(!A.tour, 'stopped');
      });
      A.closePopup();
      A.timeline.setWindow(1500, 100);
      await settle();
    }
    t('ui: tag chips relocalize on language switch', () => {
      const prev = I18N.lang;
      try {
        I18N.setLang('uk', false);
        const bitva = [...document.querySelectorAll('#chips .gchip')]
          .find(c => c.dataset.k === 'tag:kind:battle');
        assert(bitva && bitva.textContent.includes('Битва'), 'battle chip localized to uk');
        const ww2 = [...document.querySelectorAll('#chips .echip')]
          .find(c => c.dataset.k === 'tag:ev:ww2');
        assert(ww2 && ww2.textContent.includes('Друга світова війна'), 'ww2 chip localized to uk');
      } finally {
        I18N.setLang(prev, false);
      }
    });

    /* ── phone layout (js/mobile.js) — the gesture tests run only when the
     *    page is in the portrait-phone layout (open ?selftest=1 on a phone
     *    or in a ≤700 px portrait viewport) ─────────────────────────── */
    t('app: a phone held sideways leaves the map room, the card stays beside its pin', () => {
      if (!matchMedia(window.__SHORT_MQ).matches) return;
      const A = window.__atlas;
      const m = document.getElementById('map').getBoundingClientRect();
      assert(m.height >= innerHeight * 0.45, 'map is only ' + Math.round(m.height) + ' px of ' + innerHeight);
      A.timeline.setWindow(1793, 4);
      const en = ENTRIES.find(e => e.id === 'nb_toulon');
      const n = PROJ.fromLatLon(en.lat, en.lon);
      A.map.setView(n.nx, n.ny, 5);
      A.selectEntry(en, false);
      const p = document.getElementById('popup').getBoundingClientRect();
      const d = A.S.markerEls.get(en.id).querySelector('.dot').getBoundingClientRect();
      A.closePopup();
      A.timeline.setWindow(1500, 100);
      assert(p.top >= m.top && p.bottom <= m.bottom + 0.5 && p.left >= 0 && p.right <= innerWidth, 'card sticks out of the map');
      assert(p.right <= d.left || p.left >= d.right, 'card covers its pin');
    });
    // the text pages for search engines are written by tools/build_pages.js
    const hub = await fetch('history/' + I18N.lang + '/index.html').then(r => r.ok ? r.text() : '').catch(() => '');
    const p17 = await fetch('history/' + I18N.lang + '/17th-century.html').then(r => r.ok ? r.text() : '').catch(() => '');
    t('text pages: up to date with the data', () => {
      const n = +(hub.match(/data-n="(\d+)"/) || [])[1], want = ENTRIES.filter(e => I18N.visibleInLang(e)).length;
      assert(n === want, 'pages hold ' + n + ' entries, the atlas ' + want + ' — run node tools/build_pages.js');
      const en = ENTRIES.find(e => e.id === 'konotop');
      assert(p17.includes('id="konotop"') && p17.includes(I18N.entryName(en)), 'Konotop missing on the 17th-century page');
    });
    const M = window.__mobile;
    t('mobile: phone UI exists and shows only in the phone layout', () => {
      assert(M, 'window.__mobile missing');
      const phone = document.documentElement.classList.contains('m');
      const shown = (id) => getComputedStyle(document.getElementById(id)).display !== 'none';
      assert(shown('mtime') === phone, 'phone time bar visibility');
      assert(shown('tlwrap') === !phone, 'desktop timeline visibility');
      assert(shown('controls') === !phone, 'desktop transport visibility');
    });
    if (M && M.isM()) {
      const A = window.__atlas, tl = A.timeline, tape = M.tape;
      const fire = (el, type, x, y, id) => el.dispatchEvent(new PointerEvent(type, {
        pointerId: id || 1, clientX: x, clientY: y, bubbles: true, cancelable: true,
        isPrimary: (id || 1) === 1, pointerType: 'touch' }));

      t('mobile: header and time bar fit the screen width', () => {
        assert(document.documentElement.scrollWidth <= innerWidth + 1, 'page wider than the screen');
        for (const sel of ['#mMenuBtn', '#mSpeed', '#mWide'])
          assert(document.querySelector(sel).getBoundingClientRect().right <= innerWidth + 0.5, sel + ' off-screen');
      });
      t('mobile: the tape lens spans the window at any width', () => {
        for (const w of [10, 100, 1000]) {
          tl.setWindow(1500, w);
          approx(tape.xOf(tl.winEnd) - tape.xOf(tl.winStart), tape.winPx, 0.5, 'lens at ' + w + ' years');
          approx(tape.yearAt(tape.W / 2), tl.center, 1e-6, 'tape centre = window centre');
        }
        tl.setWindow(1500, 100);
      });
      t('mobile: dragging the tape moves time by the dragged distance', () => {
        tl.setWindow(1500, 100);
        const r = tape.cv.getBoundingClientRect(), y = r.top + 40, ppy = tape.ppy;
        fire(tape.cv, 'pointerdown', r.left + 250, y);
        fire(tape.cv, 'pointermove', r.left + 230, y);
        fire(tape.cv, 'pointermove', r.left + 150, y);
        fire(tape.cv, 'pointerup', r.left + 150, y);
        tape.stopFling();
        approx(tl.center, 1500 + 100 / ppy, 0.01, 'finger 100 px left = 100 px of tape later');
        tl.setWindow(1500, 100);
      });
      t('mobile: pinching the tape changes the window span', () => {
        tl.setWindow(1500, 100);
        const r = tape.cv.getBoundingClientRect(), y = r.top + 40;
        fire(tape.cv, 'pointerdown', r.left + 150, y, 1);
        fire(tape.cv, 'pointerdown', r.left + 250, y, 2);
        fire(tape.cv, 'pointermove', r.left + 350, y, 2);       // fingers 100 → 200 px apart
        fire(tape.cv, 'pointerup', r.left + 350, y, 2);
        fire(tape.cv, 'pointerup', r.left + 150, y, 1);
        approx(tl.width, 50, 0.5, 'spreading ×2 halves the window');
        approx(tl.center, 1500, 0.01, 'pinch keeps the centre');
        tl.setWindow(1500, 100);
      });
      t('mobile: tapping a ribbon bar opens that entry', () => {
        tl.setWindow(1500, 100);
        tape.draw();
        const r = tape.cv.getBoundingClientRect();
        const bar = tape._bars.find(b => b.entry.y0 >= tl.winStart && b.entry.y1 <= tl.winEnd &&
                                         b.x1 - b.x0 > 4 && b.x0 > 0 && b.x1 < tape.W);
        assert(bar, 'expected a bar inside the window at 1500');
        const x = (bar.x0 + bar.x1) / 2, y = bar.y;
        fire(tape.cv, 'pointerdown', r.left + x, r.top + y);
        fire(tape.cv, 'pointerup', r.left + x, r.top + y);
        const sel = A.S.selected;
        assert(sel, 'nothing selected');
        assert(tape._bars.some(b => b.entry === sel && x >= b.x0 - 7 && x <= b.x1 + 7 && Math.abs(y - b.y) <= 7),
          'selected entry ' + sel.id + ' is not under the tap');
        A.closePopup();
      });
      t('mobile: overview bar holds the whole history', () => {
        const ov = M.overview;
        for (const y of [-3000, 0, 1000, 1500, 1900])
          approx(ov.yearAt(ov.xOf(y)), y, 2, 'round-trip ' + y);
        assert(ov.xOf(tl.minYear) >= 0 && ov.xOf(tl.maxYear) <= ov.W, 'whole history on the bar');
      });
      t('mobile: span chips set the window', () => {
        M.openJump();
        document.querySelector('#mjSpans [data-n="250"]').click();
        approx(tl.width, 250, 0.01, 'window = 250 years');
        M.closeJump();
        tl.setWindow(1500, 100);
      });
      t('mobile: go-to-year sheet accepts a BC year', () => {
        M.openJump();
        assert(document.getElementById('mJump').classList.contains('open'), 'sheet open');
        document.getElementById('mjYear').value = '753';
        document.querySelector('#mJump .mj-seg [data-e="bc"]').click();
        document.getElementById('mjGo').click();
        assert(!document.getElementById('mJump').classList.contains('open'), 'sheet closes on Go');
      });
      // animations run on requestAnimationFrame: wait for real frames, not
      // timers (a headless run's virtual clock fires timers without frames)
      const frame = () => new Promise(r => requestAnimationFrame(() => r()));
      for (let i = 0; i < 240 && tl._anim; i++) await frame();   // animateCenterTo
      t('mobile: … and lands on 753 BC', () => {
        approx(tl.center, -753, 1, 'window centred on 753 BC');
        tl.setWindow(1500, 100);
      });
      tl.setWindow(1500, 100);
      tape.fling(-2);                      // finger flicked left → forward in time
      for (let i = 0, t0 = performance.now(); i < 240 && performance.now() - t0 < 400; i++) await frame();
      t('mobile: a flick keeps travelling (momentum)', () => {
        const c = tl.center;
        tape.stopFling();
        tl.setWindow(1500, 100);
        assert(c > 1510, 'momentum should carry time forward, centre ' + c.toFixed(1));
      });
    }

    /* ── report ─────────────────────────────────────────────────── */
    const fails = results.filter(r => r[0] === 'FAIL');
    const box = document.createElement('pre');
    box.id = 'selftestBox';
    box.textContent = results.map(([s, n, m]) =>
      (s === 'PASS' ? '  ✓ ' : '  ✗ ') + n + (m ? '\n      → ' + m : '')).join('\n') +
      '\n\n' + (fails.length ? fails.length + ' FAILURE(S)' : 'ALL ' + results.length + ' TESTS PASSED');
    document.body.appendChild(box);
    document.title = 'SELFTEST ' + (fails.length ? 'FAIL (' + fails.length + ')' : 'OK');
    console.log('%c' + box.textContent,
      'color:' + (fails.length ? '#ff8080' : '#7ed957'));
  }

  if (document.readyState === 'loading')
    document.addEventListener('DOMContentLoaded', run);
  else run();
})();
