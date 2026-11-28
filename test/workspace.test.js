import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileNameOf, filesToLibrary, libraryToFiles, mergeTombstones, reconcile, stableJson } from '../extension/lib/workspace.js';

const item = (id, updatedAt, extra = {}) => ({ id, title: `Estudo ${id}`, updatedAt, ...extra });

test('a biblioteca vira um arquivo por estudo, projeto, anotação e texto, e volta igual; item excluído vira lápide', () => {
  const data = {
    meta: { settings: { theme: 'dark' }, categories: [] },
    items: [item('itm_b', 20), item('itm_a', 10)],
    projects: [{ id: 'prj_1', name: 'Projeto', updatedAt: 5 }],
    notes: [{ id: 'nte_1', text: 'Estudar MVCC', category: 'dados', updatedAt: 8 }],
    contents: { itm_a: { article: { text: 'Texto' } }, itm_sumiu: { article: { text: 'órfão' } } },
  };
  const graves = { items: { itm_velho: 99, itm_a: 1 }, projects: { prj_velho: 7 }, notes: { nte_apagada: 3 } };
  const files = libraryToFiles(data, graves);
  assert.deepEqual(Object.keys(files).sort(), [
    'library/contents/itm_a.json',
    'library/items/itm_a.json',
    'library/items/itm_b.json',
    'library/items/itm_velho.json',
    'library/meta.json',
    'library/notes/nte_1.json',
    'library/notes/nte_apagada.json',
    'library/projects/prj_1.json',
    'library/projects/prj_velho.json',
  ]);
  // Lápide de id que existe (itm_a foi recriado) não é gravada; texto de item que não existe também não.
  assert.equal(files['library/items/itm_velho.json'], '{\n  "deleted": true,\n  "id": "itm_velho",\n  "updatedAt": 99\n}\n');
  assert.equal(files['library/items/itm_a.json'], '{\n  "id": "itm_a",\n  "title": "Estudo itm_a",\n  "updatedAt": 10\n}\n');

  const back = filesToLibrary({ ...files, 'library/items/quebrado.json': '{', 'roadmaps/x/roadmap.json': '{}', 'library/items/sem-id.json': '{}' });
  assert.deepEqual(back.meta, data.meta);
  assert.deepEqual(back.items.map((entry) => entry.id).sort(), ['itm_a', 'itm_b']);
  assert.deepEqual(back.projects, data.projects);
  assert.deepEqual(back.notes, data.notes);
  assert.deepEqual(back.contents, { itm_a: { article: { text: 'Texto' } } });
  assert.deepEqual(back.tombstones, { items: { itm_velho: 99 }, projects: { prj_velho: 7 }, notes: { nte_apagada: 3 } });
  assert.deepEqual(back.unreadable, ['library/items/quebrado.json', 'library/items/sem-id.json']);
});

test('o mesmo dado gera sempre o mesmo arquivo, com nome seguro no Windows', () => {
  assert.equal(stableJson({ b: [{ z: 1, a: 2 }], a: null }), stableJson({ a: null, b: [{ a: 2, z: 1 }] }));
  assert.equal(fileNameOf('rm-dev-senior-sql'), 'rm-dev-senior-sql');
  // Maiúsculas, pontos e barras são codificados: "Abc" e "abc" não podem cair no mesmo arquivo.
  assert.deepEqual([fileNameOf('Abc'), fileNameOf('a/b.c'), fileNameOf('')], ['~41bc', 'a~2fb~2ec', '~']);
});

test('exclusão e edição em máquinas diferentes: vale a mais recente', () => {
  const local = new Map([['fica', 50], ['sai', 10], ['editado-depois', 80]]);
  const incoming = [item('novo', 5), item('excluido-aqui', 20), item('voltou', 70)];
  const result = reconcile(incoming, { sai: 30, 'editado-depois': 60, 'nao-tenho': 40 }, local, { 'excluido-aqui': 25, voltou: 60 });
  // "excluido-aqui" foi apagado aqui depois da última edição de lá; "voltou" foi editado lá depois da exclusão daqui.
  assert.deepEqual(result.accept.map((entry) => entry.id), ['novo', 'voltou']);
  // "sai" foi apagado lá depois da última edição daqui; "editado-depois" foi editado aqui depois da exclusão de lá.
  assert.deepEqual(result.remove, ['sai']);
  assert.deepEqual(mergeTombstones({ items: { a: 1, b: 9 }, projects: {} }, { items: { a: 5, c: 2 }, projects: { p: 3 }, notes: { n: 4 } }), { items: { a: 5, b: 9, c: 2 }, projects: { p: 3 }, notes: { n: 4 } });
});
