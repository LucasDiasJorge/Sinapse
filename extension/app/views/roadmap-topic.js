// Tela de estudo de um conhecimento do roadmap: visão geral, artigo, subtópicos, revisão e referências, em abas,
// com as anotações ao lado quando pedidas. O progresso é o tópico correspondente na biblioteca: o status dele,
// as aulas marcadas (subtópicos), os flashcards e as notas (lib/roadmap.js).
import { html, raw } from '../../lib/dom.js';
import * as store from '../store.js';
import { ForceGraph } from '../graph-engine.js';
import { addFiles, addLinks } from '../actions.js';
import { toast } from '../ui.js';
import { statusById } from '../../lib/taxonomy.js';
import { renderMarkdown } from '../../lib/markdown.js';
import { dueCards } from '../../lib/flashcards.js';
import { debounce, normalizeUrl } from '../../lib/util.js';
import {
  LEVELS,
  SUBTOPIC_LEVELS,
  blockersOf,
  bookById,
  buildSubtopicGraph,
  buildTopicItem,
  chapterOf,
  connectionsOf,
  doneSubtopics,
  lessonsOf,
  phasesOf,
  readingMinutes,
  statusesOf,
  studyMaterials,
  studyOrder,
  studyStatus,
  topicById,
  topicItemId,
  unwrapText,
} from '../../lib/roadmap.js';
import { importMaterialsPack } from '../../lib/backup.js';
import { fetchBook, openBook } from '../sync.js';

const LANGUAGES = { en: 'inglês', pt: 'português' };
const STATUS_CHOICES = ['todo', 'doing', 'done'];
const TABS = [
  ['visao', '🧭 Visão geral'],
  ['artigo', '📝 Artigo'],
  ['subtopicos', '☑ Subtópicos'],
  ['revisao', '⚡ Revisão'],
  ['referencias', '📚 Livros e referências'],
];

// Preferências da sessão: sobrevivem à troca de conhecimento.
const prefs = { notes: false, subGraph: false };

// 'none' (ainda fora da biblioteca) aparece como "a estudar": para quem estuda, é a mesma coisa.
export const statusIcon = (status) => statusById(status === 'none' ? 'todo' : status).icon;
export const statusLabel = (status) => (status === 'none' ? 'A estudar (ainda fora da biblioteca)' : statusById(status).label);
export const stars = (topic) => html`<span class="roadmap-stars" title="${LEVELS[topic.importance].label}: ${LEVELS[topic.importance].hint}">${LEVELS[topic.importance].stars}</span>`;
export const trackChip = (track) => html`<span class="chip chip-cat" style="--cat:${track.color}" title="${track.description}">${track.icon} ${track.title}</span>`;
/** Endereço da tela de estudo de um conhecimento, na aba pedida. */
export const topicHash = (id, tab = 'visao') => `#/roadmap/${id}${tab === 'visao' ? '' : `/${tab}`}`;

