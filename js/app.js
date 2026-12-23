/* ── app.js ───────────────────────────────────────────────────────
 * Wires everything together: map view ⇄ time window ⇄ markers,
 * side list, category filters, search, popup, playback, keyboard.
 * ───────────────────────────────────────────────────────────────── */
(function () {
  'use strict';

  const { CATS, TAGS, TAG_GROUPS, ENTRIES } = window.HIST_DATA;
  const { t, plural, entryName, entryPlace, entryDesc, entrySrc, catLabel, tourField, visibleInLang, fold } = I18N;
  const $ = (id) => document.getElementById(id);

  /* entry text can carry HTML (imported/exported JSON) — always escape it */
  const esc = (s) => String(s).replace(/[&<>"']/g,
    ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  window.esc = esc;   // editor.js renders entry fields too

  /* ── state ──────────────────────────────────────────────────── */
  const S = {
    cats: new Set(Object.keys(CATS)),     // enabled categories
    tagKinds: new Set(),                  // enabled 'kind' tag filters (empty = all)
    tagEvs: new Set(),                    // enabled historical-event tag filters
    showEvents: true,
    showPersons: true,
    search: '',
    selected: null,
    playing: false,
    speed: 30,                            // years / second
    active: new Map(),                    // id -> entry: everything in the time window that passes the filters
    markerEls: new Map(),                 // id -> element: only the pins that can be seen (see syncPins)
    clusterEls: new Map(),                // cell key -> cluster bubble el
    syncedAt: null,                       // map centre of the last syncPins
    contemp: null,                        // anchor figure for contemporaries mode
    mini: false,                          // popup collapsed to its header strip
    fan: null,                            // active hover fan-out ({ids, els, timer})
    lastListRender: 0,
    listDirty: true,
    _listKey: ''
  };

  const LABEL_Z = 3.6;                     // pins carry their names from this zoom on
  const PIN_PAD = 240;                     // px around the map kept filled with pins, so a pan has them ready
  const FLY_ZOOM = 5.2;
  const CLUSTER_Z = 5.0, CLUSTER_CELL = 90;   // low-zoom clustering (layer px per cell)
  const FAN_GAP = 32;                      // px: dots closer than this count as a pile (dot = 26px)
  const FAN_STEP = 36;                     // px between fanned pins
  const FAN_CLOSE_MS = 240;
  // real-hover devices only — on touch there is no hover to fan out with
  const CAN_HOVER = matchMedia('(hover: hover) and (pointer: fine)').matches;
  // …but the media query is only a hint (some phones and touch laptops
  // misreport it), so a tap is also recognised from the pointer itself
  let touchAt = -1e9;                      // time of the last touch/pen pointerdown
  document.addEventListener('pointerdown', (ev) => {
    touchAt = ev.pointerType === 'mouse' ? -1e9 : performance.now();
  }, true);
  // within this window after a touch, mouse events are the browser's
  // emulation of that tap — not a real hover
  const recentTouch = () => performance.now() - touchAt < 1000;
  const isTouchTap = (ev) => ev && ev.pointerType ? ev.pointerType !== 'mouse'
                                                  : (!CAN_HOVER || recentTouch());

  const eraKey = (y) =>
    y < -3200 ? 'prehistory' :
    y < -800 ? 'early_civ' :
    y < 500 ? 'antiquity' :
    y < 1450 ? 'middle' :
    y < 1750 ? 'early_modern' :
    y < 1945 ? 'modern' : 'contemporary';

  const yearsLabel = (en) =>
    en.ongoing ? `${fmtYear(en.y0)} – ${t('present')}` :     // living people, unfinished events
    en.y0 === en.y1 ? fmtYear(en.y0) :
    `${fmtYear(en.y0)} – ${fmtYear(en.y1)}`;

  /* ── init ───────────────────────────────────────────────────── */

  let overlay = null;

  // js/boot.js has already put the map on screen (at the saved or linked place)
  const map = window.__bootMap;
  map.cb = {
    onZoomChange: () => {
      syncPins(false); positionPopup();
      map.markerLayer.classList.toggle('show-labels', map.zoom >= LABEL_Z);
      overlay.layout(map.worldSize(), map.zoom);
    },
    onPan: () => {
      unspread();
      if (pannedFar()) syncPins(false);
      positionPopup();
    },
    onMoveEnd: () => {
      if (!S.syncedAt || S.syncedAt.cx !== map.cx || S.syncedAt.cy !== map.cy) syncPins(false);
      saveState();
    }
  };

  const timeline = new Timeline($('timeline'), {
    entries: ENTRIES,
    minYear: -12000, maxYear: 2030,
    center: 1500, width: 100,
    onChange: (c, w) => { spanLabel(); onTimeChange(false); saveStateSoon(); },
    onSelect: (en) => selectEntry(en, false),
    onEra: (era) => applyEra(era)
  });

  overlay = new Overlay(map.worldEl);

  /* URL state (?y=&w=&vs=&ve=) overrides the saved time window;
   * the map's own part (lat, lon, z) is read by js/boot.js */
  const qp = new URLSearchParams(location.search);
  const urlView = qp.has('y') ? {
    y: parseFloat(qp.get('y')),
    w: parseFloat(qp.get('w')),
    vs: parseFloat(qp.get('vs')),
    ve: parseFloat(qp.get('ve'))
  } : null;

  /* restore saved view */
  try {
    if (urlView && isFinite(urlView.y)) {
      timeline.setWindow(urlView.y, isFinite(urlView.w) ? urlView.w : 100, false);
      if (isFinite(urlView.vs) && isFinite(urlView.ve))
        timeline.setViewRange(urlView.vs, urlView.ve);
    } else {
      const sv = JSON.parse(localStorage.getItem('histmap.view') || 'null');
      if (sv) {
        timeline.setWindow(sv.center, sv.width, false);
        if (isFinite(sv.vs) && isFinite(sv.ve))
          timeline.setViewRange(sv.vs, sv.ve);
      }
    }
  } catch (e) { /* ignore */ }

  // the panel's first state is set in js/boot.js, before the map measures itself
  const NARROW = matchMedia('(max-width: 980px)');
  const SHORT = matchMedia(window.__SHORT_MQ);   // a phone held sideways: the card stands beside its pin

  function setPanel(open) {
    $('sidepanel').classList.toggle('closed', !open);
    syncDock();
    if (open) renderList();                // a closed panel is not kept up to date
  }
  // #main.docked narrows the map to the area beside the panel (style.css)
  function syncDock() {
    $('main').classList.toggle('docked', !$('sidepanel').classList.contains('closed'));
  }


  /* ══ markers ═════════════════════════════════════════════════ */

  function passesFilters(en) {
    if (!visibleInLang(en, I18N.lang)) return false;   // pin not in this language version
    if (!S.cats.has(en.cat)) return false;
    if (en.t === 'e' && !S.showEvents) return false;
    if (en.t === 'p' && !S.showPersons) return false;
    // tag facets: within a facet row any match passes, rows combine with AND
    if (S.tagKinds.size || S.tagEvs.size) {
      const tg = en.tags || [];
      if (S.tagKinds.size && !tg.some(k => S.tagKinds.has(k))) return false;
      if (S.tagEvs.size && !tg.some(k => S.tagEvs.has(k))) return false;
    }
    if (S.contemp) {
      // contemporaries mode: only figures whose life overlapped the anchor's
      if (en.t !== 'p') return false;
      if (!(en.y0 <= S.contemp.y1 && en.y1 >= S.contemp.y0)) return false;
    }
    if (S.search) {
      const q = fold(S.search);
      if (searchRank(en, q) === NO_MATCH && !fold(catLabel(CATS[en.cat])).includes(q)) return false;
    }
    return true;
  }

  /* ── search matching — folded texts (I18N.fold) of the display language and
   * of the canonical English fields, kept until the language or data change */
  const NO_MATCH = 99;
  let foldKey = '', folded = new Map();

  function foldedTexts(en) {
    const key = I18N.lang + '|' + I18N.overlayReady(I18N.lang) + '|' + (HIST_DATA.rev || 0);
    if (key !== foldKey) { foldKey = key; folded = new Map(); }
    let f = folded.get(en);
    if (!f) {
      f = {
        names: [fold(entryName(en)), fold(en.name)],
        rest: [entryPlace(en), en.place, entryDesc(en), en.d].map(fold)
      };
      folded.set(en, f);
    }
    return f;
  }

  /* how well an entry answers a folded query: 0 = the name itself … 4 = only
   * mentioned in the place or description, NO_MATCH = not at all */
  function searchRank(en, q) {
    const { names, rest } = foldedTexts(en);
    let best = NO_MATCH;
    for (const n of names) {
      const i = n.indexOf(q);
      if (i === -1) continue;
      const next = n.charAt(q.length);
      best = Math.min(best,
        n === q ? 0 :
        i === 0 ? (/[\p{L}\p{N}]/u.test(next) ? 2 : 1) :          // whole first word, or its beginning
        n.includes(' ' + q) ? 2 : 3);
    }
    return best < NO_MATCH ? best : rest.some(s => s.includes(q)) ? 4 : NO_MATCH;
  }

  /* map position of an entry; editing one replaces its object, so nothing goes stale */
  const norms = new WeakMap();
  function normOf(en) {
    let n = norms.get(en);
    if (!n) norms.set(en, n = PROJ.fromLatLon(en.lat, en.lon));
    return n;
  }

  function makeMarker(en) {
    const cat = CATS[en.cat];
    const el = document.createElement('div');
    el.className = `marker c-${en.cat} t-${en.t}`;
    el.dataset.id = en.id;
    el._en = en;
    el.innerHTML =
      `<div class="dot" style="border-color:${cat.color};color:${cat.color}">${en.t === 'p' ? '👤' : cat.icon}</div>` +
      `<div class="label" style="--c:${cat.color}">${esc(entryName(en))}</div>`;
    el.addEventListener('pointerdown', (ev) => ev.stopPropagation());
    el.addEventListener('click', (ev) => {
      ev.stopPropagation();
      // touch has no hover to fan a pile open: there the first tap on a pile
      // (its pin or its count badge) fans it out and the next tap picks a pin
      if (isTouchTap(ev) && el.classList.contains('piled') && !el.classList.contains('fan')) {
        openPileByTap(el);
        return;
      }
      selectEntry(en, true);
    });
    el.addEventListener('mouseenter', () => hoverSync(en.id, true));
    el.addEventListener('mouseleave', () => hoverSync(en.id, false));
    map.markerLayer.appendChild(el);
    return el;                            // the caller places it and turns it 'on' (see syncPins)
  }

  /* ── pins on the map ─────────────────────────────────────────────
   * S.active holds every entry of the time window — up to thousands. Only the
   * pins that can be seen get an element: inside the map plus PIN_PAD around
   * it, and not swallowed by a cluster. At low zoom nearby pins collapse into
   * a counted bubble; clicking drills in. Above CLUSTER_Z every pin is shown
   * individually (hover-lift handles the rest). The selected pin always has
   * its element — the popup hangs on it.
   * fade: pins leave and enter with the time window (true) or just because the
   * map moved (false: no animation). ──────────────────────────────── */

  const cellKey = (n, k) => Math.floor(n.nx / k) + ':' + Math.floor(n.ny / k);

  // has the map slid so far that the prepared margin is about to run out?
  function pannedFar() {
    if (!S.syncedAt) return true;
    const ws = map.worldSize();
    return Math.abs(map.cx - S.syncedAt.cx) * ws > PIN_PAD / 2 ||
           Math.abs(map.cy - S.syncedAt.cy) * ws > PIN_PAD / 2;
  }

  function syncPins(fade) {
    unspread();                            // zoom/time/selection change ends any fan-out
    S.syncedAt = { cx: map.cx, cy: map.cy };
    const ws = map.worldSize();
    const hw = (map.W / 2 + PIN_PAD) / ws, hh = (map.H / 2 + PIN_PAD) / ws;
    const seen = (nx, ny) => Math.abs(nx - map.cx) <= hw && Math.abs(ny - map.cy) <= hh;
    const selId = S.selected ? S.selected.id : null;
    const want = new Map();                // id -> entry
    const keep = new Set();                // cluster keys

    if (map.zoom < CLUSTER_Z) {
      const k = CLUSTER_CELL / ws;                     // cell size in norm units
      const cells = new Map();
      for (const [id, en] of S.active) {
        if (id === selId) continue;                    // selection always solo
        const n = normOf(en), key = cellKey(n, k);
        const c = cells.get(key);
        if (c) { c.n++; c.x += n.nx; c.y += n.ny; }
        else cells.set(key, { n: 1, x: n.nx, y: n.ny, en });
      }
      for (const [key, c] of cells) {
        const cx = c.x / c.n, cy = c.y / c.n;
        if (!seen(cx, cy)) continue;
        if (c.n === 1) want.set(c.en.id, c.en);
        else { keep.add(key); placeCluster(key, c.n, cx, cy, ws); }
      }
    } else {
      for (const [id, en] of S.active) {
        const n = normOf(en);
        if (seen(n.nx, n.ny)) want.set(id, en);
      }
    }
    if (selId !== null && S.active.has(selId)) want.set(selId, S.active.get(selId));

    for (const [key, cEl] of S.clusterEls) {
      if (!keep.has(key)) { cEl.remove(); S.clusterEls.delete(key); }
    }
    for (const [id, el] of S.markerEls) {
      if (want.get(id) === el._en) continue;           // still wanted (and not edited)
      S.markerEls.delete(id);
      if (fade && !S.active.has(id)) {
        el.classList.remove('on', 'sel', 'hl', 'piled');   // dying markers must not glow on the way out
        setTimeout(() => el.remove(), 350);
      } else el.remove();
    }
    const made = [], ws0 = timeline.winStart;
    for (const [id, en] of want) {
      let el = S.markerEls.get(id);
      if (!el) {
        S.markerEls.set(id, el = makeMarker(en));
        made.push(el);
      }
      if (el._ws !== ws) {                 // a pin only moves inside its layer when the zoom changes
        const n = normOf(en);
        el._ws = ws;
        el.style.left = (el._px = n.nx * ws) + 'px';
        el.style.top = (el._py = n.ny * ws) + 'px';
      }
      el.classList.toggle('fresh', en.y0 >= ws0);      // started inside window
      el.classList.toggle('sel', id === selId);
    }
    if (made.length) {
      // flush the pre-'on' style once for the whole batch so the fade-in runs;
      // a flush per marker would lay the page out again for every single pin
      if (fade) void made[0].offsetWidth;
      for (const el of made) el.classList.add('on');
    }
    updateStackBadges();
    declutterLabels();
  }

  function placeCluster(key, count, cx, cy, ws) {
    let cEl = S.clusterEls.get(key);
    if (!cEl) {
      cEl = document.createElement('div');
      cEl.className = 'cluster';
      cEl.addEventListener('pointerdown', (ev) => ev.stopPropagation());
      cEl.addEventListener('click', (ev) => {
        ev.stopPropagation();
        map.setView(cEl._c.cx, cEl._c.cy, Math.min(map.zoom + 1.4, 5.6), true, 600);
      });
      map.markerLayer.appendChild(cEl);
      S.clusterEls.set(key, cEl);
    }
    cEl._c = { cx, cy };
    if (cEl._n !== count) cEl.textContent = cEl._n = count;
    cEl.style.left = (cx * ws) + 'px';
    cEl.style.top = (cy * ws) + 'px';
  }

  /* ── hover fan-out ("spiderfy") — above the cluster zoom every pin is
   * shown individually, but co-located pins sit in a pile with only the
   * top one reachable. Hovering such a pile fans the pins out around
   * the hovered one (which stays put under the cursor) so each can be
   * picked individually; leaving the pile folds it back. ──────────── */

  function stackOf(el) {
    // transitive closure of "overlaps the hovered pin" over live markers
    const out = [], seen = new Set([el.dataset.id]), queue = [el];
    while (queue.length) {
      const cur = queue.shift();
      out.push(cur);
      for (const [id2, el2] of S.markerEls) {
        if (seen.has(id2)) continue;
        if (Math.hypot(el2._px - cur._px, el2._py - cur._py) < FAN_GAP) { seen.add(id2); queue.push(el2); }
      }
    }
    return out;
  }

  function spreadFrom(el, force) {
    if ((!CAN_HOVER && !force) || !el || !el.isConnected || map.zoom < CLUSTER_Z) return;
    if (S.fan) {
      clearTimeout(S.fan.timer);
      if (S.fan.ids.has(el.dataset.id)) return;   // already fanned (pin-to-pin moves)
      unspread();
    }
    const group = stackOf(el);
    if (group.length < 2) return;

    const setPos = (e, x, y) => {
      e.style.transform = `translate(calc(-50% + ${x.toFixed(1)}px), calc(-50% + ${y.toFixed(1)}px))`;
      e.classList.add('fan');
    };
    setPos(el, 0, 0);                      // anchor stays under the cursor — no flicker
    const sibs = group.filter(g => g !== el)
      .sort((a, b) => (a.dataset.id < b.dataset.id ? -1 : 1));   // stable layout across rebuilds
    const k = sibs.length;
    const r = Math.max(34, k * FAN_STEP / (2 * Math.PI));
    let sa = 0, sr = r;
    sibs.forEach((g, i) => {
      if (i < 8) {                         // up to 8 pins: one ring around the anchor
        const ang = i * 2 * Math.PI / Math.min(k, 8);
        setPos(g, r * Math.cos(ang), r * Math.sin(ang));
      } else {                             // beyond that: Archimedean spiral
        if (i === 8) sa = 2 * Math.PI;
        sa += FAN_STEP / sr;
        sr += FAN_STEP * 0.35;
        setPos(g, sr * Math.cos(sa), sr * Math.sin(sa));
      }
    });
    S.fan = { ids: new Set(group.map(g => g.dataset.id)), els: group, timer: 0 };
  }

  /* how far (px from the anchor) a fan of n pins reaches — mirrors the
   * ring + spiral layout of spreadFrom, plus half a dot */
  function fanReach(n) {
    const k = n - 1;
    const r = Math.max(34, k * FAN_STEP / (2 * Math.PI));
    return (k > 8 ? r + (k - 8) * FAN_STEP * 0.35 : r) + 16;
  }

  /* touch: fan a pile out by tap. A big pile near the screen edge would
   * spread partly off-screen — and panning closes a fan — so the map first
   * glides just enough for the whole fan to fit, then the pile opens. */
  function openPileByTap(el) {
    clearTimeout(S.fanPending);
    const c = map.container.getBoundingClientRect(), r = el.getBoundingClientRect();
    const R = fanReach(stackOf(el).length), pad = 8;
    const shift = (p, size) =>
      2 * (R + pad) > size ? size / 2 - p :          // cannot fit: centre it
      p - R - pad < 0 ? R + pad - p :
      p + R + pad > size ? size - R - pad - p : 0;
    const dx = shift(r.left + r.width / 2 - c.left, c.width);
    const dy = shift(r.top + r.height / 2 - c.top, c.height);
    if (Math.abs(dx) < 3 && Math.abs(dy) < 3) { spreadFrom(el, true); return; }
    const ws = map.worldSize();
    map.setView(map.cx - dx / ws, map.cy - dy / ws, map.zoom, true, 320);
    S.fanPending = setTimeout(() => spreadFrom(el, true), 360);
  }

  // touch: a tap-opened fan folds back when the map background is touched
  // (pins and cluster bubbles stop their pointerdown, so only the background gets here)
  $('map').addEventListener('pointerdown', (ev) => {
    if (ev.pointerType === 'mouse') return;
    clearTimeout(S.fanPending);
    unspread();
  });

  function scheduleFanCollapse(id) {
    if (!CAN_HOVER) return;                // emulated mouseleave on touch must not fold a tap-opened fan
    if (!S.fan || !S.fan.ids.has(id)) return;
    clearTimeout(S.fan.timer);
    S.fan.timer = setTimeout(unspread, FAN_CLOSE_MS);
  }

  function unspread() {
    if (!S.fan) return;
    clearTimeout(S.fan.timer);
    for (const el of S.fan.els) {
      el.classList.remove('fan');
      el.style.transform = 'translate(-50%, -50%)';
    }
    S.fan = null;
  }

  /* ── pile badge — a co-located pile shows only its top pin, so the top
   * pin wears a small count badge telling there is more under it (hover
   * fans the pile open). Same overlap rule as stackOf, computed over all
   * live markers via a grid so a zoom-animation frame stays cheap. ─── */

  function updateStackBadges() {
    const badged = new Map();              // top marker el -> pile size
    if (map.zoom >= CLUSTER_Z) {
      const g = FAN_GAP;
      const cells = new Map(), live = [];
      for (const el of S.markerEls.values()) {
        live.push(el);
        const key = Math.floor(el._px / g) + ':' + Math.floor(el._py / g);
        if (!cells.has(key)) cells.set(key, []);
        cells.get(key).push(el);
      }
      // paint order on a pile: hover > list-highlight > selected > DOM order
      const zOf = e => e.classList.contains('hl') ? 11 : e.classList.contains('sel') ? 10 : 0;
      const seen = new Set();
      for (const start of live) {
        if (seen.has(start)) continue;
        const comp = [start]; seen.add(start);
        for (let qi = 0; qi < comp.length; qi++) {
          const cur = comp[qi], gx = Math.floor(cur._px / g), gy = Math.floor(cur._py / g);
          for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
            const arr = cells.get((gx + dx) + ':' + (gy + dy));
            if (!arr) continue;
            for (const o of arr)
              if (!seen.has(o) && Math.hypot(o._px - cur._px, o._py - cur._py) < g) { seen.add(o); comp.push(o); }
          }
        }
        if (comp.length < 2) continue;
        let top = comp[0];                 // the pin painted last is the visible one
        for (const o of comp) {
          const dz = zOf(o) - zOf(top);
          if (dz > 0 || (dz === 0 && (top.compareDocumentPosition(o) & Node.DOCUMENT_POSITION_FOLLOWING))) top = o;
        }
        badged.set(top, comp.length);
      }
    }
    for (const el of S.markerEls.values()) {
      const n = badged.get(el);
      if (n) {
        if (!el._pileN) {
          el._pileN = document.createElement('span');
          el._pileN.className = 'pile-n';
          el.appendChild(el._pileN);
        }
        if (el._pileN.textContent !== String(n)) el._pileN.textContent = n;
        el.classList.add('piled');
      } else if (el._pileN) {
        el._pileN.remove();
        el._pileN = null;
        el.classList.remove('piled');
      }
    }
  }

  /* greedy label collision avoidance (screen-space bboxes) */
  function declutterLabels() {
    const els = [...S.markerEls.values()];
    if (map.zoom < LABEL_Z || els.length > 500) {
      els.forEach(e => e.classList.remove('lbl-off')); return;
    }
    const items = els.map(el => {
      if (!el._lw) el._lw = el.querySelector('.label').textContent.length * 6.2 + 22;
      return {
        el, sel: el.classList.contains('sel'),
        x: el._px, y: el._py, w: el._lw
      };
    }).sort((a, b) => (b.sel - a.sel) || (a.y - b.y));
    const taken = [];
    for (const it of items) {
      const x0 = it.x - it.w / 2, x1 = it.x + it.w / 2, y0 = it.y + 16, y1 = it.y + 34;
      const hit = taken.some(r => x0 < r.x1 && x1 > r.x0 && y0 < r.y1 && y1 > r.y0);
      it.el.classList.toggle('lbl-off', hit && !it.sel);
      if (!hit) taken.push({ x0, x1, y0, y1 });
    }
  }

  /* a closed panel is parked outside #main: scrolling to one of its rows
   * would scroll #main itself and push the map out of view */
  function revealRow(li) {
    if (!$('sidepanel').classList.contains('closed')) li.scrollIntoView({ block: 'nearest' });
  }

  /* list ⇄ marker hover sync */
  function hoverSync(id, on) {
    if (recentTouch()) return;             // a tap's emulated mouseenter/leave is not a hover
    const m = S.markerEls.get(id);
    if (m) m.classList.toggle('hl', on);
    if (on) spreadFrom(m);                 // pile under the cursor (or under a list hover) fans open
    else scheduleFanCollapse(id);
    // if the marker is inside a cluster, light the bubble up too
    const en = S.active.get(id);
    const cEl = en && map.zoom < CLUSTER_Z &&
      S.clusterEls.get(cellKey(normOf(en), CLUSTER_CELL / map.worldSize()));
    if (cEl) cEl.classList.toggle('hl', on);
    const li = on ? listRow(id) : document.querySelector('.li.hl');
    if (li) {
      li.classList.toggle('hl', on);
      if (on) revealRow(li);
    }
  }

  /* ══ time window → markers + list ════════════════════════════ */

  function onTimeChange(force) {
    const ws = timeline.winStart, we = timeline.winEnd;
    const center = timeline.center;
    const now = performance.now();

    const activeObjs = [];
    S.active.clear();
    for (const en of ENTRIES) {
      if (en.y1 < ws || en.y0 > we || !passesFilters(en)) continue;
      S.active.set(en.id, en);
      activeObjs.push(en);
    }
    overlay.update(ws, we, center, activeObjs, map.zoom);
    syncPins(true);
    if (S.selected && !S.active.has(S.selected.id)) {
      const wasContemp = !!S.contemp;
      closePopup();
      if (wasContemp) return;              // left the mode: closePopup() has just redone all of this
    }

    /* header */
    $('yearNow').textContent = fmtYear(Math.round(center));
    $('eraNow').textContent = t('era_' + eraKey(center));
    $('rangeNow').textContent = `${fmtYear(Math.round(ws))} — ${fmtYear(Math.round(we))}`;
    const nE = activeObjs.filter(e => e.t === 'e').length;
    const nP = activeObjs.length - nE;
    $('countNow').textContent = I18N.lang === 'uk'
      ? `${nE} ${plural(nE, 'подія', 'події', 'подій')} · ${nP} ${plural(nP, 'постать', 'постаті', 'постатей')}`
      : I18N.lang === 'de'
      ? `${nE} ${plural(nE, 'Ereignis', 'Ereignisse', 'Ereignisse')} · ${nP} ${plural(nP, 'Persönlichkeit', 'Persönlichkeiten', 'Persönlichkeiten')}`
      : I18N.lang === 'es'
      ? `${nE} ${plural(nE, 'evento', 'eventos', 'eventos')} · ${nP} ${plural(nP, 'personaje', 'personajes', 'personajes')}`
      : I18N.lang === 'pt'
      ? `${nE} ${plural(nE, 'evento', 'eventos', 'eventos')} · ${nP} ${plural(nP, 'figura', 'figuras', 'figuras')}`
      : I18N.lang === 'sv'
      ? `${nE} ${plural(nE, 'händelse', 'händelser', 'händelser')} · ${nP} ${plural(nP, 'person', 'personer', 'personer')}`
      : I18N.lang === 'fi'
      ? `${nE} ${plural(nE, 'tapahtuma', 'tapahtumaa', 'tapahtumaa')} · ${nP} ${plural(nP, 'henkilö', 'henkilöä', 'henkilöä')}`
      : I18N.lang === 'fr'
      ? `${nE} ${plural(nE, 'événement', 'événements', 'événements')} · ${nP} ${plural(nP, 'personnage', 'personnages', 'personnages')}`
      : I18N.lang === 'it'
      ? `${nE} ${plural(nE, 'evento', 'eventi', 'eventi')} · ${nP} ${plural(nP, 'personaggio', 'personaggi', 'personaggi')}`
      : I18N.lang === 'no'
      ? `${nE} ${plural(nE, 'hendelse', 'hendelser', 'hendelser')} · ${nP} ${plural(nP, 'person', 'personer', 'personer')}`
      : I18N.lang === 'da'
      ? `${nE} ${plural(nE, 'begivenhed', 'begivenheder', 'begivenheder')} · ${nP} ${plural(nP, 'person', 'personer', 'personer')}`
      : `${nE} ${plural(nE, 'event', 'events', 'events')} · ${nP} ${plural(nP, 'figure', 'figures', 'figures')}`;

    /* list (throttled) */
    S.listDirty = true;
    if (force || now - S.lastListRender > 180) renderList();
  }

  /* all entries by start year, then name — sorted once per language and edit */
  let sortKey = '', byYear = [];
  function visibleEntriesSorted() {
    const key = I18N.lang + '|' + I18N.overlayReady(I18N.lang) + '|' + (HIST_DATA.rev || 0) + '|' + ENTRIES.length;
    if (key !== sortKey) {
      sortKey = key;
      const names = new Map(ENTRIES.map(en => [en, entryName(en)]));
      const cmp = new Intl.Collator().compare;
      byYear = [...ENTRIES].sort((a, b) => (a.y0 - b.y0) || cmp(names.get(a), names.get(b)));
    }
    return byYear.filter(en => S.active.has(en.id));
  }

  function buildList() {
    $('list').addEventListener('click', (ev) => {
      const item = ev.target.closest('.li');
      if (!item) return;
      const en = ENTRIES.find(e => e.id === item.dataset.id);
      if (en) selectEntry(en, true);
    });
    $('list').addEventListener('scroll', scrollList, { passive: true });
    $('list').addEventListener('mouseover', (ev) => {
      const item = ev.target.closest('.li');
      if (item) hoverSync(item.dataset.id, true);
    });
    $('list').addEventListener('mouseout', (ev) => {
      const item = ev.target.closest('.li');
      if (item) hoverSync(item.dataset.id, false);
    });
  }

  function renderList() {
    if ($('sidepanel').classList.contains('closed')) return;   // still dirty: drawn when it opens
    S.lastListRender = performance.now();
    S.listDirty = false;
    const arr = visibleEntriesSorted();
    // skip identical rebuilds — playback re-renders this every ~200ms
    const key = arr.map(e => e.id).join(',') + '|' + (S.selected ? S.selected.id : '') + '|' + (HIST_DATA.rev || 0);
    if (key === S._listKey) return;
    S._listKey = key;
    listRows = arr;
    if (arr.length) drawRows();
    else $('list').innerHTML = `<div class="li-empty">${t('listEmpty')}</div>`;
  }

  /* the list holds only the rows around the visible part; two empty blocks
   * stand in for the height of all the others */
  const ROWS_OVER = 15;                    // spare rows above and below
  let listRows = [], rowFrom = 0, rowTo = 0, rowH = 0, listTop = 0;
  // the card may have another width now; a frame later js/mobile.js has settled the layout
  window.addEventListener('resize', () => requestAnimationFrame(() => {
    if (!S.selected) return;
    measurePopup();
  }));
  window.addEventListener('resize', () => { rowH = 0; S._listKey = ''; S.listDirty = true; });   // phone rows are taller

  const rowHTML = (en) => {
    const cat = CATS[en.cat];
    return `<div class="li${S.selected === en ? ' sel' : ''}" data-id="${esc(en.id)}">
        <span class="li-ic" style="background:${cat.color}22;color:${cat.color}">${en.t === 'p' ? '👤' : cat.icon}</span>
        <span class="li-main">
          <span class="li-name">${esc(entryName(en))}</span>
          <span class="li-meta">${yearsLabel(en)} · ${esc(entryPlace(en))}</span>
        </span>
      </div>`;
  };

  const rowsInView = () => Math.ceil(innerHeight / rowH);     // more than enough, and no page measuring

  function drawRows() {
    const l = $('list'), n = listRows.length;
    if (!rowH) {
      l.innerHTML = rowHTML(listRows[0]);
      rowH = l.firstElementChild.getBoundingClientRect().height || 40;   // may be fractional
    }
    rowFrom = Math.max(0, Math.min(Math.floor(listTop / rowH) - ROWS_OVER, n - rowsInView()));
    rowTo = Math.min(n, rowFrom + rowsInView() + 2 * ROWS_OVER);
    l.innerHTML = `<div style="height:${rowFrom * rowH}px"></div>` +
      listRows.slice(rowFrom, rowTo).map(rowHTML).join('') +
      `<div style="height:${(n - rowTo) * rowH}px"></div>`;
  }

  function scrollList() {
    listTop = $('list').scrollTop;
    if (!listRows.length || !rowH) return;
    const first = Math.floor(listTop / rowH);
    if ((rowFrom > 0 && first < rowFrom + 3) ||
        (rowTo < listRows.length && first + rowsInView() > rowTo - 3)) drawRows();
  }

  /** the row of an entry; the list goes there first if the row is not drawn */
  function listRow(id) {
    if ($('sidepanel').classList.contains('closed')) return null;
    const i = listRows.findIndex(en => en.id === id);
    if (i === -1) return null;
    if (i < rowFrom || i >= rowTo) {
      $('list').scrollTop = Math.max(0, (i - 3) * rowH);
      listTop = $('list').scrollTop;
      drawRows();
    }
    return $('list').children[i - rowFrom + 1] || null;
  }

  let tour = null;                         // the running tour, see startTour()

  /* ══ selection & popup ═══════════════════════════════════════ */

  /** @param {boolean} step  false: part of a tour or of a link, not a step to go Back over */
  function selectEntry(en, fly, step = true) {
    if (tour && step) { pauseTour(); clearTimeout(tour.select); }     // looking around by oneself
    step = step && !tour && !(S.selected && S.selected.id === en.id);
    if (step && !leaving) writeURL(false);      // leave the current view as it is now
    S.selected = en;
    timeline.selected = en;
    timeline.draw();
    syncPins(false);
    renderList();
    const li = listRow(en.id);
    if (li) revealRow(li);
    openPopup(en);
    if (fly) flyToPin(en);
    if (step) writeURL(true); else syncURL();
  }

  let leaving = false;                     // jumpToEntry has already saved the view it leaves

  /* fly so that the card fits above its pin (the phone version keeps the pin
   * above the bottom sheet: js/mobile.js) */
  function flyToPin(en) {
    const z = Math.max(map.zoom, FLY_ZOOM);
    if (document.documentElement.classList.contains('m') || S.contemp) { map.flyTo(en.lat, en.lon, z); return; }
    if (SHORT.matches) { map.setView(normOf(en).nx, normOf(en).ny, z, true, 900); return; }
    const n = normOf(en);
    const low = Math.max(0, Math.min(popupH + 34 - map.H / 2, map.H / 2 - 60));    // px below the middle
    map.setView(n.nx, n.ny - low / (256 * Math.pow(2, z)), z, true, 900);
  }

  /* ── card links ── */
  const wikiURL = (lang, title) =>        // opens the article of that name, else a search
    `https://${lang}.wikipedia.org/w/index.php?search=${encodeURIComponent(title)}`;
  const extLink = (url, text, title) =>
    `<a href="${esc(url)}" target="_blank" rel="noopener"${title ? ` title="${esc(title)}"` : ''}>${text}</a>`;

  // sources name Wikipedia pages as: uk.wikipedia «A», «B» / en.wikipedia “C”
  const srcHTML = (src) => esc(src).replace(
    /\b([a-z]{2})\.wikipedia:?\s*((?:[«“][^»”]+[»”](?:,\s*)?)+)/g,
    (all, lang, list) => all.slice(0, all.length - list.length) + list.replace(/([«“])([^»”]+)([»”])/g,
      (m, a, name, b) => a + extLink(wikiURL(lang, name.replace(/&#39;/g, "'").replace(/&amp;/g, '&')), name) + b));

  function reportURL(en) {
    const link = location.origin + location.pathname + '?e=' + encodeURIComponent(en.id) + '&lang=' + I18N.lang;
    return REPO + '/issues/new?title=' + encodeURIComponent(`[${en.id}] ${entryName(en)}`) +
      '&body=' + encodeURIComponent(`${entryName(en)} (${yearsLabel(en)}, ${entryPlace(en)})\n${link}\n\n`);
  }

  function openPopup(en) {
    const cat = CATS[en.cat];
    let extra = '';
    if (en.t === 'p') {
      const c = Math.round(timeline.center);
      if (c >= en.y0 && c <= en.y1) {
        const age = c - en.y0;
        extra = `<div class="pp-age">${I18N.lang === 'uk'
          ? `На ${fmtYear(c)} рік — ${age} ${plural(age, 'рік', 'роки', 'років')}`
          : I18N.lang === 'de'
          ? `Im Jahr ${fmtYear(c)} — ${age} ${plural(age, 'Jahr', 'Jahre', 'Jahre')} alt`
          : I18N.lang === 'es'
          ? `${age} ${plural(age, 'año', 'años', 'años')} en ${fmtYear(c)}`
          : I18N.lang === 'pt'
          ? `${age} ${plural(age, 'ano', 'anos', 'anos')} em ${fmtYear(c)}`
          : I18N.lang === 'sv'
          ? `År ${fmtYear(c)} — ${age} år gammal`
          : I18N.lang === 'fi'
          ? `Vuonna ${fmtYear(c)} — ${age} ${plural(age, 'vuosi', 'vuotta', 'vuotta')} vanha`
          : I18N.lang === 'fr'
          ? `En ${fmtYear(c)} — ${age} ${plural(age, 'an', 'ans', 'ans')}`
          : I18N.lang === 'it'
          ? `${age} ${plural(age, 'anno', 'anni', 'anni')} nel ${fmtYear(c)}`
          : I18N.lang === 'no'
          ? `I ${fmtYear(c)} — ${age} år gammel`
          : I18N.lang === 'da'
          ? `I ${fmtYear(c)} — ${age} år gammel`
          : `Aged ${age} in ${fmtYear(c)}`}</div>`;
      }
    }
    const tagChips = (en.tags || []).filter(k => TAGS[k])
      .map(k => { const tg = TAGS[k]; return `<span class="pp-tag">${tg.icon} ${esc(catLabel(tg))}</span>`; })
      .join('');
    const more = HIST_RELATED(en, ENTRIES, TAGS, o => visibleInLang(o, I18N.lang));
    $('popup').innerHTML =
      `<div class="pp-head">
         <span class="pp-ic" style="background:${cat.color}22;color:${cat.color}">${en.t === 'p' ? '👤' : cat.icon}</span>
         <span class="pp-t"><b>${esc(entryName(en))}</b>
           <small>${yearsLabel(en)} · ${esc(entryPlace(en))} · ${esc(catLabel(cat))}</small></span>
         ${S.contemp ? `<button class="pp-x pp-exit" title="${t('exitContemporaries').replace('✨ ', '')}">✨</button>` : ''}
         <button class="pp-x pp-fold"></button>
         <button class="pp-x pp-close" title="${t('closeTitle')}">×</button>
       </div>
       ${tagChips ? `<div class="pp-tags">${tagChips}</div>` : ''}
       <p class="pp-desc">${esc(entryDesc(en))}</p>
       ${en.src ? `<div class="pp-src">📖 ${srcHTML(entrySrc(en))}</div>` : ''}
       ${more.length ? `<div class="pp-also"><small>${t('seeAlso')}</small>${more.map(o =>
         `<button data-id="${esc(o.id)}" title="${esc(entryName(o))}"><span style="color:${CATS[o.cat].color}">${o.t === 'p' ? '👤' : CATS[o.cat].icon}</span><b>${esc(entryName(o))}</b><i>${yearsLabel(o)}</i></button>`).join('')}</div>` : ''}
       <div class="pp-foot">${extra}${en.t === 'p' ?
         `<button class="pp-ctmp">${S.contemp && S.contemp.id === en.id ? t('exitContemporaries') : t('contemporaries')}</button>` : ''}<button class="pp-zoom">${t('zoomTo')}</button></div>
       <div class="pp-links">${extLink(wikiURL(I18N.lang, entryName(en)), t('wikiLink') + ' ↗', t('wikiTitle'))}${
         extLink(reportURL(en), t('reportLink') + ' ↗', t('reportTitle'))}</div>`;
    $('popup').classList.add('open');
    $('popup').classList.toggle('docked', !!S.contemp);
    $('popup').scrollTop = 0;
    $('popup').querySelector('.pp-close').onclick = closePopup;
    const exitBtn = $('popup').querySelector('.pp-exit');
    if (exitBtn) exitBtn.onclick = exitContemp;
    $('popup').querySelector('.pp-head').onclick = (ev) => {
      if (!canFold() || ev.target.closest('.pp-close, .pp-exit')) return;
      const sel = getSelection();            // the end of selecting the title is not a tap
      if (String(sel) && ev.currentTarget.contains(sel.anchorNode)) return;
      S.mini = !S.mini;
      syncMini();
    };
    syncMini();
    const ctmpBtn = $('popup').querySelector('.pp-ctmp');
    if (ctmpBtn) ctmpBtn.onclick = () => toggleContemp(en);
    $('popup').querySelector('.pp-zoom').onclick = () => flyToPin(en);
    for (const b of $('popup').querySelectorAll('.pp-also button'))
      b.onclick = () => jumpToEntry(ENTRIES.find(e => e.id === b.dataset.id));
    measurePopup();
  }

  /* the popup can fold down to its header strip where it would otherwise
   * hide pins: on phones (bottom sheet) and in contemporaries mode */
  const canFold = () => !!S.contemp || document.documentElement.classList.contains('m');
  function syncMini() {
    const pp = $('popup'), b = pp.querySelector('.pp-fold');
    pp.classList.toggle('mini', S.mini);
    if (!b) return;
    b.textContent = S.mini ? '▴' : '▾';
    b.title = t(S.mini ? 'expandTitle' : 'collapseTitle');
    b.setAttribute('aria-expanded', String(!S.mini));
  }

  function exitContemp() {
    S.contemp = null;
    S.mini = false;
    onTimeChange(true);
    if (S.selected) openPopup(S.selected);
    syncURL();
  }

  /* ── contemporaries: show every figure whose life overlapped the
   * anchor's — the window slides to cover their lifetime ────────── */
  function toggleContemp(en) {
    if (S.contemp && S.contemp.id === en.id) { exitContemp(); return; }
    S.contemp = en;
    S.mini = true;                         // the map is the point here — keep the card out of its way
    timeline.setWindow((en.y0 + en.y1) / 2, Math.min(800, Math.max(60, en.y1 - en.y0 + 40)));
    onTimeChange(true);
    openPopup(en);
    if (S.contemp) {
      const n = S.active.size - 1;         // the mode lets only figures through
      toast(I18N.lang === 'uk'
        ? `✨ ${entryName(en)}: ${n} ${plural(n, 'сучасник', 'сучасники', 'сучасників')} — Esc або ✨, щоб вийти`
        : I18N.lang === 'de'
        ? `✨ ${n} ${plural(n, 'Zeitgenosse', 'Zeitgenossen', 'Zeitgenossen')} von ${entryName(en)} — Esc oder ✨ zum Beenden`
        : I18N.lang === 'es'
        ? `✨ ${n} ${plural(n, 'coetáneo', 'coetáneos', 'coetáneos')} de ${entryName(en)} — Esc o ✨ para salir`
        : I18N.lang === 'pt'
        ? `✨ ${n} ${plural(n, 'contemporâneo', 'contemporâneos', 'contemporâneos')} de ${entryName(en)} — Esc ou ✨ para sair`
        : I18N.lang === 'sv'
        ? `✨ ${n} ${plural(n, 'samtidig', 'samtidiga', 'samtidiga')} med ${entryName(en)} — Esc eller ✨ för att avsluta`
        : I18N.lang === 'fi'
        ? `✨ ${entryName(en)}: ${n} ${plural(n, 'aikalainen', 'aikalaista', 'aikalaista')} — Esc tai ✨ lopettaaksesi`
        : I18N.lang === 'fr'
        ? `✨ ${n} ${plural(n, 'contemporain', 'contemporains', 'contemporains')} de ${entryName(en)} — Échap ou ✨ pour quitter`
        : I18N.lang === 'it'
        ? `✨ ${n} ${plural(n, 'contemporaneo', 'contemporanei', 'contemporanei')} di ${entryName(en)} — Esc o ✨ per uscire`
        : I18N.lang === 'no'
        ? `✨ ${n} ${plural(n, 'samtidig', 'samtidige', 'samtidige')} med ${entryName(en)} — Esc eller ✨ for å avslutte`
        : I18N.lang === 'da'
        ? `✨ ${n} ${plural(n, 'samtidig', 'samtidige', 'samtidige')} med ${entryName(en)} — Esc eller ✨ for at afslutte`
        : `✨ ${n} ${plural(n, 'contemporary', 'contemporaries', 'contemporaries')} of ${en.name} — Esc or ✨ to exit`);
    }
  }

  function positionPopup() {
    const pp = $('popup');
    if (!pp.classList.contains('open') || !S.selected) return;
    if (S.contemp) return;                 // docked in the map corner by CSS
    const el = S.markerEls.get(S.selected.id);
    if (!el) return;
    const r = el.getBoundingClientRect();
    const c = $('map').getBoundingClientRect();
    const x = r.left - c.left + r.width / 2;
    pp.classList.toggle('side', SHORT.matches);
    if (SHORT.matches) {
      const bar = tour ? $('tourbar').getBoundingClientRect() : null;      // a tour's bar lies on the map
      const low = bar && bar.height ? Math.min(c.height, bar.top - c.top) : c.height;
      const gap = r.width / 2 + 10, room = low - 16, h = Math.min(popupH, room);
      const left = x - gap - popupW >= 8 ? x - gap - popupW : x + gap;
      pp.classList.remove('below');
      pp.style.setProperty('--pp-max', popupH > room ? room + 'px' : 'none');
      pp.style.left = clamp(left, 8, c.width - popupW - 8) + 'px';
      pp.style.top = clamp((r.top + r.bottom) / 2 - c.top - h / 2, 8, low - h - 8) + 'px';
      return;
    }
    const above = r.top - c.top - 8, under = r.bottom - c.top + 8;
    // over the pin if the card fits there, else on the roomier side; what does not fit scrolls
    const below = above < popupH + 8 && c.height - under > above;
    const room = Math.min(c.height - 16, Math.max(150, (below ? c.height - under : above) - 8));
    pp.classList.toggle('below', below);
    pp.style.setProperty('--pp-max', popupH > room ? room + 'px' : 'none');
    pp.style.left = clamp(x, 170, c.width - 170) + 'px';
    const h = Math.min(popupH, room);      // stays on the map even when the pin has left it
    pp.style.top = (below ? clamp(under, 8, c.height - h - 8) : clamp(above, h + 8, c.height - 8)) + 'px';
  }
  let popupH = 0, popupW = 0;              // natural size of the open card
  function measurePopup() {
    const pp = $('popup');
    pp.style.setProperty('--pp-max', 'none');
    popupH = pp.offsetHeight; popupW = pp.offsetWidth;
    positionPopup();
  }

  function closePopup() {
    $('popup').classList.remove('open');
    S.selected = null;
    timeline.selected = null;
    timeline.draw();
    if (S.contemp) { S.contemp = null; S.mini = false; onTimeChange(true); }
    syncPins(false);
    S.listDirty = true;                    // its row is no longer the selected one
    syncURL();
  }

  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;

  /* ══ chips (category + type filters) ═════════════════════════ */

  function buildChips() {
    const wrap = $('chips');
    const tagRow = (group, cls) => {
      return `<div class="tagrow"><span class="tagrow-l">${esc(catLabel(TAG_GROUPS[group]))}</span>` +
        Object.entries(TAGS).filter(([, tg]) => tg.group === group)
          .map(([k, tg]) =>
            `<button class="chip ${cls}" data-k="tag:${group}:${k}" title="${esc(catLabel(tg))}">
               <span>${tg.icon}</span>${esc(catLabel(tg))}</button>`).join('') +
        `</div>`;
    };
    wrap.innerHTML =
      `<button class="chip tchip" data-k="__e">${t('chipEvents')}</button>` +
      `<button class="chip tchip" data-k="__p">${t('chipFigures')}</button>` +
      `<button class="chip morechip" data-k="__more" aria-controls="chipsMore"></button>` +
      `<button class="chip allchip" data-k="__all">${t('chipReset')}</button>` +
      `<div id="chipsMore">` +
      Object.entries(CATS).map(([k, c]) =>
        `<button class="chip cchip" data-k="${k}" style="--c:${c.color}">
           <span>${c.icon}</span>${esc(catLabel(c))}</button>`).join('') +
      tagRow('kind', 'gchip') + tagRow('ev', 'echip') + `</div>`;
    syncChips();
    // onclick (not addEventListener): buildChips reruns on every langchange,
    // a second listener would double-toggle every click
    wrap.onclick = (ev) => {
      const chip = ev.target.closest('.chip');
      if (!chip) return;
      const k = chip.dataset.k;
      if (k === '__more') {
        chipsOpen = !chipsOpen;
        try { localStorage.setItem('histmap.filters', chipsOpen ? 'open' : 'closed'); } catch (e) { /* storage blocked */ }
        syncChips();
        return;
      }
      if (k === '__all') clearFilters();
      else if (k === '__e') S.showEvents = !S.showEvents;
      else if (k === '__p') S.showPersons = !S.showPersons;
      else if (k.startsWith('tag:')) {
        const [, group, key] = k.split(':');
        const set = group === 'kind' ? S.tagKinds : S.tagEvs;
        if (set.has(key)) set.delete(key); else set.add(key);
      }
      else if (S.cats.has(k)) S.cats.delete(k);
      else S.cats.add(k);
      syncChips();
      onTimeChange(true);
      syncURL();
    };
  }

  // the category and tag chips are folded away by default: open, they leave
  // room for three rows of the list
  let chipsOpen = false;
  try { chipsOpen = localStorage.getItem('histmap.filters') === 'open'; } catch (e) { /* storage blocked */ }

  function clearFilters() {
    S.cats = new Set(Object.keys(CATS));
    S.showEvents = S.showPersons = true;
    S.tagKinds.clear();
    S.tagEvs.clear();
  }

  /** the chips show the state of the filters, whoever changed it */
  function syncChips() {
    const wrap = $('chips');
    const on = (k) => {
      if (k === '__e') return S.showEvents;
      if (k === '__p') return S.showPersons;
      if (!k.startsWith('tag:')) return S.cats.has(k);
      const [, group, key] = k.split(':');
      return (group === 'kind' ? S.tagKinds : S.tagEvs).has(key);
    };
    for (const c of wrap.querySelectorAll('.tchip, .cchip, .gchip, .echip')) {
      c.classList.toggle('on', on(c.dataset.k));
      c.setAttribute('aria-pressed', String(on(c.dataset.k)));
    }
    const inside = Object.keys(CATS).length - S.cats.size + S.tagKinds.size + S.tagEvs.size;
    const more = wrap.querySelector('.morechip');
    more.textContent = t('filtersBtn') + (inside ? ' · ' + inside : '') + (chipsOpen ? ' ▴' : ' ▾');
    more.classList.toggle('on', inside > 0);
    more.setAttribute('aria-expanded', String(chipsOpen));
    $('chipsMore').hidden = !chipsOpen;
    wrap.querySelector('.allchip').hidden = !inside && S.showEvents && S.showPersons;
  }

  /* ══ search ══════════════════════════════════════════════════ */

  const drop = document.createElement('div');
  drop.id = 'searchDrop';
  document.body.appendChild(drop);

  function allTimeMatches(q) {
    q = fold(q);
    if (!q) return [];
    // best match first; equal ones: the original core entries (short ids like
    // 'napoleon') before the regional batches ('fr_napoleon_iii')
    return ENTRIES.filter(en => visibleInLang(en, I18N.lang))
      .map(en => ({ en, rank: searchRank(en, q) }))
      .filter(h => h.rank !== NO_MATCH)
      .sort((a, b) => (a.rank - b.rank) || (a.rank < 4 ? a.en.id.length - b.en.id.length : 0))
      .slice(0, 12).map(h => h.en);
  }

  function renderSearchDrop() {
    if (!S.search) { drop.classList.remove('open'); drop.innerHTML = ''; return; }
    const hits = allTimeMatches(S.search);
    drop.innerHTML = hits.map(en => {
      const c = CATS[en.cat];
      return `<div class="sd-item" data-id="${esc(en.id)}" style="--c:${c.color}">
        <span class="sd-ic">${en.t === 'p' ? '👤' : c.icon}</span>
        <span class="sd-name">${esc(entryName(en))}</span>
        <span class="sd-meta">${yearsLabel(en)}</span>
      </div>`;
    }).join('') || `<div class="sd-empty">${t('searchEmpty')}</div>`;
    const r = $('search').getBoundingClientRect();
    const w = Math.max(300, Math.min(r.width, innerWidth - 24));
    drop.style.width = w + 'px';
    drop.style.left = Math.max(10, Math.min(r.left, innerWidth - w - 10)) + 'px';
    drop.style.top = (r.bottom + 6) + 'px';
    drop.classList.add('open');
  }

  function jumpToEntry(en, step = true) {
    if (!en) return;
    if (step && !tour && !(S.selected && S.selected.id === en.id)) writeURL(false);   // before the view changes
    $('search').value = '';
    S.search = '';
    window.dispatchEvent(new Event('searchset'));
    drop.classList.remove('open');
    if (S.contemp && S.contemp.id !== en.id) { S.contemp = null; S.mini = false; }
    if (!passesFilters(en)) {              // asked for by name: it has to be seen
      clearFilters();
      syncChips();
      toast(t('filtersOff'));
    }
    const span = Math.min(800, Math.max(60, en.y1 - en.y0 + 40));
    timeline.setWindow((en.y0 + en.y1) / 2, span);
    onTimeChange(true);
    leaving = true;
    try { selectEntry(en, true, step); } finally { leaving = false; }
  }

  drop.addEventListener('pointerdown', (ev) => {
    const it = ev.target.closest('.sd-item');
    if (!it) return;
    ev.preventDefault();                       // keep the input focused
    jumpToEntry(ENTRIES.find(e => e.id === it.dataset.id));
  });
  document.addEventListener('pointerdown', (ev) => {
    if (!ev.target.closest('#searchDrop') && ev.target !== $('search'))
      drop.classList.remove('open');
  }, true);

  $('search').addEventListener('input', (ev) => {
    S.search = ev.target.value.trim();
    onTimeChange(true);
    renderSearchDrop();
    syncURL();
  });
  $('search').addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') {
      ev.target.value = ''; S.search = ''; onTimeChange(true); renderSearchDrop(); syncURL(); ev.target.blur();
    } else if (ev.key === 'Enter') {
      const hits = allTimeMatches(S.search);
      if (hits.length) jumpToEntry(hits[0]);
    }
    ev.stopPropagation();
  });

  /* ══ playback & transport ════════════════════════════════════ */

  const SPEEDS = [10, 30, 90, 270];

  function stepYears(dy) {
    timeline.setWindow(timeline.center + dy, timeline.width);
  }

  $('btnStart').onclick = () => timeline.animateCenterTo(timeline.minYear + timeline.width / 2 + 1);
  $('btnEnd').onclick = () => timeline.animateCenterTo(timeline.maxYear - timeline.width / 2 - 1);
  $('btnPrev').onclick = () => stepYears(-timeline.width);
  $('btnNext').onclick = () => stepYears(timeline.width);
  $('btnPlay').onclick = togglePlay;
  const speedLabel = () => t('speedFmt').replace('{n}', S.speed);
  $('btnSpeed').textContent = speedLabel();
  $('btnSpeed').onclick = () => {
    S.speed = SPEEDS[(SPEEDS.indexOf(S.speed) + 1) % SPEEDS.length];
    $('btnSpeed').textContent = speedLabel();
  };
  $('btnWider').onclick = () => timeline.setWindow(timeline.center, timeline.width * 1.5);
  $('btnNarrower').onclick = () => timeline.setWindow(timeline.center, timeline.width / 1.5);

  /* ══ period selection: era click · Period menu · exact years ══ */

  function applyEra(era) {
    const span = era.y1 - era.y0 + 1;
    timeline.setWindow((era.y0 + era.y1) / 2, span);
    timeline.animateViewTo(era.y0 - span * 0.03, era.y1 + span * 0.03);
  }

  function buildPeriodSel() {
    const sel = $('periodSel');
    if (!sel) return;
    sel.innerHTML =
      `<option value="" hidden>${esc(t('periodPh'))}</option>` +
      `<option value="__all">${esc(t('allHistory'))}</option>` +
      Timeline.ERAS.map(e => `<option value="${e.key}">${esc(t('era_' + e.key))}</option>`).join('');
    sel.selectedIndex = 0;                 // action menu — no persistent state to keep in sync
  }

  $('periodSel').addEventListener('change', () => {
    const sel = $('periodSel');
    const v = sel.value;
    sel.selectedIndex = 0;
    if (clickedBtn === sel) sel.blur();    // picked with the mouse: the arrow keys go back to the timeline
    if (v === '__all') {
      timeline.setWindow((timeline.minYear + timeline.maxYear) / 2,
                         timeline.maxYear - timeline.minYear);
      timeline.animateViewTo(timeline.minYear, timeline.maxYear);
    } else {
      const era = Timeline.ERAS.find(e => e.key === v);
      if (era) applyEra(era);
    }
  });

  /* timeline scale zoom (the map-style zoom for the time axis itself) */
  $('btnScaleIn').onclick = () => { timeline._anim = null; timeline.zoomView(0.6, timeline.center); };
  $('btnScaleOut').onclick = () => { timeline._anim = null; timeline.zoomView(1 / 0.6, timeline.center); };
  $('btnScaleFit').onclick = () => timeline.animateViewTo(timeline.minYear, timeline.maxYear);

  /* exact period via the from–to year fields (negative = BC) */
  function applyFromTo() {
    const a = parseInt($('yearFrom').value, 10), b = parseInt($('yearTo').value, 10);
    if (!isFinite(a) || !isFinite(b)) return;
    const y0 = Math.min(a, b), y1 = Math.max(a, b);
    const span = Math.max(11, y1 - y0 + 1);
    timeline.setWindow((y0 + y1) / 2, span);
    timeline.animateViewTo(y0 - span * 0.06, y1 + span * 0.06);
  }
  for (const id of ['yearFrom', 'yearTo']) {
    $(id).addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') { applyFromTo(); ev.target.blur(); }
      ev.stopPropagation();
    });
    $(id).addEventListener('change', applyFromTo);
  }

  function togglePlay() {
    S.playing = !S.playing;
    $('btnPlay').textContent = S.playing ? t('pause') : t('play');
    $('btnPlay').classList.toggle('playing', S.playing);
    $('map').classList.toggle('playing', S.playing);      // style.css: routes appear without their draw-in
    if (S.playing) {
      lastEra = eraKey(timeline.center);      // announce era crossings while playing
      if (timeline.center >= timeline.maxYear - timeline.width / 2 - 2)
        timeline.setWindow(timeline.minYear + timeline.width / 2 + 1, timeline.width, false);
      lastT = performance.now();
      requestAnimationFrame(playLoop);
    }
  }

  let lastT = 0;
  function playLoop() {
    if (!S.playing) return;
    const now = performance.now();
    const dt = Math.min(0.1, (now - lastT) / 1000);
    lastT = now;
    let c = timeline.center + dt * S.speed;
    if (c >= timeline.maxYear - timeline.width / 2) {
      c = timeline.maxYear - timeline.width / 2;
      timeline.setWindow(c, timeline.width);
      togglePlay();
      return;
    }
    timeline.setWindow(c, timeline.width);
    const er = eraKey(timeline.center);
    if (er !== lastEra) {
      lastEra = er;
      toast('🏛 ' + t('era_' + er) + ' — ' + t('eraNote_' + er));
    }
    requestAnimationFrame(playLoop);
  }

  let lastEra = null;

  /* ══ keyboard ════════════════════════════════════════════════ */

  // a button clicked with the mouse keeps the focus, but Space should still play
  // then; on a button reached with the keyboard Space has to press that button
  let clickedBtn = null;
  document.addEventListener('pointerdown', (ev) => { clickedBtn = ev.target.closest('button, select'); }, true);

  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Tab') { clickedBtn = null; return; }
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(ev.target.tagName)) return;   // typing or choosing
    if (ev.ctrlKey || ev.altKey || ev.metaKey) return;                 // the browser's own shortcuts
    const btn = ev.target.closest && ev.target.closest('button');
    if (ev.key === ' ' && btn && btn !== clickedBtn) return;
    const w = timeline.width;
    if (tour && ev.key === ' ') { $('tourPause').click(); ev.preventDefault(); return; }
    if (/^(Arrow(Left|Right)|Home|End|[-+=_])$/.test(ev.key)) pauseTour();
    switch (ev.key) {
      case 'ArrowLeft': stepYears(ev.shiftKey ? -w : -w / 4); ev.preventDefault(); break;
      case 'ArrowRight': stepYears(ev.shiftKey ? w : w / 4); ev.preventDefault(); break;
      case 'Home': timeline.animateCenterTo(timeline.minYear + w / 2 + 1); ev.preventDefault(); break;
      case 'End': timeline.animateCenterTo(timeline.maxYear - w / 2 - 1); ev.preventDefault(); break;
      case ' ': togglePlay(); ev.preventDefault(); break;
      case '+': case '=': map.zoomBy(0.6); break;
      case '-': case '_': map.zoomBy(-0.6); break;
      case 'Escape':
        closePopup(); stopTour(); $('help').classList.remove('open');
        break;
    }
  });

  /* ══ misc UI ═════════════════════════════════════════════════ */

  $('btnPanel').onclick = () => {
    const open = $('sidepanel').classList.contains('closed');
    setPanel(open);
    if (NARROW.matches) return;            // the sheet's state is not worth remembering
    try { localStorage.setItem('histmap.panel', open ? 'open' : 'closed'); } catch (e) { /* storage blocked */ }
  };
  $('btnHelp').onclick = () => $('help').classList.add('open');
  $('helpClose').onclick = () => $('help').classList.remove('open');
  $('help').addEventListener('click', (ev) => { if (ev.target === $('help')) $('help').classList.remove('open'); });

  $('btnZoomIn').onclick = () => map.zoomBy(0.8);
  $('btnZoomOut').onclick = () => map.zoomBy(-0.8);
  $('btnGlobe').onclick = () => map.setView(0.55, 0.42, map._minZoom(), true);   // full-world view

  function spanLabel() {
    const n = Math.round(timeline.width);
    const L = I18N.lang;
    const word = L === 'uk' ? 'Вікно' : L === 'de' ? 'Fenster' : L === 'es' ? 'Ventana' : L === 'pt' ? 'Janela' : L === 'sv' ? 'Fönster' : L === 'fi' ? 'Ikkuna' : L === 'fr' ? 'Fenêtre' : L === 'it' ? 'Finestra' : L === 'no' ? 'Vindu' : L === 'da' ? 'Vindue' : 'Window';
    const yr = L === 'uk' ? ['рік', 'роки', 'років']
             : L === 'de' ? ['Jahr', 'Jahre', 'Jahre']
             : L === 'es' ? ['año', 'años', 'años']
             : L === 'pt' ? ['ano', 'anos', 'anos']
             : L === 'sv' ? ['år', 'år', 'år']
             : L === 'fi' ? ['vuosi', 'vuotta', 'vuotta']
             : L === 'fr' ? ['an', 'ans', 'ans']
             : L === 'it' ? ['anno', 'anni', 'anni']
             : L === 'no' ? ['år', 'år', 'år']
             : L === 'da' ? ['år', 'år', 'år']
             : ['year', 'years', 'years'];
    $('spanLabel').textContent = `${word}: ${n} ${plural(n, yr[0], yr[1], yr[2])}`;
  }
  spanLabel();
  const origSetWindow = timeline.setWindow.bind(timeline);
  timeline.setWindow = (c, w, notify) => {
    origSetWindow(c, w, notify);
    spanLabel();
  };

  /* periodic list refresh while window slides (play / drag) */
  setInterval(() => { if (S.listDirty) renderList(); }, 200);

  /* ══ guided tours ════════════════════════════════════════════ */


  function buildTourMenu() {
    $('tourMenu').innerHTML = TOURS.map((tr, i) =>
      `<button data-i="${i}"><b>${esc(tourField(tr, 'name'))}</b><small>${esc(tourField(tr, 'desc'))}</small></button>`).join('');
  }

  $('btnTours').onclick = (e) => { $('tourMenu').classList.toggle('open'); e.stopPropagation(); };
  document.addEventListener('click', () => $('tourMenu').classList.remove('open'));
  $('tourMenu').addEventListener('click', (ev) => {
    const b = ev.target.closest('button');
    if (!b) return;
    ev.stopPropagation();
    $('tourMenu').classList.remove('open');
    startTour(TOURS[+b.dataset.i]);
  });

  /* { def, i, timer (next stop), select (its pin opens a moment later), paused } */
  const TOUR_STEP_MS = 7000;

  function startTour(def) {
    stopTour();
    if (S.playing) togglePlay();
    writeURL(false);
    writeURL(true);                        // Back leaves the tour for the view before it
    if (S.contemp) closePopup();
    tour = { def, i: 0, timer: 0, select: 0, paused: false };
    $('tourbar').classList.add('open');
    showTourStep(0);
  }

  function showTourStep(i) {
    if (!tour) return;
    if (i >= tour.def.steps.length) { stopTour(); return; }
    tour.i = Math.max(0, i);
    const s = tour.def.steps[tour.i];
    clearTimeout(tour.select);
    timeline.setWindow(s.y, s.w || 20, false);
    onTimeChange(true);
    if (isFinite(s.lat) && isFinite(s.lon)) {
      const n = PROJ.fromLatLon(s.lat, s.lon);
      map.setView(n.nx, n.ny, s.z || 4, true, 900);
    }
    const en = s.id && ENTRIES.find(e => e.id === s.id);
    if (en) tour.select = setTimeout(() => selectEntry(en, false, false), 800);
    drawTourBar();
    armTour();
  }

  function armTour() {
    clearTimeout(tour.timer);
    if (!tour.paused) tour.timer = setTimeout(() => showTourStep(tour.i + 1), TOUR_STEP_MS);
  }

  function drawTourBar() {
    if (!tour) return;
    $('tourTitle').textContent = tourField(tour.def, 'name');
    $('tourNote').textContent = tourField(tour.def.steps[tour.i], 'note');
    $('tourStep').textContent = (tour.i + 1) + ' / ' + tour.def.steps.length;
    $('tourPrev').disabled = tour.i === 0;
    $('tourPause').textContent = tour.paused ? '▶' : '⏸';
    $('tourPause').title = t(tour.paused ? 'tourResumeTitle' : 'tourPauseTitle');
    $('tourPause').setAttribute('aria-label', $('tourPause').title);
  }

  function pauseTour() {
    if (!tour || tour.paused) return;
    tour.paused = true;
    clearTimeout(tour.timer);
    drawTourBar();
  }

  function stopTour() {
    if (!tour) return;
    clearTimeout(tour.timer);
    clearTimeout(tour.select);
    tour = null;
    $('tourbar').classList.remove('open');
  }

  $('tourPrev').onclick = () => tour && showTourStep(tour.i - 1);
  $('tourNext').onclick = () => tour && showTourStep(tour.i + 1);
  $('tourPause').onclick = () => {
    if (!tour) return;
    if (!tour.paused) { pauseTour(); return; }
    tour.paused = false;
    showTourStep(tour.i);                  // back to the stop, wherever the visitor has wandered
  };
  $('tourStop').onclick = stopTour;
  // whoever takes the map, the card or the time into their own hands is reading:
  // the tour waits until ▶
  for (const id of ['main', 'timebar'])
    for (const type of ['pointerdown', 'wheel'])
      $(id).addEventListener(type, pauseTour, { capture: true, passive: true });

  /* ══ address bar: links, Back and Forward ═════════════════════
   * The address describes the whole view:
   *   y w vs ve      time window and visible part of the scale
   *   lat lon z      map
   *   e ctmp         open entry; whose contemporaries are shown
   *   cat show kind ev q   filters, only when they are set
   *   lang           language
   * It follows every change (replaceState); opening an entry adds a step to the
   * browser history, so Back returns to the entry – and the view – before it. */

  const REPO = 'https://github.com/vkuksynok/HistoryMap';
  let urlTimer = 0;
  let linkDone = false;                    // the link the page was opened with has been carried out

  function viewURL() {
    const to = map._anim ? map._anim.to : map;           // in flight: where it is going
    const ll = PROJ.toLatLon(to.cx, to.cy);
    const p = new URLSearchParams();
    if (S.selected) p.set('e', S.selected.id);
    if (S.contemp) p.set('ctmp', S.contemp.id);
    p.set('y', Math.round(timeline.center));
    p.set('w', Math.round(timeline.width));
    if (timeline.viewStart > timeline.minYear + 1 || timeline.viewEnd < timeline.maxYear - 1) {
      p.set('vs', Math.round(timeline.viewStart));       // share the zoomed scale too
      p.set('ve', Math.round(timeline.viewEnd));
    }
    p.set('lat', Math.max(-78, Math.min(78, ll.lat)).toFixed(2));
    p.set('lon', ll.lon.toFixed(2));
    p.set('z', to.zoom.toFixed(1));
    if (S.cats.size < Object.keys(CATS).length) p.set('cat', [...S.cats].join(','));
    if (!S.showEvents || !S.showPersons) p.set('show', S.showEvents ? 'e' : S.showPersons ? 'p' : '');
    if (S.tagKinds.size) p.set('kind', [...S.tagKinds].join(','));
    if (S.tagEvs.size) p.set('ev', [...S.tagEvs].join(','));
    if (S.search) p.set('q', S.search);
    p.set('lang', I18N.lang);
    return location.pathname + '?' + p.toString().replace(/%2C/g, ',');
  }

  function writeURL(push) {
    clearTimeout(urlTimer);
    if (!linkDone) return;
    try { history[push ? 'pushState' : 'replaceState'](null, '', viewURL()); }
    catch (e) { /* the browser limits how often this may be called */ }
  }

  function readFilters(p) {
    const list = (k, known) => new Set((p.get(k) || '').split(',').filter(x => known(x)));
    S.cats = p.has('cat') ? list('cat', k => CATS[k]) : new Set(Object.keys(CATS));
    S.showEvents = !p.has('show') || p.get('show') === 'e';
    S.showPersons = !p.has('show') || p.get('show') === 'p';
    S.tagKinds = list('kind', k => TAGS[k] && TAGS[k].group === 'kind');
    S.tagEvs = list('ev', k => TAGS[k] && TAGS[k].group === 'ev');
    S.search = (p.get('q') || '').trim();
    $('search').value = S.search;
    window.dispatchEvent(new Event('searchset'));        // js/mobile.js marks its 🔍 button
  }

  /** opens the entry an address names; an address without a view flies to it */
  function openLinked(p) {
    if (!p.get('e')) return;
    const en = ENTRIES.find(e => e.id === p.get('e'));
    if (!en || !visibleInLang(en, I18N.lang)) { toast(t('linkMissing')); return; }
    const anchor = p.has('ctmp') && ENTRIES.find(e => e.id === p.get('ctmp') && e.t === 'p');
    if (anchor) { S.contemp = anchor; S.mini = true; onTimeChange(true); }
    if (p.has('y') && S.active.has(en.id)) selectEntry(en, !p.has('lat'), false);
    else jumpToEntry(en, false);
  }

  window.addEventListener('popstate', () => {
    clearTimeout(urlTimer);
    const p = new URLSearchParams(location.search);
    const num = (k) => p.has(k) ? parseFloat(p.get(k)) : NaN;
    if (!isFinite(num('y'))) return;
    stopTour();
    if (S.playing) togglePlay();
    $('popup').classList.remove('open');
    drop.classList.remove('open');
    S.selected = timeline.selected = S.contemp = null;
    S.mini = false;
    readFilters(p);
    syncChips();
    timeline._anim = timeline._viewAnim = null;
    timeline.setViewRange(isFinite(num('vs')) ? num('vs') : timeline.minYear,
                          isFinite(num('ve')) ? num('ve') : timeline.maxYear);
    timeline.setWindow(num('y'), num('w') || 100, false);
    onTimeChange(true);
    timeline.draw();
    if (isFinite(num('lat')) && isFinite(num('lon'))) {
      const n = PROJ.fromLatLon(num('lat'), num('lon'));
      map.setView(n.nx, n.ny, num('z') || map.zoom, true, 500);
    }
    openLinked(p);
  });

  function syncURL() {
    clearTimeout(urlTimer);
    urlTimer = setTimeout(() => {
      if (map._anim) syncURL();                    // don't snapshot mid-flight
      else writeURL(false);
    }, 700);
  }

  function toast(msg) {
    const t = $('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => t.classList.remove('show'), 2400);
  }
  window.toast = toast;   // used by editor.js too

  $('btnShare').onclick = async () => {
    writeURL(false);
    const url = location.origin + viewURL();
    try {
      await navigator.clipboard.writeText(url);
      toast(t('linkCopied'));
    } catch (e) {
      history.replaceState(null, '', url);
      toast(t('linkInBar'));
    }
  };

  /* ══ data validation ═════════════════════════════════════════ */

  (function validateData() {
    const issues = [];
    const ids = new Set();
    for (const en of ENTRIES) {
      if (ids.has(en.id)) issues.push('duplicate id: ' + en.id);
      ids.add(en.id);
      if (en.y1 < en.y0) issues.push(en.id + ': y1 < y0');
      if (en.lat < -85 || en.lat > 85 || en.lon < -180 || en.lon > 180) issues.push(en.id + ': bad coords');
      if (!CATS[en.cat]) issues.push(en.id + ': unknown category "' + en.cat + '"');
      for (const k of (en.tags || []))
        if (!TAGS[k]) issues.push(en.id + ': unknown tag "' + k + '"');
      if (en.path && en.path.some(p => p.length !== 2 || !isFinite(p[0]) || !isFinite(p[1])))
        issues.push(en.id + ': bad path waypoint');
    }
    if (issues.length) console.warn('DATA ISSUES:\n' + issues.join('\n'));
    if (new URLSearchParams(location.search).has('validate')) {
      const d = document.createElement('pre');
      d.id = 'validateBox';
      d.textContent = issues.length ? issues.join('\n') : 'Data OK — ' + ENTRIES.length + ' entries, no issues.';
      document.body.appendChild(d);
    }
  })();

  /* ══ persistence ═════════════════════════════════════════════ */

  let saveTimer = 0;
  function saveStateSoon() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveState, 800);
  }
  function saveState() {
    try {
      localStorage.setItem('histmap.view', JSON.stringify({
        cx: map.cx, cy: map.cy, zoom: map.zoom,
        center: timeline.center, width: timeline.width,
        vs: Math.round(timeline.viewStart), ve: Math.round(timeline.viewEnd)
      }));
    } catch (e) { /* ignore */ }
    syncURL();
  }

  /* ══ service worker (installable offline app) ════════════════ */
  if ('serviceWorker' in navigator && location.protocol.indexOf('http') === 0) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
    // the worker stores only the languages that are used: name the current one
    // at start, after a worker update and after every language switch
    const keepLang = () => {
      if (I18N.lang === 'en' || !I18N.overlayReady(I18N.lang)) return;
      const url = I18N.overlayUrl(I18N.lang);
      navigator.serviceWorker.ready.then(r => r.active && r.active.postMessage({ keep: url })).catch(() => {});
    };
    keepLang();
    navigator.serviceWorker.addEventListener('controllerchange', keepLang);
    window.addEventListener('langchange', keepLang);
  }

  buildTourMenu();

  /* ══ language switch ══════════════════════════════════════════ */
  window.addEventListener('langchange', () => {
    buildChips();
    buildPeriodSel();
    buildTourMenu();
    S._listKey = '';                       // force a list rebuild
    for (const [, el] of S.markerEls) el.remove();   // labels carry entry names
    S.markerEls.clear();
    timeline.draw();                       // canvas era bands
    onTimeChange(true);                    // header, list, markers, overlay
    if (S.selected) {
      if (!visibleInLang(S.selected, I18N.lang)) closePopup();
      else openPopup(S.selected);
    }
    $('btnPlay').textContent = S.playing ? t('pause') : t('play');
    $('btnSpeed').textContent = speedLabel();
    spanLabel();
    if (S.search) renderSearchDrop();
    drawTourBar();
    syncURL();
  });

  /* ══ first draw — last, when everything above is defined ═══════ */
  readFilters(qp);
  buildChips();
  buildPeriodSel();
  buildList();
  overlay.layout(map.worldSize(), map.zoom);
  map.markerLayer.classList.toggle('show-labels', map.zoom >= LABEL_Z);
  onTimeChange(true);
  document.documentElement.classList.add('ready');   // takes the loading bar away

  // the entry named in the link: after js/mobile.js, which keeps its pin above the sheet
  document.addEventListener('DOMContentLoaded', () => {
    openLinked(qp);
    linkDone = true;
    syncURL();
  });

  console.log('History Atlas ready —', ENTRIES.length, 'entries, projection:', PROJ.name);
  window.__atlas = { map, timeline, S, selectEntry, onTimeChange,     // debugging/testing hook,
                     togglePlay, closePopup, jumpToEntry, applyEra, startTour,
                     get tour() { return tour; } };  // also drives js/mobile.js
})();
