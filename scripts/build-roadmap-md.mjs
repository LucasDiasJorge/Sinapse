// Gera o Markdown de estudo do roadmap a partir dos dados do workspace (docs/estudoteca/roadmaps/<id>).
// Uso (em tools/estudoteca): npm run roadmap:md  |  node scripts/build-roadmap-md.mjs <arquivo de saída>
import fs from 'node:fs';
import path from 'node:path';
import { briefingLines, validateRoadmap } from '../extension/lib/roadmap.js';
import { roadmapToMarkdown } from '../extension/lib/roadmap-markdown.js';
import { loadCatalog, loadRoadmap, workspace } from './roadmap-files.mjs';

const roadmap = loadRoadmap();
const catalog = loadCatalog();
const output = path.resolve(process.argv[2] ?? path.join(workspace, 'docs', 'learning-roadmaps', '2026-11-23-roadmap-dev-senior.md'));

const problems = validateRoadmap(roadmap, catalog);
if (problems.length) {
  console.error(`Roadmap com ${problems.length} problema(s):\n${problems.join('\n')}`);
  process.exit(1);
}
const markdown = roadmapToMarkdown(roadmap, catalog);
fs.mkdirSync(path.dirname(output), { recursive: true });
fs.writeFileSync(output, markdown);
const lines = roadmap.topics.map((topic) => briefingLines(topic).length);
const subtopics = roadmap.topics.reduce((total, topic) => total + topic.subtopics.length, 0);
console.log(`${output}\n${roadmap.topics.length} conhecimentos · ${subtopics} subtópicos · ${markdown.split('\n').length} linhas · briefings de ${Math.min(...lines)} a ${Math.max(...lines)} linhas`);
