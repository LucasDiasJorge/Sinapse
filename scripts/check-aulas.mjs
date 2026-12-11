// Confere as aulas da pasta de dados (aulas/<área>/<id>.json; veja paths.mjs): JSON válido, passos completos, nós dentro
// do palco, ligações e fluxos entre nós que existem, área que existe na biblioteca, arquivo na pasta da área com o nome
// do id, id que não repete (nem com as aulas que vêm com a Sinapse) e o estudo de origem existindo. Também avisa (⚠,
// sem reprovar) quando a trilha põe uma aula antes de outra que ela pede (requires) e quando o desenho de uma figura tem rótulos sobrepostos ou saindo do palco (veja lesson-layout.mjs).
// Uso (na pasta do app):
//   node scripts/check-aulas.mjs                  (todas)
//   node scripts/check-aulas.mjs <arquivo.json>…  (só essas, mas o id é comparado com todas)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseLessonFile } from '../extension/lib/course.js';
import { ideaProblems } from '../extension/lib/ideas.js';
import { BUILTIN_LESSONS } from '../extension/app/course/index.js';
import { layoutWarnings } from './lesson-layout.mjs';
import { dataRoot } from './paths.mjs';

const dataDir = dataRoot;
const lessonsDir = path.join(dataDir, 'aulas');
const library = path.join(dataDir, 'library');

const relative = (file) => path.relative(dataDir, file).replace(/\\/g, '/');
const allFiles = () =>
  fs.existsSync(lessonsDir)
    ? fs.readdirSync(lessonsDir, { withFileTypes: true }).filter((d) => d.isDirectory()).flatMap((d) => fs.readdirSync(path.join(lessonsDir, d.name)).filter((f) => f.endsWith('.json')).map((f) => path.join(lessonsDir, d.name, f)))
    : [];

const meta = JSON.parse(fs.readFileSync(path.join(library, 'meta.json'), 'utf8'));
const areas = new Set(meta.categories.map((c) => c.id));
const every = allFiles();
const chosen = process.argv.slice(2).length ? process.argv.slice(2).map((f) => path.resolve(f)) : every;

const owners = new Map(BUILTIN_LESSONS.map((lesson) => [lesson.id, 'aula embutida da Sinapse']));
for (const file of every) {
  const parsed = parseLessonFile(fs.readFileSync(file, 'utf8'), relative(file));
  if (!parsed.lesson) continue;
  const id = parsed.lesson.id;
  if (owners.has(id) && !chosen.includes(file)) continue;
  if (!owners.has(id)) owners.set(id, relative(file));
}

// As aulas que cada uma pede antes (requires): precisam existir e não podem formar um círculo.
const requires = new Map();
for (const file of every) {
  const { lesson } = parseLessonFile(fs.readFileSync(file, 'utf8'), relative(file));
  if (lesson) requires.set(lesson.id, Array.isArray(lesson.requires) ? lesson.requires : []);
}
function inCircle(id) {
  const seen = new Set();
  const left = [...(requires.get(id) || [])];
  while (left.length) {
    const at = left.pop();
    if (at === id) return true;
    if (seen.has(at)) continue;
    seen.add(at);
    left.push(...(requires.get(at) || []));
  }
  return false;
}
const trailFile = path.join(dataDir, 'plano', 'trilha.json');
const trail = fs.existsSync(trailFile) ? JSON.parse(fs.readFileSync(trailFile, 'utf8')).lessons || [] : [];

let failures = 0;
for (const file of chosen) {
  const name = relative(file);
  const problems = [];
  const warnings = [];
  if (!fs.existsSync(file)) problems.push('arquivo não existe');
  else {
    const parsed = parseLessonFile(fs.readFileSync(file, 'utf8'), name);
    if (parsed.error) problems.push(parsed.error);
    else {
      const { lesson } = parsed;
      if (!areas.has(lesson.area)) problems.push(`área "${lesson.area}" não existe; use um destes ids: ${[...areas].join(', ')}`);
      if (path.basename(path.dirname(file)) !== lesson.area) problems.push(`o arquivo deveria estar em aulas/${lesson.area}/`);
      if (path.basename(file) !== `${lesson.id}.json`) problems.push(`o arquivo deveria se chamar ${lesson.id}.json`);
      const owner = owners.get(lesson.id);
      if (owner && owner !== name) problems.push(`o id "${lesson.id}" já é usado por ${owner}`);
      if (!lesson.topic) problems.push('falta topic (o tema que agrupa a aula na trilha)');
      if (!lesson.source?.itemId) problems.push('falta source.itemId (o estudo de onde a aula saiu)');
      else if (!fs.existsSync(path.join(library, 'items', `${lesson.source.itemId}.json`))) problems.push(`o estudo ${lesson.source.itemId} não existe na biblioteca`);
      if (lesson.requires !== undefined && !(Array.isArray(lesson.requires) && lesson.requires.every((id) => typeof id === 'string'))) problems.push('requires deve ser uma lista de ids de aulas');
      else {
        for (const id of lesson.requires || []) {
          if (!requires.has(id)) problems.push(`requires: a aula "${id}" não existe`);
          else if (trail.includes(id) && trail.includes(lesson.id) && trail.indexOf(id) > trail.indexOf(lesson.id)) warnings.push(`na trilha (plano/trilha.json), vem antes de "${id}", que ela pede`);
        }
        if (inCircle(lesson.id)) problems.push('requires: as aulas pedem umas às outras em círculo');
      }
      if (lesson.steps.at(-1)?.chapter !== 'recap') problems.push('o último passo deve ser o resumo (chapter "recap")');
      if (!lesson.steps.some((step) => step.check)) problems.push('falta um teste rápido (check) em algum passo, de preferência no resumo');
      problems.push(...ideaProblems(lesson));
      if (!lesson.projects?.length) warnings.push('sem ideias de projeto (projects)');
      lesson.steps.forEach((step, i) => layoutWarnings(step.scene).forEach((w) => warnings.push(`passo ${i} (${step.short || step.title}): ${w}`)));
    }
  }
  if (problems.length) {
    failures++;
    console.log(`✗ ${name}`);
    for (const problem of problems) console.log(`    ${problem}`);
  } else console.log(`✓ ${name}`);
  for (const warning of warnings) console.log(`    ⚠ ${warning}`);
}
if (!chosen.length) console.log(`Nenhuma aula em ${lessonsDir} ainda.`);
process.exit(failures ? 1 : 0);
