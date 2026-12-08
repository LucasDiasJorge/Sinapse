// Sinapse UI — roda ANTES do primeiro desenho (script clássico, no <head>, depois dos <link> de CSS ou antes deles).
// Aplica o tema, a fonte, a cor de destaque e o fundo da última abertura, para a tela não piscar no padrão
// enquanto o módulo sinapse.js carrega. Quem decide de verdade é o sinapse.js (applyTheme, applyAccent…).
(function () {
  var root = document.documentElement;
  try {
    // ?theme=light|dark|sepia|system e ?font=atkinson|lexend|literata|system valem só para esta abertura (úteis para pré-visualizar e fotografar telas).
    var query = new URLSearchParams(location.search);
    var theme = query.get('theme') || localStorage.getItem('sinapse:theme');
    if (theme === 'system') theme = matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
    root.dataset.theme = theme === 'light' || theme === 'sepia' ? 'light' : 'dark';
    if (theme === 'sepia') root.dataset.tone = 'sepia';
    var font = query.get('font') || localStorage.getItem('sinapse:font');
    root.dataset.font = ['atkinson', 'lexend', 'literata', 'system'].indexOf(font) >= 0 ? font : 'opendyslexic';
    if (localStorage.getItem('sinapse:backdrop') === 'mica') root.dataset.backdrop = 'mica';
    var accent = JSON.parse(localStorage.getItem('sinapse:accent') || 'null');
    var vars = accent && accent.vars && accent.vars[theme === 'sepia' ? 'sepia' : root.dataset.theme];
    if (vars) Object.keys(vars).forEach(function (name) { root.style.setProperty(name, vars[name]); });
  } catch (error) {
    // Primeira abertura (ou sem localStorage): ficam os padrões do CSS — escuro, OpenDyslexic, azul.
    root.dataset.theme = root.dataset.theme || 'dark';
    root.dataset.font = root.dataset.font || 'opendyslexic';
  }
})();
