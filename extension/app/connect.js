// Conectar ao repositório de dados: o formulário com o link e um token, usado na primeira abertura (views/connect.js) e
// nas configurações (workspace-panel.js).
import { html } from '../lib/dom.js';
import { getAuth } from '../lib/github.js';
import { connectRepo, DEFAULT_LINK, getLink, parseRepoLink, repoUrl, tokenUrl } from '../lib/github-workspace.js';

/** O formulário. Com uma sessão do GitHub ou um token já guardado, o campo do token é opcional. */
export async function connectForm({ label = 'Conectar' } = {}) {
  const [link, auth] = await Promise.all([getLink(), getAuth()]);
  const optional = !!(link?.token || auth);
  return html`
    <form class="connect-form" data-connect data-label="${label}" autocomplete="off">
      <div class="field">
        <label for="connect-link">Link do repositório de dados</label>
        <input id="connect-link" name="link" type="text" value="${link ? repoUrl(link) : DEFAULT_LINK}" placeholder="https://github.com/voce/sinapse-dados" spellcheck="false" required />
      </div>
      <div class="field">
        <label for="connect-token">Token do GitHub${optional ? ' (opcional: você já entrou)' : ''}</label>
        <input id="connect-token" name="token" type="password" autocomplete="off" spellcheck="false" placeholder="github_pat_…" aria-describedby="connect-hint" ${optional ? '' : 'required'} />
      </div>
      <p class="small muted" id="connect-hint">
        <a href="#" data-connect-token>Criar o token no GitHub ↗</a> O formulário de lá já vem preenchido: em <b>Repository access</b>, marque <b>Only select repositories</b> e escolha o repositório; depois, <b>Generate token</b>, copie e cole aqui.
      </p>
      <div class="callout" data-connect-error role="alert" hidden></div>
      <div class="row"><button class="btn btn-primary" type="submit">${label}</button></div>
    </form>`;
}

/** Liga o formulário dentro de root. onConnected({ link, empty }) roda depois de conectar. Devolve quem desliga. */
export function wireConnectForm(root, onConnected) {
  const onClick = (event) => {
    if (!event.target.closest('[data-connect-token]')) return;
    event.preventDefault();
    const form = event.target.closest('form');
    chrome.tabs.create({ url: tokenUrl(parseRepoLink(form.elements.link.value)?.owner) });
  };
  const onSubmit = async (event) => {
    const form = event.target.closest('[data-connect]');
    if (!form) return;
    event.preventDefault();
    const button = form.querySelector('[type="submit"]');
    const problem = form.querySelector('[data-connect-error]');
    problem.hidden = true;
    button.disabled = true;
    button.textContent = 'Conectando…';
    try {
      const connected = await connectRepo({ link: form.elements.link.value, token: form.elements.token.value });
      // Outro repositório: a próxima sincronização compara tudo de novo.
      if (connected.changed) await chrome.storage.local.remove('workspace');
      form.elements.token.value = '';
      await onConnected(connected);
    } catch (error) {
      problem.textContent = error.message;
      problem.hidden = false;
      form.elements[['LINK', 'NOT_FOUND', 'NOT_DATA'].includes(error.code) ? 'link' : 'token'].focus();
    } finally {
      button.disabled = false;
      button.textContent = form.dataset.label;
    }
  };
  root.addEventListener('click', onClick);
  root.addEventListener('submit', onSubmit);
  return () => {
    root.removeEventListener('click', onClick);
    root.removeEventListener('submit', onSubmit);
  };
}
