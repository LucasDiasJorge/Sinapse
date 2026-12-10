import { html, raw, copyText } from '../../lib/dom.js';
import * as store from '../store.js';
import { miniRow, bindItemActions, emptyState } from '../components.js';
import { PROJECT_STATUSES, createProject } from '../../lib/db.js';
import { renderMarkdown } from '../../lib/markdown.js';
import { slugify, truncate, downloadText, debounce, uid, uniqueStrings, isHttpUrl, formatDate, relativeTime, normalizeText } from '../../lib/util.js';
import { typeById } from '../../lib/taxonomy.js';
import { toast, promptDialog, confirmDialog, openDialog, pickItems } from '../ui.js';
import { addTopics, runProjectPlan } from '../actions.js';
import { allLessons, loadCatalog } from '../course/catalog.js';
import { isStudyProject, projectThemes, studiesForTheme, themesOfFindings } from '../../lib/practice.js';
import { REQUEST_KINDS, describeRequest } from '../../lib/project-requests.js';
import { claudeStage, isRunning, onProjectJobs, runProjectRequest } from '../project-jobs.js';
import { addFindingTask, analyzeMany, analyzeProjectRepo, cancelRepoReview, hasCodeAnalysis, pasteRepoReview, repoOfProject, repoReviewJob, runRepoAiAnalysis, takeRepoReviewNow } from '../repos.js';
import { onAiJobs } from '../ai-browser.js';
import { sparkline } from '../charts.js';
import { AI_PROVIDERS, providerOf } from '../../lib/ai.js';
import { ANALYSIS_VERSION } from '../../lib/repo-analysis.js';
import { reviewMarkdown } from '../../lib/code-review.js';
import { GitHubAuthError } from '../../lib/github.js';
import { call } from '../sync.js';
import { lastCommitOf, onActivityChange, refreshPushed, savePull } from '../project-activity.js';
import { pullSummary } from '../../lib/project-activity.js';
import { mountRatingPanel } from '../rating-panel.js';
import { openOrganizer } from '../organize.js';
import {
  OK_STATUSES,
  UPDATE_STATUSES,
  clonedPaths,
  describeUpdate,
  fullPath,
  isCloning,
  isUpdating,
  localRepo,
  needsHost,
  onReposChange,
  reposState,
  runLocalAction,
  scanRepos,
  shortPath,
  updateMany,
  updateTone,
} from '../local-repos.js';

const statusLabel = (id) => PROJECT_STATUSES.find((s) => s.id === id)?.label || 'Ideia';
const scoreTone = (score) => (score == null ? 'is-none' : score >= 75 ? 'is-good' : score >= 55 ? 'is-mid' : 'is-low');
const LANG_COLORS = ['#6366f1', '#22c55e', '#f59e0b', '#ef4444', '#06b6d4', '#a855f7'];
const SEVERITY_LABELS = { alta: 'Alta', media: 'Média', baixa: 'Baixa' };
const plural = (n, one, many) => `${n.toLocaleString('pt-BR')} ${n === 1 ? one : many}`;
const reviewer = (provider) => (provider === 'colada' ? 'colada' : provider === 'claude-code' ? 'do Claude Code' : `do ${AI_PROVIDERS[provider]?.name || provider || 'IA'}`);

/** ★ marca um projeto importante (o de referência). Botão no cartão e no topo do projeto. */
const starButton = (p, extra = '') =>
  html`<button class="star-toggle${p.important ? ' is-on' : ''}${extra}" type="button" data-star="${p.id}" aria-pressed="${p.important ? 'true' : 'false'}" title="${p.important ? 'Projeto importante (referência). Clique para tirar a estrela' : 'Marcar como projeto importante (referência)'}">${p.important ? '★' : '☆'}</button>`;
const toggleImportant = (id) => {
  const p = store.getProject(id);
  if (!p) return null;
  return store.updateProject(id, { important: !p.important }, 'project-star');
};
/** 📚 Para estudar: o código do projeto toca em muitos temas que pedem estudo (lib/practice.js). */
const studyBadge = (p) => {
  if (!isStudyProject(p)) return '';
  const themes = projectThemes(p);
  return html`<span class="badge badge-study" title="Projeto para estudar: o código toca em ${String(themes.length)} temas para estudar (${themes.map((t) => t.theme.label).join(', ')})">📚 Para estudar</span>`;
};
const pathUrl = (path) => String(path).split('/').map(encodeURIComponent).join('/');
const blobUrl = (fullName, ref, f) => `https://github.com/${fullName}/blob/${pathUrl(ref || 'HEAD')}/${pathUrl(f.file)}${f.line ? `#L${f.line}` : ''}`;
/** A análise do código (a versão atual) do projeto, ou null (sem análise ou só a verificação antiga do repositório). */
const codeAnalysis = (p) => (p.repo?.analysis?.version === ANALYSIS_VERSION ? p.repo.analysis : null);

function languagesBlock(a) {
  return html`${a.languages.length
    ? html`<div class="lang-bar">${a.languages.map((l, i) => html`<span style="width:${String(l.pct)}%;background:${LANG_COLORS[i % LANG_COLORS.length]}" title="${l.name} ${String(l.pct)}%"></span>`)}</div>
        <div class="small muted lang-legend">${a.languages.map((l, i) => html`<span><i style="background:${LANG_COLORS[i % LANG_COLORS.length]}"></i>${l.name} ${String(l.pct)}%</span>`)}</div>`
    : ''}
  ${a.stack.length ? html`<div class="chips">${a.stack.map((t) => html`<span class="chip">${t}</span>`)}</div>` : ''}`;
}

/** As dimensões da análise em barras de 0 a 100; a nota que a revisão da IA deu à mesma dimensão aparece como uma marca. */
function dimensionRows(a, ai) {
  const reviewed = new Map((ai?.dimensions || []).map((d) => [d.id, d.score]));
  return html`<ul class="code-dims">${a.dimensions.map((d) => {
    const other = reviewed.get(d.id);
    return html`<li class="code-dim ${scoreTone(d.score)}">
      <span class="code-dim-name">${d.label}</span>
      <span class="code-dim-bar" role="img" aria-label="${d.label}: ${d.score == null ? 'não medido' : `${d.score} de 100`}${other != null ? `; revisão da IA: ${other}` : ''}">${d.score != null ? html`<i style="width:${String(d.score)}%"></i>` : ''}${other != null ? html`<b class="code-dim-ai" style="left:${String(other)}%" title="Revisão da IA: ${String(other)}"></b>` : ''}</span>
      <span class="code-dim-score">${d.score == null ? '—' : String(d.score)}</span>
      <span class="code-dim-detail">${d.detail}</span>
    </li>`;
  })}</ul>`;
}

/** Os achados, do mais grave ao menos, com o link para a linha no GitHub e "＋ Tarefa" (source: 'a' análise, 'ai' revisão). */
function findingsList(findings, source, fullName, ref) {
  // Na tela, a correção cita só o nome do arquivo (o caminho inteiro está no link); a tarefa criada leva o caminho.
  const shortFix = (f) => (f.file ? f.fix.split(f.file).join(f.file.split('/').pop()) : f.fix);
  return html`<ul class="findings">${findings.map(
    (f, index) => html`<li class="finding is-${f.severity}">
      <span class="finding-sev">${SEVERITY_LABELS[f.severity] || f.severity}</span>
      <div class="finding-body">
        <p>${f.text}</p>
        ${f.fix ? html`<p class="finding-fix">${shortFix(f)}</p>` : ''}
        <div class="finding-foot">
          ${f.file ? html`<a class="finding-where" href="${blobUrl(fullName, ref, f)}" target="_blank" rel="noopener noreferrer" title="Abrir no GitHub: ${f.file}${f.line ? `:${f.line}` : ''}">${f.file}${f.line ? `:${f.line}` : ''}</a>` : ''}
          <button class="btn btn-sm btn-ghost finding-task" type="button" data-p="finding-task" data-finding="${source}:${String(index)}" title="Cria uma tarefa no projeto com a correção">＋ Tarefa</button>
        </div>
      </div>
    </li>`,
  )}</ul>`;
}

