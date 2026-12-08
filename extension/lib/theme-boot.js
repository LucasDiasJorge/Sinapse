// Roda antes do primeiro desenho (script clássico no <head>): aplica o tema, a fonte, a cor de destaque e o fundo
// translúcido da última abertura, para a tela não piscar no padrão enquanto app.js, panel.js e note.js carregam. Quem
// decide de verdade é lib/dom.js. Com a OpenDyslexic, pré-carrega os pesos listados em data-preload (o texto só aparece
// quando ela chega). data-backdrop marca as janelas que podem ter o fundo translúcido (o painel lateral não tem).
(function () {
  var root = document.documentElement;
  var script = document.currentScript;
  var font = 'opendyslexic';
  try {
    // O perfil de desempenho deste computador (lib/performance.js): no "PC fraco", sem o fundo translúcido.
    var perf = JSON.parse(localStorage.getItem('estudoteca:performance') || 'null');
    if (perf && perf.resolved) root.dataset.perf = perf.resolved;
    if (localStorage.getItem('estudoteca:font') === 'system') font = 'system';
    if (script && script.hasAttribute('data-backdrop') && localStorage.getItem('estudoteca:backdrop') !== 'solid' && root.dataset.perf !== 'leve') {
      root.dataset.backdrop = 'mica';
      var wall = JSON.parse(localStorage.getItem('estudoteca:wallpaper') || 'null');
      var css = wall && wall.url ? 'url("' + wall.url + '")' : wall && wall.color ? 'linear-gradient(' + wall.color + ', ' + wall.color + ')' : '';
      if (css) root.style.setProperty('--wallpaper', css);
    }
    var theme = localStorage.getItem('estudoteca:theme');
    if (theme === 'system') theme = matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
    root.dataset.theme = theme === 'light' || theme === 'sepia' ? 'light' : 'dark';
    if (theme === 'sepia') root.dataset.tone = 'sepia';
    var accent = JSON.parse(localStorage.getItem('estudoteca:accent') || 'null');
    var vars = accent && accent.vars && accent.vars[root.dataset.theme];
    if (vars) Object.keys(vars).forEach(function (name) { root.style.setProperty(name, vars[name]); });
  } catch (error) {
    // Sem cache ainda (primeira abertura): fica o tema padrão do CSS.
  }
  root.dataset.font = font;
  if (font !== 'opendyslexic' || !script || !script.dataset.preload) return;
  script.dataset.preload.split(/\s+/).forEach(function (weight) {
    var link = document.createElement('link');
    link.rel = 'preload';
    link.as = 'font';
    link.type = 'font/woff2';
    link.crossOrigin = 'anonymous';
    link.href = '/fonts/opendyslexic/OpenDyslexic-' + weight + '.woff2';
    document.head.appendChild(link);
  });
})();
