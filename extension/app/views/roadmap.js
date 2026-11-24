// Roadmap de conhecimentos: o grafo (importância e conexões) ou a trilha por etapas. Abrir um conhecimento leva à
// tela de estudo dele (roadmap-topic.js). O conteúdo vem da pasta de dados do workspace (app/sync.js guarda a
// última leitura) e o progresso é o tópico correspondente na biblioteca (lib/roadmap.js).
import { html, raw } from '../../lib/dom.js';
import * as store from '../store.js';
import { ForceGraph } from '../graph-engine.js';
import { confirmDialog, openDialog, toast } from '../ui.js';
import { renderMarkdown } from '../../lib/markdown.js';
import { debounce, downloadText, normalizeText } from '../../lib/util.js';
import {
  LEVELS,
  blockersOf,
  buildGraph,
  buildTopicItem,
  doneSubtopics,
  layoutKey,
  nextSteps,
  phasesOf,
  progressOf,
  readingMinutes,
  statusesOf,
  studyOrder,
  topicById,
  topicItemId,
  unwrapText,
} from '../../lib/roadmap.js';
import { roadmapToMarkdown } from '../../lib/roadmap-markdown.js';
import { installCommand, loadRoadmap, refreshRoadmap } from '../sync.js';
import { seedRoadmapScores } from '../roadmap-study.js';
import { renderTopic, scoreBadge, stars, statusIcon, statusLabel, topicHash, trackChip } from './roadmap-topic.js';

// Preferências da sessão: sobrevivem à troca de tela. last: o conhecimento aberto por último, para voltar a ele.
const options = { mode: 'graph', track: '', level: '', last: null };
const positions = new Map();

// O layout fica salvo neste navegador: os nós arrastados continuam onde foram deixados.
function savedPositions(key) {
  if (positions.has(key)) return positions.get(key);
  const map = new Map();
  try {
    const saved = JSON.parse(localStorage.getItem(key) || '[]');
    if (Array.isArray(saved)) for (const [id, x, y] of saved) if (typeof id === 'string' && Number.isFinite(x) && Number.isFinite(y)) map.set(id, [x, y]);
  } catch {
    // posições ilegíveis: o layout recomeça
  }
  positions.set(key, map);
  return map;
}

function savePositions(key, graph) {
  const map = savedPositions(key);
  for (const [id, x, y] of graph.positions()) map.set(id, [x, y]);
  try {
    localStorage.setItem(key, JSON.stringify([...map].map(([id, [x, y]]) => [id, x, y])));
  } catch {
    // sem espaço: as posições ficam só nesta sessão
  }
}

/** Sem roadmap: o host local não está instalado ou a pasta de dados não tem nenhum. */
function renderSetup(view, error, retry) {
  const setup = ['NOT_INSTALLED', 'FORBIDDEN', 'CONFIG'].includes(error.code);
  view.innerHTML = String(html`
    <div class="page">
      <header class="page-head"><h1>🧭 Roadmap</h1></header>
      <section class="panel">
        <div class="callout">${error.message}</div>
        ${setup
          ? html`<p>O roadmap vem da pasta de dados do workspace. Instale o host local uma vez (no PowerShell, na raiz do workspace) e volte aqui:</p>
              <pre class="mono ws-command">${installCommand()}</pre>`
          : html`<p>O roadmap fica em <code>roadmaps/&lt;id&gt;/</code> dentro da pasta de dados do workspace. Confira a pasta em <a href="#/config">Configurações → Workspace e Git</a>.</p>`}
        <div class="row"><button class="btn btn-primary" type="button" id="rm-retry">↻ Tentar de novo</button><a class="btn" href="#/config">Configurações</a></div>
      </section>
    </div>`);
  view.querySelector('#rm-retry').addEventListener('click', retry);
}

