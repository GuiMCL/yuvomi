// The early bootstrap and i18n.js share the saved-language > pt-BR policy.
// Explicit language changes still support all locales and writing directions.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createContext, runInContext } from 'node:vm';
import { pickLocale, getSupportedLocales } from '../public/i18n.js';

const SRC = readFileSync(new URL('../public/lang-init.js', import.meta.url), 'utf8');
const I18N_SRC = readFileSync(new URL('../public/i18n.js', import.meta.url), 'utf8');

/** Führt lang-init.js in einer Sandbox aus und liefert die gesetzten HTML-Metadaten. */
function runLangInitState({ stored = null, languages = undefined, language = undefined, throwOnStorage = false, src = SRC } = {}) {
  const html = { lang: '', dir: '' };
  const sandbox = {
    document: { documentElement: html },
    navigator: { languages, language },
    localStorage: {
      getItem(key) {
        if (throwOnStorage) throw new Error('blocked');
        return key === 'yuvomi-locale' ? stored : null;
      },
    },
  };
  runInContext(src, createContext(sandbox));
  return html;
}

function runLangInit(options = {}) {
  return runLangInitState(options).lang;
}

/**
 * Fuehrt lang-init.js mit einem <head> aus und liefert die Adressen der
 * Preload-Hinweise, die es anhaengt. `noPreload` setzt den Schalter
 * `data-no-locale-preload` am <html>, wie die statischen Seiten es tun (#2651).
 * @param {{ stored?: string | null, noPreload?: boolean }} [options]
 */
function preloadsOf({ stored = null, noPreload = false } = {}) {
  /** @type {string[]} */
  const hrefs = [];
  const html = {
    lang: '',
    dir: '',
    hasAttribute: (/** @type {string} */ name) => noPreload && name === 'data-no-locale-preload',
  };
  const sandbox = {
    document: {
      documentElement: html,
      createElement: () => ({}),
      head: { appendChild: (/** @type {any} */ el) => { if (el.rel === 'preload') hrefs.push(el.href); } },
    },
    navigator: { languages: ['de'] },
    localStorage: { getItem: (/** @type {string} */ key) => (key === 'yuvomi-locale' ? stored : null) },
  };
  runInContext(SRC, createContext(sandbox));
  return { lang: html.lang, hrefs };
}

test('die Sprachdatei wird vorab angefordert - ausser die Seite schaltet es ab (#2651)', () => {
  assert.deepEqual(preloadsOf({ stored: 'fr' }), { lang: 'fr', hrefs: ['/locales/fr.json'] }, 'die App: Hinweis fuer fr');
  assert.deepEqual(preloadsOf({ stored: 'pt-BR' }).hrefs, [], 'index.html preloads Brazilian Portuguese');
  // browser-too-old.html und offline.html laden die Sprachdatei nie: ein
  // Hinweis waere eine verlorene Anfrage samt Konsolenwarnung, offline eine
  // scheiternde.
  assert.deepEqual(preloadsOf({ stored: 'fr', noPreload: true }), { lang: 'fr', hrefs: [] },
    'mit data-no-locale-preload: Sprache gesetzt, kein Hinweis');
});

test('die statischen Seiten setzen data-no-locale-preload, index.html nicht (#2651)', () => {
  const htmlTag = (/** @type {string} */ file) => readFileSync(new URL(`../public/${file}`, import.meta.url), 'utf8').match(/<html\b[^>]*>/i)?.[0] ?? '';
  for (const file of ['browser-too-old.html', 'offline.html']) {
    assert.match(htmlTag(file), /\sdata-no-locale-preload(?:[\s>=])/, `${file}: <html> traegt data-no-locale-preload`);
  }
  assert.doesNotMatch(htmlTag('index.html'), /data-no-locale-preload/, 'index.html laedt die Sprachdatei und braucht den Hinweis');
});

test('gültiger localStorage-Override gewinnt', () => {
  assert.equal(runLangInit({ stored: 'fr', languages: ['de-DE'] }), 'fr');
});

