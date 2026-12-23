# Atlas of World History

An **offline, standalone web app** that shows important historical events and
historical figures **at the same moment in time**, placed on a satellite world
map. Slide the golden time window along the bottom timeline and watch empires,
wars, discoveries and people appear and disappear together across the globe —
from the pyramids of Giza to the war in Ukraine.

Highlights:

- **Empire territories** — ~25 states (Rome, the Mongols, Kyivan Rus, the
  Ottoman Empire, the Cossack Hetmanate, the Commonwealth…) drawn as
  translucent outlines that fade in and out with the time window.
- **Guided tours** (🎬 in the top bar) — scripted fly-throughs: the Cossack
  State 1648–1709, the Age of Discovery, the World at 1500, and more.
- **Period-correct city names** — Constantinople becomes Istanbul, Edo becomes
  Tokyo; cities appear only from their founding year.
- **Travel paths** — dashed routes for Alexander, Ibn Battuta, the great
  voyages, Mansa Musa’s pilgrimage…
- **Shareable links** (🔗) — every view is encoded in the URL
  (`?y=1650&w=40&lat=49&lon=32&z=4`).
- **~300 events & figures** with source notes on contested topics, category
  filters, full-text search, playback, and a data validator (`?validate=1`).
- **Built-in marker editor** (🔒 button or Ctrl+Shift+E, password `atlas`) —
  add, edit and delete events & figures directly on the map; see below.
- **Installable PWA** — registers a service worker; after first load it also
  works from cache.
- **11 languages, loaded on demand** — only the active translation is
  downloaded; every language you have used stays available offline.

The satellite tiles (`world_map/tiles/`) are served locally; the app has
**zero external dependencies** (no CDN, no fonts, no libraries) and works
fully offline.

## Marker editor

Click **🔒** in the top bar (or press **Ctrl+Shift+E**) and enter the password
(**default: `atlas`** — change it with the 🔑 button inside the editor; the
new password is stored hashed in this browser). The gate is client-side, so
treat it as a deterrent rather than real security.

- **Add** — fill the form (negative year = BC, e.g. `-753` = 753 BC), use
  **📍 Pick on map** to set the position by clicking the map, add an optional
  travel path as `lat,lon` per line, then **💾 Save**.
- **Edit** — search an entry in the right column, or just click its marker
  while the editor is open.
- **Delete**, **Import changes** (a previously exported overrides JSON) and
  **↺ Reset all changes** are one click each.

Changes are saved to **`data_overrides.json` on disk** (the included
`serve.ps1` accepts the save request — `start_server.bat` uses it) and always
mirrored to the browser's localStorage, so nothing is lost under any server.
To bake edits permanently into the app itself, use **⬇ Export data.js** and
drop the downloaded file over `js/data.js`.

## Run it

**Windows (easiest):** double-click `start_server.bat`
(it uses Python if available, otherwise a built-in PowerShell server), then
open <http://localhost:8123/>.

Any machine, if you have Python:

```
cd history_map
python -m http.server 8123
```

