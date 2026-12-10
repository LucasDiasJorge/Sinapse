#!/usr/bin/env node
// O plano do dia da Sinapse: monta, no repositório de dados, a trilha do objetivo (plano/trilha.json), a aula do dia
// e o lote de perguntas (plano/hoje.json), a partir das aulas, do progresso (meta.course) e das respostas dos aparelhos
// (plano/respostas/*.json). Os apps leem esses arquivos para as notificações. Veja extension/lib/daily.js.
//
// Com alguma nota 3 nas perguntas, também pede ao Claude Code perguntas novas parecidas (scripts/perguntas-ia.mjs).
//
// Uso: node scripts/plano-diario.mjs [--git] [--sem-ia] [--data <pasta>] [--data-hoje AAAA-MM-DD]
//   --git   puxa o repositório de dados antes e, depois, faz commit só de plano/ e envia (o agendador usa este).
// Para rodar todo dia: powershell -ExecutionPolicy Bypass -File scripts\agendar-plano-diario.ps1
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { appDir, dataRoot as defaultDataRoot, workspace as defaultWorkspace } from './paths.mjs';
import { acceptQuestions, askClaude, buildPrompt, howMany } from './perguntas-ia.mjs';
import { allQuestions, buildToday, buildTrail, HISTORY_FILE, localDate, mergeAnswers, mergeRatings, QUESTIONS_FILE, scenarioQuestions, TODAY_FILE, TRAIL_FILE } from '../extension/lib/daily.js';

const args = process.argv.slice(2);
const option = (name) => {
  const at = args.indexOf(name);
  return at >= 0 ? args[at + 1] : undefined;
};
const useGit = args.includes('--git');
const dataRoot = path.resolve(option('--data') || defaultDataRoot);
const workspace = option('--data') ? dataRoot : defaultWorkspace;
const date = option('--data-hoje') || localDate();

const log = (text) => console.log(`[plano-diario ${new Date().toISOString()}] ${text}`);
const readJson = (relative, fallback = null) => {
  try {
    return JSON.parse(fs.readFileSync(path.join(dataRoot, relative), 'utf8').replace(/^﻿/, ''));
  } catch {
    return fallback;
  }
};
// O formato dos arquivos do workspace: chaves na ordem em que foram montadas, 2 espaços, quebra de linha no fim.
const writeJson = (relative, value) => {
  const file = path.join(dataRoot, relative);
  const text = `${JSON.stringify(value, null, 2)}\n`;
  if (fs.existsSync(file) && fs.readFileSync(file, 'utf8') === text) return false;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
  return true;
};

function git(gitArgs, { allowFail = false } = {}) {
  const result = spawnSync('git', gitArgs, { cwd: workspace, encoding: 'utf8' });
  if (result.status !== 0 && !allowFail) throw new Error(`git ${gitArgs.join(' ')}: ${(result.stderr || result.stdout).trim()}`);
  return result;
}

function loadLessons() {
  const root = path.join(dataRoot, 'aulas');
  if (!fs.existsSync(root)) return [];
  const lessons = [];
  for (const area of fs.readdirSync(root, { withFileTypes: true }).filter((entry) => entry.isDirectory())) {
    for (const file of fs.readdirSync(path.join(root, area.name)).filter((name) => name.endsWith('.json'))) {
      const lesson = readJson(path.posix.join('aulas', area.name, file));
      if (lesson?.id && Array.isArray(lesson.steps) && lesson.steps.length) lessons.push({ ...lesson, area: lesson.area || area.name });
    }
  }
  return lessons;
}

function loadAnswerFiles() {
  const dir = path.join(dataRoot, 'plano', 'respostas');
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((name) => name.endsWith('.json')).map((name) => readJson(path.posix.join('plano', 'respostas', name), {}));
}

