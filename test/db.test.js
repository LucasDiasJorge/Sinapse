import assert from 'node:assert/strict';
import { test } from 'node:test';
import { importData, normalizeMeta, normalizeProject } from '../extension/lib/db.js';
import { LEGACY_TASKS } from '../extension/lib/repo-analysis.js';
import { DEFAULT_RATING_TEMPLATE, LEGACY_RATING_TEMPLATE } from '../extension/lib/rating.js';

test('as tarefas que a análise antiga criava sozinha, ainda não feitas, saem; as feitas e as da pessoa ficam', () => {
  const p = normalizeProject({
    id: 'p',
    name: 'X',
    tasks: [
      { id: 't1', text: LEGACY_TASKS[0], done: false },
      { id: 't2', text: LEGACY_TASKS[4].toUpperCase(), done: false },
      { id: 't3', text: LEGACY_TASKS[6], done: true },
      { id: 't4', text: 'Remover arquivos de segredo do repositório, trocar as credenciais expostas e ignorá-los no .gitignore', done: false },
      { id: 't5', text: 'Minha tarefa', done: false },
    ],
  });
  assert.deepEqual(p.tasks.map((t) => t.id), ['t3', 't4', 't5']);
});

test('a análise do código (v2) e a revisão da IA voltam iguais; da análise antiga ficam só as linguagens, a stack e o resumo', () => {
  const v2 = {
    version: 2,
    score: 64.4,
    summary: 'Código 64/100.',
    languages: [{ name: 'Java', pct: 90 }],
    stack: ['Spring Boot'],
    stats: { files: 3, truncated: false },
    ref: 'main',
    lowConfidence: false,
    dimensions: [
      { id: 'design', label: 'Organização', score: 70, detail: 'camadas' },
      { id: 'tests', label: 'Testes', score: null, detail: 'projeto pequeno' },
    ],
    metrics: { sourceFiles: 4, layers: ['controller'], estranho: { a: 1 } },
    findings: [{ id: 'f1', dim: 'security', severity: 'Média', file: 'src/a.js', line: 3.7, text: 'SQL concatenado', fix: 'Usar parâmetros' }, { text: '' }],
    hotspots: [{ file: 'src/a.js', line: 1, end: 9, name: 'run', why: 'a mais longa' }],
  };
  const ai = { text: '```json\n{"nota": 68}\n```\nRevisão.', provider: 'claude', at: 9, score: '68', summary: 'Bom.', dimensions: [{ id: 'design', label: 'Organização', score: 75, comment: '' }, { id: 'x' }], findings: [] };
  const p = normalizeProject({ id: 'p', name: 'X', repo: { fullName: 'lucas/x', analyzedAt: 5, analysis: v2, ai, history: [{ at: 1, score: 60 }, { at: 0, score: 1 }, { at: 2, score: null }] } });
  const a = p.repo.analysis;
  assert.deepEqual([a.version, a.score, a.ref, a.dimensions[1].score], [2, 64, 'main', null]);
  assert.deepEqual(a.metrics, { sourceFiles: 4, layers: ['controller'] });
  assert.deepEqual(a.findings, [{ id: 'f1', dim: 'security', severity: 'media', file: 'src/a.js', line: 4, text: 'SQL concatenado', fix: 'Usar parâmetros' }]);
  assert.deepEqual([p.repo.ai.score, p.repo.ai.dimensions.map((d) => d.id)], [68, ['design']]);
  assert.deepEqual(p.repo.history, [{ at: 1, score: 60 }]);
  assert.deepEqual(normalizeProject(JSON.parse(JSON.stringify(p))).repo, p.repo);
  // A análise antiga (a verificação de README, licença, CI…): sem nota, para a tela pedir a análise do código.
  const old = normalizeProject({
    id: 'o',
    name: 'Y',
    repo: { fullName: 'lucas/y', analysis: { score: 7.5, summary: 'Java · tem README', languages: [{ name: 'Java', pct: 100 }], stack: ['Maven'], checks: [{ id: 'readme', ok: true }], improvements: [], stats: { files: 9 } } },
  });
  assert.deepEqual(old.repo.analysis, { version: 1, score: null, summary: 'Java · tem README', languages: [{ name: 'Java', pct: 100 }], stack: ['Maven'], stats: { files: 9 } });
});

test('configurações: o modelo padrão antigo da avaliação vira o novo e a escolha de projetos fica sem repetição', () => {
  const meta = normalizeMeta({ settings: { ratingTemplate: LEGACY_RATING_TEMPLATE, ratingProjects: ['prj_a', 'prj_a', '', 'prj_b'] } });
  assert.equal(meta.settings.ratingTemplate, DEFAULT_RATING_TEMPLATE);
  assert.deepEqual(meta.settings.ratingProjects, ['prj_a', 'prj_b']);
  assert.equal(normalizeMeta({ settings: { ratingTemplate: 'Meu modelo {{projetos}}' } }).settings.ratingTemplate, 'Meu modelo {{projetos}}');
  assert.deepEqual(normalizeMeta({}).settings.ratingProjects, []);
});

test('substituir pelo backup nunca deixa a base sem a meta: quem a lê no meio não grava uma padrão por cima das configurações', async () => {
  const data = new Map([['meta', normalizeMeta({ settings: { mainGoal: 'velho' } })], ['item:velho', { id: 'velho' }], ['github:auth', { token: 't' }]]);
  let withoutMeta = false;
  const pick = (keys) => Object.fromEntries((keys === null ? [...data.keys()] : [].concat(keys)).filter((k) => data.has(k)).map((k) => [k, data.get(k)]));
  globalThis.chrome = {
    storage: {
      local: {
        get: async (keys) => pick(keys),
        set: async (values) => Object.entries(values).forEach(([k, v]) => data.set(k, v)),
        remove: async (keys) => {
          [].concat(keys).forEach((k) => data.delete(k));
          withoutMeta ||= !data.has('meta');
        },
        clear: async () => {
          data.clear();
          withoutMeta = true;
        },
      },
    },
  };
  try {
    await importData({ app: 'estudoteca', schemaVersion: 1, meta: { settings: { mainGoal: 'novo', accentColor: '#e0383e' } }, items: [{ id: 'novo', title: 'Novo', type: 'article' }], projects: [], notes: [] }, { mode: 'replace' });
    assert.equal(withoutMeta, false);
    assert.equal(data.get('meta').settings.mainGoal, 'novo');
    assert.equal(data.get('meta').settings.accentColor, '#e0383e');
    assert.deepEqual([...data.keys()].sort(), ['item:novo', 'meta']);
  } finally {
    delete globalThis.chrome;
  }
});
