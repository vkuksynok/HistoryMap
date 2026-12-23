/* ── related.js ───────────────────────────────────────────────────
 * Picks the few entries most closely tied to a given one, for the "See
 * also" block of the popup. Nothing is stored in the data: the ties are
 * read from the canonical English texts (who mentions whom), the
 * historical-event tags, the place and the time, so entries added later
 * are covered at once.
 * ───────────────────────────────────────────────────────────────── */
(function () {
  'use strict';

  const EVENT_HEAD = /^(?:The )?(?:(?:First|Second|Third|Fourth|Great) )?(?:Battles?|Sieges?|Fall|Sack|Treaty|Peace|Union|Conquest|Capture|Defen[cs]e|Liberation|Storming|Founding|Death|Coronation) (?:of|for|at) (?:the )?/;
  const NOT_SURNAME = /^(?:[IVXL]+|Great|Elder|Younger|Wise|Bold|Terrible|Conqueror)$/;

  /* what other texts call this entry: its full name, and a short form that is
   * only trusted when the two entries are close in time */
  const keys = new WeakMap();
  function keysOf(en) {
    let k = keys.get(en);
    if (k) return k;
    const full = (en.name || '').replace(/\s*\(.*?\)/g, '').trim();
    let short = '';
    if (en.t === 'p') {
      const w = full.split(' ');
      const last = w[w.length - 1];
      if (/ (?:of|the) /.test(full)) short = full.split(/ (?:of|the) /)[0];     // Charles XII of Sweden
      else if (w.length > 1 && last.length >= 5 && !NOT_SURNAME.test(last)) short = last;
      if (short.length < 5 || !(/ /.test(short) || short === last)) short = '';
    } else if (EVENT_HEAD.test(full)) {
      short = full.replace(EVENT_HEAD, '');
    }
    keys.set(en, k = { full: full.length >= 5 ? full : '', short: short.length >= 4 ? short : '' });
    return k;
  }

  const letter = /[\p{L}\p{N}]/u;
  /* alone: a surname counts only without a first name before it — "Neil
   * Armstrong" says nothing about Louis Armstrong */
  function mentions(text, word, alone) {
    if (!word || !text) return false;
    for (let i = text.indexOf(word); i !== -1; i = text.indexOf(word, i + 1)) {
      if (letter.test(text.charAt(i - 1)) || letter.test(text.charAt(i + word.length))) continue;
      if (alone && /\p{Lu}[\p{L}’.-]* $/u.test(text.slice(0, i))) continue;
      return true;
    }
    return false;
  }

  /* years between two entries; 0 = they overlap */
  const gap = (a, b) => Math.max(0, a.y0 - b.y1, b.y0 - a.y1);

  function km(a, b) {                      // good enough for "in the same town / region"
    let dl = Math.abs(a.lon - b.lon);
    if (dl > 180) dl = 360 - dl;
    return 111 * Math.hypot(dl * Math.cos((a.lat + b.lat) * Math.PI / 360), a.lat - b.lat);
  }

  function mentionScore(from, to, years) {
    const k = keysOf(to);
    if (mentions(from.d, k.full)) return years <= 150 ? 6 : 0;
    const field = (e) => /politics|war|empire|religion/.test(e.cat) ? 'power' : e.cat;
    return years <= (to.t === 'p' ? 0 : 5) && field(from) === field(to) && mentions(from.d, k.short, to.t === 'p') ? 4 : 0;
  }

  /**
   * @param {object} en          the entry the popup shows
   * @param {object[]} entries   the whole dataset
   * @param {object} TAGS        tag registry (group 'ev' = a historical event)
   * @param {function} allowed   (entry) => may it be offered at all
   * @param {number} max
   * @returns {object[]} in order of time
   */
  function related(en, entries, TAGS, allowed, max = 4) {
    const evTags = (en.tags || []).filter(k => TAGS[k] && TAGS[k].group === 'ev');
    const found = [];
    for (const o of entries) {
      if (o === en || o.id === en.id) continue;
      const years = gap(en, o);
      if (years > 150) continue;
      let s = mentionScore(en, o, years) + mentionScore(o, en, years);
      if (years <= 30) {
        const d = km(en, o);
        const apart = en.t === 'e' && o.t === 'e' ? Math.abs(en.y0 - o.y0) : years;
        if (evTags.length && o.tags && evTags.some(k => o.tags.includes(k))) s += 2;
        if (en.cat === o.cat && en.t === o.t) s += 1;
        // the same town, or the same region at nearly the same time
        if (d < 60) s += 1.5;
        s += Math.max(0, 2 - d / 500 - apart / 15);
      }
      if (s < 2 || !allowed(o)) continue;
      // of equal ties the closer in time, then the shorter-lived (a battle before an empire)
      found.push({ o, s: s - Math.min(1, (Math.abs(en.y0 - o.y0) + Math.abs(en.y1 - o.y1)) / 150) });
    }
    return found.sort((a, b) => b.s - a.s).slice(0, max).map(f => f.o).sort((a, b) => a.y0 - b.y0 || a.y1 - b.y1);
  }

  window.HIST_RELATED = related;
})();