/** Perguntas novas, parecidas com as de nota 3. Sem rede ou sem Claude Code, o plano sai com as que já existem. */
async function createQuestions({ bank, lessons, answers, ratings, asked }) {
  const questions = [...allQuestions(lessons), ...scenarioQuestions(bank, lessons)];
  const count = howMany({ bank, ratings, questions, answers, asked, date });
  if (!count || args.includes('--sem-ia')) return bank;
  try {
    const list = await askClaude(buildPrompt({ count, ratings, questions, lessons }), { config: readConfig() });
    const fresh = acceptQuestions(list, { lessons, existing: questions, date, count });
    log(`perguntas novas, parecidas com as de nota 3: ${fresh.length} de ${list.length}.`);
    if (!fresh.length) return bank;
    const next = { ...bank, questions: [...(bank?.questions || []), ...fresh] };
    writeJson(QUESTIONS_FILE, next);
    return next;
  } catch (error) {
    log(`não criei perguntas novas: ${error.message}`);
    return bank;
  }
}

function readConfig() {
  try {
    return JSON.parse(fs.readFileSync(path.join(appDir, 'host', 'config.json'), 'utf8'));
  } catch {
    return {};
  }
}

async function main() {
  // Sem o pull, o plano sairia do progresso de ontem; com falha (sem rede), segue com o que tem.
  if (useGit) {
    const pulled = git(['pull', '--rebase', '--autostash'], { allowFail: true });
    if (pulled.status !== 0) log(`pull falhou, sigo com a cópia local: ${(pulled.stderr || '').trim()}`);
  }

  const lessons = loadLessons();
  if (!lessons.length) {
    log(`nenhuma aula em ${path.join(dataRoot, 'aulas')}; nada a fazer.`);
    return;
  }
  const meta = readJson('library/meta.json', {});
  const progress = meta.course || {};
  const trail = buildTrail(lessons, readJson(TRAIL_FILE), meta.settings?.mainGoal, date);
  const history = readJson(HISTORY_FILE, { asked: {} });
  const files = loadAnswerFiles();
  const answers = mergeAnswers(...files);
  const ratings = mergeRatings(...files);
  const oldBank = readJson(QUESTIONS_FILE);
  const bank = await createQuestions({ bank: oldBank, lessons, answers, ratings, asked: history.asked || {} });
  const today = buildToday({ lessons, trail, progress, answers, history: history.asked || {}, scenarios: scenarioQuestions(bank, lessons), ratings, date });

  // O histórico guarda só os últimos 30 dias.
  const limit = new Date(`${date}T12:00:00`).getTime() - 30 * 24 * 60 * 60 * 1000;
  const asked = Object.fromEntries(Object.entries(history.asked || {}).filter(([, day]) => new Date(`${day}T12:00:00`).getTime() >= limit));
  // Rodar de novo no mesmo dia não troca o lote (só a aula, se você concluiu a de antes).
  const previous = readJson(TODAY_FILE);
  if (previous?.date === date && previous.questions?.length) today.questions = previous.questions;
  else today.generatedAt = Date.now();
  if (previous?.date === date && previous.generatedAt) today.generatedAt = previous.generatedAt;
  // Só as que saíram mesmo: o lote que uma nova rodada do mesmo dia descartou continua disponível.
  for (const question of today.questions) asked[question.key] = date;

  const changed = [writeJson(TRAIL_FILE, trail), writeJson(TODAY_FILE, today), writeJson(HISTORY_FILE, { asked }), bank !== oldBank].some(Boolean);
  log(`trilha: ${trail.lessons.length} aula(s); aula do dia: ${today.lesson?.title || '(trilha concluída)'}; ${today.questions.length} pergunta(s).`);

  if (!useGit || !changed) return;
  git(['add', '--', 'plano']);
  const staged = git(['diff', '--cached', '--quiet', '--', 'plano'], { allowFail: true });
  if (staged.status === 0) return;
  git(['commit', '-m', `chore(plano): plano do dia ${date}`, '--', 'plano']);
  let pushed = git(['push'], { allowFail: true });
  if (pushed.status !== 0) {
    // O celular sincronizou no meio do caminho: traz o que ele mandou e tenta outra vez.
    if (git(['pull', '--rebase', '--autostash'], { allowFail: true }).status === 0) pushed = git(['push'], { allowFail: true });
  }
  log(pushed.status === 0 ? 'enviado.' : `commit feito, mas o push falhou (vai no próximo): ${(pushed.stderr || '').trim()}`);
}

try {
  await main();
} catch (error) {
  log(`erro: ${error.message}`);
  process.exitCode = 1;
}
