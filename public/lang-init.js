// Set the saved language before the first render, or use Brazilian Portuguese.
// Keep the supported list and default aligned with public/i18n.js.
// This script is ES5 so error pages also work in older browsers.
(function() {
  var SUPPORTED = ['de', 'en', 'es', 'fr', 'it', 'sv', 'el', 'ru', 'tr', 'zh', 'zh-Hant', 'ja', 'ar', 'hi', 'pt-BR', 'pt', 'uk', 'pl', 'nl', 'cs', 'vi', 'hu', 'ko', 'id', 'fa', 'fil', 'nb'];
  var STORAGE_KEY = 'yuvomi-locale';
  function resolve() {
    try {
      var stored = localStorage.getItem(STORAGE_KEY);
      if (stored && SUPPORTED.indexOf(stored) !== -1) return stored;
    } catch (e) { /* localStorage kann blockiert sein (Privatmodus) */ }

    return 'pt-BR';
  }

  var locale = resolve();
  document.documentElement.lang = locale;
  document.documentElement.dir = (locale === 'ar' || locale === 'fa') ? 'rtl' : 'ltr';

  // Die Sprachdatei schon jetzt anfordern (Critique R19): i18n.js fragt sie erst,
  // wenn der ganze Modulgraph geladen ist, und vor ihr zeichnet nichts. Die
  // brasilianisch-portugiesische Rueckfallsprache meldet index.html selbst an. `crossorigin` passt
  // zum Modus von fetch() in i18n.js - sonst holt der Browser die Datei zweimal.
  // Die statischen Seiten (browser-too-old.html, offline.html) laden die Datei
  // nie und schalten den Hinweis mit `data-no-locale-preload` am <html> ab:
  // sonst eine verlorene Anfrage samt Konsolenwarnung, offline eine
  // scheiternde (#2651).
  if (locale !== 'pt-BR') {
    try {
      if (document.documentElement.hasAttribute('data-no-locale-preload')) return;
      var hint = document.createElement('link');
      hint.rel = 'preload';
      hint.as = 'fetch';
      hint.crossOrigin = 'anonymous';
      hint.href = '/locales/' + locale + '.json';
      document.head.appendChild(hint);
    } catch (e) { /* nur ein Hinweis: i18n.js laedt die Datei ohnehin */ }
  }
})();
