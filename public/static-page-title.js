// Select the static error page title for Portuguese, German or English. ES5.
(function () {
  var lang = String(document.documentElement.lang || '');
  var want = /^pt-BR(?:-|$)/i.test(lang) ? 'pt-BR' : /^de(?:-|$)/i.test(lang) ? 'de' : 'en';
  var blocks = document.querySelectorAll('.copy[data-title]');
  for (var i = 0; i < blocks.length; i++) {
    if (blocks[i].getAttribute('lang') === want) {
      document.title = blocks[i].getAttribute('data-title') || document.title;
      return;
    }
  }
})();