test('Brazilian Portuguese is the default regardless of browser language', () => {
  for (const languages of [undefined, [], ['en-US'], ['de-DE'], ['pt-PT'], ['th-TH']]) {
    assert.equal(runLangInit({ languages }), 'pt-BR');
    assert.equal(runLangInit({ stored: 'xx', languages }), 'pt-BR');
  }
  assert.equal(runLangInit({ throwOnStorage: true, languages: ['en-US'] }), 'pt-BR');
});

test('Arabisch setzt vor dem Rendern die Schreibrichtung auf rtl', () => {
  assert.deepEqual(
    runLangInitState({ stored: 'ar', languages: ['de-DE'] }),
    { lang: 'ar', dir: 'rtl' },
  );
});

test('Nicht-RTL-Sprachen setzen die Schreibrichtung explizit auf ltr zurück', () => {
  assert.deepEqual(
    runLangInitState({ stored: 'de', languages: ['ar'] }),
    { lang: 'de', dir: 'ltr' },
  );
});


// --- Die zweite Fassung derselben Logik ------------------------------------
//
// `public/i18n.js` ist die erste. Kein Import verbindet die beiden: lang-init.js
// laeuft render-blockierend im <head>, bevor ein Modul geladen ist, und genau
// darin liegt sein Sinn (Chromium entscheidet die Uebersetzungsfrage beim ersten
// Parse). Ein Kommentar hielt sie bisher zusammen, und ein Kommentar merkt
// nicht, wenn eine Seite sich aendert: `fil` kam am 04.08.2026 als 24. Sprache
// dazu, lang-init.js blieb bei 23, und ein philippinisches System bekam sieben
// Wochen lang `lang="en"` auf einen Body, der auf Filipino rendert (#1324).
//
// Die Frontend-Liste hatte schon einen Gleichstandstest - test-i18n.js stellt
// sie gegen die Serverliste. lang-init.js ist ein DRITTER Leser derselben
// Wahrheit, den keiner der beiden ansah.

/**
 * Liest ein Array-Literal aus dem Quelltext: jeden quotierten String, nicht eine
 * Zeichenklasse erlaubter Zeichen.
 *
 * `/'([a-z-]+)'/g` stand bis zum 20.09.2026 in test-i18n.js und verschluckte
 * `zh-Hant` still - ein Code mit Grossbuchstaben fiel einfach aus der Liste.
 * Gefaehrlich daran ist nicht der Verlust, sondern die Symmetrie: liest ein
 * Guard BEIDE Seiten durch denselben engen Leser, verlieren beide denselben
 * Eintrag und der Vergleich bleibt gruen. Hier liest deshalb nur die
 * lang-init-Seite Text; die i18n-Seite kommt aus dem Modul selbst.
 */
function parseQuotedList(literal) {
  return (literal.match(/'([^']*)'/g) || []).map((s) => s.slice(1, -1));
}

function langInitSupported(src = SRC) {
  const treffer = src.match(/var SUPPORTED = \[([^\]]*)\]/);
  assert.ok(treffer, 'SUPPORTED nicht in public/lang-init.js gefunden');
  return parseQuotedList(treffer[1]);
}

function i18nRtlLocales() {
  const treffer = I18N_SRC.match(/const RTL_LOCALES = new Set\(\[([^\]]*)\]\)/);
  assert.ok(treffer, 'RTL_LOCALES nicht in public/i18n.js gefunden');
  const codes = parseQuotedList(treffer[1]);
  assert.ok(codes.length > 0, 'RTL_LOCALES wurde leer gelesen - der Test waere gruen ueber nichts');
  return new Set(codes);
}