function metricsLine(m) {
  return [
    m.sourceFiles != null ? `${m.sampledFiles ?? 0} de ${plural(m.sourceFiles, 'arquivo de código lido', 'arquivos de código lidos')}` : '',
    m.estimatedLines ? `~${m.estimatedLines.toLocaleString('pt-BR')} linhas` : '',
    m.functions ? plural(m.functions, 'função', 'funções') : '',
    m.testFiles ? plural(m.testFiles, 'arquivo de teste', 'arquivos de teste') : '',
  ]
    .filter(Boolean)
    .join(' · ');
}

/** A nota do código nas análises (uma por dia), com a variação desde a primeira. */
function historyLine(history = []) {
  if (history.length < 2) return '';
  const delta = history.at(-1).score - history[0].score;
  const tone = delta > 0 ? 'is-up' : delta < 0 ? 'is-down' : 'is-same';
  return html`<div class="code-trend" title="A nota do código em cada análise (uma por dia)">${sparkline(history, { width: 110, label: `Nota do código nas análises: ${history.map((h) => h.score).join(', ')}` })}<span class="small delta ${tone}">${delta > 0 ? `▲ ${delta}` : delta < 0 ? `▼ ${-delta}` : 'igual'} desde ${formatDate(history[0].at)}</span></div>`;
}

function reviewSection(p, open) {
  const ai = p.repo?.ai;
  if (!ai) return '';
  const fullName = repoOfProject(p);
  return html`<details class="repo-ai" ${open ? 'open' : ''}>
    <summary>✨ Revisão ${reviewer(ai.provider)} · ${relativeTime(ai.at)}${ai.score != null ? html` <span class="code-score is-mini ${scoreTone(ai.score)}">${String(ai.score)}</span>` : ''}</summary>
    ${ai.summary ? html`<p class="repo-ai-summary">${ai.summary}</p>` : ''}
    ${ai.report ? html`<p class="small faint">📄 Relatório completo no workspace: <span class="mono">${ai.report}</span></p>` : ''}
    ${ai.findings.length ? html`<h4 class="repo-sub">Achados da revisão</h4>${findingsList(ai.findings, 'ai', fullName, p.repo.analysis?.ref)}` : ''}
    <div class="markdown">${raw(renderMarkdown(reviewMarkdown(ai.text)))}</div>
  </details>`;
}

/** Os botões do painel do código e, com uma revisão em andamento no navegador ao lado, a etapa dela. */
function repoActions(p, job) {
  const main = providerOf(store.settings().aiProvider);
  const other = providerOf(main.id === 'claude' ? 'chatgpt' : 'claude');
  return html`
    <div class="row row-wrap repo-actions">
      <button class="btn btn-sm" type="button" data-p="repo-analyze" title="Lê o código no GitHub de novo e mede tudo outra vez">${p.repo?.analysis ? '↻ Reanalisar' : '🔎 Analisar o código'}</button>
      <button class="btn btn-sm btn-ai" type="button" data-p="repo-ai" data-provider="${main.id}" ${job ? 'disabled' : ''} title="Manda as medidas, os achados e trechos do código para o ${main.name} no navegador ao lado e guarda a revisão aqui">✨ Revisar com ${main.name}</button>
      <button class="btn btn-sm btn-ai" type="button" data-p="repo-ai" data-provider="${other.id}" ${job ? 'disabled' : ''} title="Revisar com o ${other.name}">${other.name}</button>
      <button class="btn btn-sm btn-ghost" type="button" data-p="repo-paste" title="Cole a revisão copiada de qualquer IA">📋 Colar a revisão</button>
    </div>
    ${job
      ? html`<div class="tldr-job" role="status"><span class="spinner" aria-hidden="true"></span><span class="grow">${job.text}</span><span class="tldr-job-actions">${job.canTake ? html`<button class="btn btn-sm btn-primary" type="button" data-p="repo-take" title="Usa o que a IA já escreveu no navegador ao lado">✓ Usar a resposta</button>` : ''}<button class="btn btn-sm btn-ghost" type="button" data-p="repo-cancel">Cancelar</button></span></div>`
      : ''}`;
}

/**
 * 🧪 Análise do código do repositório: a nota (0 a 100) e a evolução dela, as linguagens e a stack, as oito dimensões,
 * os achados e a revisão da IA. A análise antiga (só a vitrine do repositório) pede para analisar de novo.
 */
function repoPanel(p, { reviewOpen = true } = {}) {
  const fullName = repoOfProject(p);
  if (!fullName) return '';
  const a = p.repo?.analysis;
  const code = codeAnalysis(p);
  const where = html`<p class="small repo-where"><a href="${p.repoUrl || `https://github.com/${fullName}`}" target="_blank" rel="noopener noreferrer">${fullName}</a>${p.repo?.private ? ' 🔒' : ''}${a ? ` · analisado ${relativeTime(p.repo.analyzedAt)}` : ''}${code?.ref ? ` · ${code.ref}` : ''}</p>`;
  const head = html`<header class="panel-head"><h2>🧪 Análise do código</h2>${code ? html`<span class="code-score ${scoreTone(code.score)}" title="${code.score == null ? 'Pouco código para dar nota' : 'Nota do código: média ponderada das dimensões medidas'}">${code.score == null ? '—' : String(code.score)}</span>` : ''}</header>`;
  const tail = html`<div id="p-repo-actions"></div>${reviewSection(p, reviewOpen)}`;
  if (!a) return html`<section class="panel repo-panel">${head}${where}<p class="small muted">Ainda sem a análise do código.</p>${tail}</section>`;
  if (!code) {
    return html`<section class="panel repo-panel">${head}${where}
      <p class="callout small">Esta é a análise antiga, que só conferia README, licença, CI e afins. ↻ Reanalisar mede o código em si: organização, funções, complexidade, duplicação, erros, segurança, legibilidade e testes.</p>
      ${languagesBlock(a)}${tail}</section>`;
  }
  return html`<section class="panel repo-panel">
    ${head}
    ${where}
    ${code.lowConfidence ? html`<p class="small faint">Pouco código lido: as medidas têm confiança baixa.</p>` : ''}
    <p class="repo-summary">${code.summary}</p>
    ${historyLine(p.repo.history)}
    ${languagesBlock(code)}
    ${dimensionRows(code, p.repo.ai)}
    <p class="small muted">${metricsLine(code.metrics)}</p>
    ${code.findings.length
      ? html`<details class="code-findings"><summary>Achados <span class="d-count">${String(code.findings.length)}</span></summary>${findingsList(code.findings, 'a', fullName, code.ref)}</details>`
      : html`<p class="small muted">Nenhum achado nas verificações automáticas.</p>`}
    ${tail}
  </section>`;
}

/**
 * 🎯 Para estudar: os achados da análise (e da revisão da IA) agrupados por tema, cada tema com os estudos e aulas da
 * biblioteca que tratam dele. Sem nada na biblioteca, dá para anotar o tema como tópico para pesquisar.
 */
/**
 * ⚡ Ações no repositório, pedidas aqui ou no celular: reanalisar o código, puxar o repositório e a análise do Claude
 * Code (read-only, no clone deste PC), que gera a nota da IA e um relatório .md no workspace. O pedido do celular
 * chega pela sincronização e roda com a Sinapse aberta neste PC (project-jobs.js).
 */
function requestsPanel(p) {
  if (!repoOfProject(p)) return '';
  const rows = Object.entries(REQUEST_KINDS).map(([kind, info]) => {
    const request = p.requests?.[kind];
    const busy = isRunning(p.id, kind);
    const stage = kind === 'claude' && busy ? claudeStage(p.id) : '';
    const state = busy ? 'running' : request?.state || '';
    const text = busy ? `rodando${stage ? `: ${stage}` : '…'}` : describeRequest(request);
    const when = request && !busy ? relativeTime(request.doneAt || request.at) : '';
    return html`<li class="p-request is-${state || 'idle'}">
      <button class="btn btn-sm${kind === 'claude' ? ' btn-ai' : ''}" type="button" data-request="${kind}" ${busy ? 'disabled' : ''} title="${info.hint || info.label}">${info.icon} ${info.label}</button>
      ${text ? html`<span class="small ${state === 'error' ? 'p-request-error' : 'muted'}">${busy ? html`<span class="spinner" aria-hidden="true"></span> ` : ''}${text}${when ? html` <span class="faint">· ${when}</span>` : ''}</span>` : ''}
    </li>`;
  });
  return html`<section class="panel p-requests">
    <header class="panel-head"><h2>⚡ Ações no repositório</h2></header>
    <ul class="p-request-list">${rows}</ul>
    <p class="small faint">Pelo celular também dá para pedir: o pedido chega pela sincronização e roda aqui, com a Sinapse aberta. A análise do Claude Code só lê o código e salva um .md em analises/ no workspace.</p>
  </section>`;
}

