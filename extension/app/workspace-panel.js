// A sincronização com o workspace na tela: o botão da barra lateral e o painel das configurações.
import { copyText, html } from '../lib/dom.js';
import { relativeTime } from '../lib/util.js';
import { toast } from './ui.js';
import { call, describeSync, installCommand, isSyncing, sync, syncState } from './sync.js';
import { scanRepos } from './local-repos.js';

const MODES = {
  both: { pull: true, push: true },
  pull: { pull: true, push: false },
  push: { pull: false, push: true },
};
const needsSetup = (error) => ['NOT_INSTALLED', 'FORBIDDEN', 'CONFIG'].includes(error.code);

/** Sincroniza mostrando o andamento e o resultado em avisos. Devolve o resultado, ou null se falhou. */
export async function runSync(mode = 'both') {
  if (isSyncing()) {
    toast('Já há uma sincronização em andamento.');
    return null;
  }
  const working = toast('Sincronizando com o workspace…', { timeout: 0 });
  document.body.classList.add('is-syncing');
  try {
    const result = await sync(MODES[mode], (phase) => (working.querySelector('.grow').textContent = phase));
    toast(`✓ Workspace: ${describeSync(result)}.`, { type: 'ok' });
    return result;
  } catch (error) {
    toast(`Sincronização: ${error.message}`, {
      type: 'error',
      timeout: 15000,
      action: needsSetup(error) ? { label: 'Como instalar', onClick: () => (location.hash = '#/config') } : null,
    });
    return null;
  } finally {
    working.remove();
    document.body.classList.remove('is-syncing');
    window.dispatchEvent(new Event('estudoteca:sync'));
  }
}

export function initSyncButton() {
  document.getElementById('sync-button').addEventListener('click', () => runSync('both'));
}

function setupHtml(error) {
  return html`
    <h2>🗂 Workspace e Git</h2>
    <div class="callout">${error.message}</div>
    <p class="small">Para os estudos, o progresso e o roadmap virem do workspace (e irem para o Git por um botão), instale o host local uma vez. No PowerShell, na raiz do workspace:</p>
    <pre class="mono ws-command">${installCommand()}</pre>
    <div class="row row-wrap">
      <button class="btn btn-primary" type="button" data-ws="copy">📋 Copiar comando</button>
      <button class="btn" type="button" data-ws="refresh">↻ Tentar de novo</button>
    </div>
    <p class="small muted">Precisa do Node.js e do Git instalados. O comando já leva o ID desta extensão, que muda conforme a pasta de onde ela foi carregada. Depois de instalar, não é preciso reiniciar o navegador.</p>`;
}

