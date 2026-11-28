// 🗂 Escolher os projetos da avaliação técnica: busca, filtros (com repositório, código analisado, escolhidos, a
// linguagem principal e o período do último commit), ordem (mais recentes, nota do código, nome), marcar os que estão
// à vista e limpar. A lista não é redesenhada ao marcar um projeto (a rolagem fica onde está). Resolve com os ids
// escolhidos, ou null se cancelou.
import { html } from '../lib/dom.js';
import { normalizeText, relativeTime } from '../lib/util.js';
import { ANALYSIS_VERSION } from '../lib/repo-analysis.js';
import * as store from './store.js';
import { openDialog } from './ui.js';
import { repoOfProject } from './repos.js';

// Acima disto, o pedido corta o detalhe de cada projeto para caber no limite do prompt.
export const SOFT_LIMIT = 15;

const analysisOf = (p) => (p.repo?.analysis?.version === ANALYSIS_VERSION ? p.repo.analysis : null);
const codeScore = (p) => analysisOf(p)?.score ?? null;
const mainLanguage = (p) => p.repo?.analysis?.languages?.[0]?.name || '';
// O último commit do repositório (da análise), ou 0 sem repositório analisado.
const lastCommit = (p) => Number(p.repo?.analysis?.stats?.lastCommitAt) || 0;
const DAY = 86_400_000;
const PERIODS = [
  { id: '', label: 'Qualquer data', days: 0 },
  { id: '3m', label: 'Commit nos últimos 3 meses', days: 91 },
  { id: '6m', label: 'Commit nos últimos 6 meses', days: 183 },
  { id: '12m', label: 'Commit no último ano', days: 365 },
  { id: '24m', label: 'Commit nos últimos 2 anos', days: 730 },
];
const tone = (score) => (score == null ? 'is-none' : score >= 75 ? 'is-good' : score >= 55 ? 'is-mid' : 'is-low');

const FILTERS = [
  { id: 'all', label: 'Todos', test: () => true },
  { id: 'repo', label: 'Com repositório', test: (p) => !!repoOfProject(p) },
  { id: 'analyzed', label: 'Código analisado', test: (p) => !!analysisOf(p) },
  { id: 'chosen', label: 'Escolhidos', test: (p, chosen) => chosen.has(p.id) },
];
const SORTS = {
  recent: { label: 'Mais recentes', compare: (a, b) => lastCommit(b) - lastCommit(a) || b.updatedAt - a.updatedAt },
  code: { label: 'Nota do código', compare: (a, b) => (codeScore(b) ?? -1) - (codeScore(a) ?? -1) || b.updatedAt - a.updatedAt },
  name: { label: 'Nome', compare: (a, b) => a.name.localeCompare(b.name, 'pt-BR') },
};

function rowHtml(p, chosen) {
  const score = codeScore(p);
  const repo = repoOfProject(p);
  const old = !analysisOf(p) && p.repo?.analysis;
  const facts = [repo || 'sem repositório', mainLanguage(p), lastCommit(p) ? `último commit ${relativeTime(lastCommit(p))}` : ''].filter(Boolean).join(' · ');
  return html`<label class="pick-row pp-row">
    <input type="checkbox" value="${p.id}" ${chosen.has(p.id) ? 'checked' : ''} />
    <span class="pp-text"><span class="pp-name">${p.name}</span><span class="pp-facts">${facts}</span></span>
    <span class="code-score is-mini ${tone(score)}" title="${score != null ? 'Nota da análise do código' : old ? 'Só a análise antiga: o código é analisado ao avaliar' : repo ? 'Código ainda não analisado: é analisado ao avaliar' : 'Sem repositório: a IA vê só a descrição'}">${score != null ? `🧪 ${score}` : old ? 'antiga' : repo ? 'a analisar' : '—'}</span>
  </label>`;
}

