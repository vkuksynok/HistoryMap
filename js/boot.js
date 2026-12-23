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

  const map = window.__bootMap = new TileMap(document.getElementById('map'));

  try {
    const qp = new URLSearchParams(location.search);
    const num = (k) => parseFloat(qp.get(k));
    if (isFinite(num('y'))) {
      if (isFinite(num('lat')) && isFinite(num('lon'))) {
        const n = PROJ.fromLatLon(num('lat'), num('lon'));
        map.setView(n.nx, n.ny, isFinite(num('z')) ? num('z') : 3);
      } else if (isFinite(num('z'))) map.setView(map.cx, map.cy, num('z'));   // zoom-only link
    } else {
      const sv = JSON.parse(localStorage.getItem('histmap.view') || 'null');
      if (sv && [sv.cx, sv.cy, sv.zoom].every(isFinite)) map.setView(sv.cx, sv.cy, sv.zoom);
    }
  } catch (e) { /* ignore: the default view stays */ }
})();
