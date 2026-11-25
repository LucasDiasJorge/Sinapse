import { html, copyText } from '../../lib/dom.js';
import * as store from '../store.js';
import { fileNameOf, localPath, isFileUrl, normalizeUrl } from '../../lib/util.js';
import { importFromSource, addLinks } from '../actions.js';
import { openAddDialog } from '../add.js';
import { toast } from '../ui.js';
import { emptyState } from '../components.js';

const DONE = {
  created: 'Salvo na Estudoteca.',
  restored: 'O arquivo voltou para o estudo que já estava na biblioteca.',
  updated: 'O texto do estudo que já estava na biblioteca foi atualizado.',
  repeated: 'Este arquivo já estava na biblioteca.',
};

/** #/importar?src=<file:// ou https://>: salva o PDF (ou vídeo/áudio) aberto numa aba e abre o estudo. */
export function render(view, route) {
  const src = route.params.get('src') || '';
  const important = route.params.get('important') === '1';
  const local = isFileUrl(src);
  const name = fileNameOf(src) || src;
  const path = localPath(src);
  const isPdf = !local || /\.pdf$/i.test(name);
  let alive = true;
  const draw = (content) => {
    if (alive) view.innerHTML = String(html`<div class="page import-page">${content}</div>`);
  };

  const drawError = (error) => {
    const access = error.code === 'file-access';
    draw(html`
      ${emptyState({ icon: access ? '🔒' : '📄', title: access ? 'Falta uma permissão do Chrome' : 'Não deu para guardar o arquivo', text: error.message })}
      ${access
        ? html`<ol class="steps import-steps">
            <li><button class="btn btn-primary" type="button" data-imp="details">Abrir os detalhes da extensão</button></li>
            <li>Ligue <b>Permitir acesso aos URLs de arquivo</b> (o Chrome recarrega a extensão).</li>
            <li>Volte para a aba do PDF e clique de novo no ícone da Estudoteca → <b>Salvar e abrir na Estudoteca</b>.</li>
          </ol>`
        : ''}
      <div class="row row-wrap center">
        ${access ? '' : html`<button class="btn btn-primary" type="button" data-imp="retry">↻ Tentar de novo</button>`}
        ${local ? '' : html`<button class="btn" type="button" data-imp="link">🔗 Salvar só o link</button>`}
        <button class="btn" type="button" data-imp="pick">📂 Escolher o arquivo no computador</button>
      </div>
      ${path ? html`<p class="small muted center">Arquivo: <code>${path}</code> <button class="btn btn-sm btn-ghost" type="button" data-imp="copy">📋 Copiar o caminho</button></p>` : ''}`);
  };

  const run = async () => {
    if (!src) {
      drawError(new Error('Nenhum arquivo para salvar.'));
      return;
    }
    draw(html`<div class="state"><span class="spinner"></span> Guardando "${name}" na Estudoteca…</div><p class="small muted">Livros grandes levam alguns segundos.</p>`);
    try {
      const { id, status } = await importFromSource(src, { important });
      const extra = status === 'created' && isPdf ? ' O texto está sendo extraído para leitura, TL;DR e flashcards.' : '';
      toast(`${DONE[status]}${extra}`, { type: 'ok', timeout: 7000 });
      if (alive) location.replace(`#/item/${id}`);
    } catch (error) {
      drawError(error);
    }
  };

  const onClick = async (event) => {
    const act = event.target.closest('[data-imp]')?.dataset.imp;
    if (act === 'retry') run();
    else if (act === 'details') await chrome.tabs.create({ url: `chrome://extensions/?id=${chrome.runtime.id}` });
    else if (act === 'copy') {
      await copyText(path);
      toast('Caminho copiado.');
    } else if (act === 'pick') {
      if (path) {
        await copyText(path);
        toast('Caminho copiado. Na janela de escolher arquivo, cole com Ctrl+V no campo do nome e tecle Enter.', { timeout: 12000 });
      }
      openAddDialog('files');
    } else if (act === 'link') {
      await addLinks(src);
      const item = store.allItems().find((it) => it.canonicalUrl === normalizeUrl(src));
      if (item) location.replace(`#/item/${item.id}`);
    }
  };

  view.addEventListener('click', onClick);
  run();
  return () => {
    alive = false;
    view.removeEventListener('click', onClick);
  };
}