Then open <http://localhost:8123/>. Browsers can also open `index.html`
directly from disk (file://), but a local server is faster and smoother.

## Using the app

- **Map** — drag to pan, scroll / pinch / double-click to zoom (levels 0–4
  and 7 are available; missing level-7 tiles automatically fall back to the
  coarser layer), ＋/−/🌍 buttons top-right.
- **Timeline** (bottom, full window width):
  - **drag the golden window** to travel through time;
  - **drag its edges** — or **scroll the mouse wheel over the timeline** — to
    change the window width (10–800 years);
  - **click** anywhere on the ruler to jump;
  - **click a colored bar** in the ribbon to open that event;
  - transport buttons: ⏮ start, ⏪/⏩ step one window, **▶ Play** animates
    time (Space), speed cycles 10/30/90/270 years-per-second;
  - − span / + span resize the window precisely.
- **Markers** — circles are events, rounded squares are historical figures
  (colored by category). A pulsing ring means it *began* inside the current
  window. Click a marker (or a list item) for details; the popup shows a
  person's age in the currently displayed year. Its text can be selected; below
  it are related entries (picked by `js/related.js` from mentions, tags, place
  and time), a Wikipedia link and *Report a mistake* (a prepared GitHub issue).
- **Links and Back** — the address always describes the view: open entry (`e`),
  time (`y`, `w`), map (`lat`, `lon`, `z`), filters (`cat`, `show`, `kind`,
  `ev`, `q`) and `lang`. `?e=konotop` alone is enough to open an entry. Each
  opened entry is a step in the browser history, so Back returns to the last one.
- **Tours** — ◂ and Next move between stops, ⏸ (or Space) pauses; touching the
  map, the card or the timeline pauses too, ▶ goes on from the same stop.
- **Clusters** — at low zoom, nearby pins collapse into gold count bubbles
  (Kyiv alone stacks 16 markers at year 1500). Click a bubble to drill in;
  above zoom 5 every pin shows individually and hovering lifts it above the
  stack. Hovering a pile of overlapping pins fans them out around the hovered
  one so each can be picked individually; they fold back when the pointer
  leaves.
- **Contemporaries** — open any *figure* and press ✨ Contemporaries: the
  window slides to cover their lifetime and the map shows exactly the people
  who shared the planet with them (Michelangelo and Columbus while Leonardo
  painted). The card folds into a small strip in the map corner so it hides no
  pins; click the strip to read it. Esc or the ✨ button exits.
- **Search** — the box top-right filters the current window *and* offers an
  all-time dropdown: pick (or press Enter) to jump straight to any entry,
  any millennium.
- **Side panel** — lists everything visible in the current window; filter by
  category chips, Events/Figures toggles, and the search box (also searches
  descriptions and places). *Filters ▾* unfolds the category and tag chips and
  shows how many are set. On wide screens it is docked beside the map; 📋
  hides it, and the choice is remembered.
- **Keyboard** — ← / → nudge time, Shift+← / → a full window, Home/End jump
  to the era edges, Space play, +/− zoom, Esc closes the popup and exits
  contemporaries mode.
- **Playback** — pressing Play announces each era as you cross into it with
  a one-line chapter card.

### On a phone (portrait)

Phones held upright (viewport ≤ 700 px wide, portrait) get their own layout;
desktop and tablet layouts are unchanged. (Held sideways, a phone keeps the
desktop controls in a compact form: one-row header, lower timeline, the card
beside its pin.) The desktop ruler would
squeeze 14 000 years into ~350 px there (a 100-year window ≈ 10 px), so the
time bar is rebuilt as three layers that all drive the same time window:

- **Overview bar** (thin, top) — the whole of history; slide along it to
  cross millennia, tap to jump. A gold mark shows the window, a bracket shows
  what the tape below covers, a faint histogram shows where entries cluster.
- **Time tape** — the golden window is a fixed lens in the middle and the
  tape scrolls under it: **swipe** to travel, **flick** for momentum (repeated
  flicks accelerate), **pinch** to narrow/widen the window, **tap** a year to
  go there, **tap a coloured bar** to open that entry. The scale follows the
  window, so it is equally precise at 10 or 2000 years.
- **Transport row** — ⏪ ▶ ⏩, − *span* ＋ (tap the span for presets), speed.
- **Tap the big year** in the header to type an exact year (BC/AD toggle),
  pick a window span or jump to a whole period.

The header is one row (🔍 search · 📋 list · ☰ tours/share/language/help),
the entry popup and the list are bottom sheets (tap the popup's header to fold
it), and on touch screens the first tap on a pile of pins fans it out — the
next tap picks one.

## Data

`js/data.js` holds the dataset (~300 entries: events and people, with year
spans, coordinates, category and a short description). Add or edit entries
there — no build step, just refresh the page. Years use astronomical
numbering internally (1 BC = 0); Ukrainian-history entries use modern,
fact-checked, non-imperial terminology (Kyiv, Kyivan Rus, the Cossack
Hetmanate, Zaporozhian Sich…), and the most contested topics carry a short
source note in the popup.

Supporting layers, all editable data files:

- `js/territories.js` — coarse historical borders for the overlay
  (deliberately simplified; they show *where and when*, not survey lines);
- `js/cities.js` — city labels with period names and founding years;
- `js/tours.js` — guided-tour scripts;
- travel paths live on their entries in `data.js` (`byId.<id>.path`).

Run `?validate=1` to check the dataset (duplicate ids, date order, coords).
Run `?selftest=1` for the full built-in regression suite — 17 assertions
covering data integrity, projection round-trips, timeline maths, the zoom
floor, clustering, contemporaries, search jumps and overlay diffing. The tab
title becomes `SELFTEST OK` or `SELFTEST FAIL (n)`.

Categories: War & Conflict · Politics & Power · Empires & States · Religion ·
Science & Tech · Culture & Arts · Exploration · Disasters.

## Technical notes

- `js/projection.js` — EPSG:3395 (ellipsoidal Mercator — the projection used
  by the tiles) with an EPSG:3857 fallback: open `?proj=3857` to compare.
  Marker alignment was pixel-verified at zoom 7 against Istanbul's Golden Horn.
- `js/map.js` — dependency-free slippy-map engine (pan / wheel-zoom / pinch,
  tile pyramid `z{L}/{x}_{y}.jpg`, graceful fallback for missing tiles — the
  list of absent z7 tiles is preloaded from `world_map/missing.json`).
  The zoom floor is dynamic: fully zoomed out, the world always spans the
  viewport's smaller side — it can never shrink to a thumbnail.
- `js/boot.js` — puts the map on screen (saved or linked place) before the data
  files arrive; `js/app.js` then takes the running map over.
- Speed: only pins that can be seen have an element (`syncPins` in `js/app.js`;
  `S.active` holds the whole time window), the side list holds only the rows around its visible part, and
  the timeline ribbon is repainted only when its view changes.
- `js/timeline.js` — canvas timeline: era bands, adaptive ticks, clickable
  event ribbon, piecewise-nonlinear year scale so antiquity isn't crushed.
- `js/overlay.js` — travel paths and period city labels (diffed per frame, so
  animations don't restart while scrubbing); territory polygons are compiled
  in `js/territories.js` but currently disabled — flip `SHOW_TERRITORIES`
  to `true` to bring them back.
- `js/app.js` — wires everything: time-window filtering, markers with
  low-zoom clustering, contemporaries mode, all-time search jumps, popup,
  list, filters, playback with era chapters, tours, URL state, keyboard,
  saved view.
- `js/mobile.js` — the portrait-phone layout: overview bar, time tape
  (drag / momentum / pinch / tap), go-to-year sheet, header dropdown. It is
  switched by the `html.m` class (set in `index.html` before first paint, kept
  in sync on rotation) and every phone CSS rule is scoped under `html.m`; the
  desktop `Timeline` stays the single source of truth for the time window.
- `js/selftest.js` — the `?selftest=1` regression suite (its phone-gesture
  tests run when the page is in the phone layout).
- `tools/build_pages.js` — writes `history/**` and `sitemap.xml`: every entry as
  plain HTML, one page per century (per decade from 1800) and language, for
  search engines and chat bots, which mostly do not run scripts. **Run
  `node tools/build_pages.js` after every change to the data and commit the
  result** (`--check` only tells whether the pages are up to date).
- `sw.js` + `manifest.webmanifest` — installable PWA; tiles cached on demand.
- `serve.ps1` — static server (+ `POST /api/save` for the editor); tiles are
  served `immutable` for a year, everything else revalidates.
- Imagery: locally hosted satellite tiles. For personal/educational use.
