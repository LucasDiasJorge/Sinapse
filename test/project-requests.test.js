import assert from 'node:assert/strict';
import { test } from 'node:test';
import { describeRequest, mergeRequests, newRequest, normalizeRequests, pendingKinds, staleKinds, STALE_RUNNING_MS } from '../extension/lib/project-requests.js';
import { advanceProgress, mergeCourseProgress, resetProgress } from '../extension/lib/course.js';
import { normalizeProject } from '../extension/lib/db.js';
import { isStudyProject, STUDY_PROJECT_MIN_THEMES } from '../extension/lib/practice.js';
import { buildClaudeCodePrompt } from '../extension/lib/code-review.js';
import { reportMarkdown, reportName, reviewStageOf } from '../host/review.js';

test('normalizeRequests: só tipos conhecidos; null quando não sobra nada', () => {
  assert.equal(normalizeRequests(null), null);
  assert.equal(normalizeRequests({ outro: { at: 1 } }), null);
  assert.equal(normalizeRequests({ pull: { at: 0 } }), null);
  assert.deepEqual(normalizeRequests({ pull: { at: 5, from: 'android', state: 'xx' } }), { pull: { at: 5, from: 'android', state: 'pending', message: '', doneAt: 0 } });
});

test('mergeRequests: por tipo, fica o toque mais recente (pedido ou resultado)', () => {
  const phone = { claude: { at: 100, from: 'android', state: 'pending' } };
  const pc = { claude: { at: 100, from: 'android', state: 'done', message: 'nota 80', doneAt: 200 }, pull: { at: 50, state: 'done', doneAt: 60 } };
  const merged = mergeRequests(phone, pc);
  assert.equal(merged.claude.state, 'done');
  assert.equal(merged.pull.doneAt, 60);
  // Um pedido novo do celular, depois do resultado antigo, vence.
  const again = mergeRequests({ claude: { at: 300, from: 'android', state: 'pending' } }, pc);
  assert.equal(again.claude.state, 'pending');
  assert.equal(mergeRequests(null, undefined), null);
});

test('pendingKinds, staleKinds e describeRequest', () => {
  const now = 10 * STALE_RUNNING_MS;
  const project = { requests: { analyze: newRequest('android', now), claude: { at: now - STALE_RUNNING_MS - 1, state: 'running' }, pull: { at: now - 1000, state: 'running' } } };
  assert.deepEqual(pendingKinds(project), ['analyze']);
  assert.deepEqual(staleKinds(project, now), ['claude']);
  assert.match(describeRequest(project.requests.analyze), /esperando o PC \(pedido no celular\)/);
  assert.match(describeRequest({ state: 'error', message: 'sem rede' }), /falhou: sem rede/);
});

test('normalizeProject guarda important e requests só quando existem', () => {
  const plain = normalizeProject({ id: 'prj_a', name: 'A' });
  assert.equal('important' in plain, false);
  assert.equal('requests' in plain, false);
  const marked = normalizeProject({ id: 'prj_b', name: 'B', important: true, requests: { pull: { at: 9 } } });
  assert.equal(marked.important, true);
  assert.equal(marked.requests.pull.at, 9);
});

test('isStudyProject: achados em pelo menos STUDY_PROJECT_MIN_THEMES temas', () => {
  const findings = [
    { text: 'nenhum teste automatizado', dim: 'tests' },
    { text: 'erro engolido no catch', dim: 'errors' },
    { text: 'complexidade alta', dim: 'complexity' },
    { text: 'código repetido', dim: 'duplication' },
  ];
  assert.equal(STUDY_PROJECT_MIN_THEMES, 4);
  assert.equal(isStudyProject({ repo: { analysis: { findings } } }), true);
  assert.equal(isStudyProject({ repo: { analysis: { findings: findings.slice(1) } } }), false);
  assert.equal(isStudyProject({}), false);
});

test('reiniciar a aula: o progresso antigo de outra máquina não volta', () => {
  const old = { step: 6, seen: 7, done: 0, updatedAt: 1000 };
  const reset = resetProgress(2000);
  assert.deepEqual(mergeCourseProgress({ a: old }, { a: reset }).a, reset);
  assert.deepEqual(mergeCourseProgress({ a: reset }, { a: old }).a, reset);
  // Avançar depois de reiniciar continua valendo e guarda o marco.
  const after = advanceProgress(reset, 2, 8, 3000);
  assert.equal(after.resetAt, 2000);
  const merged = mergeCourseProgress({ a: old }, { a: after }).a;
  assert.equal(merged.step, 2);
  assert.equal(merged.resetAt, 2000);
});

test('host review: etapa, nome e cabeçalho do relatório', () => {
  assert.equal(reviewStageOf({ name: 'Read', input: { file_path: 'C:/x/src/app.js' } }), 'Lendo app.js');
  assert.equal(reviewStageOf({ name: 'Bash', input: { command: 'git log --oneline' } }), 'Lendo o histórico do Git');
  assert.equal(reviewStageOf({ name: 'Write' }), '');
  assert.equal(reportName('LucasDiasJorge/Money-plan'), 'lucasdiasjorge-money-plan.md');
  const md = reportMarkdown({ name: 'Money', fullName: 'a/b', text: ' corpo ', at: new Date('2026-01-02T03:04:00Z') });
  assert.match(md, /^# Análise do Claude Code: Money/);
  assert.match(md, /2026-01-02 03:04/);
  assert.match(md, /corpo\n$/);
});

test('buildClaudeCodePrompt: só leitura, com o objetivo e o formato da nota', () => {
  const prompt = buildClaudeCodePrompt({ project: { name: 'TaskFlow', goal: 'aprender worktrees', description: '', notes: '', tasks: [{ text: 'CLI', done: false }] }, fullName: 'a/taskflow' });
  assert.match(prompt, /TaskFlow/);
  assert.match(prompt, /aprender worktrees/);
  assert.match(prompt, /nota/);
});

test('findClaude: no Windows, troca o claude.cmd do npm pelo .exe que ele chama', async () => {
  const { findClaude } = await import('../host/lessons.js');
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'npm-'));
  try {
    fs.writeFileSync(path.join(dir, 'claude.cmd'), '@echo off');
    const bin = path.join(dir, 'node_modules', '@anthropic-ai', 'claude-code', 'bin');
    fs.mkdirSync(bin, { recursive: true });
    fs.writeFileSync(path.join(bin, 'claude.exe'), '');
    const env = { PATH: dir, USERPROFILE: dir };
    assert.equal(findClaude({}, env, 'win32'), path.join(bin, 'claude.exe'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
