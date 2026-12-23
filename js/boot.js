/* ── boot.js ──────────────────────────────────────────────────────
 * Puts the map on screen before the (large) data files arrive, at the
 * place it will have in the end: the shared link's, else the saved one.
 * js/app.js then takes the running map over (window.__bootMap).
 * ───────────────────────────────────────────────────────────────── */
(function () {
  'use strict';

  // small screens: the list is a sheet over the map, so it always starts closed;
  // on wide ones the panel is docked beside the map and keeps its last state.
  // Settled here because the docked panel narrows the map.
  let closed = matchMedia('(max-width: 980px)').matches;
  try { closed = closed || localStorage.getItem('histmap.panel') === 'closed'; } catch (e) { /* storage blocked */ }
  document.getElementById('sidepanel').classList.toggle('closed', closed);
  document.getElementById('main').classList.toggle('docked', !closed);

  let view = null;
  try {
    const qp = new URLSearchParams(location.search);
    const num = (k) => parseFloat(qp.get(k));
    if (isFinite(num('y'))) {
      view = { zoom: num('z') };                           // may be a zoom-only link
      if (isFinite(num('lat')) && isFinite(num('lon'))) {
        const n = PROJ.fromLatLon(num('lat'), num('lon'));
        view = { cx: n.nx, cy: n.ny, zoom: isFinite(num('z')) ? num('z') : 3 };
      }
    } else view = JSON.parse(localStorage.getItem('histmap.view') || 'null');
  } catch (e) { /* ignore: the default view stays */ }

  window.__bootMap = new TileMap(document.getElementById('map'), {}, view);
})();
