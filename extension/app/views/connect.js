// #/conectar: a primeira tela de uma instalação nova. O link do repositório de dados, um token e pronto: os estudos chegam.
import { html } from '../../lib/dom.js';
import { getLink } from '../../lib/github-workspace.js';
import { connectForm, wireConnectForm } from '../connect.js';
import { call } from '../sync.js';
import { runSync } from '../workspace-panel.js';

export function render(view) {
  let alive = true;
  const go = (hash) => alive && location.replace(hash);
  view.innerHTML = String(html`<div class="page connect-page"><p class="muted">Carregando…</p></div>`);

  (async () => {
    // Já há um workspace: o link (as opções dele ficam nas configurações) ou o host local.
    if (await getLink()) return go('#/config');
    const host = await call('ping').then(() => true, () => false);
    if (host) return go('#/painel');
    const form = await connectForm({ label: 'Conectar e trazer os estudos' });
    if (!alive) return;
    view.innerHTML = String(html`
      <div class="page connect-page">
        <header class="page-head"><div class="grow"><h1>Conectar a Sinapse</h1><p class="lead">O link do seu repositório e um token. Mais nada para instalar.</p></div></header>
        <section class="panel">${form}</section>
        <p class="small muted">O token fica só neste navegador: não vai para os backups nem para o repositório. <a href="#/painel">Usar só neste computador, sem sincronizar</a></p>
      </div>`);
    view.querySelector('#connect-token').focus();
  })();

  const off = wireConnectForm(view, async ({ empty }) => {
    // Com estudos no repositório, a primeira vez só traz; num repositório novo, já leva os daqui.
    const result = await runSync(empty ? 'both' : 'pull');
    go(result ? '#/painel' : '#/config');
  });
  return () => {
    alive = false;
    off();
  };
}
