#!/usr/bin/env node
// Gera showcase.html: todos os componentes de components/*.html numa página só, com o código embaixo de cada um.
//   node scripts/build-showcase.mjs
// Rode de novo depois de mexer em qualquer components/*.html ou nos CSS. Sirva por HTTP: node scripts/serve.mjs
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const skill = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const files = (await readdir(join(skill, 'components'))).filter((f) => f.endsWith('.html')).sort();

const sections = [];
for (const file of files) {
  const source = await readFile(join(skill, 'components', file), 'utf8');
  const comment = /<!--([\s\S]*?)-->/.exec(source)?.[1] ?? '';
  const body = source.replace(/<!--[\s\S]*?-->/, '').trim();
  const lines = comment.split('\n').map((l) => l.trim()).filter(Boolean);
  const raw = lines.shift() || file;
  // Os títulos dos exemplos vêm em caixa-alta no comentário; na página ficam em caixa normal (sem gritar), só KPI mantém.
  const lower = raw.charAt(0) + raw.slice(1).toLowerCase();
  const title = lower.replace(/kpi/g, 'KPI').replace(/toast/g, 'toast');
  const id = file.replace('.html', '');
  sections.push(`
    <section class="sc" id="${id}">
      <header class="sc-head"><h2>${esc(title)}</h2><code class="faint small">components/${file}</code></header>
      <pre class="sc-notes">${esc(lines.join('\n'))}</pre>
      <div class="sc-demo">${body}</div>
      <details class="sc-code"><summary class="btn btn-sm">Ver o código</summary><pre><code>${esc(body)}</code></pre></details>
    </section>`);
}

const toc = files.map((f) => `<a class="pill" href="#${f.replace('.html', '')}">${f.replace(/^\d+-/, '').replace('.html', '').replace(/-/g, ' ')}</a>`).join('');