function practicePanel(p) {
  const findings = [...(codeAnalysis(p)?.findings || []), ...(p.repo?.ai?.findings || [])];
  const groups = themesOfFindings(findings).slice(0, 5);
  if (!groups.length) return '';
  const pool = { items: store.allItems(), lessons: allLessons() };
  const linked = new Set(p.itemIds);
  const row = (s) => {
    const href = s.kind === 'lesson' ? `#/aula/${s.id}` : `#/item/${s.id}`;
    const link = s.kind === 'item' && !linked.has(s.id) ? html`<button class="icon-btn" type="button" data-p="practice-link" data-item="${s.id}" title="Vincular este estudo ao projeto">⊕</button>` : '';
    return html`<li><a href="${href}"><span aria-hidden="true">${s.kind === 'lesson' ? '🧭' : '📄'}</span> ${s.title}</a>${s.kind === 'lesson' ? html`<span class="practice-kind">aula</span>` : ''}${link}</li>`;
  };
  return html`<section class="panel practice-panel">
    <header class="panel-head"><h2>🎯 Para estudar</h2></header>
    <p class="small muted">O que a biblioteca tem sobre os problemas que a análise achou neste código.</p>
    ${groups.map(({ theme, findings: list }) => {
      const studies = studiesForTheme(theme.id, pool);
      return html`<div class="practice-theme">
        <h3>${theme.label} <span class="d-count" title="Achados deste tema">${String(list.length)}</span></h3>
        ${studies.length
          ? html`<ul class="practice-list">${studies.map(row)}</ul>`
          : html`<p class="small muted">Nada na biblioteca sobre isso. <button class="btn btn-sm btn-ghost" type="button" data-p="practice-topic" data-topic="${theme.label}">💡 Anotar para pesquisar</button></p>`}
      </div>`;
    })}
  </section>`;
}

// ---------- repositório no computador (clonar, atualizar, abrir no VS Code) ----------

const hostHint = (error) =>
  needsHost(error)
    ? html`Para clonar, atualizar e abrir no VS Code, instale o host local em <a href="#/config">Configurações → Workspace e Git</a>.`
    : html`Não deu para procurar os clones: ${error.message}`;

function updateButton(where) {
  const busy = isUpdating(where);
  return html`<button class="btn btn-sm" type="button" data-local-act="update" data-path="${where}" ${busy ? 'disabled' : ''} title="git fetch e avanço da main/master só por fast-forward: commits e alterações locais ficam como estão">${busy ? 'Atualizando…' : 'Atualizar'}</button>`;
}
const openButton = (where, primary = false) => html`<button class="btn btn-sm${primary ? ' btn-primary' : ''}" type="button" data-local-act="open" data-path="${where}">Abrir no VS Code</button>`;
const cloneButton = (fullName, primary = false) => {
  const busy = isCloning(fullName);
  return html`<button class="btn btn-sm${primary ? ' btn-primary' : ''}" type="button" data-local-act="clone" data-repo="${fullName}" ${busy ? 'disabled' : ''}>${busy ? 'Clonando…' : 'Clonar…'}</button>`;
};
const resultBadge = (result) => html`<span class="local-result is-${updateTone(result.status)}" title="${describeUpdate(result)}">${result.status}</span>`;

/** Rodapé do cartão: onde está o clone e as ações. Vazio sem GitHub, sem host ou antes da varredura. */
function localFooter(p) {
  const info = localRepo(p);
  if (!info) return '';
  if (!info.local) return html`<span class="local-where faint">Não está no computador</span>${cloneButton(info.fullName)}`;
  const where = info.local.path;
  const result = reposState().results.get(where);
  return html`
    <span class="local-where" title="${fullPath(where)}${info.local.count > 1 ? ` (e mais ${info.local.count - 1} clone(s))` : ''}">📁 ${shortPath(where)}</span>
    ${result ? resultBadge(result) : ''}
    <span class="local-actions">${where === '.' ? '' : updateButton(where)}${openButton(where)}</span>`;
}

/**
 * O botão principal do topo da tela do projeto: "Abrir no VS Code" com o clone no workspace, "Clonar projeto" sem ele.
 * Vazio sem GitHub, sem o host ou antes da varredura (o painel "No computador" explica).
 */
function headLocal(p) {
  const info = localRepo(p);
  if (!info) return '';
  if (info.local) {
    return html`<button class="btn btn-primary" type="button" data-local-act="open" data-path="${info.local.path}" title="Abre ${fullPath(info.local.path)} no VS Code">💻 Abrir no VS Code</button>`;
  }
  const busy = isCloning(info.fullName);
  return html`<button class="btn btn-primary" type="button" data-local-act="clone" data-repo="${info.fullName}" ${busy ? 'disabled' : ''} title="Clona ${info.fullName} numa pasta do workspace">${busy ? 'Clonando…' : '⬇ Clonar projeto'}</button>`;
}

/** Painel "No computador" do projeto; status = { path, data } ou { path, error } do repoStatus. */
function localPanel(p, status) {
  const fullName = repoOfProject(p);
  if (!fullName) return '';
  const { error, results } = reposState();
  const section = (body) => html`<section class="panel local-panel"><header class="panel-head"><h2>💻 No computador</h2></header>${body}</section>`;
  if (error) return section(html`<p class="small muted">${hostHint(error)}</p>`);
  const info = localRepo(p);
  if (!info) return section(html`<p class="small faint">Procurando o clone no workspace…</p>`);
  if (!info.local) return section(html`<p class="small muted">${fullName} ainda não está neste computador.</p><div class="row">${cloneButton(fullName, true)}</div>`);

  const where = info.local.path;
  const data = status?.path === where ? status.data : null;
  const facts = data
    ? [
        data.branch ? `branch ${data.branch}` : 'HEAD destacado',
        data.changes ? `${data.changes} arquivo(s) alterado(s)` : 'sem alterações',
        data.ahead ? `${data.ahead} commit(s) a enviar` : '',
        data.behind ? `${data.behind} commit(s) a receber` : '',
      ].filter(Boolean)
    : [];
  const result = results.get(where);
  return section(html`
    <p class="local-path mono small">${fullPath(where)}</p>
    ${data
      ? html`<p class="small" title="Commits a enviar e a receber contados pelo último fetch">${facts.join(' · ')}</p>
          ${data.last ? html`<p class="small muted">Último commit ${data.last.hash}, ${relativeTime(Date.parse(data.last.date))}: ${truncate(data.last.subject, 90)}</p>` : ''}`
      : html`<p class="small faint">${status?.path === where && status.error ? status.error.message : 'Lendo o estado do clone…'}</p>`}
    ${result ? html`<p class="small">${resultBadge(result)} ${result.detail || (result.branch ? `branch ${result.branch}` : '')}</p>` : ''}
    ${info.local.count > 1 ? html`<p class="small muted">Há ${String(info.local.count)} clones deste repositório no workspace; este é o primeiro encontrado.</p>` : ''}
    ${where === '.' ? html`<p class="small muted">Este projeto é o próprio workspace: ele é atualizado pelo Sincronizar.</p>` : ''}
    <div class="row row-wrap">${openButton(where, true)}${where === '.' ? '' : updateButton(where)}</div>`);
}

