import { html, raw, copyText } from '../../lib/dom.js';
import * as store from '../store.js';
import { miniRow, bindItemActions, emptyState } from '../components.js';
import { PROJECT_STATUSES, createProject } from '../../lib/db.js';
import { renderMarkdown } from '../../lib/markdown.js';
import { slugify, truncate, downloadText, debounce, uid, uniqueStrings, isHttpUrl, formatDate, relativeTime } from '../../lib/util.js';
import { typeById } from '../../lib/taxonomy.js';
import { toast, promptDialog, confirmDialog, pickItems } from '../ui.js';
import { runProjectPlan } from '../actions.js';
import { analyzeProjectRepo, runRepoAiAnalysis, repoOfProject } from '../repos.js';
import { GitHubAuthError } from '../../lib/github.js';

const statusLabel = (id) => PROJECT_STATUSES.find((s) => s.id === id)?.label || 'Ideia';
const scoreClass = (score) => (score >= 7.5 ? 'is-good' : score >= 5 ? 'is-mid' : 'is-low');
const LANG_COLORS = ['#6366f1', '#22c55e', '#f59e0b', '#ef4444', '#06b6d4', '#a855f7'];

function repoPanel(p) {
  const fullName = repoOfProject(p);
  if (!fullName) return '';
  const a = p.repo?.analysis;
  const ai = p.repo?.ai;
  const actions = html`
    <div class="row row-wrap">
      <button class="btn btn-sm" type="button" data-p="repo-analyze" title="Lê o repositório no GitHub de novo e atualiza a análise e as tarefas">${a ? '↻ Reanalisar' : '🔎 Analisar repositório'}</button>
      <button class="btn btn-sm btn-ai" type="button" data-p="repo-ai" data-provider="claude" title="Manda estrutura, README, manifestos e commits para a IA e salva a análise aqui">✨ Aprofundar com Claude</button>
      <button class="btn btn-sm btn-ai" type="button" data-p="repo-ai" data-provider="chatgpt">✨ ChatGPT</button>
    </div>`;
  if (!a) {
    return html`<section class="panel repo-panel"><header class="panel-head"><h2>🔎 Repositório</h2></header><p class="small muted">${fullName}: ainda sem análise.</p>${actions}</section>`;
  }
  const s = a.stats;
  const stats = [
    `${s.files ?? '?'} arquivo(s)${s.truncated ? '+' : ''}`,
    `${s.commits90d ?? 0} commit(s) em 90 dias`,
    s.authors ? `${s.authors} autor(es)` : '',
    s.stars ? `★ ${s.stars}` : '',
    s.openIssues ? `${s.openIssues} issue(s)/PR(s) abertos` : '',
  ].filter(Boolean);
  return html`
    <section class="panel repo-panel">
      <header class="panel-head">
        <h2>🔎 Análise do repositório</h2>
        <span class="repo-score ${scoreClass(a.score)}" title="Boas práticas verificadas, com peso">${String(a.score)}/10</span>
      </header>
      <p class="small"><a href="${p.repoUrl || `https://github.com/${fullName}`}" target="_blank" rel="noopener noreferrer">${fullName}</a>${p.repo.private ? ' 🔒' : ''} · analisado ${relativeTime(p.repo.analyzedAt)}</p>
      <p>${a.summary}</p>
      ${a.languages.length
        ? html`<div class="lang-bar">${a.languages.map((l, i) => html`<span style="width:${String(l.pct)}%;background:${LANG_COLORS[i % LANG_COLORS.length]}" title="${l.name} ${String(l.pct)}%"></span>`)}</div>
          <div class="small muted lang-legend">${a.languages.map((l, i) => html`<span><i style="background:${LANG_COLORS[i % LANG_COLORS.length]}"></i>${l.name} ${String(l.pct)}%</span>`)}</div>`
        : ''}
      ${a.stack.length ? html`<div class="chips">${a.stack.map((t) => html`<span class="chip">${t}</span>`)}</div>` : ''}
      <ul class="repo-checks">${a.checks.map((c) => html`<li class="${c.ok ? 'is-ok' : 'is-fail'}"><span>${c.ok ? '✓' : '✗'}</span> ${c.label}${c.detail ? html` <span class="small faint">· ${c.detail}</span>` : ''}</li>`)}</ul>
      <p class="small muted">${stats.join(' · ')}</p>
      ${actions}
      ${ai
        ? html`<details class="repo-ai" open>
            <summary>✨ Análise ${ai.provider === 'colada' ? 'colada' : `do ${ai.provider}`} · ${relativeTime(ai.at)}</summary>
            <div class="markdown">${raw(renderMarkdown(ai.text))}</div>
          </details>`
        : ''}
    </section>`;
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
  lines.push('---', '', `_Planejado com a Estudoteca em ${formatDate(Date.now())}._`, '');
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

export function renderList(view) {
  const draw = () => {
    const projects = store.allProjects().sort((a, b) => b.updatedAt - a.updatedAt);
    view.innerHTML = String(html`
      <div class="page">
        <header class="page-head">
          <div>
            <h1>🚀 Projetos</h1>
            <p class="muted">Estudar sem praticar some da memória. Junte estudos em um projeto, planeje com IA, acompanhe as tarefas e gere o README para o GitHub.</p>
          </div>
          <div class="row row-wrap">
            <a class="btn" href="#/github" title="Traz os seus repositórios como projetos, com análise de cada um">🐙 Importar do GitHub</a>
            <button class="btn btn-primary" type="button" id="p-new">＋ Novo projeto</button>
          </div>
        </header>
        ${projects.length
          ? html`<div class="project-grid">${projects.map((p) => {
              const done = p.tasks.filter((t) => t.done).length;
              const cats = uniqueStrings(p.itemIds.map(store.getItem).filter(Boolean).map((it) => it.category));
              const score = p.repo?.analysis?.score;
              return html`<a class="project-card" href="#/projeto/${p.id}">
                <div class="row small"><span class="badge badge-${p.status === 'done' ? 'done' : p.status === 'active' ? 'doing' : 'todo'}">${statusLabel(p.status)}</span>${score != null ? html`<span class="repo-score ${scoreClass(score)}" title="Nota da análise do repositório">🔎 ${String(score)}/10</span>` : ''}<span class="spacer"></span><span class="faint">atualizado ${relativeTime(p.updatedAt)}</span></div>
                <h3>${p.name}</h3>
                <p class="small muted">${truncate(p.description || p.goal || 'Sem descrição ainda.', 180)}</p>
                <div class="small muted">📚 ${p.itemIds.length} estudo(s) · ☑ ${done}/${p.tasks.length} tarefa(s)</div>
                ${p.tasks.length ? html`<div class="progress"><span style="width:${String(Math.round((done / p.tasks.length) * 100))}%"></span></div>` : ''}
                ${cats.length ? html`<div class="chips">${cats.map((c) => html`<span class="chip chip-cat" style="--cat:${store.category(c).color}">${store.category(c).icon} ${store.category(c).name}</span>`)}</div>` : ''}
              </a>`;
            })}</div>`
          : emptyState({
              icon: '🚀',
              title: 'Nenhum projeto ainda',
              text: 'Crie um projeto aqui, importe os seus repositórios do GitHub, ou junte estudos pela biblioteca (selecione estudos → Criar projeto) ou pela tela de um estudo (Detalhes → Criar projeto).',
            })}
      </div>`);
  };
  draw();
  const onClick = async (e) => {
    if (!e.target.closest('#p-new')) return;
    const name = await promptDialog({ title: 'Novo projeto', label: 'Nome do projeto', placeholder: 'Ex.: API de tarefas com Clean Architecture', okLabel: 'Criar' });
    if (!name?.trim()) return;
    const project = await store.saveProject(createProject({ name: name.trim() }));
    location.hash = `#/projeto/${project.id}`;
  };
  view.addEventListener('click', onClick);
  const unsubscribe = store.subscribe((change) => {
    if (change.projects.length || change.items.length) draw();
  });
  return () => {
    view.removeEventListener('click', onClick);
    unsubscribe();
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
    view.querySelector('#p-repo-panel').innerHTML = String(repoPanel(project()));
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
          <input type="text" class="title-input big" id="p-name" value="${p.name}" aria-label="Nome do projeto" />
        </div>
        <div class="row row-wrap">
          <button class="btn btn-ai" type="button" data-p="plan" data-provider="claude" title="Abre o Claude com o projeto e os estudos vinculados">✨ Planejar com Claude</button>
          <button class="btn btn-ai" type="button" data-p="plan" data-provider="chatgpt">✨ ChatGPT</button>
          <button class="btn" type="button" data-p="readme-download">📄 Baixar README.md</button>
          <button class="btn" type="button" data-p="readme-copy">📋 Copiar README</button>
          <button class="btn btn-primary" type="button" data-p="github" title="Abre o GitHub com nome e descrição preenchidos">🐙 Criar repositório</button>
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
            <textarea class="md-editor" id="p-notes" rows="10" placeholder="Decisões, arquitetura, links úteis, aprendizados…">${p.notes}</textarea>
            <div class="md-preview markdown" id="p-notes-preview"></div>
          </div>
        </section>
        <div class="project-side">
          <div id="p-repo-panel"></div>
          <section class="panel">
            <header class="panel-head"><h2>📚 Estudos de referência</h2><button class="btn btn-sm" type="button" data-p="add-items">＋ Vincular estudos</button></header>
            <div class="mini-list" id="p-items"></div>
            <p class="small muted">A IA usa os resumos e as notas destes estudos para planejar o projeto, e o README lista todos como referência.</p>
          </section>
        </div>
      </div>
      <div class="danger-zone"><button class="btn btn-sm btn-danger" type="button" data-p="delete">Excluir projeto</button></div>
    </div>`);
  drawTasks();
  drawItems();
  drawNotes();
  drawRepo();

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
      const working = action === 'repo-analyze' ? toast('Lendo e analisando o repositório no GitHub…', { timeout: 0 }) : null;
      button.disabled = true;
      try {
        if (action === 'repo-ai') await runRepoAiAnalysis(id, button.dataset.provider);
        else toast(`Análise atualizada: nota ${(await analyzeProjectRepo(id)).repo.analysis.score}/10.`, { type: 'ok' });
      } catch (e) {
        const login = e instanceof GitHubAuthError ? { action: { label: '🐙 Entrar', onClick: () => (location.hash = '#/github') } } : {};
        toast(e.message, { type: 'error', timeout: 9000, ...login });
      } finally {
        working?.remove();
        button.disabled = false;
      }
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
  view.addEventListener('input', onInput);
  view.addEventListener('change', onChange);
  view.addEventListener('submit', onSubmit);
  view.addEventListener('click', onClick);
  const unbind = bindItemActions(view.querySelector('#p-items'));
  const unsubscribe = store.subscribe((change) => {
    if (!project()) {
      if (change.projects.includes(id)) location.hash = '#/projetos';
      return;
    }
    if (change.items.length) drawItems();
    if (change.projects.includes(id)) drawRepo();
    if (change.projects.includes(id) && change.origin !== 'project-form') {
      drawTasks();
      drawItems();
    }
  });
  return () => {
    saveText.flush();
    view.removeEventListener('input', onInput);
    view.removeEventListener('change', onChange);
    view.removeEventListener('submit', onSubmit);
    view.removeEventListener('click', onClick);
    unbind();
    unsubscribe();
  };
}