export function renderTopic(view, { roadmap, catalog }, topic, initialTab) {
  const phases = phasesOf(roadmap);
  const { unlocks, related } = connectionsOf(roadmap).get(topic.id);
  const order = studyOrder(roadmap);
  const position = order.indexOf(topic);
  const itemId = topicItemId(roadmap, topic.id);
  const item = () => store.getItem(itemId);
  const tabs = TABS.filter(([id]) => topic.study || (id !== 'artigo' && id !== 'revisao'));

  let tab = tabs.some(([id]) => id === initialTab) ? initialTab : 'visao';
  let statuses = new Map();
  let byUrl = new Map();
  let byFile = new Map();
  let graph = null;
  // Anotações digitadas e ainda não gravadas: o que vem da biblioteca não pode passar por cima.
  let notesDirty = false;
  const openCards = new Set();

  // ---------- ações ----------

  /** Leva o conhecimento para a biblioteca (uma vez só) como tópico, com os subtópicos como aulas. */
  const ensureItem = async () => item() ?? store.addItem(buildTopicItem(roadmap, topic, catalog));

  const setStatus = async (status) => {
    const created = !item();
    const current = await ensureItem();
    if (current.status !== status) await store.setStatus(current.id, status, 'roadmap');
    if (created) toast(`💡 "${topic.title}" foi para a biblioteca como tópico: é lá que o progresso e as notas ficam guardados.`, { type: 'ok' });
  };

  const toggleSubtopic = async (subId, done) => {
    const current = await ensureItem();
    const marked = doneSubtopics(topic, current);
    if (done) marked.add(subId);
    else marked.delete(subId);
    const patch = { lessons: lessonsOf(topic, marked, current.lessons), progress: { ...current.progress, percent: Math.round((marked.size / topic.subtopics.length) * 100) } };
    if (current.status === 'todo' && marked.size) Object.assign(patch, { status: 'doing', triaged: true });
    await store.updateItem(current.id, patch, 'roadmap');
  };

  /** Põe (ou atualiza) no tópico da biblioteca o artigo, o resumo e os flashcards; o progresso das revisões fica. */
  const attachStudy = async () => {
    const current = await ensureItem();
    if (studyStatus(roadmap, topic, item()) !== 'ok') await importMaterialsPack({ items: [{ match: { id: current.id }, materials: studyMaterials(roadmap, topic) }] });
  };

  const reviewCards = async ({ all = false } = {}) => {
    await attachStudy();
    location.hash = `#/flashcards?${new URLSearchParams({ item: itemId, ...(all ? { all: '1' } : {}) })}`;
  };

  const saveReference = async (url) => {
    const current = await ensureItem();
    await addLinks(url, { linkTo: current.id });
  };

  /** Copia o PDF do workspace para a biblioteca (leitura com destaques, notas e progresso) e liga ao conhecimento. */
  const importBook = async (book) => {
    const working = toast(`Trazendo "${book.title}" do workspace…`, { timeout: 0 });
    try {
      const file = await fetchBook(book, (received, total) => (working.querySelector('.grow').textContent = `Trazendo "${book.title}": ${Math.round((received / total) * 100)}%`));
      const result = await addFiles([file], { summary: false });
      const id = [...result.created, ...result.restored, ...result.repeated][0];
      if (!id) return;
      if (result.created.length) {
        await store.updateItem(id, (cur) => ({ title: book.title, provisionalTitle: false, type: 'book', triaged: true, source: { ...cur.source, author: book.author } }), 'roadmap');
      }
      const current = await ensureItem();
      await store.updateItem(current.id, (cur) => ({ links: [...new Set([...cur.links, id])] }), 'details');
      toast(`📖 "${book.title}" está na biblioteca, ligado a este conhecimento.`, { type: 'ok', action: { label: 'Abrir', onClick: () => (location.hash = `#/item/${id}`) } });
    } catch (error) {
      toast(`Não deu para trazer o livro: ${error.message}`, { type: 'error', timeout: 9000 });
    } finally {
      working.remove();
    }
  };

  // ---------- estrutura da tela ----------

  const neighbor = (other, label, arrow) =>
    other
      ? html`<a class="btn btn-sm rt-neighbor" href="${topicHash(other.id)}" title="${label} na ordem de estudo: ${other.title}">${arrow === '←' ? '← ' : ''}<span class="ellipsis">${other.title}</span>${arrow === '→' ? ' →' : ''}</a>`
      : '';

  view.innerHTML = String(html`
    <div class="rt-page" id="rt-page">
      <header class="rt-head">
        <div class="row row-wrap rt-crumbs">
          <a class="btn btn-sm" href="#/roadmap" title="Voltar ao roadmap (Esc)">← Roadmap</a>
          <span class="small muted">Etapa ${phases.get(topic.id)} de ${Math.max(...phases.values())} · ${position + 1}º de ${order.length} na ordem de estudo</span>
          <span class="spacer"></span>
          ${neighbor(order[position - 1], 'Anterior', '←')} ${neighbor(order[position + 1], 'Próximo', '→')}
        </div>
        <div class="row row-wrap">${trackChip(roadmap.tracks.find((track) => track.id === topic.track))} ${stars(topic)} <span class="badge">${LEVELS[topic.importance].label}</span></div>
        <h1>${topic.title}</h1>
        <p class="lead">${topic.summary}</p>
        <div id="rt-state"></div>
      </header>
      <nav class="tabs rt-tabs" id="rt-tabs" aria-label="Partes do estudo"></nav>
      <div class="rt-body" id="rt-body">
        <div class="rt-content" id="rt-content"></div>
        <aside class="rt-notes" id="rt-notes" aria-label="Anotações" hidden></aside>
      </div>
    </div>`);
  document.title = `${topic.title} · Roadmap · Estudoteca`;

  const page = view.querySelector('#rt-page');
  const state = view.querySelector('#rt-state');
  const tabBar = view.querySelector('#rt-tabs');
  const body = view.querySelector('#rt-body');
  const content = view.querySelector('#rt-content');
  const notes = view.querySelector('#rt-notes');

  const topicLink = (id) => {
    const other = topicById(roadmap, id);
    const status = statuses.get(id);
    return html`<a class="chip roadmap-chip is-${status}" href="${topicHash(id)}" title="${statusLabel(status)} · ${LEVELS[other.importance].label}"><span aria-hidden="true">${statusIcon(status)}</span> ${other.title}</a>`;
  };
  const dueCount = () => (item() ? dueCards([item()]).length : 0);

  // ---------- cabeçalho: status e abas ----------

  const renderState = () => {
    const status = statuses.get(topic.id);
    const current = item();
    const blockers = blockersOf(topic, statuses);
    state.innerHTML = String(html`
      ${blockers.length ? html`<div class="callout small rt-blockers">🔒 Para aproveitar melhor, estude antes: <span class="chips">${blockers.map(topicLink)}</span></div>` : ''}
      <div class="row row-wrap rt-actions">
        <div class="segmented" role="group" aria-label="Status do conhecimento">
          ${STATUS_CHOICES.map((id) => html`<button type="button" data-status="${id}" class="${status === id ? 'is-on' : ''}">${statusById(id).icon} ${statusById(id).label}</button>`)}
        </div>
        <button class="btn${prefs.notes ? ' is-on' : ''}" type="button" data-notes aria-pressed="${prefs.notes ? 'true' : 'false'}" title="Abre as suas anotações ao lado do conteúdo">📝 Anotações</button>
        ${current
          ? html`<a class="btn btn-ghost" href="#/item/${current.id}" title="O tópico deste conhecimento na biblioteca: notas, fontes ligadas, flashcards e revisões">${status === 'discarded' ? '🗑 Descartável · ' : ''}Abrir na biblioteca</a>`
          : html`<span class="small muted">Escolher um status ou marcar um subtópico leva este conhecimento para a biblioteca.</span>`}
      </div>`);
  };

  const renderTabs = () => {
    const done = doneSubtopics(topic, item()).size;
    const due = dueCount();
    const label = (id, text) => {
      if (id === 'subtopicos') return `${text} · ${done}/${topic.subtopics.length}`;
      if (id === 'revisao' && due) return `${text} · ${due}`;
      return text;
    };
    tabBar.innerHTML = String(html`${tabs.map(([id, text]) => html`<button class="tab${tab === id ? ' is-on' : ''}" type="button" data-tab="${id}" aria-current="${tab === id ? 'page' : 'false'}">${label(id, text)}</button>`)}`);
  };

  // ---------- visão geral ----------

  const overview = () => {
    const done = doneSubtopics(topic, item()).size;
    const due = dueCount();
    const step = (id, icon, title, text, extra = '') =>
      html`<button class="rt-step" type="button" data-tab="${id}"><span class="rt-step-icon" aria-hidden="true">${icon}</span><strong>${title}</strong><span class="small muted">${text}</span>${extra}</button>`;
    const group = (title, ids) => (ids.length ? html`<div class="roadmap-links"><span class="small muted">${title}</span><div class="chips">${ids.map(topicLink)}</div></div>` : '');
    const links = [topic.articles, topic.courses, topic.sources].reduce((sum, list) => sum + list.length, 0);
    return html`
      <section class="rt-plan" aria-label="Plano de estudo">
        ${topic.study ? step('artigo', '📝', 'Ler o artigo', `${readingMinutes(topic.study)} min de leitura, com citações dos livros`) : ''}
        ${topic.subtopics.length
          ? step('subtopicos', '☑', 'Praticar os subtópicos', `${done} de ${topic.subtopics.length} estudados`, html`<span class="progress"><span style="width:${Math.round((done / topic.subtopics.length) * 100)}%"></span></span>`)
          : ''}
        ${topic.study ? step('revisao', '⚡', 'Revisar', `Resumo de 5 minutos e ${topic.study.cards.length} flashcards${due ? ` · ${due} para revisar` : ''}`) : ''}
        ${step('referencias', '📚', 'Aprofundar', `${topic.books.length} livro(s) e ${links} artigos, cursos e fontes`)}
      </section>
      <div class="rt-overview">
        <section class="panel">
          <h2>Briefing</h2>
          <div class="markdown rt-prose">${raw(renderMarkdown(unwrapText(topic.briefing)))}</div>
        </section>
        <div>
          <section class="panel">
            <h2>Conexões</h2>
            ${group('Estude antes', topic.requires)} ${group('Abre caminho para', unlocks)} ${group('Relacionados', related)}
            ${topic.requires.length || unlocks.length || related.length ? '' : html`<p class="small muted">Sem ligações com outros conhecimentos.</p>`}
          </section>
          <section class="panel">
            <h2>Nas suas tasks</h2>
            <p>${topic.evidence}</p>
          </section>
        </div>
      </div>`;
  };

  // ---------- artigo ----------

  const article = () => html`
    <div class="rt-article">
      <nav class="rt-toc" id="rt-toc" aria-label="Seções do artigo"></nav>
      <article class="rt-reading">
        <p class="small muted">✍️ Escrito por IA a partir dos livros do workspace · ${readingMinutes(topic.study)} min de leitura. Cada citação abre o PDF na página: confira na fonte.</p>
        <h2 class="rt-article-title">${topic.study.title}</h2>
        <div class="markdown roadmap-article">${raw(renderMarkdown(topic.study.article))}</div>
        <div class="row row-wrap rt-after">
          ${topic.subtopics.length ? html`<button class="btn btn-primary" type="button" data-tab="subtopicos">☑ Praticar os subtópicos</button>` : ''}
          <button class="btn" type="button" data-tab="revisao">⚡ Revisar: resumo e flashcards</button>
        </div>
      </article>
    </div>`;

  /** Índice do artigo: uma entrada por seção, com a seção em leitura destacada. */
  const mountArticle = () => {
    const headings = [...content.querySelectorAll('.roadmap-article h2')];
    headings.forEach((heading, index) => (heading.id = `rt-sec-${index}`));
    content.querySelector('#rt-toc').innerHTML = String(html`
      <span class="small muted">Neste artigo</span>
      ${headings.map((heading) => html`<button type="button" data-goto="${heading.id}">${heading.textContent}</button>`)}`);
    markSection();
  };

  const markSection = () => {
    if (tab !== 'artigo') return;
    const limit = page.getBoundingClientRect().top + tabBar.offsetHeight + 40;
    const current = [...content.querySelectorAll('.roadmap-article h2')].filter((heading) => heading.getBoundingClientRect().top <= limit).pop();
    for (const entry of content.querySelectorAll('#rt-toc [data-goto]')) entry.classList.toggle('is-on', entry.dataset.goto === current?.id);
  };

  // ---------- subtópicos ----------

  /** Botão que abre o PDF do workspace na página do capítulo. ref: "livro:capítulo". */
  const chapterChip = (ref, { withBook = false } = {}) => {
    const hit = chapterOf(catalog, ref);
    if (!hit) return '';
    const label = withBook ? `${hit.book.title.split(/[:(]/)[0].trim()}, cap. ${hit.chapter.n}` : `Cap. ${hit.chapter.n}: ${hit.chapter.title}`;
    return html`<button class="chip roadmap-chip" type="button" data-book="${hit.book.id}" data-page="${hit.chapter.page}" title="Abrir o PDF do workspace na página ${hit.chapter.page}: ${hit.chapter.title}">📖 ${label}</button>`;
  };

  const subtopicList = () => {
    const done = doneSubtopics(topic, item());
    return Object.entries(SUBTOPIC_LEVELS).map(([level, label]) => {
      const subs = topic.subtopics.filter((sub) => sub.level === Number(level));
      if (!subs.length) return '';
      return html`
        <section class="rt-level">
          <h2 class="roadmap-sublevel">${label} <span class="small muted">${subs.filter((sub) => done.has(sub.id)).length}/${subs.length}</span></h2>
          ${subs.map(
            (sub) => html`<article class="roadmap-sub${done.has(sub.id) ? ' is-done' : ''}" data-sub="${sub.id}">
              <label class="rt-sub-head"><input type="checkbox" data-sub-check="${sub.id}" ${done.has(sub.id) ? 'checked' : ''} title="Marcar como estudado" /><strong>${sub.title}</strong></label>
              <p>${sub.study}</p>
              <p class="rt-proof"><strong>Prova de domínio:</strong> ${sub.proof}</p>
              ${sub.books?.length ? html`<div class="chips">${sub.books.map((ref) => chapterChip(ref, { withBook: true }))}</div>` : ''}
            </article>`,
          )}
        </section>`;
    });
  };

  const subtopics = () => html`
    <div class="rt-subs">
      <div class="row rt-subs-head">
        <p class="muted grow">Cada subtópico diz o que estudar e traz uma prova de domínio, um exercício feito à mão. Marque quando conseguir fazer a prova.</p>
        <button class="btn btn-sm${prefs.subGraph ? ' is-on' : ''}" type="button" data-sub-graph aria-pressed="${prefs.subGraph ? 'true' : 'false'}" title="Mostra os subtópicos num grafo, uma coluna por nível">🕸️ Ver no grafo</button>
      </div>
      <div class="graph-wrap rt-sub-graph" id="rt-sub-graph" hidden>
        <canvas id="rt-canvas"></canvas>
        <div class="graph-tip" id="rt-tip" hidden></div>
        <div class="graph-controls" role="toolbar" aria-label="Zoom">
          <button class="icon-btn" type="button" data-g="zoom-in" title="Aproximar">＋</button>
          <button class="icon-btn" type="button" data-g="zoom-out" title="Afastar">−</button>
          <button class="icon-btn" type="button" data-g="fit" title="Enquadrar tudo">⤢</button>
        </div>
      </div>
      <div id="rt-sub-list">${subtopicList()}</div>
    </div>`;

  const subOf = (node) => (node?.id.startsWith('sub:') ? node.id.slice(4) : null);
  const subGraphData = () => buildSubtopicGraph(roadmap, topic, doneSubtopics(topic, item()));

  const unmountGraph = () => {
    graph?.destroy();
    graph = null;
  };

  /** Grafo dos subtópicos: clique leva ao cartão do subtópico, duplo clique marca. */
  const mountGraph = () => {
    unmountGraph();
    const wrap = content.querySelector('#rt-sub-graph');
    if (!wrap) return;
    wrap.hidden = !prefs.subGraph;
    if (!prefs.subGraph) return;
    const tip = wrap.querySelector('#rt-tip');
    graph = new ForceGraph(wrap.querySelector('#rt-canvas'), {
      // São poucos nós: os títulos aparecem em qualquer zoom.
      labelMinZoom: { item: 0 },
      onHover: (node, x, y) => {
        const sub = topic.subtopics.find((entry) => entry.id === subOf(node));
        tip.hidden = !node;
        if (!node) return;
        tip.textContent = sub ? `${sub.title} · ${SUBTOPIC_LEVELS[sub.level]} · duplo clique: marcar` : node.label;
        const left = x + 14 + tip.offsetWidth > wrap.clientWidth ? x - 14 - tip.offsetWidth : x + 14;
        tip.style.transform = `translate(${Math.max(4, left)}px, ${y + 14}px)`;
      },
      onSelect: (node) => {
        const card = subOf(node) ? content.querySelector(`[data-sub="${CSS.escape(subOf(node))}"]`) : null;
        if (!card) return;
        card.scrollIntoView({ block: 'center', behavior: 'smooth' });
        card.classList.add('is-flash');
        setTimeout(() => card.classList.remove('is-flash'), 1400);
      },
      onOpen: (node) => {
        if (subOf(node)) toggleSubtopic(subOf(node), !doneSubtopics(topic, item()).has(subOf(node)));
      },
    });
    // Os títulos dos subtópicos são largos: mais margem para os das bordas caberem.
    graph.fitPadding = 130;
    const data = subGraphData();
    graph.setData(data.nodes, data.links);
  };

  // ---------- revisão ----------

  const review = () => {
    const status = studyStatus(roadmap, topic, item());
    // Antes de ir para a biblioteca, todos os cartões são novos; depois, conta quantos vencem agora.
    const due = status === 'none' ? topic.study.cards.length : dueCount();
    const { cards } = topic.study;
    return html`
      <div class="rt-cols rt-review">
        <section class="panel">
          <h2>⚡ Resumo de 5 minutos</h2>
          <div class="markdown rt-prose">${raw(renderMarkdown(topic.study.summary))}</div>
        </section>
        <section class="panel">
          <h2>🃏 Flashcards · ${cards.length}</h2>
          <div class="row row-wrap">
            ${due
              ? html`<button class="btn btn-primary" type="button" data-review title="Revisão espaçada: o intervalo de cada cartão cresce conforme você acerta">🃏 Revisar ${due} cartões</button>`
              : html`<button class="btn" type="button" data-review="all" title="Nenhum cartão vence agora: revisa todos mesmo assim">🃏 Revisar mesmo assim</button>`}
            ${status === 'ok'
              ? html`<a class="btn" href="#/cansado" title="O resumo e os flashcards deste conhecimento já estão nos dias cansados">⚡ Nos dias cansados</a>`
              : html`<button class="btn" type="button" data-study title="${status === 'stale' ? 'O conteúdo mudou no workspace: atualiza o artigo, o resumo e os flashcards do tópico, mantendo o progresso das revisões' : 'Leva o resumo de 5 minutos e os flashcards para os dias cansados'}">${status === 'stale' ? '↻ Atualizar dias cansados' : '⚡ Levar para dias cansados'}</button>`}
          </div>
          <p class="small muted">${due ? '' : 'Revisão em dia: nenhum cartão vence agora. '}Abaixo, o autoteste: responda de cabeça e clique na pergunta para conferir.</p>
          <div class="row rt-cards-head">
            <h3 class="grow">Autoteste</h3>
            <button class="btn btn-sm" type="button" data-cards-toggle>${openCards.size === cards.length ? 'Esconder as respostas' : 'Mostrar as respostas'}</button>
          </div>
          ${cards.map((card) => html`<details class="rt-card" data-card="${card.id}" ${openCards.has(card.id) ? 'open' : ''}><summary>${card.q}</summary><div class="markdown">${raw(renderMarkdown(card.a))}</div></details>`)}
        </section>
      </div>`;
  };

  // ---------- livros e referências ----------

  const referenceList = (items) => html`
    <ul class="roadmap-refs">
      ${items.map((entry) => {
        const saved = byUrl.get(normalizeUrl(entry.url));
        return html`<li>
          <div class="grow"><a href="${entry.url}" target="_blank" rel="noopener noreferrer">${entry.title}</a><div class="small muted">${entry.source} · ${LANGUAGES[entry.lang]}</div></div>
          ${saved
            ? html`<a class="btn btn-sm" href="#/item/${saved}" title="Abrir este material na biblioteca">✓ Na biblioteca</a>`
            : html`<button class="btn btn-sm" type="button" data-save="${entry.url}" title="Salvar na biblioteca, ligado a este conhecimento">＋ Biblioteca</button>`}
        </li>`;
      })}
    </ul>`;

  const bookList = (books) => html`
    <ul class="roadmap-refs">
      ${books.map((entry) => {
        const book = bookById(catalog, entry.book);
        if (!book) {
          if (!entry.url) return '';
          return html`<li><div class="grow"><a href="${entry.url}" target="_blank" rel="noopener noreferrer">${entry.title}</a><div class="small muted">${entry.author} · ${LANGUAGES[entry.lang]}</div>${entry.note ? html`<div class="small">${entry.note}</div>` : ''}</div></li>`;
        }
        const saved = byFile.get(book.file);
        return html`<li>
          <div class="grow">
            <button class="roadmap-book" type="button" data-book="${book.id}" data-page="1" title="Abrir o PDF do workspace">${book.title}</button>
            <div class="small muted">${book.author} · ${LANGUAGES[book.lang]} · no workspace</div>
            ${entry.note ? html`<div class="small">${entry.note}</div>` : ''}
            <div class="chips">${(entry.chapters ?? []).map((n) => chapterChip(`${book.id}:${n}`))}</div>
          </div>
          ${saved
            ? html`<a class="btn btn-sm" href="#/item/${saved}" title="Abrir o livro na biblioteca">✓ Na biblioteca</a>`
            : html`<button class="btn btn-sm" type="button" data-import-book="${book.id}" title="Copiar o PDF para a biblioteca: leitura com destaques, notas e progresso">📥 Biblioteca</button>`}
        </li>`;
      })}
    </ul>`;

  const references = () => html`
    ${topic.books.length ? html`<section class="panel"><h2>📖 Livros</h2>${bookList(topic.books)}</section>` : ''}
    <div class="rt-cols">
      <section class="panel"><h2>Artigos</h2>${referenceList(topic.articles)}</section>
      <section class="panel"><h2>Cursos</h2>${referenceList(topic.courses)}</section>
    </div>
    ${topic.sources.length ? html`<section class="panel"><h2>Fontes primárias</h2>${referenceList(topic.sources)}</section>` : ''}`;

  // ---------- anotações ----------

  const saveNotes = debounce(async (text) => {
    await store.updateItem(itemId, { notes: text }, 'notes');
    // Se a pessoa continuou digitando durante a gravação, o texto da tela ainda é o mais novo.
    if (notes.querySelector('textarea')?.value === text) notesDirty = false;
    const status = notes.querySelector('#rt-notes-state');
    if (status) status.textContent = 'Salvo ✓';
  }, 600);

  const renderNotes = () => {
    body.classList.toggle('has-notes', prefs.notes);
    notes.hidden = !prefs.notes;
    if (!prefs.notes) {
      notes.innerHTML = '';
      return;
    }
    const current = item();
    const area = notes.querySelector('textarea');
    if (current && area) {
      if (!notesDirty && area.value !== current.notes) area.value = current.notes;
      return;
    }
    notes.innerHTML = String(html`
      <div class="row rt-notes-head">
        <h2 class="grow">📝 Anotações</h2>
        <span class="small faint" id="rt-notes-state"></span>
        <button class="icon-btn" type="button" data-notes title="Fechar as anotações">×</button>
      </div>
      ${current
        ? html`<textarea id="rt-notes-text" placeholder="Anote com suas palavras: o que é, por que importa, exemplos, dúvidas…" aria-label="Anotações deste conhecimento">${current.notes}</textarea>
            <p class="small muted">Markdown. Fica no tópico da biblioteca, junto com as referências.</p>`
        : html`<p class="small muted">As anotações ficam no tópico deste conhecimento na biblioteca.</p>
            <button class="btn btn-primary" type="button" data-notes-start>Começar a anotar</button>`}`);
  };

  /** Leva o cursor ao fim das anotações: é lá que fica "Minhas anotações", depois das referências do roadmap. */
  const focusNotes = () => {
    const area = notes.querySelector('textarea');
    if (!area) return;
    area.focus();
    area.setSelectionRange(area.value.length, area.value.length);
    area.scrollTop = area.scrollHeight;
  };

  // ---------- montagem ----------

  const RENDERERS = { visao: overview, artigo: article, subtopicos: subtopics, revisao: review, referencias: references };

  const renderContent = () => {
    unmountGraph();
    content.className = `rt-content rt-content-${tab}`;
    content.innerHTML = String(RENDERERS[tab]());
    if (tab === 'artigo') mountArticle();
    else if (tab === 'subtopicos') mountGraph();
  };

  const refresh = () => {
    statuses = statusesOf(roadmap, store.getItem);
    const items = store.allItems();
    byUrl = new Map(items.filter((entry) => entry.canonicalUrl).map((entry) => [entry.canonicalUrl, entry.id]));
    byFile = new Map(items.filter((entry) => entry.file).map((entry) => [entry.file.name, entry.id]));
    renderState();
    renderTabs();
    renderNotes();
  };

  /** A biblioteca mudou: atualiza o que depende dela, sem redesenhar o artigo nem o grafo dos subtópicos. */
  const update = () => {
    refresh();
    if (tab === 'artigo') return;
    if (tab !== 'subtopicos') return renderContent();
    content.querySelector('#rt-sub-list').innerHTML = String(html`${subtopicList()}`);
    if (!graph) return;
    const data = subGraphData();
    graph.setData(data.nodes, data.links);
  };

  const setTab = (next) => {
    if (next === tab || !RENDERERS[next]) return;
    tab = next;
    history.replaceState(null, '', topicHash(topic.id, tab));
    window.dispatchEvent(new Event('estudoteca:location'));
    renderTabs();
    renderContent();
    // Quem já rolou além do cabeçalho continua vendo as abas no topo, com o conteúdo novo desde o começo.
    page.scrollTop = Math.min(page.scrollTop, view.querySelector('.rt-head').offsetHeight);
  };

  refresh();
  renderContent();

  // ---------- eventos ----------

  page.addEventListener('click', (e) => {
    const pick = (attribute) => e.target.closest(`[${attribute}]`)?.getAttribute(attribute);
    const has = (attribute) => !!e.target.closest(`[${attribute}]`);
    const next = pick('data-tab');
    const status = pick('data-status');
    const url = pick('data-save');
    const bookId = pick('data-book');
    const importId = pick('data-import-book');
    const section = pick('data-goto');
    const zoom = pick('data-g');
    if (next) setTab(next);
    else if (status) setStatus(status);
    else if (url) saveReference(url);
    else if (importId) importBook(bookById(catalog, importId));
    else if (bookId) openBook(bookById(catalog, bookId), Number(e.target.closest('[data-book]').dataset.page) || 1).catch((error) => toast(`Não deu para abrir o livro: ${error.message}`, { type: 'error', timeout: 9000 }));
    else if (section) content.querySelector(`#${section}`)?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    else if (zoom === 'zoom-in') graph?.zoomBy(1.5);
    else if (zoom === 'zoom-out') graph?.zoomBy(1 / 1.5);
    else if (zoom === 'fit') graph?.fitAll();
    else if (has('data-review')) reviewCards({ all: pick('data-review') === 'all' });
    else if (has('data-study')) attachStudy().then(() => toast(`⚡ Resumo e ${topic.study.cards.length} flashcards de "${topic.title}" estão nos dias cansados.`, { type: 'ok', action: { label: 'Abrir', onClick: () => (location.hash = '#/cansado') } }));
    else if (has('data-notes-start'))
      ensureItem().then(() => {
        renderNotes();
        focusNotes();
      });
    else if (has('data-notes')) {
      saveNotes.flush();
      prefs.notes = !prefs.notes;
      renderState();
      renderNotes();
      if (prefs.notes) focusNotes();
    } else if (has('data-sub-graph')) {
      prefs.subGraph = !prefs.subGraph;
      const button = e.target.closest('[data-sub-graph]');
      button.classList.toggle('is-on', prefs.subGraph);
      button.setAttribute('aria-pressed', String(prefs.subGraph));
      mountGraph();
    } else if (has('data-cards-toggle')) {
      const all = openCards.size === topic.study.cards.length;
      openCards.clear();
      if (!all) for (const card of topic.study.cards) openCards.add(card.id);
      renderContent();
    }
  });
  page.addEventListener('change', (e) => {
    const subId = e.target.dataset.subCheck;
    if (subId) toggleSubtopic(subId, e.target.checked);
  });
  page.addEventListener('input', (e) => {
    if (e.target.id !== 'rt-notes-text') return;
    notesDirty = true;
    notes.querySelector('#rt-notes-state').textContent = 'Salvando…';
    saveNotes(e.target.value);
  });
  // toggle não borbulha: capturado na página para lembrar quais respostas estão abertas.
  page.addEventListener(
    'toggle',
    (e) => {
      const cardId = e.target.dataset?.card;
      if (!cardId) return;
      if (e.target.open) openCards.add(cardId);
      else openCards.delete(cardId);
      const button = content.querySelector('[data-cards-toggle]');
      if (button) button.textContent = openCards.size === topic.study.cards.length ? 'Esconder as respostas' : 'Mostrar as respostas';
    },
    true,
  );
  page.addEventListener('scroll', markSection, { passive: true });

  const onKey = (e) => {
    if (e.key !== 'Escape' || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || document.getElementById('dialog').open) return;
    if (e.target.closest('input, textarea, select, [contenteditable="true"]')) return;
    e.preventDefault();
    location.hash = '#/roadmap';
  };
  document.addEventListener('keydown', onKey);

  const redraw = debounce(update, 80);
  const unsubscribe = store.subscribe((change) => {
    // As próprias anotações não mudam nada na tela: redesenhar a cada tecla só atrapalharia a leitura.
    if (change.items.length && change.origin !== 'notes') redraw();
  });
  return () => {
    saveNotes.flush();
    unmountGraph();
    unsubscribe();
    redraw.cancel();
    document.removeEventListener('keydown', onKey);
  };
}
