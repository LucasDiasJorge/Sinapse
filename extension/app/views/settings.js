import { html, applyTheme } from '../../lib/dom.js';
import * as db from '../../lib/db.js';
import * as store from '../store.js';
import { DEFAULT_CATEGORIES } from '../../lib/taxonomy.js';
import { DEFAULT_PROMPT_TEMPLATE, PROMPT_VARIABLES } from '../../lib/prompt.js';
import { classify } from '../../lib/classifier.js';
import { downloadBlob, formatBytes, todayKey, slugify, uniqueStrings, formatDate } from '../../lib/util.js';
import { toast, confirmDialog, promptDialog, openDialog } from '../ui.js';
import { mountWorkspacePanel } from '../workspace-panel.js';
import { exportBackup, readBackup, importBackup, importMaterialsPack, MATERIALS_PACK } from '../../lib/backup.js';

const NUMBER_LIMITS = {
  maxPromptChars: [2000, 200000],
  focusMinutes: [5, 120],
  breakMinutes: [1, 60],
  wipLimit: [1, 20],
  readerFontSize: [13, 28],
};

function readSetting(el) {
  const key = el.dataset.set;
  if (el.type === 'checkbox') return el.checked;
  if (key in NUMBER_LIMITS) {
    const [min, max] = NUMBER_LIMITS[key];
    const value = parseInt(el.value, 10);
    return Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : null;
  }
  if (key === 'reviewIntervals') {
    const days = el.value.split(/[,\s]+/).map((d) => parseInt(d, 10)).filter((d) => d > 0 && d < 3650);
    return days.length ? days : null;
  }
  return el.value;
}

function writeSetting(el, settings) {
  const value = settings[el.dataset.set];
  if (el.type === 'checkbox') el.checked = !!value;
  else if (Array.isArray(value)) el.value = value.join(', ');
  else el.value = value ?? '';
}

function parseSubcategories(text) {
  return String(text)
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [name, ...rest] = line.split(':');
      return { name: name.trim(), keywords: uniqueStrings(rest.join(':').split(',')) };
    })
    .filter((s) => s.name);
}