/** "#/roadmap" mostra o roadmap; "#/roadmap/<conhecimento>[/<aba>]" abre a tela de estudo do conhecimento. */
export function render(view) {
  let dispose = null;
  let alive = true;
  let busy = false;
  const start = async () => {
    if (busy) return;
    busy = true;
    dispose?.();
    dispose = null;
    view.innerHTML = '<div class="page"><p class="muted">Carregando o roadmap…</p></div>';
    let loaded = null;
    let failure = null;
    try {
      loaded = await loadRoadmap();
      if (!loaded) {
        await refreshRoadmap();
        loaded = await loadRoadmap();
      }
      if (!loaded) failure = new Error('A pasta de dados do workspace não tem nenhum roadmap.');
    } catch (error) {
      failure = error;
    }
    // Os tópicos já na biblioteca recebem a nota do roadmap antes de a tela ler a biblioteca.
    if (loaded) await seedRoadmapScores(loaded).catch((error) => console.warn('Estudoteca: nota do roadmap', error));
    busy = false;
    if (!alive) return;
    if (!loaded) return renderSetup(view, failure, start);
    const [, topicId, tab] = location.hash.match(/^#\/roadmap\/([^/?#]+)(?:\/([^/?#]+))?/) ?? [];
    const topic = topicById(loaded.roadmap, topicId);
    if (topic) {
      options.last = topic.id;
      dispose = renderTopic(view, loaded, topic, tab);
    } else dispose = renderRoadmap(view, loaded);
  };
  // O conteúdo mudou no workspace (sincronização ou "Recarregar"): a tela se redesenha.
  window.addEventListener('estudoteca:roadmap', start);
  start();
  return () => {
    alive = false;
    window.removeEventListener('estudoteca:roadmap', start);
    dispose?.();
  };
}

function renderRoadmap(view, { roadmap, catalog }) {
  const phases = phasesOf(roadmap);
  const tracks = new Map(roadmap.tracks.map((track) => [track.id, track]));
  const lastPhase = Math.max(...phases.values());
  const positionsKey = layoutKey(roadmap);
  const itemOf = (topic) => store.getItem(topicItemId(roadmap, topic.id));
  const open = (id) => (location.hash = topicHash(id));

  let statuses = new Map();
  // Conhecimento em destaque: o nó selecionado no grafo ou a linha de onde a pessoa acabou de voltar.
  let selection = topicById(roadmap, options.last) ? options.last : null;
  let query = '';
  let graph = null;
  let tipNode = null;
  let matchIndex = -1;

  // ---------- ações ----------

  const addAllToLibrary = async () => {
    const missing = roadmap.topics.filter((topic) => !itemOf(topic));
    if (!missing.length) {
      toast('Todos os conhecimentos do roadmap já estão na biblioteca.');
      return;
    }
    const ok = await confirmDialog(`Criar ${missing.length} tópico(s) na biblioteca, um por conhecimento, como "A estudar"?`, { title: 'Levar o roadmap para a biblioteca', okLabel: 'Criar tópicos' });
    if (!ok) return;
    for (const topic of missing) await store.addItem(buildTopicItem(roadmap, topic, catalog));
    toast(`${missing.length} tópico(s) criado(s) na biblioteca.`, { type: 'ok' });
  };

  const reload = async () => {
    try {
      const before = (await loadRoadmap())?.loadedAt;
      await refreshRoadmap();
      if ((await loadRoadmap())?.loadedAt === before) toast('O roadmap já estava em dia com o workspace.');
    } catch (error) {
      toast(`Não deu para ler o workspace: ${error.message}`, { type: 'error', timeout: 9000 });
    }
  };

  const openAbout = () =>
    openDialog({
      title: `🧭 ${roadmap.title}`,
      wide: true,
      body: html`
        <p class="lead">${roadmap.subtitle}</p>
        <div class="markdown">${raw(renderMarkdown(unwrapText(roadmap.about)))}</div>
        <h3 class="section-title">Níveis de importância</h3>
        <ul class="plain-list">${Object.values(LEVELS).reverse().map((level) => html`<li><span class="roadmap-stars">${level.stars}</span> <strong>${level.label}</strong> (nota ${String(level.scores[0])} a ${String(level.scores[1])}): ${level.hint}</li>`)}</ul>`,
    });

  // ---------- estrutura da tela ----------

  view.innerHTML = String(html`
    <div class="graph-page roadmap-page">
      <div class="graph-toolbar">
        <h1 title="${roadmap.subtitle}">🧭 ${roadmap.title}</h1>
        <div class="segmented roadmap-mode" role="group" aria-label="Visualização">
          <button type="button" data-mode="graph" title="Conhecimentos, conexões e importância">🕸️ Grafo</button>
          <button type="button" data-mode="list" title="Ordem de estudo, etapa por etapa">📋 Trilha</button>
        </div>
        <div class="graph-search">
          <input type="search" id="rm-q" data-slash-search placeholder="Buscar conhecimento…" autocomplete="off" />
          <span class="small muted" id="rm-found" aria-live="polite"></span>
        </div>
        <select data-opt="track" title="Trilha"><option value="">Todas as trilhas</option>${roadmap.tracks.map((track) => html`<option value="${track.id}" ${options.track === track.id ? 'selected' : ''}>${track.icon} ${track.title}</option>`)}</select>
        <select data-opt="level" title="Importância"><option value="">Toda importância</option>${Object.entries(LEVELS).reverse().map(([id, level]) => html`<option value="${id}" ${options.level === id ? 'selected' : ''}>${level.stars} ${level.label}</option>`)}</select>
        <span class="spacer"></span>
        <details class="menu menu-right">
          <summary class="btn btn-sm" title="Mais ações">⋯</summary>
          <div class="menu-list">
            <button class="menu-item" type="button" data-rm="about">ℹ️ Sobre este roadmap</button>
            <button class="menu-item" type="button" data-rm="reload">↻ Recarregar do workspace</button>
            <button class="menu-item" type="button" data-rm="download">⬇️ Baixar em Markdown</button>
            <button class="menu-item" type="button" data-rm="add-all">📚 Levar tudo para a biblioteca</button>
          </div>
        </details>
      </div>
      <div class="roadmap-next">
        <div class="roadmap-steps" id="rm-next"></div>
        <div class="roadmap-progress" id="rm-progress" title="Progresso ponderado pela importância: um essencial vale três diferenciais"></div>
      </div>
      <div class="roadmap-main" id="rm-main"></div>
    </div>`);

  const main = view.querySelector('#rm-main');
  const search = view.querySelector('#rm-q');
  const found = view.querySelector('#rm-found');

  const visibleTopics = () => studyOrder(roadmap).filter((topic) => (!options.track || topic.track === options.track) && (!options.level || topic.importance === Number(options.level)));
  const subProgress = (topic) => `${doneSubtopics(topic, itemOf(topic)).size}/${topic.subtopics.length}`;
  const blockerTitles = (topic) => blockersOf(topic, statuses).map((id) => topicById(roadmap, id).title).join(', ');
  const topicChip = (id) => {
    const topic = topicById(roadmap, id);
    const status = statuses.get(id);
    return html`<a class="chip roadmap-chip is-${status}" href="${topicHash(id)}" title="${statusLabel(status)} · ${LEVELS[topic.importance].label}"><span aria-hidden="true">${statusIcon(status)}</span> ${topic.title}</a>`;
  };

  // ---------- barra: progresso e próximos passos ----------

  const renderSummary = () => {
    const progress = progressOf(roadmap, statuses);
    view.querySelector('#rm-progress').innerHTML = String(html`
      <strong>${progress.percent}%</strong>
      <div class="progress"><span style="width:${progress.percent}%"></span></div>
      <span class="small muted">${progress.done} de ${progress.total} estudados${progress.doing ? ` · ${progress.doing} estudando` : ''}</span>`);
    const next = nextSteps(roadmap, statuses);
    view.querySelector('#rm-next').innerHTML = String(
      next.length
        ? html`<span class="small muted" title="Em andamento primeiro; depois, os liberados pelos pré-requisitos que você já estudou, por importância">Próximos passos:</span> ${next.map((topic) => topicChip(topic.id))}`
        : html`<span class="small">🎉 Roadmap concluído: todos os conhecimentos foram estudados.</span>`,
    );
  };

  // ---------- grafo ----------

  const updateFound = () => {
    if (!query) found.textContent = '';
    else if (graph) found.textContent = graph.matchCount ? `${graph.matchCount} no grafo · Enter ↵` : 'nada no grafo';
    else {
      const count = main.querySelectorAll('.roadmap-row').length;
      found.textContent = count ? `${count} na trilha` : 'nada na trilha';
    }
  };

  /** Cartão do nó selecionado: o resumo do conhecimento e o caminho para a tela de estudo. */
  const renderPeek = () => {
    const peek = main.querySelector('#rm-peek');
    if (!peek) return;
    const topic = topicById(roadmap, selection);
    peek.hidden = !topic;
    if (!topic) {
      peek.innerHTML = '';
      return;
    }
    const status = statuses.get(topic.id);
    const blockers = blockerTitles(topic);
    peek.innerHTML = String(html`
      <button class="icon-btn graph-info-close" type="button" data-g="close" title="Fechar (Esc)">×</button>
      <div class="row row-wrap">${trackChip(tracks.get(topic.track))} ${stars(topic)} ${scoreBadge(topic)} <span class="badge">Etapa ${phases.get(topic.id)} de ${lastPhase}</span></div>
      <h3>${topic.title}</h3>
      <p class="small muted">${topic.summary}</p>
      ${blockers ? html`<p class="small">🔒 Estude antes: ${blockers}</p>` : ''}
      <p class="small">${statusIcon(status)} ${statusLabel(status)} · ☑ ${subProgress(topic)} subtópicos${topic.study ? ` · 📝 artigo de ${readingMinutes(topic.study)} min` : ''}</p>
      <a class="btn btn-primary" href="${topicHash(topic.id)}" title="Abre a tela de estudo deste conhecimento (Enter ou duplo clique no nó)">📖 Abrir para estudar</a>`);
  };

  const setSelection = (next) => {
    selection = next;
    options.last = next;
    renderPeek();
  };

  const showGraph = () => {
    const data = buildGraph(roadmap, statuses, { track: options.track, level: Number(options.level) });
    const saved = savedPositions(positionsKey);
    for (const node of data.nodes) {
      const position = saved.get(node.id);
      if (position) [node.x, node.y] = position;
    }
    main.querySelector('#rm-empty').hidden = !!data.nodes.length;
    graph.setData(data.nodes, data.links);
    // O conhecimento em destaque pode ter saído do grafo pelos filtros: sem nó, sem cartão.
    if (selection && !graph.byId.has(selection)) selection = null;
    if (selection && graph.selected?.id !== selection) graph.select(graph.byId.get(selection));
  };

  const mountGraph = () => {
    main.innerHTML = String(html`
      <div class="graph-wrap" id="rm-wrap">
        <canvas id="rm-canvas"></canvas>
        <div class="graph-tip" id="rm-tip" hidden></div>
        <aside class="graph-info roadmap-peek" id="rm-peek" hidden></aside>
        <div class="graph-controls" role="toolbar" aria-label="Zoom e layout">
          <button class="icon-btn" type="button" data-g="zoom-in" title="Aproximar (+)">＋</button>
          <button class="icon-btn" type="button" data-g="zoom-out" title="Afastar (−)">−</button>
          <button class="icon-btn" type="button" data-g="fit" title="Enquadrar tudo (0)">⤢</button>
          <button class="icon-btn" type="button" data-g="reset" title="Restaurar o layout: desfaz os nós que você arrastou">↻</button>
        </div>
        <div class="graph-empty" id="rm-empty" hidden>Nenhum conhecimento com esses filtros.</div>
      </div>
      <div class="roadmap-legend small">
        ${roadmap.tracks.map((track) => html`<span title="${track.description}"><i class="lg" style="background:${track.color}"></i>${track.title}</span>`)}
        <span class="roadmap-legend-break"></span>
        <span><i class="lg lg-todo"></i>a estudar</span><span><i class="lg lg-doing"></i>estudando</span><span><i class="lg lg-done"></i>estudado</span>
        <span><i class="lg lg-star"></i>essencial</span><span><i class="lg lg-requires"></i>→ estude a origem antes</span><span><i class="lg lg-neighbor"></i>relacionados</span>
        <span class="faint">Da esquerda para a direita: ordem de estudo · nó maior: mais importante · clique: resumo · duplo clique: abrir para estudar</span>
      </div>`);
    const wrap = main.querySelector('#rm-wrap');
    const tip = main.querySelector('#rm-tip');
    const current = new ForceGraph(main.querySelector('#rm-canvas'), {
      // São poucos nós: os títulos aparecem em qualquer zoom.
      labelMinZoom: { item: 0 },
      onHover: (node, x, y) => {
        if (!node) {
          tip.hidden = true;
          tipNode = null;
          return;
        }
        if (node !== tipNode) {
          tipNode = node;
          const topic = topicById(roadmap, node.id);
          tip.textContent = topic
            ? `${topic.title} · ${LEVELS[topic.importance].label}${Number.isInteger(topic.score) ? ` · nota ${topic.score}/10` : ''} · ${statusLabel(statuses.get(topic.id))} · subtópicos ${subProgress(topic)}`
            : node.label;
        }
        tip.hidden = false;
        const left = x + 14 + tip.offsetWidth > wrap.clientWidth ? x - 14 - tip.offsetWidth : x + 14;
        tip.style.transform = `translate(${Math.max(4, left)}px, ${y + 14}px)`;
      },
      onSelect: (node) => {
        const next = node?.id ?? null;
        if (next !== selection) setSelection(next);
        else renderPeek();
      },
      onOpen: (node) => {
        if (topicById(roadmap, node.id)) open(node.id);
      },
      onSettle: () => savePositions(positionsKey, current),
    });
    graph = current;
    wrap.addEventListener('click', (e) => {
      const action = e.target.closest('[data-g]')?.dataset.g;
      if (action === 'zoom-in') current.zoomBy(1.5);
      else if (action === 'zoom-out') current.zoomBy(1 / 1.5);
      else if (action === 'fit') current.fitAll();
      else if (action === 'reset') resetLayout();
      else if (action === 'close') current.select(null);
    });
    current.setQuery(query);
  };

  const unmountGraph = ({ keepPositions = true } = {}) => {
    if (!graph) return;
    if (keepPositions) savePositions(positionsKey, graph);
    graph.destroy();
    graph = null;
    tipNode = null;
  };

  /** Volta ao desenho em camadas: esquece as posições dos nós arrastados e monta o grafo de novo. */
  const resetLayout = () => {
    unmountGraph({ keepPositions: false });
    positions.set(positionsKey, new Map());
    try {
      localStorage.removeItem(positionsKey);
    } catch {
      // sem localStorage: as posições já eram só desta sessão
    }
    mount();
  };

  // ---------- trilha ----------

  const renderList = () => {
    const topics = visibleTopics().filter((topic) => !query || normalizeText(`${topic.title} ${topic.summary} ${tracks.get(topic.track).title} ${topic.subtopics.map((sub) => sub.title).join(' ')}`).includes(query));
    const stages = [];
    for (let phase = 1; phase <= lastPhase; phase++) {
      const items = topics.filter((topic) => phases.get(topic.id) === phase);
      if (items.length) stages.push({ phase, items });
    }
    main.innerHTML = String(html`
      <div class="roadmap-list">
        ${stages.length ? '' : html`<p class="muted">Nenhum conhecimento com esses filtros.</p>`}
        ${stages.map(
          ({ phase, items }) => html`
            <section class="roadmap-phase">
              <h2>Etapa ${phase} <span class="small muted">${phase === 1 ? 'sem pré-requisitos: comece por aqui' : 'depende só das etapas anteriores'} · ${items.filter((topic) => statuses.get(topic.id) === 'done').length} de ${items.length} estudados</span></h2>
              ${items.map((topic) => {
                const status = statuses.get(topic.id);
                const blockers = blockerTitles(topic);
                return html`<a class="roadmap-row is-${status}${selection === topic.id ? ' is-on' : ''}" href="${topicHash(topic.id)}" data-topic="${topic.id}" title="Abrir para estudar">
                  <span class="roadmap-status" title="${statusLabel(status)}">${statusIcon(status)}</span>
                  <span class="grow"><strong>${topic.title}</strong><span class="small muted">${topic.summary}</span>${blockers ? html`<span class="small faint">🔒 Estude antes: ${blockers}</span>` : ''}</span>
                  ${topic.subtopics.length ? html`<span class="small muted" title="Subtópicos estudados">☑ ${subProgress(topic)}</span>` : ''} ${scoreBadge(topic)} ${stars(topic)} ${trackChip(tracks.get(topic.track))}
                  <span class="roadmap-row-go" aria-hidden="true">›</span>
                </a>`;
              })}
            </section>`,
        )}
      </div>`);
  };

  // ---------- montagem e eventos ----------

  const refresh = () => {
    statuses = statusesOf(roadmap, store.getItem);
    renderSummary();
    if (graph) {
      showGraph();
      renderPeek();
    } else renderList();
    updateFound();
  };

  const mount = () => {
    unmountGraph();
    for (const button of view.querySelectorAll('[data-mode]')) button.classList.toggle('is-on', button.dataset.mode === options.mode);
    if (options.mode === 'graph') mountGraph();
    refresh();
    // De volta da tela de estudo: a trilha reaparece no conhecimento de onde a pessoa saiu.
    if (!graph && selection) main.querySelector(`.roadmap-row[data-topic="${CSS.escape(selection)}"]`)?.scrollIntoView({ block: 'center' });
  };
  mount();

  const toolbar = view.querySelector('.graph-toolbar');
  toolbar.addEventListener('change', (e) => {
    const key = e.target.dataset.opt;
    if (!key) return;
    options[key] = e.target.value;
    matchIndex = -1;
    if (graph) graph.fitPending = true;
    refresh();
  });
  toolbar.addEventListener('click', (e) => {
    const mode = e.target.closest('[data-mode]')?.dataset.mode;
    if (mode && mode !== options.mode) {
      options.mode = mode;
      mount();
      return;
    }
    const action = e.target.closest('[data-rm]')?.dataset.rm;
    if (action === 'about') openAbout();
    else if (action === 'reload') reload();
    else if (action === 'download') downloadText(`${roadmap.id}-roadmap.md`, roadmapToMarkdown(roadmap, catalog), 'text/markdown');
    else if (action === 'add-all') addAllToLibrary();
  });
  search.addEventListener('input', () => {
    matchIndex = -1;
    query = normalizeText(search.value);
    if (graph) graph.setQuery(query);
    else renderList();
    updateFound();
  });
  search.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || !graph) return;
    e.preventDefault();
    const list = graph.matches();
    if (!list.length) return;
    matchIndex = (matchIndex + 1) % list.length;
    graph.focusNode(list[matchIndex].id);
    found.textContent = `${matchIndex + 1} de ${list.length} · Enter ↵`;
  });
  const onKey = (e) => {
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || document.getElementById('dialog').open) return;
    if (e.target.closest('input, textarea, select, [contenteditable="true"]')) return;
    if (!graph) return;
    if (e.key === 'Escape' && selection) graph.select(null);
    // Num botão ou link, Enter aciona o próprio elemento.
    else if (e.key === 'Enter' && selection && !e.target.closest('button, a, summary')) open(selection);
    else if (e.key === '+' || e.key === '=') graph.zoomBy(1.5);
    else if (e.key === '-') graph.zoomBy(1 / 1.5);
    else if (e.key === '0') graph.fitAll();
    else return;
    e.preventDefault();
  };
  document.addEventListener('keydown', onKey);

  const redraw = debounce(refresh, 80);
  const unsubscribe = store.subscribe((change) => {
    if (change.items.length) redraw();
  });
  return () => {
    unmountGraph();
    unsubscribe();
    redraw.cancel();
    document.removeEventListener('keydown', onKey);
  };
}