test('der Leser von SUPPORTED verschluckt keinen Code', () => {
  assert.deepEqual(
    langInitSupported("  var SUPPORTED = ['de', 'fil', 'zh-Hant', 'pt-BR'];"),
    ['de', 'fil', 'zh-Hant', 'pt-BR'],
    'Ein Code mit Bindestrich oder Grossbuchstaben faellt aus dem Vergleich, und '
    + 'der Gleichstand darunter waere gruen, weil ihn beide Seiten verloren haben.',
  );
});

test('lang-init.js und i18n.js fuehren dieselbe Sprachliste', () => {
  assert.deepEqual(langInitSupported(), getSupportedLocales(),
    'public/lang-init.js kennt andere Sprachen als public/i18n.js. Eine Sprache, '
    + 'die nur i18n.js kennt, bekommt beim ersten Paint ein falsches lang-Attribut '
    + 'auf einen bereits uebersetzten Body - genau der Fall von `fil` (#1324).');
});

test('lang-init.js setzt die Schreibrichtung fuer dieselben Sprachen wie i18n.js', () => {
  const rtl = i18nRtlLocales();
  for (const locale of getSupportedLocales()) {
    assert.equal(runLangInitState({ stored: locale, languages: [] }).dir,
      rtl.has(locale) ? 'rtl' : 'ltr',
      `lang-init.js setzt fuer ${locale} eine andere Schreibrichtung als RTL_LOCALES in i18n.js.`);
  }
});

// --- Aufloesung auf die spezifischste Locale --------------------------------
//
// Gemessen wird mit Listen, die es im Repository nicht gibt. Ueber den echten
// Bestand - bis auf pt-BR (#1437) reine Sprachcodes - liefern die alte und die
// neue Aufloesung fast ueberall dasselbe Ergebnis, ein Test darueber misst also
// kaum etwas. Deshalb nimmt pickLocale() die Liste als Argument.

test('i18n.js loest ein Regions-Tag auf die spezifischste unterstuetzte Locale auf', () => {
  const mitHant = ['de', 'en', 'zh', 'zh-Hant'];
  const ohneHant = ['de', 'en', 'zh'];

  assert.equal(pickLocale(['zh-TW'], mitHant), 'zh-Hant',
    'Ein taiwanisches System meldet `zh-TW`, nie `zh-Hant`. Ohne die Zuordnung '
    + 'Region -> Schrift waere eine traditionelle Locale nur ueber den manuellen '
    + 'Waehler erreichbar, nie automatisch.');
  assert.equal(pickLocale(['zh-TW'], ohneHant), 'zh',
    'Solange es die Schrift-Locale nicht gibt, bleibt die Basissprache die Antwort.');
  assert.equal(pickLocale(['zh-CN'], mitHant), 'zh',
    'Unser `zh` ist Vereinfacht - `CN` darf keine traditionelle Schrift implizieren.');
  assert.equal(pickLocale(['zh-CN'], ohneHant), 'zh');
  assert.equal(pickLocale(['zh-Hant-TW'], mitHant), 'zh-Hant');
  assert.equal(pickLocale(['zh-Hans-HK'], mitHant), 'zh',
    'Eine Schrift, die im Tag STEHT, schlaegt die, die eine Region nahelegt. macOS, iOS und '
    + 'Android melden `zh-Hans-HK`; darauf mit Traditionell zu antworten ist das Gegenteil der '
    + 'Ansage, und zwar genau bei dem Nutzer, der sich die Muehe gemacht hat, sie zu machen.');
  assert.equal(pickLocale(['zh-Hans-HK'], [...mitHant, 'zh-Hans']), 'zh-Hans',
    'Steht die ausdrueckliche Schrift zur Verfuegung, ist sie die Antwort.');
  assert.equal(pickLocale(['zh-Hant-TW'], ohneHant), 'zh',
    'Der letzte Subtag faellt weg, bis etwas passt: zh-Hant-TW > zh-Hant > zh.');
  assert.equal(pickLocale(['ZH-hant-tw'], mitHant), 'zh-Hant',
    'Ein Browser darf beliebig schreiben; verglichen wird gegen die kanonische Form.');
  assert.equal(pickLocale(['th-TH', 'zh-TW'], mitHant), 'zh-Hant',
    'Die Reihenfolge von navigator.languages entscheidet, nicht die Laenge des Tags.');
  assert.equal(pickLocale(['th-TH'], mitHant), 'en');
  assert.equal(pickLocale([], mitHant), 'en');
});

