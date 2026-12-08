// Cria aulas com o Claude Code pelo terminal, do mesmo jeito que o botão "Criar aula" da Sinapse (host/lessons.js).
// Uso (em qualquer pasta):
//   node tools/estudoteca/scripts/criar-aulas.mjs <id> [<id>…]           só esses estudos
//   node tools/estudoteca/scripts/criar-aulas.mjs --todas [--paralelo 2]  todos os estudos com texto e sem aula
//   … --foco "capítulo 5"   (com um id só)   … --refazer   (substitui a aula que existe)
// Cada aula leva alguns minutos e usa a sua conta do Claude Code.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createLessons } from '../host/lessons.js';
import { normalizeConfig } from '../host/workspace.js';

const workspace = path.resolve(fileURLToPath(new URL('../../../', import.meta.url)));
const config = normalizeConfig({ workspace, dataDir: 'docs/estudoteca' });
const library = path.join(workspace, 'docs', 'estudoteca', 'library');
const lessonsDir = path.join(workspace, 'docs', 'estudoteca', 'aulas');

const args = process.argv.slice(2);
const option = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args.splice(i, 2)[1] : null;
};
const flag = (name) => (args.includes(name) ? (args.splice(args.indexOf(name), 1), true) : false);
const parallel = Math.max(1, Math.min(4, Number(option('--paralelo')) || 1));
const focus = option('--foco') || '';
const redo = flag('--refazer');
const all = flag('--todas');

function withoutLesson() {
  const made = new Set();
  if (fs.existsSync(lessonsDir)) {
    for (const area of fs.readdirSync(lessonsDir)) {
      const dir = path.join(lessonsDir, area);
      if (!fs.statSync(dir).isDirectory()) continue;
      for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.json'))) {
        try {
          made.add(JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8')).source?.itemId);
        } catch {
          // aula ilegível: refeita só com --refazer
        }
      }
    }
  }
  return fs
    .readdirSync(path.join(library, 'contents'))
    .map((file) => file.replace(/\.json$/, ''))
    .filter((id) => !made.has(id) && fs.existsSync(path.join(library, 'items', `${id}.json`)))
    .filter((id) => JSON.parse(fs.readFileSync(path.join(library, 'items', `${id}.json`), 'utf8')).status !== 'discarded');
}

const ids = all ? withoutLesson() : args;
if (!ids.length) {
  console.log(all ? 'Todos os estudos com texto já têm aula.' : 'Passe ids de estudos ou --todas (veja os ids com: node tools/estudoteca/scripts/aula-conteudo.mjs --lista).');
  process.exit(0);
}
const title = (id) => {
  try {
    return JSON.parse(fs.readFileSync(path.join(library, 'items', `${id}.json`), 'utf8')).title.slice(0, 60);
  } catch {
    return id;
  }
};
const lessons = createLessons((event) => console.log(`  … ${title(event.itemId)}: ${event.stage}`));
console.log(`${ids.length} aula(s) para criar, ${parallel} de cada vez.\n`);

let done = 0;
const failed = [];
let cost = 0;
const queue = [...ids];
async function worker() {
  while (queue.length) {
    const id = queue.shift();
    console.log(`▶ ${title(id)} (${id})`);
    try {
      const result = await lessons.lessonCreate({ itemId: id, focus: ids.length === 1 ? focus : '', redo }, config);
      done++;
      cost += result.costUsd || 0;
      console.log(`✓ ${result.title} → ${result.path} · ${result.steps} passos · ${Math.round(result.seconds / 60)} min${result.costUsd != null ? ` · US$ ${result.costUsd.toFixed(2)}` : ''}`);
    } catch (error) {
      failed.push(id);
      console.log(`✗ ${title(id)}: ${error.message}`);
    }
  }
}
await Promise.all(Array.from({ length: parallel }, worker));
console.log(`\n${done} criada(s)${failed.length ? `, ${failed.length} com erro: ${failed.join(' ')}` : ''}${cost ? ` · custo informado: US$ ${cost.toFixed(2)}` : ''}`);
process.exit(failed.length ? 1 : 0);
