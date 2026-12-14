// Roda antes do primeiro desenho (script clássico no <head>): aplica o tema, a fonte, a cor de destaque e o fundo
// da última abertura, para a tela não piscar no padrão enquanto app.js, panel.js e note.js carregam. Quem decide de
// verdade é lib/dom.js. Com a OpenDyslexic, pré-carrega os pesos listados em data-preload (o texto só aparece quando ela
// chega). data-backdrop marca as janelas que podem ter o fundo translúcido (o painel lateral não tem): a aurora é o
// padrão, 'wallpaper' é o papel de parede do Windows e só 'solid' (ou o perfil "PC fraco") o desliga.
(function () {
  var root = document.documentElement;
  var script = document.currentScript;
  var font = 'opendyslexic';
  try {
    // O perfil de desempenho deste computador (lib/performance.js): no "PC fraco", sem o fundo translúcido.
    var perf = JSON.parse(localStorage.getItem('estudoteca:performance') || 'null');
    if (perf && perf.resolved) root.dataset.perf = perf.resolved;
    if (localStorage.getItem('estudoteca:font') === 'system') font = 'system';
    var backdrop = localStorage.getItem('estudoteca:backdrop');
    if (script && script.hasAttribute('data-backdrop') && backdrop !== 'solid' && root.dataset.perf !== 'leve') {
      root.dataset.backdrop = 'mica';
    }
    if (root.dataset.backdrop && backdrop === 'wallpaper') {
      root.dataset.wallpaper = '';
      var wall = JSON.parse(localStorage.getItem('estudoteca:wallpaper') || 'null');
      var css = wall && wall.url ? 'url("' + wall.url + '")' : wall && wall.color ? 'linear-gradient(' + wall.color + ', ' + wall.color + ')' : '';
      if (css) root.style.setProperty('--wallpaper', css);
    }
    root.dataset.style = localStorage.getItem('estudoteca:style') === 'aurora' ? 'aurora' : 'mono';
    var theme = localStorage.getItem('estudoteca:theme');
    if (theme === 'system') theme = matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
    root.dataset.theme = theme === 'light' || theme === 'sepia' ? 'light' : 'dark';
    if (theme === 'sepia') root.dataset.tone = 'sepia';
    var accent = JSON.parse(localStorage.getItem('estudoteca:accent') || 'null');
    var vars = accent && accent.vars && accent.vars[root.dataset.theme];
    if (vars) Object.keys(vars).forEach(function (name) { root.style.setProperty(name, vars[name]); });
  } catch (error) {
    // Sem cache ainda (primeira abertura): fica o tema padrão do CSS, com a aurora nas janelas que podem tê-la.
    if (script && script.hasAttribute('data-backdrop') && !root.dataset.backdrop) root.dataset.backdrop = 'mica';
    if (!root.dataset.style) root.dataset.style = 'mono';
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