const page = `<!doctype html>
<!-- GERADO por scripts/build-showcase.mjs — não edite à mão; mexa em components/*.html e rode o script. -->
<html lang="pt-BR">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Sinapse UI — componentes</title>
    <link rel="icon" type="image/svg+xml" href="assets/icon.svg" />
    <link rel="stylesheet" href="assets/sinapse.css" />
    <link rel="stylesheet" href="assets/components.css" />
    <script src="assets/theme-boot.js"></script>
    <style>
      body { overflow-y: auto; }
      .sc { margin: 0 0 44px; }
      .sc-head { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; flex-wrap: wrap; margin-bottom: 6px; }
      .sc-head h2 { font-size: 18px; }
      .sc-notes { margin: 0 0 14px; padding: 0; white-space: pre-wrap; font: 12.5px/1.55 var(--font); color: var(--text-dim); }
      .sc-demo { padding: 18px; border: 1px dashed var(--border-strong); border-radius: 14px; }
      .sc-code { margin-top: 8px; }
      .sc-code pre { margin: 8px 0 0; padding: 12px 14px; max-height: 380px; overflow: auto; border-radius: 10px; background: var(--bg-elev-2); font: 12px/1.5 var(--mono); }
      .sc-bar { position: sticky; top: 0; z-index: 20; display: flex; flex-wrap: wrap; align-items: center; gap: 10px; padding: 10px 0; background: var(--bg); border-bottom: 1px solid var(--border); margin-bottom: 22px; }
    </style>
  </head>
  <body>
    <div class="page page-wide">
      <header class="page-head"><div class="grow"><h1>Sinapse UI — componentes</h1><p class="muted">Cada bloco abaixo é um exemplo pronto para copiar (few-shot). A casca completa está em templates/app-shell.html.</p></div></header>
      <div class="sc-bar">
        <div class="segmented" id="sc-theme" role="group" aria-label="Tema" style="width:270px"><button type="button" data-v="dark">Escuro</button><button type="button" data-v="light">Claro</button><button type="button" data-v="sepia">Sépia</button></div>
        <div class="segmented" id="sc-font" role="group" aria-label="Fonte" style="width:520px"><button type="button" data-v="opendyslexic">OpenDyslexic</button><button type="button" data-v="atkinson">Atkinson</button><button type="button" data-v="lexend">Lexend</button><button type="button" data-v="literata">Literata</button><button type="button" data-v="system">Sistema</button></div>
        <label class="row small">Destaque <input id="sc-accent" type="color" value="#0078d4" /></label>
        <label class="check" style="margin:0"><input id="sc-mica" type="checkbox" /> Fundo translúcido</label>
        <nav class="pills" aria-label="Componentes">${toc}</nav>
      </div>
      ${sections.join('\n')}
      <section class="sc" id="cena">
        <header class="sc-head"><h2>Cena animada (diagrama das aulas)</h2><code class="faint small">assets/sinapse.js → createScene</code></header>
        <pre class="sc-notes">Nós deslizam entre os passos, pontinhos andam pelas ligações. A aula completa (texto + diagrama + testes) é montada por assets/lesson.js.</pre>
        <div class="sc-demo cs-lesson" style="min-height:0;height:auto;padding:0">
          <div class="cs-stage"><div class="cs-svg-host" id="demo-scene" style="min-height:0;flex:none;aspect-ratio:900/420;max-width:900px"></div>
            <div class="row"><button class="btn btn-sm" id="scene-prev" type="button">← Anterior</button><button class="btn btn-sm btn-primary" id="scene-next" type="button">Próximo →</button><span class="small muted" id="scene-label"></span></div></div>
        </div>
      </section>
    </div>
    <script type="module">
      import { applyTheme, applyFont, applyAccent, applyBackdrop, initAppearance, toast, confirmDialog, promptDialog, openPalette, createScene } from './assets/sinapse.js';
      initAppearance();
      // ?only=cards-lists-empty (ou 05-cards-lists-empty, ou cena) mostra só uma seção (útil para fotografar ou revisar um componente).
      const only = new URLSearchParams(location.search).get('only');
      if (only) document.querySelectorAll('.sc').forEach((s) => { s.hidden = s.id !== only && s.id.replace(/^\\d+-/, '') !== only; });
      const root = document.documentElement;
      const mark = (id, value) => document.querySelectorAll('#' + id + ' button').forEach((b) => b.classList.toggle('is-on', b.dataset.v === value));
      const sync = () => { mark('sc-theme', root.dataset.tone === 'sepia' ? 'sepia' : root.dataset.theme); mark('sc-font', root.dataset.font || 'opendyslexic'); document.getElementById('sc-mica').checked = root.dataset.backdrop === 'mica'; };
      document.getElementById('sc-theme').addEventListener('click', (e) => { const v = e.target.dataset?.v; if (v) { applyTheme(v); sync(); } });
      document.getElementById('sc-font').addEventListener('click', (e) => { const v = e.target.dataset?.v; if (v) { applyFont(v); sync(); } });
      document.getElementById('sc-accent').addEventListener('input', (e) => applyAccent(e.target.value));
      document.getElementById('sc-mica').addEventListener('change', (e) => applyBackdrop(e.target.checked));
      sync();

      const palette = () => openPalette({ commands: [
        { group: 'Telas', icon: 'home', label: 'Painel', hint: 'início', run: () => toast('Abriria o Painel') },
        { group: 'Telas', icon: 'library', label: 'Biblioteca', run: () => toast('Abriria a Biblioteca') },
        { group: 'Ações', icon: 'sparkle', label: 'Gerar resumo com IA', run: () => toast('Resumo pedido', { type: 'ok' }) },
      ] });
      document.addEventListener('click', async (e) => {
        const demo = e.target.closest('[data-demo]')?.dataset.demo;
        if (demo === 'toast-ok') toast('Backup salvo em Documentos.', { type: 'ok', action: { label: 'Abrir pasta' } });
        else if (demo === 'toast-error') toast('Não deu para sincronizar.', { type: 'error', timeout: 0, action: { label: 'Tentar de novo' } });
        else if (demo === 'confirm') { if (await confirmDialog('Excluir a aula “Filas”? O estudo de origem continua.', { title: 'Excluir aula', okLabel: 'Excluir', danger: true })) toast('Aula excluída.'); }
        else if (demo === 'prompt') { const v = await promptDialog({ title: 'Renomear', label: 'Novo nome', value: 'Minha anotação' }); if (v) toast('Renomeado para “' + v + '”.'); }
        else if (demo === 'palette') palette();
      });
      addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); palette(); } });

      const steps = [
        { label: 'Tudo junto: o comprador espera 6 s', nodes: { u: { kind: 'user', x: 90, y: 200, label: 'Compradores' }, api: { kind: 'server', x: 330, y: 200, label: 'API', sub: 'grava + PDF + e-mail', load: 0.75, w: 190 }, db: { kind: 'db', x: 600, y: 200, label: 'Banco' } }, links: { a: { from: 'u', to: 'api', label: '6 s esperando' }, b: { from: 'api', to: 'db' } }, flows: [{ link: 'a', n: 3, dur: 3, tone: 'warn' }, { link: 'b', n: 2 }] },
        { label: 'Uma fila no meio: responde em 80 ms', nodes: { u: { kind: 'user', x: 90, y: 200, label: 'Compradores' }, api: { kind: 'server', x: 300, y: 130, label: 'API', sub: 'só grava', tone: 'ok', badge: '80 ms' }, q: { kind: 'queue', x: 330, y: 290, label: 'Fila', sub: '12 tarefas', tone: 'violet' }, w: { kind: 'worker', x: 600, y: 290, label: 'Trabalhador', sub: 'PDF + e-mail', tone: 'accent' }, db: { kind: 'db', x: 600, y: 110, label: 'Banco' } }, links: { a: { from: 'u', to: 'api', label: 'pedido' }, b: { from: 'api', to: 'db' }, c: { from: 'api', to: 'q', label: 'enfileira' }, d: { from: 'q', to: 'w' } }, flows: [{ link: 'a', n: 4, dur: 1.2 }, { link: 'a', n: 4, dur: 1.2, back: true, tone: 'ok' }, { link: 'c', n: 3, tone: 'violet' }, { link: 'd', n: 2, tone: 'violet' }] },
      ];
      const stage = createScene(document.getElementById('demo-scene'), { motion: !matchMedia('(prefers-reduced-motion: reduce)').matches, label: 'Diagrama de exemplo' });
      let at = 0;
      const show = (i, instant) => { at = (i + steps.length) % steps.length; stage.update(steps[at], { instant }); document.getElementById('scene-label').textContent = 'Passo ' + (at + 1) + ' de ' + steps.length + ': ' + steps[at].label; };
      document.getElementById('scene-next').addEventListener('click', () => show(at + 1));
      document.getElementById('scene-prev').addEventListener('click', () => show(at - 1));
      show(0, true);
    </script>
  </body>
</html>
`;
await writeFile(join(skill, 'showcase.html'), page);
console.log(`✓ showcase.html (${files.length} componentes + cena)`);