export function buildReadme(project) {
  const items = project.itemIds.map(store.getItem).filter(Boolean);
  const lines = [`# ${project.name}`, '', project.description.trim() || '_Descreva o projeto em uma frase._', ''];
  if (project.goal.trim()) lines.push('## Objetivo', '', project.goal.trim(), '');
  const topics = uniqueStrings(items.flatMap((it) => it.subcategories)).slice(0, 15);
  if (topics.length) lines.push('## Tecnologias e conceitos', '', ...topics.map((t) => `- ${t}`), '');
  if (project.tasks.length) lines.push('## Roadmap', '', ...project.tasks.map((t) => `- [${t.done ? 'x' : ' '}] ${t.text}`), '');
  lines.push('## Como executar', '', '```bash', '# descreva aqui como instalar e rodar o projeto', '```', '');
  if (items.length) {
    lines.push('## Referências de estudo', '');
    for (const it of items) {
      const cat = store.category(it.category);
      const title = it.title.replace(/[[\]]/g, '');
      lines.push(`- ${it.url ? `[${title}](${it.url})` : title} (${typeById(it.type).label.toLowerCase()}, ${cat.name})`);
    }
    lines.push('');
  }
  if (project.notes.trim()) lines.push('## Notas', '', project.notes.trim(), '');
  lines.push('---', '', `_Planejado com a Sinapse em ${formatDate(Date.now())}._`, '');
  return lines.join('\n');
}

function githubNewUrl(project) {
  const params = new URLSearchParams({
    name: slugify(project.name, 100) || 'meu-projeto',
    description: truncate((project.description || project.goal || project.name).replace(/\s+/g, ' ').trim(), 340),
    visibility: 'public',
    owner: '@me',
  });
  return `https://github.com/new?${params}`;
}

// ---------- lista ----------

const SCOPES = {
  all: () => true,
  important: (p) => !!p.important,
  study: (p) => isStudyProject(p),
  tasks: (p) => p.tasks.some((t) => !t.done),
  idea: (p) => p.status === 'idea',
  active: (p) => p.status === 'active',
  done: (p) => p.status === 'done',
  cloned: (p) => !!localRepo(p)?.local,
  missing: (p) => localRepo(p)?.local === null,
  warn: (p) => {
    const where = localRepo(p)?.local?.path;
    const result = where && reposState().results.get(where);
    return !!result && updateTone(result.status) !== 'ok';
  },
};

const openTasks = (p) => p.tasks.filter((t) => !t.done).length;

/** As ordens da lista (as mesmas do celular); os importantes (★) ficam sempre no topo. */
const PROJECT_SORTS = {
  commit: { label: 'Último commit', compare: (a, b) => lastCommitOf(b) - lastCommitOf(a) || b.updatedAt - a.updatedAt },
  updated: { label: 'Atualizados por último', compare: (a, b) => b.updatedAt - a.updatedAt },
  score: { label: 'Nota do código', compare: (a, b) => (codeAnalysis(b)?.score ?? -1) - (codeAnalysis(a)?.score ?? -1) || b.updatedAt - a.updatedAt },
  tasks: { label: 'Tarefas abertas', compare: (a, b) => openTasks(b) - openTasks(a) || b.updatedAt - a.updatedAt },
  name: { label: 'Nome', compare: (a, b) => a.name.localeCompare(b.name, 'pt-BR') },
};
const SORT_KEY = 'sinapse:projects-sort';

/** Os números do topo: projetos, em andamento, nota média do código e tarefas abertas. */
function projectStats(projects) {
  const scores = projects.map((p) => codeAnalysis(p)?.score).filter((s) => s != null);
  const mean = scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : null;
  const tile = (icon, value, label, extra = '') => html`<div class="p-stat"><span class="p-stat-icon" aria-hidden="true">${icon}</span><span><b class="${extra}">${value}</b><small>${label}</small></span></div>`;
  return html`${tile('🚀', String(projects.length), 'projetos')}${tile('◐', String(projects.filter((p) => p.status === 'active').length), 'em andamento')}${tile('🧪', mean == null ? '—' : String(mean), 'nota média do código', `code-score-text ${scoreTone(mean)}`)}${tile('☑', String(projects.reduce((n, p) => n + openTasks(p), 0)), 'tarefas abertas')}`;
}

function projectCard(p) {
  const done = p.tasks.filter((t) => t.done).length;
  const cats = uniqueStrings(p.itemIds.map(store.getItem).filter(Boolean).map((it) => it.category));
  const score = codeAnalysis(p)?.score;
  const languages = p.repo?.analysis?.languages || [];
  const commit = lastCommitOf(p);
  const counts = [
    p.itemIds.length ? `📚 ${p.itemIds.length} estudo(s)` : '',
    p.tasks.length ? `☑ ${done}/${p.tasks.length} tarefa(s)` : '',
    languages.slice(0, 3).map((l) => l.name).join(' · '),
  ].filter(Boolean);
  return html`<article class="project-card${p.important ? ' is-important' : ''}">
    <div class="p-card-top">${starButton(p, ' is-card')}<span class="badge badge-${p.status === 'done' ? 'done' : p.status === 'active' ? 'doing' : 'todo'}">${statusLabel(p.status)}</span>${score != null ? html`<span class="code-score is-mini ${scoreTone(score)}" title="Nota da análise do código">🧪 ${String(score)}</span>` : ''}${studyBadge(p)}</div>
    <h3><a class="project-link" href="#/projeto/${p.id}">${p.name}</a></h3>
    <p class="small muted p-card-desc">${truncate(p.description || p.goal || 'Sem descrição ainda.', 180)}</p>
    ${languages.length ? html`<div class="lang-bar is-thin" title="${languages.map((l) => `${l.name} ${l.pct}%`).join(', ')}">${languages.map((l, i) => html`<span style="width:${String(l.pct)}%;background:${LANG_COLORS[i % LANG_COLORS.length]}"></span>`)}</div>` : ''}
    ${counts.length ? html`<div class="small muted p-card-counts">${counts.join(' · ')}</div>` : ''}
    <div class="small faint p-card-when">${commit ? `último commit ${relativeTime(commit)}` : `atualizado ${relativeTime(p.updatedAt)}`}</div>
    ${p.tasks.length ? html`<div class="progress"><span style="width:${String(Math.round((done / p.tasks.length) * 100))}%"></span></div>` : ''}
    ${cats.length ? html`<div class="chips">${cats.slice(0, 3).map((c) => html`<span class="chip chip-cat" style="--cat:${store.category(c).color}">${store.category(c).icon} ${store.category(c).name}</span>`)}${cats.length > 3 ? html`<span class="chip" title="${cats.slice(3).map((c) => store.category(c).name).join(', ')}">+${String(cats.length - 3)}</span>` : ''}</div>` : ''}
    <footer class="project-local" data-local-for="${p.id}">${localFooter(p)}</footer>
  </article>`;
}