test('keine der unterstuetzten Sprachen loest anders auf als bisher', () => {
  const alle = getSupportedLocales();
  for (const locale of alle) {
    assert.equal(pickLocale([locale], alle), locale, `${locale} findet sich selbst nicht mehr`);
  }
  assert.equal(pickLocale(['de-AT'], alle), 'de');
  // pt-BR ist seit #1437 eine eigene Locale; `pt` bleibt die Antwort fuer
  // jede andere portugiesische Region und fuer den blossen Sprachcode.
  assert.equal(pickLocale(['pt-BR'], alle), 'pt-BR');
  assert.equal(pickLocale(['pt-br'], alle), 'pt-BR');
  assert.equal(pickLocale(['pt-PT'], alle), 'pt');
  assert.equal(pickLocale(['pt'], alle), 'pt');
  assert.equal(pickLocale(['en-US'], alle), 'en');
  assert.equal(pickLocale(['fil-PH'], alle), 'fil');
  assert.equal(pickLocale(['nb-NO'], alle), 'nb');
  // zh-Hant ist seit #1320 eine eigene Locale: TW, HK und MO fallen darauf,
  // jede andere chinesische Region bleibt beim vereinfachten `zh`.
  assert.equal(pickLocale(['zh-TW'], alle), 'zh-Hant');
  assert.equal(pickLocale(['zh-HK'], alle), 'zh-Hant');
  assert.equal(pickLocale(['zh-Hans-HK'], alle), 'zh');
  assert.equal(pickLocale(['zh-CN'], alle), 'zh');
  assert.equal(pickLocale(['zh'], alle), 'zh');
  assert.equal(pickLocale(['th-TH'], alle), 'en');
  assert.equal(pickLocale(['th-TH', 'nl-BE'], alle), 'nl');
});

// --- Sprachcodes, die eine vorhandene Locale meinen -------------------------
//
// `nb` ist seit v2.72.0 eine Locale, aber ein norwegischer Browser meldet haeufig
// die Makrosprache `no` (oder `no-NO`), und wer Nynorsk eingestellt hat, `nn`.
// Beide bekamen Englisch, obwohl die norwegische Datei daneben lag.

const NORWEGISCH = ['no', 'no-NO', 'NO-no', 'nn', 'nn-NO'];

test('pickLocale: `no` und `nn` fallen auf `nb`, nicht auf Englisch', () => {
  const alle = getSupportedLocales();
  for (const tag of NORWEGISCH) {
    assert.equal(pickLocale([tag], alle), 'nb', tag);
  }
  assert.equal(pickLocale(['nn-NO', 'de'], alle), 'nb',
    'Die Reihenfolge von navigator.languages entscheidet: Nynorsk vor Deutsch heisst Bokmaal vor Deutsch.');
  assert.equal(pickLocale(['th-TH', 'no'], alle), 'nb');
});

test('pickLocale: der Alias ist ein Rueckfall, kein Ersatz', () => {
  // Eine eigene Locale gewinnt, sobald es sie gibt - mit einer Liste gemessen,
  // die es im Repository nicht gibt, wie bei zh-Hant oben.
  assert.equal(pickLocale(['nn-NO'], ['en', 'nb', 'nn']), 'nn');
  assert.equal(pickLocale(['no'], ['en', 'nb', 'no']), 'no');
  // Ohne das Ziel in der Liste bleibt es bei Englisch, statt eine Locale zu
  // nennen, deren Datei nicht existiert.
  assert.equal(pickLocale(['no-NO'], ['en', 'de']), 'en');
  assert.equal(pickLocale(['nn'], ['en', 'de']), 'en');
});
