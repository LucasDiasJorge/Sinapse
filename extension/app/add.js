import { html } from '../lib/dom.js';
import { openDialog } from './ui.js';
import { addLinks, addFiles, addTopics, filesFromDrop, isImageFile, isSupportedFile } from './actions.js';

const TABS = [
  ['links', '🔗 Links'],
  ['files', '📄 Arquivos (PDF, vídeo, áudio, .md)'],
  ['topic', '💡 Tópico para pesquisar'],
];

/** "＋ Adicionar": links, arquivos locais ou tópicos sem fonte, num diálogo só. */
export async function openAddDialog(initialTab = 'links') {
  let tab = TABS.some(([id]) => id === initialTab) ? initialTab : 'links';
  let files = [];
  const result = await openDialog({
    title: '＋ Adicionar à Sinapse',
    wide: true,
    body: html`
      <nav class="tabs add-tabs">${TABS.map(([id, label]) => html`<button type="button" class="tab" data-add-tab="${id}">${label}</button>`)}</nav>
      <div class="add-pane" data-add-pane="links">
        <label class="field-label" for="add-links">Cole um ou mais links (um por linha). Vídeos do YouTube ganham transcrição; artigos ganham o texto para leitura.</label>
        <textarea id="add-links" rows="7" placeholder="${'https://www.youtube.com/watch?v=...\nhttps://martinfowler.com/articles/...'}"></textarea>
      </div>
      <div class="add-pane" data-add-pane="files">
        <label class="dropzone" id="add-drop">
          <input type="file" id="add-files" accept="application/pdf,.pdf,video/*,audio/*,text/markdown,.md,.markdown,image/*" multiple hidden />
          <span class="drop-icon">📄</span>
          <b>Clique para escolher ou arraste PDFs, vídeos, áudios e documentos .md</b>
          <span class="small muted">Livros e artigos em PDF ganham leitor com as páginas de verdade (figuras incluídas), texto pesquisável, destaques por página e TL;DR por capítulo. Os arquivos ficam só neste computador e vão junto no backup .zip. Documentos .md viram artigos para leitura: escolha o .md junto com as imagens dele (ou arraste a pasta) para as figuras aparecerem; importar de novo o mesmo título atualiza o texto.</span>
          <span class="small ok-text" id="add-files-info"></span>
        </label>
      </div>
      <div class="add-pane" data-add-pane="topic">
        <label class="field-label" for="add-topic">O que você precisa estudar? Um tópico por linha; a fonte você procura depois.</label>
        <textarea id="add-topic" rows="3" placeholder="${'CRDTs e sincronização offline\nComo o Postgres implementa MVCC'}"></textarea>
        <label class="field-label" for="add-topic-notes">Por que ou onde viu (opcional)</label>
        <textarea id="add-topic-notes" rows="2" placeholder="Apareceu numa palestra; preciso para o projeto X"></textarea>
        <label class="check"><input type="checkbox" id="add-topic-important" /> ★ Importante</label>
      </div>`,
    actions: [
      { label: 'Cancelar', value: null },
      {
        label: 'Adicionar',
        primary: true,
        collect: (d) => ({
          tab,
          links: d.querySelector('#add-links').value,
          topic: d.querySelector('#add-topic').value,
          notes: d.querySelector('#add-topic-notes').value.trim(),
          important: d.querySelector('#add-topic-important').checked,
        }),
      },
    ],
    onOpen: (d) => {
      const show = (id) => {
        tab = id;
        d.querySelectorAll('[data-add-tab]').forEach((b) => b.classList.toggle('is-on', b.dataset.addTab === id));
        d.querySelectorAll('[data-add-pane]').forEach((p) => (p.hidden = p.dataset.addPane !== id));
        d.querySelector({ links: '#add-links', topic: '#add-topic', files: '#add-drop' }[id])?.focus();
      };
      const setFiles = (list) => {
        const all = [...list];
        files = all.filter((f) => isSupportedFile(f) || isImageFile(f));
        const main = files.filter(isSupportedFile);
        const images = files.length - main.length;
        const ignored = all.length - files.length;
        d.querySelector('#add-files-info').textContent = main.length
          ? `✓ ${main.map((f) => f.name).join(', ')}${images ? ` + ${images} imagem(ns)` : ''}${ignored ? ` (${ignored} ignorado(s): só PDF, vídeo, áudio, .md e imagens)` : ''}`
          : all.length
            ? 'Só PDFs, vídeos, áudios e documentos .md (imagens vão junto com o .md que as mostra).'
            : '';
      };
      d.querySelector('.add-tabs').addEventListener('click', (e) => {
        const id = e.target.closest('[data-add-tab]')?.dataset.addTab;
        if (id) show(id);
      });
      d.querySelector('#add-files').addEventListener('change', (e) => setFiles(e.target.files));
      const drop = d.querySelector('#add-drop');
      drop.addEventListener('dragover', (e) => {
        e.preventDefault();
        drop.classList.add('is-over');
      });
      drop.addEventListener('dragleave', () => drop.classList.remove('is-over'));
      drop.addEventListener('drop', (e) => {
        e.preventDefault();
        drop.classList.remove('is-over');
        filesFromDrop(e.dataTransfer).then(setFiles);
      });
      show(tab);
    },
  });
  if (!result) return;
  if (result.tab === 'links' && result.links.trim()) await addLinks(result.links);
  else if (result.tab === 'files' && files.length) await addFiles(files);
  else if (result.tab === 'topic' && result.topic.trim()) await addTopics(result.topic, { notes: result.notes, important: result.important });
}