export function renderList(view) {
  let query = '';
  let scope = 'all';
  let sort = PROJECT_SORTS[localStorage.getItem(SORT_KEY)] ? localStorage.getItem(SORT_KEY) : 'commit';
  // Lendo o código de todos os projetos (o botão fica desligado).
  let reading = false;
  view.innerHTML = String(html`
    <div class="page">
      <header class="page-head">
        <div>
          <h1>🚀 Projetos</h1>
          <p class="muted">Estudar sem praticar some da memória. Junte estudos em um projeto, planeje com IA, acompanhe as tarefas, gere o README para o GitHub e clone, atualize e abra no VS Code o repositório de cada projeto.</p>
        </div>
        <div class="row row-wrap">
          <button class="btn btn-ghost" type="button" id="p-organize" title="Liga cada projeto aos estudos do mesmo assunto (e arruma descrições e subcategorias), com prévia antes de aplicar">🪄 Ligar aos estudos</button>
          <a class="btn" href="#/github" title="Traz os seus repositórios como projetos, com análise de cada um">🐙 Importar do GitHub</a>
          <button class="btn btn-primary" type="button" id="p-new">＋ Novo projeto</button>
        </div>
      </header>
      <section class="panel rating-panel" id="rating-panel" aria-labelledby="ov-title"></section>
      <div class="p-stats" id="p-stats"></div>
      <div class="toolbar p-toolbar" id="p-toolbar">
        <div class="p-bar">
          <label class="p-search">
            <span class="fi" aria-hidden="true">&#xE721;</span>
            <input type="search" id="p-search" data-slash-search placeholder="Buscar projeto, repositório ou stack  ( / )" aria-label="Buscar projeto, repositório ou stack" autocomplete="off" spellcheck="false" />
          </label>
          <label class="p-sort"><span class="small muted">Ordem</span>
            <select id="p-sort" aria-label="Ordenar projetos">${Object.entries(PROJECT_SORTS).map(([id, s]) => html`<option value="${id}">${s.label}</option>`)}</select>
          </label>
          <span class="p-count" id="p-count" role="status"></span>
          <button class="btn btn-sm p-read" type="button" id="p-read-all" title="Lê o código de todos os projetos da lista no GitHub e mede cada um (organização, funções, erros, segurança…)">🔎 Ler todos</button>
          <button class="btn btn-sm p-update" type="button" id="p-update-all" title="git pull (só fast-forward) em todos os projetos clonados da lista, e a data do último commit de cada um">⤓ Atualizar todos</button>
        </div>
        <div class="pills p-filters" id="p-scope" role="group" aria-label="Filtros"></div>
        <div class="p-local" id="p-local-line"></div>
      </div>
      <div id="p-grid"></div>
    </div>`);
  const grid = view.querySelector('#p-grid');
  const unmountRating = mountRatingPanel(view.querySelector('#rating-panel'));
  // Os importantes (★) primeiro; dentro de cada grupo, o mais mexido antes.
  const all = () => store.allProjects().sort((a, b) => (b.important ? 1 : 0) - (a.important ? 1 : 0) || PROJECT_SORTS[sort].compare(a, b));
  // Cada palavra da busca precisa aparecer no nome, no repositório, na descrição, nas linguagens ou na stack.
  const haystack = (p) => normalizeText(`${p.name} ${repoOfProject(p)} ${p.description} ${(p.repo?.analysis?.languages || []).map((l) => l.name).join(' ')} ${(p.repo?.analysis?.stack || []).join(' ')}`);
  const matches = (p) => {
    if (!SCOPES[scope](p)) return false;
    if (!query) return true;
    const hay = haystack(p);
    return query.split(/\s+/).every((word) => hay.includes(word));
  };

  const drawToolbar = () => {
    const projects = all();
    const { scan, error, scanning } = reposState();
    view.querySelector('#p-toolbar').hidden = !projects.length;
    if (!scan && ['cloned', 'missing', 'warn'].includes(scope)) scope = 'all';
    const counts = Object.fromEntries(Object.entries(SCOPES).map(([id, test]) => [id, projects.filter(test).length]));
    const pills = [
      ['all', 'Todos'],
      ['important', '★ Importantes'],
      ['study', '📚 Para estudar'],
      ['tasks', '☑ Com tarefas'],
      ['idea', '💡 Ideia'],
      ['active', '◐ Em andamento'],
      ['done', '✓ Concluído'],
      ...(scan ? [['cloned', '📁 Clonados'], ['missing', 'Não clonados']] : []),
      ['warn', '⚠ Com aviso'],
    ].filter(([id]) => id === 'all' || id === scope || counts[id]);
    view.querySelector('#p-stats').innerHTML = String(projects.length ? projectStats(projects) : '');
    view.querySelector('#p-sort').value = sort;
    view.querySelector('#p-scope').innerHTML = String(html`${pills.map(([id, label]) => html`<button class="pill${id === scope ? ' is-on' : ''}" type="button" data-scope="${id}">${label} <em>${String(counts[id])}</em></button>`)}`);
    view.querySelector('#p-count').textContent = query ? `${projects.filter(matches).length} de ${counts[scope]}` : '';
    view.querySelector('#p-update-all').hidden = !scan || !counts.cloned;
    const readable = projects.filter(matches).filter((p) => repoOfProject(p));
    const readAll = view.querySelector('#p-read-all');
    readAll.hidden = !readable.length;
    readAll.disabled = reading;
    readAll.textContent = reading ? '🔎 Lendo…' : `🔎 Ler todos (${readable.length})`;
    view.querySelector('#p-local-line').innerHTML = String(
      error
        ? html`<span class="p-local-text">${hostHint(error)}</span>`
        : scan
          ? html`<span class="p-local-text" title="Clones procurados em ${scan.workspace}">${String(counts.cloned)} de ${String(counts.cloned + counts.missing)} projetos do GitHub estão neste computador, em <span class="mono">${scan.workspace}</span></span><button class="btn btn-ghost btn-sm" type="button" data-local-act="rescan" ${scanning ? 'disabled' : ''} title="Procura os clones de novo (por exemplo, depois de clonar fora da Sinapse)">↻ Procurar de novo</button>`
          : html`<span class="p-local-text">Procurando os clones no workspace…</span>`,
    );
  };
  const drawGrid = () => {
    const projects = all();
    const shown = projects.filter(matches);
    grid.innerHTML = String(
      !projects.length
        ? emptyState({
            icon: '🚀',
            title: 'Nenhum projeto ainda',
            text: 'Crie um projeto aqui, importe os seus repositórios do GitHub, ou junte estudos pela biblioteca (selecione estudos → Criar projeto) ou pela tela de um estudo (Detalhes → Criar projeto).',
          })
        : shown.length
          ? html`<div class="project-grid">${shown.map(projectCard)}</div>`
          : html`<p class="muted">Nenhum projeto com esse filtro.</p>`,
    );
    drawToolbar();
  };
  // Só os rodapés mudam quando um clone termina ou uma atualização volta: o resto da grade fica como está.
  const drawFooters = () => {
    for (const footer of grid.querySelectorAll('[data-local-for]')) {
      const p = store.getProject(footer.dataset.localFor);
      if (p) footer.innerHTML = String(localFooter(p));
    }
    drawToolbar();
  };
  drawGrid();
  const offActivity = onActivityChange(drawGrid);
  refreshPushed({ maxAge: 10 * 60 * 1000 }).catch(() => null);
  let scanned = !!reposState().scan;
  scanRepos({ fresh: true });

  /** Lê o código de todos os projetos da lista com repositório: só os que faltam ou todos, a escolha é de quem clica. */
  const readAll = async () => {
    const list = all().filter(matches).filter((p) => repoOfProject(p));
    if (!list.length || reading) return;
    const missing = list.filter((p) => !hasCodeAnalysis(p));
    const choice = await openDialog({
      title: 'Ler o código dos projetos',
      body: html`<p class="dialog-text">A Sinapse baixa uma amostra do código de cada projeto no GitHub e mede tudo (organização, funções, complexidade, duplicação, erros, segurança, legibilidade e testes). Leva uns segundos por projeto; dá para parar no meio, e o que já foi lido fica salvo.</p>
        <p class="dialog-text"><b>${String(list.length)}</b> projeto(s) na lista, <b>${String(missing.length)}</b> ainda sem a leitura atual.</p>`,
      actions: [
        { label: 'Cancelar', value: null },
        ...(missing.length && missing.length < list.length ? [{ label: `Só os ${missing.length} sem leitura`, value: 'missing' }] : []),
        { label: missing.length === list.length ? `Ler os ${list.length}` : `Reler os ${list.length}`, value: 'all', primary: true },
      ],
    });
    if (!choice) return;
    const ids = (choice === 'missing' ? missing : list).map((p) => p.id);
    const job = { cancelled: false };
    const working = toast(`Lendo 0 de ${ids.length}…`, { timeout: 0, action: { label: 'Parar', onClick: () => (job.cancelled = true) } });
    reading = true;
    drawToolbar();
    try {
      const result = await analyzeMany(ids, {
        job,
        onProgress: (count, of, name) => (working.querySelector('.grow').textContent = `Lendo ${count} de ${of}: ${name}…`),
      });
      const scored = result.scores.filter((s) => s.after != null);
      const mean = scored.length ? Math.round(scored.reduce((sum, s) => sum + s.after, 0) / scored.length) : null;
      const failedText = result.failed.length ? ` ${result.failed.length} falhou(aram): ${result.failed.slice(0, 3).map((f) => `${f.name} (${f.error})`).join('; ')}${result.failed.length > 3 ? '…' : ''}.` : '';
      toast(`${job.cancelled ? `Parado em ${result.done} de ${result.total}.` : `${result.total - result.failed.length} de ${result.total} projeto(s) lido(s).`}${mean != null ? ` Nota média do código: ${mean}.` : ''}${failedText}`, {
        type: result.failed.length ? 'error' : 'ok',
        timeout: result.failed.length ? 0 : 9000,
      });
    } catch (error) {
      toast(error.message, { type: 'error', timeout: 9000 });
    } finally {
      working.remove();
      reading = false;
      drawToolbar();
    }
  };

  const updateAll = async (button) => {
    const at = Date.now();
    const listed = all().filter(matches);
    const paths = clonedPaths(listed);
    if (!paths.length) {
      toast('Nenhum projeto clonado nesta lista.');
      return;
    }
    const ok = await confirmDialog(
      `Atualizar ${paths.length} clone(s)? Em cada um: git fetch e avanço da main/master só por fast-forward. Branch com commits locais, rebase em andamento ou alteração que seria sobrescrita fica como está.`,
      { title: 'Atualizar todos', okLabel: 'Atualizar' },
    );
    if (!ok) return;
    const job = { cancelled: false };
    const working = toast(`Atualizando 0 de ${paths.length}…`, { timeout: 0, action: { label: 'Parar', onClick: () => (job.cancelled = true) } });
    button.disabled = true;
    try {
      await refreshPushed().catch(() => null);
      const { counts, results, done, total } = await updateMany(paths, (count, of) => (working.querySelector('.grow').textContent = `Atualizando ${count} de ${of}…`), job);
      const summary = UPDATE_STATUSES.filter((status) => counts[status]).map((status) => `${status}: ${counts[status]}`).join(' · ');
      // A lista inteira atendida também responde ao pedido do celular.
      if (done === total && listed.length === all().length) await savePull({ at, state: 'done', ...pullSummary(results, UPDATE_STATUSES, OK_STATUSES) });
      const warnings = (counts.Falha || 0) + (counts.Divergente || 0) + (counts.Ignorado || 0) + (counts['À frente'] || 0);
      toast(`${done < total ? `Parado em ${done} de ${total}` : `${total} clone(s) conferido(s)`}. ${summary}`, {
        type: counts.Falha || counts.Divergente ? 'error' : 'ok',
        timeout: warnings ? 0 : 9000,
        action: warnings ? { label: 'Ver avisos', onClick: () => setScope('warn') } : null,
      });
    } finally {
      working.remove();
      button.disabled = false;
    }
  };
  const setScope = (next) => {
    scope = next;
    drawGrid();
  };

  const onClick = async (e) => {
    const star = e.target.closest('[data-star]');
    if (star) {
      e.preventDefault();
      await toggleImportant(star.dataset.star);
      return;
    }
    const local = e.target.closest('[data-local-act]');
    if (local) {
      runLocalAction(local);
      return;
    }
    const scopeButton = e.target.closest('[data-scope]');
    if (scopeButton) {
      setScope(scopeButton.dataset.scope);
      return;
    }
    if (e.target.closest('#p-organize')) {
      await openOrganizer();
      return;
    }
    if (e.target.closest('#p-read-all')) {
      await readAll();
      return;
    }
    const updateButtonEl = e.target.closest('#p-update-all');
    if (updateButtonEl) {
      await updateAll(updateButtonEl);
      return;
    }
    if (!e.target.closest('#p-new')) return;
    const name = await promptDialog({ title: 'Novo projeto', label: 'Nome do projeto', placeholder: 'Ex.: API de tarefas com Clean Architecture', okLabel: 'Criar' });
    if (!name?.trim()) return;
    const project = await store.saveProject(createProject({ name: name.trim() }));
    location.hash = `#/projeto/${project.id}`;
  };
  const search = debounce((value) => {
    query = normalizeText(value.trim());
    drawGrid();
  }, 150);
  const onInput = (e) => {
    if (e.target.id === 'p-search') search(e.target.value);
  };
  const onChange = (e) => {
    if (e.target.id !== 'p-sort' || !PROJECT_SORTS[e.target.value]) return;
    sort = e.target.value;
    localStorage.setItem(SORT_KEY, sort);
    drawGrid();
  };
  // Esc na busca limpa o que foi digitado (e mostra todos de novo).
  const onKeydown = (e) => {
    if (e.target.id !== 'p-search' || e.key !== 'Escape' || !e.target.value) return;
    e.preventDefault();
    e.target.value = '';
    search('');
    search.flush();
  };
  view.addEventListener('click', onClick);
  view.addEventListener('input', onInput);
  view.addEventListener('change', onChange);
  view.addEventListener('keydown', onKeydown);
  const unsubscribe = store.subscribe((change) => {
    if (change.projects.length || change.items.length) drawGrid();
  });
  // A primeira varredura muda o filtro e a contagem; as seguintes (clone, atualização) só os rodapés.
  const offRepos = onReposChange(() => {
    if (!scanned && reposState().scan) {
      scanned = true;
      drawGrid();
    } else {
      drawFooters();
    }
  });
  return () => {
    view.removeEventListener('click', onClick);
    view.removeEventListener('input', onInput);
    view.removeEventListener('change', onChange);
    view.removeEventListener('keydown', onKeydown);
    search.cancel();
    unsubscribe();
    offRepos();
    offActivity();
    unmountRating();
  };
}

