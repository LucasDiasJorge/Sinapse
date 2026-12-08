// Confere as aulas do workspace (docs/estudoteca/aulas/<área>/<id>.json): JSON válido, passos completos, nós dentro
// do palco, ligações e fluxos entre nós que existem, área que existe na biblioteca, arquivo na pasta da área com o nome
// do id, id que não repete (nem com as aulas que vêm com a Sinapse) e o estudo de origem existindo. Também avisa (⚠,
// sem reprovar) quando o desenho de uma figura tem rótulos sobrepostos ou saindo do palco (veja lesson-layout.mjs).
// Uso (na raiz do workspace):
//   node tools/estudoteca/scripts/check-aulas.mjs                  (todas)
//   node tools/estudoteca/scripts/check-aulas.mjs <arquivo.json>…  (só essas, mas o id é comparado com todas)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseLessonFile } from '../extension/lib/course.js';
import { BUILTIN_LESSONS } from '../extension/app/course/index.js';
import { layoutWarnings } from './lesson-layout.mjs';

const workspace = fileURLToPath(new URL('../../../', import.meta.url));
const dataDir = path.join(workspace, 'docs', 'estudoteca');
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
      if (lesson.steps.at(-1)?.chapter !== 'recap') problems.push('o último passo deve ser o resumo (chapter "recap")');
      if (!lesson.steps.some((step) => step.check)) problems.push('falta um teste rápido (check) em algum passo, de preferência no resumo');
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
if (!chosen.length) console.log('Nenhuma aula em docs/estudoteca/aulas ainda.');
process.exit(failures ? 1 : 0);