/** O diálogo. selected: os ids já escolhidos. */
export function pickProjects({ selected = [], title = '🗂 Projetos da avaliação' } = {}) {
  const chosen = new Set(selected.filter((id) => store.getProject(id)));
  const projects = store.allProjects();
  const languages = [...new Set(projects.map(mainLanguage).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  const view = { query: '', filter: chosen.size ? 'all' : 'repo', sort: 'recent', language: '', period: '' };
  let shown = [];

  const now = Date.now();
  const inPeriod = (p) => {
    const days = PERIODS.find((x) => x.id === view.period)?.days;
    return !days || lastCommit(p) >= now - days * DAY;
  };
  const visible = () => {
    const words = normalizeText(view.query).split(/\s+/).filter(Boolean);
    const test = FILTERS.find((f) => f.id === view.filter).test;
    return projects
      .filter((p) => test(p, chosen) && (!view.language || mainLanguage(p) === view.language) && inPeriod(p))
      .filter((p) => {
        const hay = normalizeText(`${p.name} ${repoOfProject(p) || ''} ${p.description} ${(p.repo?.analysis?.stack || []).join(' ')}`);
        return words.every((w) => hay.includes(w));
      })
      .sort(SORTS[view.sort].compare);
  };
  const drawCount = (dialog) => {
    const n = chosen.size;
    dialog.querySelector('#pp-count').innerHTML = String(
      html`<b>${String(n)}</b> ${n === 1 ? 'projeto escolhido' : 'projetos escolhidos'}${n > SOFT_LIMIT ? html` <span class="pp-warn">· Muitos projetos: o pedido resume cada um para caber. De 5 a ${String(SOFT_LIMIT)} costuma dar a avaliação mais precisa.</span>` : ''}`,
    );
  };
  const drawPills = (dialog) => {
    dialog.querySelector('#pp-filters').innerHTML = String(
      html`${FILTERS.map((f) => html`<button class="pill${f.id === view.filter ? ' is-on' : ''}" type="button" data-pp-filter="${f.id}">${f.label} <em>${String(projects.filter((p) => f.test(p, chosen)).length)}</em></button>`)}`,
    );
  };
  const drawList = (dialog) => {
    shown = visible();
    dialog.querySelector('#pp-list').innerHTML = shown.length ? String(html`${shown.map((p) => rowHtml(p, chosen))}`) : '<p class="muted">Nenhum projeto com esse filtro.</p>';
    drawPills(dialog);
    drawCount(dialog);
  };

  return openDialog({
    title,
    wide: true,
    body: html`
      <p class="small muted pp-intro">A IA avalia o código só destes projetos: os que mostram o que você sabe fazer hoje. Os que ainda não têm a análise do código são analisados (no GitHub) na hora de avaliar.</p>
      <div class="pp-tools">
        <input type="search" id="pp-q" placeholder="Buscar projeto ou stack" aria-label="Buscar por nome, repositório ou stack" />
        <select id="pp-lang" aria-label="Linguagem principal"><option value="">Todas as linguagens</option>${languages.map((l) => html`<option value="${l}">${l}</option>`)}</select>
        <select id="pp-period" aria-label="Período do último commit">${PERIODS.map((x) => html`<option value="${x.id}">${x.label}</option>`)}</select>
        <select id="pp-sort" aria-label="Ordem">${Object.entries(SORTS).map(([id, s]) => html`<option value="${id}" ${id === view.sort ? 'selected' : ''}>${s.label}</option>`)}</select>
      </div>
      <div class="pp-bar"><div class="pills" id="pp-filters"></div><span class="spacer"></span><button class="btn btn-sm btn-ghost" type="button" data-pp="all">Marcar os da lista</button><button class="btn btn-sm btn-ghost" type="button" data-pp="none">Limpar</button></div>
      <div class="pick-list pp-list" id="pp-list"></div>
      <p class="small pp-count" id="pp-count" role="status"></p>`,
    actions: [
      { label: 'Cancelar', value: null },
      { label: 'Usar estes projetos', primary: true, collect: () => projects.filter((p) => chosen.has(p.id)).map((p) => p.id) },
    ],
    onOpen: (dialog) => {
      const search = dialog.querySelector('#pp-q');
      search.addEventListener('input', () => {
        view.query = search.value;
        drawList(dialog);
      });
      dialog.querySelector('#pp-lang').addEventListener('change', (e) => {
        view.language = e.target.value;
        drawList(dialog);
      });
      dialog.querySelector('#pp-period').addEventListener('change', (e) => {
        view.period = e.target.value;
        drawList(dialog);
      });
      dialog.querySelector('#pp-sort').addEventListener('change', (e) => {
        view.sort = e.target.value;
        drawList(dialog);
      });
      dialog.querySelector('#pp-list').addEventListener('change', (e) => {
        if (e.target.type !== 'checkbox') return;
        if (e.target.checked) chosen.add(e.target.value);
        else chosen.delete(e.target.value);
        drawPills(dialog);
        drawCount(dialog);
      });
      dialog.querySelector('.dialog-body').addEventListener('click', (e) => {
        const pill = e.target.closest('[data-pp-filter]');
        const bulk = e.target.closest('[data-pp]');
        if (pill) view.filter = pill.dataset.ppFilter;
        else if (bulk?.dataset.pp === 'all') shown.forEach((p) => chosen.add(p.id));
        else if (bulk?.dataset.pp === 'none') chosen.clear();
        else return;
        drawList(dialog);
      });
      drawList(dialog);
      search.focus();
    },
  });
}
