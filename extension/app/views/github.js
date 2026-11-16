import { html, copyText } from '../../lib/dom.js';
import * as store from '../store.js';
import { toast, confirmDialog } from '../ui.js';
import { getAuth, saveAuth, clearAuth, startDeviceLogin, waitForDeviceToken, getViewer, listRepos, OAUTH_APP_URL, AUTHORIZED_APPS_URL, GitHubAuthError } from '../../lib/github.js';
import { importRepo, projectOfRepo } from '../repos.js';
import { relativeTime, normalizeText } from '../../lib/util.js';

const PRIVACY = 'O token fica só neste navegador, fora dos backups. A Estudoteca só lê os repositórios; o GitHub exige o escopo "repo" para ler os privados.';

export function render(view) {
  const state = { auth: null, repos: null, error: '', filter: '', showAll: false, selected: new Set(), login: null, importing: false, progress: [] };
  let alive = true;

  const visibleRepos = () => {
    const words = normalizeText(state.filter).split(/\s+/).filter(Boolean);
    return (state.repos || []).filter(
      (r) => (state.showAll || (!r.fork && !r.archived)) && words.every((w) => normalizeText(`${r.fullName} ${r.description} ${r.language}`).includes(w)),
    );
  };

  const errorBox = () => (state.error ? html`<div class="callout callout-error">${state.error}</div>` : '');

  const setupHtml = () => html`
    <section class="panel gh-setup">
      <h2>1. Crie o acesso da Estudoteca no seu GitHub (uma vez)</h2>
      <ol class="gh-steps">
        <li>Abra <a href="${OAUTH_APP_URL}" target="_blank" rel="noopener noreferrer">New OAuth App</a> no GitHub.</li>
        <li><b>Application name:</b> Estudoteca · <b>Homepage URL</b> e <b>Authorization callback URL:</b> <code>https://github.com</code> (o login por código não usa a callback).</li>
        <li>Clique em <b>Register application</b>.</li>
        <li>Na página do app, marque <b>Enable Device Flow</b> e clique em <b>Update application</b>.</li>
        <li>Copie o <b>Client ID</b> e cole abaixo. Não precisa gerar <i>client secret</i>.</li>
      </ol>
      <form class="row" id="gh-client-form">
        <input type="text" id="gh-client" placeholder="Client ID (ex.: Ov23li…)" value="${store.settings().githubClientId}" autocomplete="off" spellcheck="false" />
        <button class="btn btn-primary" type="submit">Salvar</button>
      </form>
      <p class="small muted">O Client ID não é secreto: ele só identifica o app na hora do login.</p>
    </section>`;

  const loginHtml = () => {
    const flow = state.login;
    if (flow?.code) {
      return html`
        <section class="panel gh-login">
          <h2>2. Autorize no GitHub</h2>
          <p>Digite este código na aba do GitHub que acabou de abrir (ele já está na área de transferência):</p>
          <div class="gh-code">${flow.code}</div>
          <div class="row row-wrap">
            <button class="btn" type="button" data-gh="copy-code">📋 Copiar o código</button>
            <a class="btn" href="${flow.uri}" target="_blank" rel="noopener noreferrer">↗ Abrir ${flow.uri.replace(/^https:\/\//, '')}</a>
            <button class="btn" type="button" data-gh="cancel-login">Cancelar</button>
          </div>
          <p class="small muted"><span class="spinner"></span> Aguardando a autorização…</p>
        </section>`;
    }
    return html`
      <section class="panel gh-login">
        <h2>2. Entre com o GitHub</h2>
        <p class="muted">${PRIVACY}</p>
        <div class="row row-wrap">
          <button class="btn btn-primary" type="button" data-gh="login" ${flow ? 'disabled' : ''}>${flow ? 'Pedindo o código…' : '🐙 Entrar com GitHub'}</button>
          <button class="btn btn-sm" type="button" data-gh="edit-client">Trocar o Client ID</button>
        </div>
      </section>`;
  };

  const repoRow = (r) => {
    const project = projectOfRepo(r.fullName);
    const score = project?.repo?.analysis?.score;
    return html`
      <div class="gh-repo">
        <label class="check grow">
          <input type="checkbox" data-repo="${r.fullName}" ${state.selected.has(r.fullName) ? 'checked' : ''} ${state.importing ? 'disabled' : ''} />
          <span class="grow">
            <span class="row row-wrap"><b>${r.fullName}</b>${r.private ? html`<span class="badge">🔒 privado</span>` : ''}${r.fork ? html`<span class="badge">fork</span>` : ''}${r.archived ? html`<span class="badge">arquivado</span>` : ''}</span>
            ${r.description ? html`<span class="small muted gh-desc">${r.description}</span>` : ''}
            <span class="small faint">${[r.language, r.stars ? `★ ${r.stars}` : '', r.pushedAt ? `push ${relativeTime(r.pushedAt)}` : ''].filter(Boolean).join(' · ')}</span>
          </span>
        </label>
        ${project ? html`<a class="chip" href="#/projeto/${project.id}" title="Já importado: abrir o projeto">🚀 importado${score != null ? ` · ${score}/10` : ''}</a>` : ''}
      </div>`;
  };

  const progressHtml = () =>
    state.progress.length
      ? html`<ul class="gh-progress">${state.progress.map(
          (p) => html`<li class="${p.status}">${p.status === 'working' ? html`<span class="spinner"></span>` : p.status === 'ok' ? '✓' : '✗'} <b>${p.fullName}</b> ${p.projectId ? html`<a href="#/projeto/${p.projectId}">${p.message}</a>` : p.message}</li>`,
        )}</ul>`
      : '';

  const drawList = () => {
    const list = view.querySelector('#gh-list');
    if (!list) return;
    const repos = visibleRepos();
    list.innerHTML = String(
      state.repos == null
        ? html`<div class="state"><span class="spinner"></span> Carregando os seus repositórios…</div>`
        : repos.length
          ? html`${repos.map(repoRow)}`
          : html`<p class="muted">Nenhum repositório${state.filter ? ' com esse filtro' : ''}.</p>`,
    );
    const go = view.querySelector('[data-gh="import"]');
    go.disabled = state.importing || !state.selected.size;
    go.textContent = state.importing ? 'Importando…' : `🔎 Importar e analisar${state.selected.size ? ` (${state.selected.size})` : ''}`;
    view.querySelector('#gh-progress').innerHTML = String(progressHtml());
  };

  const reposHtml = () => html`
    <section class="panel">
      <header class="panel-head gh-user">
        ${state.auth.avatar ? html`<img class="gh-avatar" src="${state.auth.avatar}" alt="" />` : ''}
        <div class="grow"><b>${state.auth.name || state.auth.login}</b> <span class="muted">@${state.auth.login}</span></div>
        <button class="btn btn-sm" type="button" data-gh="reload" title="Recarregar a lista">↻</button>
        <button class="btn btn-sm" type="button" data-gh="logout">Sair</button>
      </header>
      <div class="row row-wrap gh-toolbar">
        <input type="search" id="gh-filter" placeholder="Filtrar por nome, descrição ou linguagem" value="${state.filter}" />
        <label class="check small"><input type="checkbox" id="gh-all" ${state.showAll ? 'checked' : ''} /> Mostrar forks e arquivados</label>
        <button class="btn btn-sm" type="button" data-gh="select-visible">Selecionar os visíveis</button>
        <button class="btn btn-sm" type="button" data-gh="select-none">Limpar</button>
        <span class="spacer"></span>
        <button class="btn btn-primary" type="button" data-gh="import"></button>
      </div>
      <p class="small muted">Cada repositório vira um projeto com a análise automática (stack, boas práticas e nota de 0 a 10). Os pontos a melhorar viram tarefas e os estudos da biblioteca ligados à stack são vinculados. No projeto, ✨ aprofunda a análise com o Claude ou o ChatGPT. Importar de novo atualiza a análise.</p>
      <div id="gh-progress"></div>
      <div class="gh-list" id="gh-list"></div>
    </section>`;

  const draw = () => {
    if (!alive) return;
    const clientId = store.settings().githubClientId;
    const body = !clientId || state.editClient ? setupHtml() : !state.auth ? loginHtml() : reposHtml();
    view.innerHTML = String(html`
      <div class="page">
        <header class="page-head">
          <div>
            <a class="small" href="#/projetos">← Projetos</a>
            <h1>🐙 Importar do GitHub</h1>
            <p class="muted">Traga os seus repositórios como projetos e receba uma análise geral de cada um.</p>
          </div>
        </header>
        ${errorBox()}
        ${body}
      </div>`);
    if (state.auth && clientId && !state.editClient) drawList();
  };

  const loadRepos = async () => {
    state.repos = null;
    draw();
    try {
      state.repos = await listRepos(state.auth.token);
      state.error = '';
    } catch (e) {
      if (e instanceof GitHubAuthError) {
        await clearAuth();
        state.auth = null;
      }
      state.error = e.message;
      state.repos = [];
    }
    draw();
  };

  const login = async () => {
    const clientId = store.settings().githubClientId;
    const job = { cancelled: false };
    state.login = { job, code: '', uri: '' };
    state.error = '';
    draw();
    try {
      const flow = await startDeviceLogin(clientId);
      if (job.cancelled) return;
      state.login = { job, code: flow.user_code, uri: flow.verification_uri };
      draw();
      await copyText(flow.user_code).catch(() => {});
      await chrome.tabs.create({ url: flow.verification_uri, active: true });
      const result = await waitForDeviceToken(clientId, flow, job);
      if (!result || !alive) return;
      const viewer = await getViewer(result.token);
      await saveAuth({ ...result, ...viewer, at: Date.now() });
      state.auth = await getAuth();
      state.login = null;
      const self = await chrome.tabs.getCurrent().catch(() => null);
      if (self) await chrome.tabs.update(self.id, { active: true }).catch(() => {});
      toast(`Conectado ao GitHub como @${viewer.login}.`, { type: 'ok' });
      await loadRepos();
    } catch (e) {
      if (job.cancelled) return;
      state.login = null;
      state.error = e.message;
      draw();
    }
  };

  const importSelected = async () => {
    const names = [...state.selected];
    state.importing = true;
    state.progress = names.map((fullName) => ({ fullName, status: 'pending', message: 'na fila' }));
    drawList();
    for (const entry of state.progress) {
      if (!alive) return;
      Object.assign(entry, { status: 'working', message: 'lendo e analisando…' });
      drawList();
      try {
        const project = await importRepo(entry.fullName);
        const analysis = project.repo.analysis;
        const open = project.tasks.filter((t) => !t.done).length;
        Object.assign(entry, { status: 'ok', projectId: project.id, message: `nota ${analysis.score}/10 · ${analysis.improvements.length} ponto(s) a melhorar · ${open} tarefa(s) aberta(s) · ${project.itemIds.length} estudo(s) vinculado(s)` });
      } catch (e) {
        Object.assign(entry, { status: 'error', message: e.message });
        if (e instanceof GitHubAuthError) {
          state.auth = null;
          state.error = e.message;
          break;
        }
      }
      drawList();
    }
    state.importing = false;
    state.selected.clear();
    const ok = state.progress.filter((p) => p.status === 'ok').length;
    toast(`${ok} de ${names.length} repositório(s) importado(s) e analisado(s).`, { type: ok === names.length ? 'ok' : 'error' });
    if (state.auth) drawList();
    else draw();
  };

  const onClick = async (e) => {
    const action = e.target.closest('[data-gh]')?.dataset.gh;
    if (!action) return;
    if (action === 'login') login();
    else if (action === 'cancel-login') {
      if (state.login) state.login.job.cancelled = true;
      state.login = null;
      draw();
    } else if (action === 'copy-code') {
      await copyText(state.login?.code || '');
      toast('Código copiado.', { type: 'ok' });
    } else if (action === 'edit-client') {
      state.editClient = true;
      draw();
    } else if (action === 'reload') loadRepos();
    else if (action === 'logout') {
      if (!(await confirmDialog('Sair do GitHub neste navegador? Os projetos importados continuam aqui.', { okLabel: 'Sair' }))) return;
      await clearAuth();
      state.auth = null;
      state.repos = null;
      toast('Sessão encerrada. Para revogar o acesso no GitHub, remova a Estudoteca em Settings → Applications.', {
        timeout: 10000,
        action: { label: 'Abrir', onClick: () => chrome.tabs.create({ url: AUTHORIZED_APPS_URL }) },
      });
      draw();
    } else if (action === 'select-visible') {
      visibleRepos().forEach((r) => state.selected.add(r.fullName));
      drawList();
    } else if (action === 'select-none') {
      state.selected.clear();
      drawList();
    } else if (action === 'import') importSelected();
  };
  const onChange = (e) => {
    const repo = e.target.dataset.repo;
    if (repo) {
      if (e.target.checked) state.selected.add(repo);
      else state.selected.delete(repo);
      drawList();
    } else if (e.target.id === 'gh-all') {
      state.showAll = e.target.checked;
      drawList();
    }
  };
  const onInput = (e) => {
    if (e.target.id !== 'gh-filter') return;
    state.filter = e.target.value;
    drawList();
  };
  const onSubmit = async (e) => {
    if (e.target.id !== 'gh-client-form') return;
    e.preventDefault();
    const clientId = view.querySelector('#gh-client').value.trim();
    if (!/^[\w.-]{10,}$/.test(clientId)) {
      toast('Cole o Client ID do OAuth App (sem espaços).', { type: 'error' });
      return;
    }
    await store.updateSettings({ githubClientId: clientId });
    state.editClient = false;
    state.error = '';
    draw();
  };

  view.addEventListener('click', onClick);
  view.addEventListener('change', onChange);
  view.addEventListener('input', onInput);
  view.addEventListener('submit', onSubmit);
  const unsubscribe = store.subscribe((change) => {
    if (change.projects.length && state.repos) drawList();
  });

  draw();
  getAuth().then((auth) => {
    state.auth = auth;
    if (auth && store.settings().githubClientId) loadRepos();
    else draw();
  });

  return () => {
    alive = false;
    if (state.login) state.login.job.cancelled = true;
    view.removeEventListener('click', onClick);
    view.removeEventListener('change', onChange);
    view.removeEventListener('input', onInput);
    view.removeEventListener('submit', onSubmit);
    unsubscribe();
  };
}