export function render(view) {
  const openCats = new Set();
  view.innerHTML = String(html`
    <div class="page settings">
      <header class="page-head"><h1>⚙️ Configurações</h1></header>

      <section class="panel" id="workspace-panel"></section>

      <section class="panel">
        <h2>💾 Backup em arquivo</h2>
        <p class="small muted">Exporte em uma máquina e importe na outra. A mesclagem não apaga nada: itens iguais (mesmo id, mesma URL ou mesmo PDF) ficam com a versão mais recente, notas diferentes são juntadas e o progresso dos flashcards fica com a revisão mais recente.</p>
        <div class="row row-wrap">
          <button class="btn btn-primary" type="button" data-s="export">⬇ Exportar backup</button>
          <label class="check"><input type="radio" name="exp-kind" value="zip" checked /> Completo (.zip): dados + PDFs, vídeos e áudios</label>
          <label class="check"><input type="radio" name="exp-kind" value="json" /> Só dados (.json): menor; os arquivos ficam só aqui</label>
        </div>
        <label class="check"><input type="checkbox" id="exp-content" checked /> Incluir textos salvos (artigos, transcrições e texto dos PDFs) para ler e gerar TL;DR offline</label>
        <div class="row row-wrap">
          <button class="btn" type="button" data-s="import">⬆ Importar backup (.zip ou .json)…</button>
          <input type="file" id="imp-file" accept=".json,.zip,application/json,application/zip" hidden />
          <span class="small faint" id="usage"></span>
        </div>
      </section>

      <section class="panel">
        <h2>✨ IA (TL;DR)</h2>
        <div class="field">
          <label for="s-goal">🎯 Objetivo principal (a IA dá a cada conteúdo uma nota de 0 a 10 segundo ele: no "Priorizar com IA" e nos conteúdos novos)</label>
          <textarea id="s-goal" rows="2" data-set="mainGoal" placeholder="Ex.: ser dev back-end .NET pleno em 6 meses, com foco em APIs, mensageria e testes"></textarea>
          <p class="small faint">Mudou o objetivo? As notas antigas deixam de pesar na prioridade até você priorizar de novo.</p>
        </div>
        <label class="check"><input type="checkbox" data-set="autoScore" /> 🎯 Nota da IA ao adicionar: uns segundos depois de você salvar, a IA padrão recebe só os conteúdos novos (título, tipo, área, status e um trecho da descrição) numa aba em segundo plano, que fecha sozinha. Precisa do objetivo principal; os conteúdos salvos juntos vão num pedido só.</label>
        <div class="field-grid">
          <div class="field">
            <label for="s-ai">IA padrão (TL;DR, resumos, cartões e seleção)</label>
            <select id="s-ai" data-set="aiProvider"><option value="claude">Claude</option><option value="chatgpt">ChatGPT</option></select>
          </div>
          <div class="field">
            <label for="s-max">Limite de caracteres do conteúdo enviado</label>
            <input id="s-max" type="number" min="2000" max="200000" step="1000" data-set="maxPromptChars" />
          </div>
        </div>
        <label class="check"><input type="checkbox" data-set="autoSend" /> Enviar automaticamente (desligado: o prompt é colado e você revisa antes de enviar)</label>
        <div class="field">
          <label for="s-prompt">Modelo do prompt</label>
          <textarea id="s-prompt" class="mono" rows="16" data-set="promptTemplate"></textarea>
          <p class="small faint">Variáveis: ${PROMPT_VARIABLES.map((v) => `{{${v}}}`).join(' ')}</p>
          <div><button class="btn btn-sm" type="button" data-s="reset-prompt">Restaurar o modelo padrão</button></div>
        </div>
        <p class="small muted">O TL;DR abre o Claude (claude.ai) ou o ChatGPT (chatgpt.com) em uma nova aba com a sua conta. O prompt também vai para a área de transferência, caso o site mude e a inserção automática falhe.</p>
      </section>

      <section class="panel">
        <h2>⏱ Estudo, foco e revisões</h2>
        <div class="field-grid">
          <div class="field"><label for="s-focus">Duração do foco (min)</label><input id="s-focus" type="number" min="5" max="120" data-set="focusMinutes" /></div>
          <div class="field"><label for="s-break">Pausa (min)</label><input id="s-break" type="number" min="1" max="60" data-set="breakMinutes" /></div>
          <div class="field"><label for="s-wip">Máximo de estudos em andamento (alerta)</label><input id="s-wip" type="number" min="1" max="20" data-set="wipLimit" /></div>
          <div class="field"><label for="s-font">Fonte do leitor (px)</label><input id="s-font" type="number" min="13" max="28" data-set="readerFontSize" /></div>
          <div class="field"><label for="s-langs">Idiomas preferidos da transcrição</label><input id="s-langs" type="text" data-set="transcriptLangs" placeholder="pt, en" /></div>
          <div class="field"><label for="s-intervals">Revisões (dias após estudar)</label><input id="s-intervals" type="text" data-set="reviewIntervals" placeholder="3, 7, 21, 60" /></div>
        </div>
        <label class="check"><input type="checkbox" data-set="reviewEnabled" /> Agendar revisões espaçadas ao marcar como estudado</label>
      </section>

      <section class="panel">
        <h2>🗂 Categorias e subcategorias</h2>
        <p class="small muted">A categoria principal é sugerida pelas palavras-chave (o título pesa mais que o texto). Quando você corrige a categoria de um item, a fonte (canal, autor ou site) passa a puxar essa categoria.</p>
        <div id="cat-list" class="cat-list"></div>
        <div class="row row-wrap">
          <button class="btn" type="button" data-s="add-cat">＋ Nova categoria</button>
          <button class="btn" type="button" data-s="restore-cats" title="Recoloca categorias e palavras-chave padrão sem apagar as suas">Restaurar padrões</button>
          <button class="btn" type="button" data-s="reclassify" title="Recalcula a categoria dos itens que você não corrigiu manualmente">🪄 Reclassificar itens automáticos</button>
          <button class="btn btn-ghost" type="button" data-s="clear-hints" id="clear-hints"></button>
        </div>
      </section>

      <section class="panel">
        <h2>🎨 Aparência e abas</h2>
        <div class="field-grid">
          <div class="field">
            <label for="s-theme">Tema</label>
            <select id="s-theme" data-set="theme"><option value="dark">Escuro</option><option value="light">Claro</option><option value="system">Do sistema</option></select>
          </div>
        </div>
        <label class="check"><input type="checkbox" data-set="closeTabsAfterBulk" /> "Salvar todas as abas" já vem com "fechar as abas salvas" marcado</label>
        <label class="check"><input type="checkbox" data-set="skipPinnedTabs" /> Ignorar abas fixadas ao salvar todas</label>
      </section>

      <section class="panel">
        <h2>⌨️ Atalhos do teclado</h2>
        <ul class="plain-list" id="shortcuts"></ul>
        <button class="btn btn-sm" type="button" data-s="shortcuts">Alterar atalhos no Chrome</button>
        <p class="small muted">Também há o menu do botão direito: "Salvar página", "Salvar link" e "Salvar seleção como destaque".</p>
      </section>

      <section class="panel danger-panel">
        <h2>⚠️ Zona de perigo</h2>
        <p class="small muted">Exporte um backup antes. Esta ação não pode ser desfeita.</p>
        <button class="btn btn-danger" type="button" data-s="wipe">Apagar todos os dados da Estudoteca</button>
      </section>
    </div>`);

  const fillSettings = () => {
    const settings = store.settings();
    for (const el of view.querySelectorAll('[data-set]')) if (document.activeElement !== el) writeSetting(el, settings);
    const hints = Object.keys(store.state.meta.hints).length;
    const clear = view.querySelector('#clear-hints');
    clear.textContent = `Esquecer fontes aprendidas (${hints})`;
    clear.disabled = !hints;
  };

  const drawCategories = () => {
    const counts = new Map();
    for (const it of store.allItems()) counts.set(it.category, (counts.get(it.category) || 0) + 1);
    view.querySelector('#cat-list').innerHTML = String(html`${store.state.meta.categories.map(
      (c) => html`
        <details class="cat-edit" data-cat="${c.id}" ${openCats.has(c.id) ? 'open' : ''}>
          <summary><span class="dot" style="background:${c.color}"></span> ${c.icon} ${c.name} <span class="small faint">${String(counts.get(c.id) || 0)} item(ns) · ${String(c.subcategories.length)} subcategoria(s)</span></summary>
          <div class="cat-form">
            <div class="row">
              <input type="text" class="emoji-input" data-f="icon" value="${c.icon}" maxlength="4" title="Ícone (emoji)" />
              <input type="text" data-f="name" value="${c.name}" title="Nome" />
              <input type="color" data-f="color" value="${c.color}" title="Cor" />
            </div>
            <label>Palavras-chave da área (separadas por vírgula)</label>
            <textarea rows="3" data-f="keywords">${c.keywords.join(', ')}</textarea>
            <label>Subcategorias: uma por linha, no formato "Nome: palavra1, palavra2"</label>
            <textarea rows="8" class="mono" data-f="subs">${c.subcategories.map((s) => `${s.name}: ${s.keywords.join(', ')}`).join('\n')}</textarea>
            <div class="row">
              <button class="btn btn-sm btn-primary" type="button" data-cat-act="save">Salvar categoria</button>
              ${c.id !== 'outros' ? html`<button class="btn btn-sm btn-danger" type="button" data-cat-act="delete">Excluir categoria</button>` : html`<span class="small faint">"Outros" é a categoria reserva e não pode ser excluída.</span>`}
            </div>
          </div>
        </details>`,
    )}`);
  };

  const drawUsage = async () => {
    const bytes = await db.bytesInUse();
    const items = store.allItems();
    const fileBytes = items.reduce((total, it) => total + (it.file?.size || 0) + it.materials.reduce((s, m) => s + (m.size || 0), 0), 0);
    const files = items.reduce((total, it) => total + (it.file ? 1 : 0) + it.materials.filter((m) => m.fileId).length, 0);
    view.querySelector('#usage').textContent = `${items.length} itens · ${store.allProjects().length} projetos · ${formatBytes(bytes)} de dados${files ? ` · ${files} arquivo(s), ${formatBytes(fileBytes)}` : ''}`;
  };

  const drawShortcuts = async () => {
    const commands = await chrome.commands.getAll();
    const labels = { _execute_action: 'Abrir o painel lateral (salvar com opções)', 'quick-save': 'Salvar a aba atual direto', 'open-app': 'Abrir a tela principal' };
    view.querySelector('#shortcuts').innerHTML = String(html`${commands.map((c) => html`<li><kbd>${c.shortcut || 'sem atalho'}</kbd> ${labels[c.name] || c.description}</li>`)}`);
  };

  fillSettings();
  drawCategories();
  drawUsage();
  drawShortcuts();

  const onChange = async (e) => {
    const el = e.target;
    if (el.dataset.set) {
      const value = readSetting(el);
      if (value === null) {
        writeSetting(el, store.settings());
        toast('Valor inválido.', { type: 'error' });
        return;
      }
      await store.updateSettings({ [el.dataset.set]: value });
      if (el.dataset.set === 'theme') applyTheme(value);
      writeSetting(el, store.settings());
      toast('Configuração salva.', { type: 'ok', timeout: 1500 });
      return;
    }
    if (el.id === 'imp-file' && el.files?.[0]) await importFile(el.files[0], el);
  };

  const onToggle = (e) => {
    const details = e.target.closest?.('details[data-cat]');
    if (!details) return;
    if (details.open) openCats.add(details.dataset.cat);
    else openCats.delete(details.dataset.cat);
  };

  async function importFile(file, input) {
    input.value = '';
    let backup;
    try {
      backup = await readBackup(file);
    } catch (e) {
      toast(e.message, { type: 'error' });
      return;
    }
    const { data, zip, fileCount } = backup;
    if (data?.app === db.APP_ID && data.kind === MATERIALS_PACK) {
      await importPack(data, zip);
      return;
    }
    let info;
    try {
      info = db.inspectImport(data);
    } catch (e) {
      toast(e.message, { type: 'error' });
      return;
    }
    const mode = await openDialog({
      title: 'Importar backup',
      body: html`
        <p class="dialog-text">Arquivo ${info.exportedAt ? `exportado em ${formatDate(Date.parse(info.exportedAt))}` : 'sem data'}: <b>${String(info.items)}</b> itens, <b>${String(info.projects)}</b> projetos, <b>${String(info.contents)}</b> conteúdos salvos${zip ? html` e <b>${String(fileCount)}</b> arquivo(s)` : ''}.</p>
        ${zip ? '' : html`<p class="small muted">Backup .json não leva PDFs, vídeos e áudios: itens com arquivo pedem para anexá-lo de novo ao abrir.</p>`}
        <p class="dialog-text"><b>Mesclar</b> junta com o que você já tem, sem apagar nada. <b>Substituir</b> apaga a base desta máquina e deixa igual ao arquivo.</p>`,
      actions: [
        { label: 'Cancelar', value: null },
        { label: 'Substituir tudo', value: 'replace', danger: true },
        { label: 'Mesclar (recomendado)', value: 'merge', primary: true },
      ],
    });
    if (!mode) return;
    if (mode === 'replace' && !(await confirmDialog('Substituir apaga todos os itens, notas e projetos desta máquina. Continuar?', { okLabel: 'Substituir', danger: true }))) return;
    const working = toast('Importando…', { timeout: 0 });
    try {
      const summary = await importBackup({ data, zip }, { mode });
      await store.reload();
      applyTheme(store.settings().theme);
      fillSettings();
      drawCategories();
      drawUsage();
      const files = summary.files ? `, ${summary.files} arquivo(s)` : '';
      toast(
        mode === 'replace'
          ? `Base substituída: ${summary.added} itens e ${summary.projectsAdded} projetos${files}.`
          : `Mesclado: ${summary.added} novo(s), ${summary.updated} atualizado(s), ${summary.unchanged} sem mudança, ${summary.projectsAdded + summary.projectsUpdated} projeto(s)${files}.`,
        { type: 'ok', timeout: 8000 },
      );
      if (summary.missingFiles) toast(`${summary.missingFiles} arquivo(s) não vieram neste backup: anexe de novo ao abrir o item (ou importe o .zip).`, { timeout: 10000 });
    } catch (e) {
      toast(`Falha ao importar: ${e.message}`, { type: 'error', timeout: 8000 });
    } finally {
      working.remove();
    }
  }

  async function importPack(data, zip) {
    const count = Array.isArray(data.items) ? data.items.length : 0;
    if (!(await confirmDialog(`Pacote de materiais com ${count} item(ns). Os materiais serão acrescentados aos estudos correspondentes (por id, URL ou PDF). Importar?`, { title: 'Importar materiais', okLabel: 'Importar' }))) return;
    try {
      const summary = await importMaterialsPack(data, zip);
      drawUsage();
      toast(`${summary.materials} material(is) em ${summary.items} estudo(s)${summary.files ? `, ${summary.files} arquivo(s)` : ''}.${summary.notFound.length ? ` Não encontrados: ${summary.notFound.slice(0, 3).join(', ')}${summary.notFound.length > 3 ? '…' : ''}` : ''}`, {
        type: summary.notFound.length ? 'info' : 'ok',
        timeout: 10000,
      });
    } catch (e) {
      toast(`Falha ao importar os materiais: ${e.message}`, { type: 'error', timeout: 8000 });
    }
  }

  async function onCategoryAction(details, action) {
    const id = details.dataset.cat;
    if (action === 'save') {
      const field = (name) => details.querySelector(`[data-f="${name}"]`).value;
      const name = field('name').trim();
      if (!name) {
        toast('Dê um nome para a categoria.', { type: 'error' });
        return;
      }
      await store.updateMeta((m) => {
        const cat = m.categories.find((c) => c.id === id);
        if (!cat) return;
        cat.icon = field('icon').trim() || '📁';
        cat.name = name;
        cat.color = field('color');
        cat.keywords = uniqueStrings(field('keywords').split(','));
        cat.subcategories = parseSubcategories(field('subs'));
      }, 'categories');
      toast('Categoria salva. Novos itens já usam as palavras-chave novas.', { type: 'ok' });
      drawCategories();
    } else if (action === 'delete') {
      const cat = store.category(id);
      const inCat = store.allItems().filter((it) => it.category === id);
      if (!(await confirmDialog(`Excluir "${cat.name}"? ${inCat.length} item(ns) vão para "Outros".`, { okLabel: 'Excluir', danger: true }))) return;
      for (const it of inCat) await store.updateItem(it.id, { category: 'outros' });
      await store.updateMeta((m) => {
        m.categories = m.categories.filter((c) => c.id !== id);
        m.settings.focusCategories = m.settings.focusCategories.filter((c) => c !== id);
        for (const [key, value] of Object.entries(m.hints)) if (value === id) delete m.hints[key];
      }, 'categories');
      drawCategories();
    }
  }

  async function reclassifyAll() {
    const targets = store.allItems().filter((it) => it.categorySource === 'auto');
    if (!targets.length) {
      toast('Nenhum item com categoria automática: todas foram escolhidas por você.');
      return;
    }
    const working = toast(`Reclassificando ${targets.length} item(ns)…`, { timeout: 0 });
    let changed = 0;
    for (const it of targets) {
      const content = (await db.getContent(it.id)) || {};
      const text = content.article?.text || (content.transcript?.segments || []).map((s) => s.t).join(' ');
      const result = classify(
        { title: it.title, url: it.url, description: it.description, channel: it.video ? it.source.author : '', content: text, siteName: it.source.siteName },
        store.state.meta.categories,
        store.state.meta.hints,
      );
      const subcategories = uniqueStrings([...result.subcategories, ...it.subcategories]).slice(0, 12);
      if (result.category !== it.category || subcategories.length !== it.subcategories.length) {
        await store.updateItem(it.id, { category: result.category, subcategories });
        changed++;
      }
    }
    working.remove();
    toast(`${changed} de ${targets.length} item(ns) mudaram de categoria ou ganharam subcategorias.`, { type: 'ok' });
    drawCategories();
  }

  const onClick = async (e) => {
    const catAction = e.target.closest('[data-cat-act]');
    if (catAction) {
      await onCategoryAction(catAction.closest('details[data-cat]'), catAction.dataset.catAct);
      return;
    }
    const action = e.target.closest('[data-s]')?.dataset.s;
    if (!action) return;
    if (action === 'export') {
      const includeContent = view.querySelector('#exp-content').checked;
      const includeFiles = view.querySelector('input[name="exp-kind"]:checked')?.value !== 'json';
      const working = toast('Gerando o backup…', { timeout: 0 });
      try {
        const result = await exportBackup({ includeContent, includeFiles });
        downloadBlob(`estudoteca-backup-${todayKey()}.${result.extension}`, result.blob);
        const files = result.extension === 'zip' ? `, ${result.files} arquivo(s)` : '';
        toast(`Backup exportado (${formatBytes(result.blob.size)}): ${result.data.items.length} itens e ${result.data.projects.length} projetos${files}.`, { type: 'ok' });
        if (result.missing) toast(`${result.missing} arquivo(s) não estão nesta máquina e ficaram de fora.`, { timeout: 8000 });
      } catch (e) {
        toast(`Falha ao exportar: ${e.message}`, { type: 'error', timeout: 8000 });
      } finally {
        working.remove();
      }
    } else if (action === 'import') {
      view.querySelector('#imp-file').click();
    } else if (action === 'reset-prompt') {
      await store.updateSettings({ promptTemplate: DEFAULT_PROMPT_TEMPLATE });
      fillSettings();
      toast('Modelo do prompt restaurado.', { type: 'ok' });
    } else if (action === 'add-cat') {
      const name = (await promptDialog({ title: 'Nova categoria', label: 'Nome da área de conhecimento', placeholder: 'Ex.: Blockchain', okLabel: 'Criar' }))?.trim();
      if (!name) return;
      const base = slugify(name, 40) || 'categoria';
      let id = base;
      for (let n = 2; store.state.meta.categories.some((c) => c.id === id); n++) id = `${base}-${n}`;
      await store.updateMeta((m) => {
        const index = m.categories.findIndex((c) => c.id === 'outros');
        m.categories.splice(index < 0 ? m.categories.length : index, 0, { id, name, icon: '📁', color: '#64748b', keywords: [name], subcategories: [] });
      }, 'categories');
      openCats.add(id);
      drawCategories();
      toast('Categoria criada. Adicione palavras-chave e subcategorias para a sugestão automática.', { type: 'ok' });
    } else if (action === 'restore-cats') {
      await store.updateMeta((m) => {
        for (const def of DEFAULT_CATEGORIES) {
          const mine = m.categories.find((c) => c.id === def.id);
          if (!mine) {
            const index = m.categories.findIndex((c) => c.id === 'outros');
            m.categories.splice(index < 0 ? m.categories.length : index, 0, structuredClone(def));
            continue;
          }
          mine.keywords = uniqueStrings([...mine.keywords, ...def.keywords]);
          mine.patterns = uniqueStrings([...(mine.patterns || []), ...(def.patterns || [])]);
          for (const s of def.subcategories) {
            const existing = mine.subcategories.find((x) => x.name.toLowerCase() === s.name.toLowerCase());
            if (existing) existing.keywords = uniqueStrings([...existing.keywords, ...s.keywords]);
            else mine.subcategories.push(structuredClone(s));
          }
        }
      }, 'categories');
      drawCategories();
      toast('Categorias padrão restauradas (as suas foram mantidas).', { type: 'ok' });
    } else if (action === 'reclassify') {
      await reclassifyAll();
    } else if (action === 'clear-hints') {
      if (!(await confirmDialog('Esquecer as categorias aprendidas por fonte (canais, autores e sites)?', { okLabel: 'Esquecer' }))) return;
      await store.updateMeta((m) => {
        m.hints = {};
      }, 'hints');
      fillSettings();
    } else if (action === 'shortcuts') {
      await chrome.tabs.create({ url: 'chrome://extensions/shortcuts' });
    } else if (action === 'wipe') {
      const typed = await promptDialog({ title: 'Apagar tudo', label: 'Digite APAGAR para confirmar. Itens, notas, projetos e configurações desta máquina serão removidos.', okLabel: 'Apagar tudo' });
      if (typed?.trim().toUpperCase() !== 'APAGAR') return;
      await db.clearAll();
      location.hash = '#/painel';
      location.reload();
    }
  };

  const unmountWorkspace = mountWorkspacePanel(view.querySelector('#workspace-panel'));
  view.addEventListener('change', onChange);
  view.addEventListener('click', onClick);
  view.addEventListener('toggle', onToggle, true);
  const unsubscribe = store.subscribe((change) => {
    if (!change.meta) return;
    fillSettings();
    if (!change.local) drawCategories();
  });
  return () => {
    view.removeEventListener('change', onChange);
    view.removeEventListener('click', onClick);
    view.removeEventListener('toggle', onToggle, true);
    unmountWorkspace();
    unsubscribe();
  };
}