// ---------- detalhe ----------

export function renderDetail(view, route) {
  const id = route.id;
  if (!store.getProject(id)) {
    view.innerHTML = String(emptyState({ icon: '🔎', title: 'Projeto não encontrado', actions: html`<a class="btn" href="#/projetos">Ver projetos</a>` }));
    return () => {};
  }
  let notesMode = store.getProject(id).notes.trim() ? 'preview' : 'edit';
  const project = () => store.getProject(id);
  const save = (patch, origin = 'project-form') => store.updateProject(id, patch, origin);
  const savers = Object.fromEntries(['description', 'goal', 'notes'].map((field) => [field, debounce((value) => save({ [field]: value }), 600)]));
  const saveText = {
    schedule: (field, value) => savers[field](value),
    flush: () => Object.values(savers).forEach((saver) => saver.flush()),
  };

  const drawTasks = () => {
    const p = project();
    view.querySelector('#p-tasks').innerHTML = p.tasks.length
      ? String(html`${p.tasks.map((t) => html`<li class="${t.done ? 'is-done' : ''}"><label class="check"><input type="checkbox" data-task="${t.id}" ${t.done ? 'checked' : ''} /> <span>${t.text}</span></label><button class="icon-btn" type="button" data-task-rm="${t.id}" title="Remover">×</button></li>`)}`)
      : '<li class="muted small">Quebre o projeto em passos pequenos: um por sessão de foco.</li>';
  };
  const drawRepo = () => {
    view.querySelector('#p-repo-panel').innerHTML = String(repoPanel(project(), { reviewOpen }));
    drawRepoActions();
    drawPractice();
    drawRequests();
    drawHead();
  };
  const drawHead = () => {
    const p = project();
    view.querySelector('#p-star').innerHTML = String(starButton(p, ' is-big'));
    view.querySelector('#p-study-badge').innerHTML = String(studyBadge(p));
  };
  const drawRequests = () => {
    const slot = view.querySelector('#p-requests-panel');
    if (slot && project()) slot.innerHTML = String(requestsPanel(project()));
  };
  // Os botões e a etapa da revisão mudam sozinhos (o pedido anda no navegador ao lado): o resto do painel fica.
  const drawRepoActions = () => {
    const slot = view.querySelector('#p-repo-actions');
    if (slot) slot.innerHTML = String(repoActions(project(), repoReviewJob(id)));
  };
  let reviewOpen = true;
  // Estado do clone (git status, sem rede), relido ao abrir, ao achar o clone e depois de atualizar.
  let localStatus = null;
  let loadingStatus = '';
  let alive = true;
  const drawLocal = () => {
    if (!alive) return;
    const p = project();
    view.querySelector('#p-local-panel').innerHTML = String(localPanel(p, localStatus));
    view.querySelector('#p-head-local').innerHTML = String(headLocal(p));
    // Com o repositório já no GitHub, criar outro não faz sentido: o principal passa a ser clonar ou abrir.
    view.querySelector('#p-github').hidden = !!repoOfProject(p);
  };
  const loadLocalStatus = async () => {
    const where = localRepo(project())?.local?.path;
    if (!where || loadingStatus === where) return;
    loadingStatus = where;
    try {
      localStatus = { path: where, data: await call('repoStatus', { path: where }) };
    } catch (error) {
      localStatus = { path: where, error };
    } finally {
      loadingStatus = '';
    }
    if (project()) drawLocal();
  };
  /** Redesenha o painel e lê o estado quando o clone é outro (achado agora, recém-clonado ou repositório trocado). */
  const refreshLocal = () => {
    drawLocal();
    const where = localRepo(project())?.local?.path;
    if (where && localStatus?.path !== where) loadLocalStatus();
  };
  const drawPractice = () => {
    const slot = view.querySelector('#p-practice-panel');
    if (slot && project()) slot.innerHTML = String(practicePanel(project()));
    drawTabs();
  };
  // A análise e o "Para estudar" dividem uma caixa larga, com abas (a escolhida fica para os próximos projetos).
  let tab = localStorage.getItem('sinapse:project-tab') === 'study' ? 'study' : 'code';
  const drawTabs = () => {
    const box = view.querySelector('#p-insights');
    if (!box || !project()) return;
    const p = project();
    const has = { code: !!view.querySelector('#p-repo-panel').innerHTML.trim(), study: !!view.querySelector('#p-practice-panel').innerHTML.trim() };
    box.hidden = !has.code && !has.study;
    const active = has[tab] ? tab : has.code ? 'code' : 'study';
    const score = codeAnalysis(p)?.score;
    view.querySelector('#p-tab-code').textContent = score != null ? String(score) : '';
    view.querySelector('#p-tab-code').className = score != null ? `code-score is-mini ${scoreTone(score)}` : '';
    const themes = projectThemes(p).length;
    view.querySelector('#p-tab-study').textContent = themes ? String(themes) : '';
    for (const button of box.querySelectorAll('[data-tab]')) {
      button.hidden = !has[button.dataset.tab];
      button.classList.toggle('is-on', button.dataset.tab === active);
      button.setAttribute('aria-selected', String(button.dataset.tab === active));
    }
    for (const pane of box.querySelectorAll('[data-pane]')) pane.hidden = pane.dataset.pane !== active;
  };
  const drawItems = () => {
    const items = project().itemIds.map(store.getItem).filter(Boolean);
    view.querySelector('#p-items').innerHTML = items.length
      ? String(html`${items.map((it) => miniRow(it, { extraActions: html`<button class="icon-btn" type="button" data-unlink-item="${it.id}" title="Desvincular do projeto">⊖</button>` }))}`)
      : String(emptyState({ icon: '📚', title: 'Nenhum estudo vinculado', text: 'Vincule os vídeos, artigos e cursos que embasam este projeto.' }));
  };
  const drawNotes = () => {
    const box = view.querySelector('#p-notes-box');
    const p = project();
    box.querySelector('#p-notes').hidden = notesMode !== 'edit';
    const preview = box.querySelector('#p-notes-preview');
    preview.hidden = notesMode !== 'preview';
    if (notesMode === 'preview') preview.innerHTML = p.notes.trim() ? renderMarkdown(p.notes, { resolveWiki: (t) => store.resolveItemRef(t) }) : '<p class="muted">Sem notas.</p>';
    box.querySelectorAll('[data-notes-mode]').forEach((b) => b.classList.toggle('is-on', b.dataset.notesMode === notesMode));
  };

  const p = project();
  view.innerHTML = String(html`
    <div class="page project-page">
      <header class="page-head">
        <div class="grow">
          <a class="small" href="#/projetos">← Projetos</a>
          <div class="row p-title-row"><span id="p-star"></span><input type="text" class="title-input big" id="p-name" value="${p.name}" aria-label="Nome do projeto" /><span id="p-study-badge"></span></div>
        </div>
        <div class="row row-wrap">
          <button class="btn btn-ai" type="button" data-p="plan" data-provider="claude" title="Abre o Claude com o projeto e os estudos vinculados">✨ Planejar com Claude</button>
          <button class="btn btn-ai" type="button" data-p="plan" data-provider="chatgpt">✨ ChatGPT</button>
          <button class="btn" type="button" data-p="readme-download">📄 Baixar README.md</button>
          <button class="btn" type="button" data-p="readme-copy">📋 Copiar README</button>
          <button class="btn btn-primary" type="button" id="p-github" data-p="github" title="Abre o GitHub com nome e descrição preenchidos">🐙 Criar repositório</button>
          <span class="row" id="p-head-local"></span>
        </div>
      </header>
      <div class="project-body">
        <section class="panel">
          <div class="field-grid">
            <div class="field">
              <label for="p-status">Status</label>
              <select id="p-status">${PROJECT_STATUSES.map((s) => html`<option value="${s.id}" ${s.id === p.status ? 'selected' : ''}>${s.label}</option>`)}</select>
            </div>
            <div class="field">
              <label for="p-repo">Repositório no GitHub</label>
              <div class="row">
                <input type="url" id="p-repo" placeholder="https://github.com/voce/projeto" value="${p.repoUrl}" />
                <button class="btn btn-sm" type="button" data-p="open-repo" title="Abrir repositório">↗</button>
              </div>
            </div>
          </div>
          <div class="field"><label for="p-desc">Descrição curta (vai para o GitHub)</label><textarea id="p-desc" rows="2">${p.description}</textarea></div>
          <div class="field"><label for="p-goal">Objetivo: o que você quer aprender ou demonstrar</label><textarea id="p-goal" rows="3">${p.goal}</textarea></div>

          <h3 class="section-title">☑ Tarefas</h3>
          <ul class="lessons" id="p-tasks"></ul>
          <form class="row" id="p-task-form">
            <input type="text" id="p-task-new" placeholder="Nova tarefa (ex.: modelar as entidades, criar o endpoint de cadastro)" />
            <button class="btn" type="submit">Adicionar</button>
          </form>

          <h3 class="section-title">📝 Notas do projeto</h3>
          <div class="md-box" id="p-notes-box">
            <div class="md-toolbar">
              <span class="small faint">Markdown · [[ ]] liga a um estudo</span>
              <span class="spacer"></span>
              <button type="button" data-notes-mode="edit" title="Editar">✎</button>
              <button type="button" data-notes-mode="preview" title="Visualizar">👁</button>
            </div>
            <textarea class="md-editor" id="p-notes" rows="6" placeholder="Decisões, arquitetura, links úteis, aprendizados…">${p.notes}</textarea>
            <div class="md-preview markdown" id="p-notes-preview"></div>
          </div>
        </section>
        <div class="project-side">
          <div id="p-requests-panel"></div>
          <div id="p-local-panel"></div>
          <section class="panel">
            <header class="panel-head"><h2>📚 Estudos de referência</h2><button class="btn btn-sm" type="button" data-p="add-items">＋ Vincular estudos</button></header>
            <div class="mini-list" id="p-items"></div>
            <p class="small muted">A IA usa os resumos e as notas destes estudos para planejar o projeto, e o README lista todos como referência.</p>
          </section>
        </div>
      </div>
      <section class="panel p-insights" id="p-insights" hidden>
        <div class="p-tabs" role="tablist" aria-label="Código e estudo">
          <button class="p-tab" type="button" role="tab" data-tab="code">🧪 Análise do código <em id="p-tab-code"></em></button>
          <button class="p-tab" type="button" role="tab" data-tab="study">🎯 Para estudar <em id="p-tab-study"></em></button>
        </div>
        <div class="p-pane" role="tabpanel" data-pane="code" id="p-repo-panel"></div>
        <div class="p-pane" role="tabpanel" data-pane="study" id="p-practice-panel"></div>
      </section>
      <div class="danger-zone"><button class="btn btn-sm btn-danger" type="button" data-p="delete">Excluir projeto</button></div>
    </div>`);
  drawTasks();
  drawItems();
  drawNotes();
  drawRepo();
  // As aulas do workspace chegam depois (armazenamento): o painel "Para estudar" é refeito com elas.
  loadCatalog().then(() => alive && project() && drawPractice());
  refreshLocal();
  if (repoOfProject(p)) scanRepos();

  const onInput = (e) => {
    const map = { 'p-desc': 'description', 'p-goal': 'goal', 'p-notes': 'notes' };
    if (map[e.target.id]) saveText.schedule(map[e.target.id], e.target.value);
  };
  const onChange = async (e) => {
    const el = e.target;
    if (el.id === 'p-name' && el.value.trim()) await save({ name: el.value.trim() });
    else if (el.id === 'p-status') await save({ status: el.value });
    else if (el.id === 'p-repo') {
      const url = el.value.trim();
      if (url && !isHttpUrl(url)) {
        toast('Informe uma URL começando com https://', { type: 'error' });
        return;
      }
      await save({ repoUrl: url });
    } else if (el.matches('[data-task]')) {
      await save({ tasks: project().tasks.map((t) => (t.id === el.dataset.task ? { ...t, done: el.checked } : t)) });
      drawTasks();
    }
  };
  const onSubmit = async (e) => {
    if (e.target.id !== 'p-task-form') return;
    e.preventDefault();
    const input = view.querySelector('#p-task-new');
    const text = input.value.trim();
    if (!text) return;
    await save({ tasks: [...project().tasks, { id: uid('tsk'), text, done: false }] });
    input.value = '';
    drawTasks();
    input.focus();
  };
  const onClick = async (e) => {
    const t = e.target;
    const local = t.closest('[data-local-act]');
    if (local) {
      const before = localRepo(project())?.local?.path;
      await runLocalAction(local);
      if (local.dataset.localAct === 'update' || !before) loadLocalStatus();
      return;
    }
    const taskRm = t.closest('[data-task-rm]')?.dataset.taskRm;
    if (taskRm) {
      await save({ tasks: project().tasks.filter((x) => x.id !== taskRm) });
      drawTasks();
      return;
    }
    const unlink = t.closest('[data-unlink-item]')?.dataset.unlinkItem;
    if (unlink) {
      await save({ itemIds: project().itemIds.filter((x) => x !== unlink) });
      drawItems();
      return;
    }
    const notesMode2 = t.closest('[data-notes-mode]')?.dataset.notesMode;
    if (notesMode2) {
      saveText.flush();
      notesMode = notesMode2;
      drawNotes();
      if (notesMode === 'edit') view.querySelector('#p-notes').focus();
      return;
    }
    if (t.closest('[data-star]')) {
      await toggleImportant(id);
      return;
    }
    const tabButton = t.closest('[data-tab]');
    if (tabButton) {
      tab = tabButton.dataset.tab;
      localStorage.setItem('sinapse:project-tab', tab);
      drawTabs();
      return;
    }
    const requestKind = t.closest('[data-request]')?.dataset.request;
    if (requestKind) {
      saveText.flush();
      runProjectRequest(id, requestKind);
      return;
    }
    const action = t.closest('[data-p]')?.dataset.p;
    if (!action) return;
    saveText.flush();
    const current = project();
    if (action === 'plan') {
      await runProjectPlan(id, t.closest('[data-p]').dataset.provider);
    } else if (action === 'readme-download') {
      downloadText('README.md', buildReadme(current), 'text/markdown');
    } else if (action === 'readme-copy') {
      await copyText(buildReadme(current));
      toast('README copiado.', { type: 'ok' });
    } else if (action === 'github') {
      await chrome.tabs.create({ url: githubNewUrl(current) });
      toast('Depois de criar o repositório, cole a URL no campo "Repositório" e suba o README gerado.', { timeout: 9000 });
    } else if (action === 'open-repo') {
      if (isHttpUrl(current.repoUrl)) await chrome.tabs.create({ url: current.repoUrl });
      else toast('Preencha a URL do repositório primeiro.');
    } else if (action === 'repo-analyze' || action === 'repo-ai') {
      const button = t.closest('[data-p]');
      const working = action === 'repo-analyze' ? toast('Lendo e analisando o código no GitHub…', { timeout: 0 }) : null;
      button.disabled = true;
      try {
        if (action === 'repo-ai') await runRepoAiAnalysis(id, button.dataset.provider);
        else {
          const score = (await analyzeProjectRepo(id)).repo.analysis.score;
          toast(score != null ? `Análise atualizada: código ${score}/100.` : 'Análise atualizada: pouco código para dar nota.', { type: 'ok' });
        }
      } catch (e) {
        const login = e instanceof GitHubAuthError ? { action: { label: '🐙 Entrar', onClick: () => (location.hash = '#/github') } } : {};
        toast(e.message, { type: 'error', timeout: 9000, ...login });
      } finally {
        working?.remove();
        button.disabled = false;
      }
    } else if (action === 'repo-paste') {
      await pasteRepoReview(id);
    } else if (action === 'repo-take') {
      await takeRepoReviewNow(id);
    } else if (action === 'repo-cancel') {
      cancelRepoReview(id);
    } else if (action === 'finding-task') {
      const [source, index] = t.closest('[data-p]').dataset.finding.split(':');
      const finding = (source === 'ai' ? current.repo?.ai?.findings : current.repo?.analysis?.findings)?.[Number(index)];
      if (!finding) return;
      const added = await addFindingTask(id, finding);
      toast(added ? 'Tarefa criada no projeto.' : 'Essa tarefa já está no projeto.', { type: added ? 'ok' : 'info' });
      drawTasks();
    } else if (action === 'practice-link') {
      await save({ itemIds: uniqueStrings([...project().itemIds, t.closest('[data-p]').dataset.item]) });
      drawItems();
      drawPractice();
    } else if (action === 'practice-topic') {
      await addTopics(t.closest('[data-p]').dataset.topic);
    } else if (action === 'add-items') {
      const ids = await pickItems({ title: 'Vincular estudos ao projeto', exclude: new Set(current.itemIds), okLabel: 'Vincular' });
      if (ids?.length) {
        await save({ itemIds: uniqueStrings([...project().itemIds, ...ids]) });
        drawItems();
      }
    } else if (action === 'delete') {
      if (!(await confirmDialog(`Excluir o projeto "${current.name}"? Os estudos vinculados continuam na biblioteca.`, { okLabel: 'Excluir', danger: true }))) return;
      await store.deleteProject(id);
      location.hash = '#/projetos';
    }
  };
  const onToggle = (e) => {
    if (e.target.classList?.contains('repo-ai')) reviewOpen = e.target.open;
  };
  view.addEventListener('input', onInput);
  view.addEventListener('change', onChange);
  view.addEventListener('submit', onSubmit);
  view.addEventListener('click', onClick);
  view.addEventListener('toggle', onToggle, true);
  const unbind = bindItemActions(view.querySelector('#p-items'));
  const unsubscribe = store.subscribe((change) => {
    if (!project()) {
      if (change.projects.includes(id)) location.hash = '#/projetos';
      return;
    }
    if (change.items.length) {
      drawItems();
      drawPractice();
    }
    if (change.projects.includes(id)) {
      drawRepo();
      refreshLocal();
    }
    if (change.projects.includes(id) && change.origin !== 'project-form') {
      drawTasks();
      drawItems();
    }
  });
  const offRepos = onReposChange(() => project() && refreshLocal());
  const offJobs = onAiJobs(() => alive && project() && drawRepoActions());
  const offRequests = onProjectJobs(() => alive && project() && drawRequests());
  return () => {
    alive = false;
    saveText.flush();
    view.removeEventListener('input', onInput);
    view.removeEventListener('change', onChange);
    view.removeEventListener('submit', onSubmit);
    view.removeEventListener('click', onClick);
    view.removeEventListener('toggle', onToggle, true);
    unbind();
    unsubscribe();
    offRepos();
    offJobs();
    offRequests();
  };
}