function panelHtml(config, status, state) {
  const git = [
    status.branch ? `branch ${status.branch}` : 'sem branch',
    status.upstream ? `remoto ${status.upstream}` : 'sem remoto configurado',
    status.behind ? `${status.behind} commit(s) a receber` : '',
    status.ahead ? `${status.ahead} commit(s) a enviar` : '',
  ].filter(Boolean);
  return html`
    <h2>🗂 Workspace e Git</h2>
    <p class="small muted">Estudos, notas, projetos, progresso e textos capturados ficam em arquivos na pasta de dados do workspace, um por estudo, junto com o roadmap e o catálogo de livros. <strong>Sincronizar</strong> faz git pull, mescla o que veio com o que há aqui, grava a pasta, faz o commit só dela e envia. PDFs, vídeos e áudios guardados na extensão não vão para o Git.</p>
    <dl class="ws-status">
      <dt>Workspace</dt><dd>${config.workspace}</dd>
      <dt>Git</dt><dd>${git.join(' · ')}${status.remote ? html` <span class="faint">(${status.remote})</span>` : ''}</dd>
      <dt>Pasta de dados</dt><dd>${status.pending ? `${status.pending} arquivo(s) alterado(s) fora de um commit` : 'sem alterações pendentes'}${status.last ? ` · último commit ${status.last.hash}, ${relativeTime(Date.parse(status.last.date))}` : ''}</dd>
      <dt>Última sincronização</dt><dd>${state.last ? `${relativeTime(state.last.at)}: ${describeSync(state.last.result)}` : 'nenhuma ainda nesta máquina'}</dd>
    </dl>
    ${status.merging ? html`<div class="callout">Há um merge em andamento no workspace. Conclua ou cancele (git merge --abort) antes de sincronizar.</div>` : ''}
    ${status.ahead ? html`<div class="callout small">Enviar também publica ${status.ahead} commit(s) que já estão na branch ${status.branch} e ainda não foram enviados.</div>` : ''}
    ${status.fetchError ? html`<div class="callout small">Não deu para consultar o remoto: ${status.fetchError}</div>` : ''}
    <div class="row row-wrap">
      <button class="btn btn-primary" type="button" data-ws="both" title="git pull, mesclar, commit e push">🔄 Sincronizar</button>
      <button class="btn" type="button" data-ws="pull" title="git pull e mesclar na biblioteca, sem enviar nada">⬇ Só puxar</button>
      <button class="btn" type="button" data-ws="push" title="Gravar a pasta, commit e push, sem git pull antes">⬆ Só enviar</button>
      <button class="btn btn-ghost" type="button" data-ws="fetch" title="git fetch: atualiza quantos commits há a receber">↻ Conferir o remoto</button>
    </div>
    <div class="field-grid">
      <div class="field"><label for="ws-data">Pasta de dados</label><input id="ws-data" type="text" data-ws-opt="dataDir" value="${config.dataDir}" /></div>
      <div class="field"><label for="ws-books">Pasta dos livros (PDF)</label><input id="ws-books" type="text" data-ws-opt="booksDir" value="${config.booksDir}" /></div>
      <div class="field"><label for="ws-repos" title="Onde os projetos são clonados (em Projetos, cada um em uma pasta de categoria). Os clones já existentes são achados em qualquer pasta do workspace.">Pasta dos repositórios</label><input id="ws-repos" type="text" data-ws-opt="reposDir" value="${config.reposDir}" /></div>
      <div class="field"><label for="ws-branch" title="Se preenchida, a sincronização só roda quando o workspace está nesta branch">Branch (vazio: a atual)</label><input id="ws-branch" type="text" data-ws-opt="branch" value="${config.branch}" placeholder="main" /></div>
      <div class="field"><label for="ws-message">Mensagem do commit</label><input id="ws-message" type="text" data-ws-opt="commitMessage" value="${config.commitMessage}" /></div>
    </div>
    <label class="check"><input type="checkbox" data-ws-opt="includeTexts" ${config.includeTexts ? 'checked' : ''} /> Versionar também os textos capturados (artigos, transcrições e texto dos PDFs)</label>
    <div class="row"><button class="btn" type="button" data-ws="save">Salvar opções</button><span class="small faint">As pastas são relativas ao workspace. As opções ficam nesta máquina, em tools/estudoteca/host/config.json.</span></div>`;
}

/** Desenha o painel em section e o mantém em dia. Devolve a função que desliga os ouvintes. */
export function mountWorkspacePanel(section) {
  let fetchNext = false;
  const draw = async () => {
    const fetch = fetchNext;
    fetchNext = false;
    let body;
    try {
      const [{ config }, status, state] = [await call('ping'), await call('status', { fetch }), await syncState()];
      body = panelHtml(config, status, state);
    } catch (error) {
      body = setupHtml(error);
    }
    section.innerHTML = String(body);
  };
  const onClick = async (e) => {
    const action = e.target.closest('[data-ws]')?.dataset.ws;
    if (!action) return;
    if (MODES[action]) await runSync(action);
    else if (action === 'copy') toast((await copyText(installCommand())) ? 'Comando copiado.' : 'Não deu para copiar: selecione o comando e copie.', { type: 'ok' });
    else if (action === 'save') {
      const options = {};
      for (const input of section.querySelectorAll('[data-ws-opt]')) options[input.dataset.wsOpt] = input.type === 'checkbox' ? input.checked : input.value.trim();
      try {
        await call('configure', { options });
        toast('Opções do workspace salvas.', { type: 'ok' });
        scanRepos({ fresh: true });
      } catch (error) {
        toast(error.message, { type: 'error', timeout: 9000 });
      }
      draw();
    } else {
      fetchNext = action === 'fetch';
      draw();
    }
  };
  section.addEventListener('click', onClick);
  window.addEventListener('estudoteca:sync', draw);
  draw();
  return () => {
    section.removeEventListener('click', onClick);
    window.removeEventListener('estudoteca:sync', draw);
  };
}
