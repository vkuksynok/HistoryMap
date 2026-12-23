/* build_pages.js — plain-text pages for search engines and chat bots.
 *
 *   node tools/build_pages.js           write history/** and sitemap.xml
 *   node tools/build_pages.js --check   only report whether they are up to date
 *
 * The atlas itself draws everything with scripts, which most bots do not run.
 * These pages hold the same entries as ordinary HTML: one page per century (per
 * decade from 1800) and language, plus a contents page. Run it after every
 * change to js/data.js or js/data_xx.js and commit the result. */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..');
const SITE = 'https://vkuksynok.github.io/HistoryMap/';
const CHECK = process.argv.includes('--check');
const LANGS = ['en', 'uk', 'de', 'es', 'pt', 'sv', 'fi', 'fr', 'it', 'no', 'da'];

const roman = (n) => [[10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']]
  .reduce((s, [v, r]) => { while (n >= v) { s += r; n -= v; } return s; }, '');
const nth = (n) => n + (n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');

/* per language: century name, decade name, titles and labels */
const TX = {
  en: { cent: (n, bc) => `${nth(n)} century${bc ? ' BC' : ''}`, dec: (d) => `${d}s`, pre: 'Prehistory',
    title: (p) => `${p} in world history: events and people`, hub: 'World history by century and decade',
    intro: (n) => `${n} events and historical figures from all over the world, with date, place and a short description. All of them are also on an interactive map that shows what was happening at the same time.`,
    ev: 'Events', pe: 'Historical figures born in this period', still: 'Already under way or alive when the period begins', map: 'Show on the map', open: 'Open this period on the map', src: 'Source', all: 'All periods', atlas: 'Atlas of World History' },
  uk: { cent: (n, bc) => `${roman(n)} століття${bc ? ' до н. е.' : ''}`, dec: (d) => `${d}-${d % 1000 === 0 ? 'ні' : d % 100 === 40 ? 'ві' : 'ті'} роки`, pre: 'Первісна доба',
    title: (p) => `${p} у світовій історії: події та постаті`, hub: 'Світова історія за століттями й десятиліттями',
    intro: (n) => `Події та історичні постаті з усього світу (${n}): дата, місце й короткий опис. Усі вони є також на інтерактивній карті, яка показує, що відбувалося водночас.`,
    ev: 'Події', pe: 'Постаті, народжені в цей період', still: 'Уже тривало або жили на початку періоду', map: 'Показати на карті', open: 'Відкрити цей період на карті', src: 'Джерело', all: 'Усі періоди', atlas: 'Атлас світової історії' },
  de: { cent: (n, bc) => `${n}. Jahrhundert${bc ? ' v. Chr.' : ''}`, dec: (d) => `${d}er Jahre`, pre: 'Vorgeschichte',
    title: (p) => `${p} in der Weltgeschichte: Ereignisse und Personen`, hub: 'Weltgeschichte nach Jahrhunderten und Jahrzehnten',
    intro: (n) => `${n} Ereignisse und historische Persönlichkeiten aus aller Welt mit Datum, Ort und kurzer Beschreibung. Alle sind auch auf einer interaktiven Karte zu finden, die zeigt, was gleichzeitig geschah.`,
    ev: 'Ereignisse', pe: 'In dieser Zeit geborene Persönlichkeiten', still: 'Zu Beginn bereits im Gange oder am Leben', map: 'Auf der Karte zeigen', open: 'Diesen Zeitraum auf der Karte öffnen', src: 'Quelle', all: 'Alle Zeiträume', atlas: 'Atlas der Weltgeschichte' },
  es: { cent: (n, bc) => `Siglo ${roman(n)}${bc ? ' a. C.' : ''}`, dec: (d) => `Década de ${d}`, pre: 'Prehistoria',
    title: (p) => `${p} en la historia mundial: acontecimientos y personajes`, hub: 'Historia mundial por siglos y décadas',
    intro: (n) => `${n} acontecimientos y personajes históricos de todo el mundo, con fecha, lugar y una breve descripción. Todos están también en un mapa interactivo que muestra lo que ocurría al mismo tiempo.`,
    ev: 'Acontecimientos', pe: 'Personajes nacidos en este periodo', still: 'Ya en curso o vivos al comenzar el periodo', map: 'Ver en el mapa', open: 'Abrir este periodo en el mapa', src: 'Fuente', all: 'Todos los periodos', atlas: 'Atlas de Historia Mundial' },
  pt: { cent: (n, bc) => `Século ${roman(n)}${bc ? ' a.C.' : ''}`, dec: (d) => `Década de ${d}`, pre: 'Pré-história',
    title: (p) => `${p} na história mundial: acontecimentos e personagens`, hub: 'História mundial por séculos e décadas',
    intro: (n) => `${n} acontecimentos e figuras históricas de todo o mundo, com data, lugar e uma breve descrição. Todos estão também num mapa interativo que mostra o que acontecia ao mesmo tempo.`,
    ev: 'Acontecimentos', pe: 'Figuras nascidas neste período', still: 'Já em curso ou vivos no início do período', map: 'Ver no mapa', open: 'Abrir este período no mapa', src: 'Fonte', all: 'Todos os períodos', atlas: 'Atlas da História Mundial' },
  sv: { cent: (n, bc) => `${n}:${n % 10 < 3 && n % 10 > 0 && n !== 11 && n !== 12 ? 'a' : 'e'} århundradet${bc ? ' f.Kr.' : ''}`, dec: (d) => `${d}-talet`, pre: 'Förhistorisk tid',
    title: (p) => `${p} i världshistorien: händelser och personer`, hub: 'Världshistorien efter århundrade och årtionde',
    intro: (n) => `${n} händelser och historiska personer från hela världen med datum, plats och en kort beskrivning. Alla finns också på en interaktiv karta som visar vad som hände samtidigt.`,
    ev: 'Händelser', pe: 'Personer födda under perioden', still: 'Pågick redan eller levde när perioden börjar', map: 'Visa på kartan', open: 'Öppna perioden på kartan', src: 'Källa', all: 'Alla perioder', atlas: 'Världshistoriens atlas' },
  fi: { cent: (n, bc) => `${n}. vuosisata${bc ? ' eaa.' : ''}`, dec: (d) => `${d}-luku`, pre: 'Esihistoria',
    title: (p) => `${p} maailmanhistoriassa: tapahtumat ja henkilöt`, hub: 'Maailmanhistoria vuosisadoittain ja vuosikymmenittäin',
    intro: (n) => `${n} tapahtumaa ja historiallista henkilöä kaikkialta maailmasta: aika, paikka ja lyhyt kuvaus. Kaikki löytyvät myös vuorovaikutteiselta kartalta, joka näyttää, mitä tapahtui samaan aikaan.`,
    ev: 'Tapahtumat', pe: 'Tällä ajanjaksolla syntyneet henkilöt', still: 'Käynnissä tai elossa jo jakson alkaessa', map: 'Näytä kartalla', open: 'Avaa ajanjakso kartalla', src: 'Lähde', all: 'Kaikki ajanjaksot', atlas: 'Maailmanhistorian atlas' },
  fr: { cent: (n, bc) => `${roman(n)}${n === 1 ? 'er' : 'e'} siècle${bc ? ' av. J.-C.' : ''}`, dec: (d) => `Années ${d}`, pre: 'Préhistoire',
    title: (p) => `${p} dans l’histoire du monde : événements et personnages`, hub: 'Histoire du monde par siècles et décennies',
    intro: (n) => `${n} événements et personnages historiques du monde entier, avec date, lieu et brève description. Tous figurent aussi sur une carte interactive qui montre ce qui se passait au même moment.`,
    ev: 'Événements', pe: 'Personnages nés pendant cette période', still: 'Déjà en cours ou en vie au début de la période', map: 'Voir sur la carte', open: 'Ouvrir cette période sur la carte', src: 'Source', all: 'Toutes les périodes', atlas: 'Atlas de l’histoire du monde' },
  it: { cent: (n, bc) => `${roman(n)} secolo${bc ? ' a.C.' : ''}`, dec: (d) => `Anni ${d}`, pre: 'Preistoria',
    title: (p) => `${p} nella storia del mondo: eventi e personaggi`, hub: 'Storia del mondo per secoli e decenni',
    intro: (n) => `${n} eventi e personaggi storici di tutto il mondo, con data, luogo e una breve descrizione. Sono tutti anche su una mappa interattiva che mostra che cosa accadeva nello stesso momento.`,
    ev: 'Eventi', pe: 'Personaggi nati in questo periodo', still: 'Già in corso o in vita all’inizio del periodo', map: 'Mostra sulla mappa', open: 'Apri questo periodo sulla mappa', src: 'Fonte', all: 'Tutti i periodi', atlas: 'Atlante della storia del mondo' },
  no: { cent: (n, bc) => `${n}. århundre${bc ? ' f.Kr.' : ''}`, dec: (d) => `${d}-årene`, pre: 'Forhistorisk tid',
    title: (p) => `${p} i verdenshistorien: hendelser og personer`, hub: 'Verdenshistorien etter århundre og tiår',
    intro: (n) => `${n} hendelser og historiske personer fra hele verden med dato, sted og en kort beskrivelse. Alle finnes også på et interaktivt kart som viser hva som skjedde samtidig.`,
    ev: 'Hendelser', pe: 'Personer født i denne perioden', still: 'Allerede i gang eller i live når perioden begynner', map: 'Vis på kartet', open: 'Åpne perioden på kartet', src: 'Kilde', all: 'Alle perioder', atlas: 'Verdenshistoriens atlas' },
  da: { cent: (n, bc) => `${n}. århundrede${bc ? ' f.Kr.' : ''}`, dec: (d) => `${d}'erne`, pre: 'Forhistorisk tid',
    title: (p) => `${p} i verdenshistorien: begivenheder og personer`, hub: 'Verdenshistorien efter århundrede og årti',
    intro: (n) => `${n} begivenheder og historiske personer fra hele verden med dato, sted og en kort beskrivelse. Alle findes også på et interaktivt kort, der viser, hvad der skete samtidig.`,
    ev: 'Begivenheder', pe: 'Personer født i denne periode', still: 'Allerede i gang eller i live, da perioden begynder', map: 'Vis på kortet', open: 'Åbn perioden på kortet', src: 'Kilde', all: 'Alle perioder', atlas: 'Verdenshistoriens atlas' }
};

/* ── the app's own data and i18n code, run without a page ── */
function loadLang(lang) {
  const el = () => ({ appendChild() {}, setAttribute() {}, style: {} });
  const w = {
    location: { search: '?lang=' + lang }, navigator: {}, URLSearchParams, console,
    localStorage: { getItem: () => null }, addEventListener() {}, dispatchEvent() {},
    document: { documentElement: {}, head: el(), readyState: 'complete', createElement: el, getElementById: () => null, querySelectorAll: () => [], querySelector: () => null, addEventListener() {} }
  };
  w.window = w;
  vm.createContext(w);
  const files = ['js/data.js', 'js/i18n.js'];
  if (lang !== 'en') files.splice(1, 0, `js/data_${lang}.js`);
  for (const f of files) vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), w, { filename: f });
  return w;
}

/* ── periods: before 1000 BC by millennium, then centuries, from 1800 decades ── */
const PERIODS = [{ slug: 'prehistory', from: -Infinity, to: -3001, group: 0, name: (x) => x.pre }];
for (const m of [3000, 2000]) PERIODS.push({ slug: `${m}-${m - 999}-bc`, from: -m, to: -m + 999, group: 0 });
for (let c = 10; c >= 1; c--) PERIODS.push({ slug: `${nth(c)}-century-bc`, from: -c * 100, to: -c * 100 + 99, group: 1, name: (x) => x.cent(c, true) });
for (let c = 1; c <= 18; c++) PERIODS.push({ slug: `${nth(c)}-century`, from: c * 100 - 99, to: c === 18 ? 1799 : c * 100, group: 2, name: (x) => x.cent(c) });
for (let d = 1800; d <= 2020; d += 10) PERIODS.push({ slug: `${d}s`, from: d, to: d + 9, group: 3 + Math.floor(d / 100) - 18, name: (x) => x.dec(d) });

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const cut = (s, n) => s.length <= n ? s : s.slice(0, n).replace(/[\s,;:]+\S*$/, '') + '…';

const out = new Map();                     // path → html

function layout({ lang, x, slug, title, desc, crumbs, body }) {
  const url = (l) => `${SITE}history/${l}/${slug}`;
  const ld = [
    { '@type': 'CollectionPage', '@id': url(lang), url: url(lang), name: title, description: desc, inLanguage: lang,
      isPartOf: { '@type': 'WebSite', name: x.atlas, url: SITE }, author: { '@type': 'Person', name: 'Volodymyr Kuksynok' } },
    { '@type': 'BreadcrumbList', itemListElement: crumbs.map(([name, u], i) => ({ '@type': 'ListItem', position: i + 1, name, item: u })) }
  ];
  return `<!DOCTYPE html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${url(lang)}">
${LANGS.map(l => `<link rel="alternate" hreflang="${l}" href="${url(l)}">`).join('\n')}
<link rel="alternate" hreflang="x-default" href="${url('en')}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:type" content="website">
<meta property="og:url" content="${url(lang)}">
<meta property="og:image" content="${SITE}icon512.png">
<link rel="icon" href="../../icon192.png">
<link rel="stylesheet" href="../pages.css">
<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@graph': ld }).replace(/</g, '\\u003c')}</script>
</head>
<body>
${body}
<footer><nav aria-label="Language">${LANGS.map(l => l === lang ? `<b>${NATIVE[l]}</b>` : `<a href="../${l}/${slug}" hreflang="${l}" lang="${l}">${NATIVE[l]}</a>`).join(' · ')}</nav>
<p><a href="../../?lang=${lang}">${esc(x.atlas)}</a> · Volodymyr Kuksynok</p></footer>
</body>
</html>
`;
}

let NATIVE = {};
for (const lang of LANGS) {
  const w = loadLang(lang), I = w.I18N, x = TX[lang], { CATS } = w.HIST_DATA;
  if (I.lang !== lang) throw Error('language not loaded: ' + lang);
  NATIVE = Object.fromEntries(I.langMeta.map(m => [m.code, m.native]));
  const all = w.HIST_DATA.ENTRIES.filter(e => I.visibleInLang(e, lang)).sort((a, b) => a.y0 - b.y0 || a.y1 - b.y1);
  const fmt = (y) => I.fmtYearLocale(y, lang);
  const years = (e) => e.ongoing ? `${fmt(e.y0)} – ${I.t('present')}` : e.y0 === e.y1 ? fmt(e.y0) : `${fmt(e.y0)} – ${fmt(e.y1)}`;
  const range = (p) => p.from === -Infinity ? `… – ${fmt(p.to)}` : `${fmt(p.from)} – ${fmt(p.to)}`;
  const name = (p) => p.name ? p.name(x) : range(p);
  const home = `${SITE}history/${lang}/`;
  const pageOf = (e) => PERIODS.find(p => e.y0 >= p.from && e.y0 <= p.to);
  const own = PERIODS.map(p => all.filter(e => pageOf(e) === p));
  if (own.reduce((s, a) => s + a.length, 0) !== all.length) throw Error('an entry falls outside every period');

  PERIODS.forEach((p, i) => {
    const list = own[i], P = name(p), full = P === range(p) ? P : `${P} (${range(p)})`;
    const ev = list.filter(e => e.t !== 'p'), pe = list.filter(e => e.t === 'p');
    const still = p.from === -Infinity ? [] : all.filter(e => e.y0 < p.from && (e.ongoing || e.y1 >= p.from));
    const best = ev.length >= 4 ? ev : list, step = Math.max(1, best.length / 6);
    const some = [0, 1, 2, 3, 4, 5].map(k => best[Math.floor(k * step)]).filter(Boolean).map(I.entryName);
    const item = (e) => `<article id="${esc(e.id)}"><h3>${esc(I.entryName(e))}</h3>
<p class="m">${esc(years(e))} · ${esc(I.entryPlace(e))} · ${esc(I.catLabel(CATS[e.cat]))}</p>
<p>${esc(I.entryDesc(e))}</p>
<p class="s">${I.entrySrc(e) ? esc(x.src) + ': ' + esc(I.entrySrc(e)) + ' ' : ''}<a href="../../?e=${encodeURIComponent(e.id)}&amp;lang=${lang}" rel="nofollow">${esc(x.map)}</a></p></article>`;
    const from = p.from === -Infinity ? -12000 : p.from;
    const near = [PERIODS[i - 1], PERIODS[i + 1]].map((q, k) => q ? `<a href="${q.slug}.html">${k ? '' : '← '}${esc(name(q))}${k ? ' →' : ''}</a>` : '<span></span>');
    out.set(`history/${lang}/${p.slug}.html`, layout({
      lang, x, slug: p.slug + '.html', title: x.title(P), desc: cut(`${full}: ${some.join('; ')}`, 300),
      crumbs: [[x.atlas, SITE], [x.hub, home], [P, home + p.slug + '.html']],
      body: `<header><p><a href="../../?lang=${lang}">${esc(x.atlas)}</a> › <a href="./">${esc(x.all)}</a></p>
<h1>${esc(x.title(P))}</h1>
<p class="m">${esc(range(p))} · ${esc(x.ev)}: ${ev.length} · ${esc(x.pe)}: ${pe.length}</p>
<p><a class="b" href="../../?y=${Math.round((from + p.to) / 2)}&amp;w=${p.to - from + 1}&amp;lang=${lang}" rel="nofollow">${esc(x.open)}</a></p></header>
<main>
${ev.length ? `<section><h2>${esc(x.ev)}</h2>\n${ev.map(item).join('\n')}</section>\n` : ''}${pe.length ? `<section><h2>${esc(x.pe)}</h2>\n${pe.map(item).join('\n')}</section>\n` : ''}${still.length ? `<section><h2>${esc(x.still)}</h2>\n<p class="still">${still.map(e => `<a href="${pageOf(e).slug}.html#${esc(e.id)}">${esc(I.entryName(e))}</a> (${esc(years(e))})`).join(' · ')}</p></section>\n` : ''}</main>
<nav class="near">${near.join('')}</nav>`
    }));
  });

  const groups = [...new Set(PERIODS.map(p => p.group))].map(g => PERIODS.filter(p => p.group === g));
  out.set(`history/${lang}/index.html`, layout({
    lang, x, slug: '', title: `${x.hub} — ${x.atlas}`, desc: x.intro(all.length),
    crumbs: [[x.atlas, SITE], [x.hub, home]],
    body: `<header><p><a href="../../?lang=${lang}">${esc(x.atlas)}</a></p>
<h1>${esc(x.hub)}</h1>
<p data-n="${all.length}">${esc(x.intro(all.length))}</p></header>
<main>
${groups.map(ps => `<section><h2>${esc(ps[0].from === -Infinity ? '… – ' + fmt(ps[ps.length - 1].to) : fmt(ps[0].from) + ' – ' + fmt(ps[ps.length - 1].to))}</h2>
<ul>${ps.map(p => { const l = own[PERIODS.indexOf(p)]; return `<li><a href="${p.slug}.html">${esc(name(p))}</a> <span class="m">${l.length}</span></li>`; }).join('\n')}</ul></section>`).join('\n')}
</main>`
  }));
}

/* ── write what changed; the sitemap keeps the date of unchanged pages ── */
const read = (f) => { try { return fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\r\n/g, '\n'); } catch (e) { return null; } };
const dates = Object.fromEntries([...(read('sitemap.xml') || '').matchAll(/<loc>([^<]+)<\/loc><lastmod>([^<]+)</g)].map(m => [m[1], m[2]]));
const today = new Date().toISOString().slice(0, 10);
const changed = [...out].filter(([f, html]) => read(f) !== html).map(([f]) => f);
const stray = LANGS.flatMap(l => { try { return fs.readdirSync(path.join(ROOT, 'history', l)).map(f => `history/${l}/${f}`); } catch (e) { return []; } }).filter(f => !out.has(f));
if (stray.length) console.log('no longer generated, remove by hand:', stray.join(', '));
if (CHECK) {
  console.log(changed.length ? `${changed.length} of ${out.size} pages are out of date — run: node tools/build_pages.js` : `${out.size} pages are up to date`);
  process.exit(changed.length ? 1 : 0);
}
for (const f of changed) {
  fs.mkdirSync(path.dirname(path.join(ROOT, f)), { recursive: true });
  fs.writeFileSync(path.join(ROOT, f), out.get(f));
}
const row = (u, d) => `<url><loc>${u}</loc><lastmod>${d}</lastmod></url>`;
const rows = [...out.keys()].map(f => { const u = SITE + f.replace(/index\.html$/, ''); return row(u, changed.includes(f) || !dates[u] ? today : dates[u]); });
fs.writeFileSync(path.join(ROOT, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${[row(SITE, changed.length || !dates[SITE] ? today : dates[SITE]), ...rows].join('\n')}
</urlset>
`);
console.log(`${changed.length} of ${out.size} pages written`);
