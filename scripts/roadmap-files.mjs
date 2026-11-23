// Lê o roadmap e o catálogo de livros direto da pasta de dados do workspace, para os scripts e os testes.
// A extensão recebe os mesmos arquivos pelo host local; a montagem é a mesma (assembleRoadmap).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assembleRoadmap } from '../extension/lib/roadmap.js';

export const workspace = fileURLToPath(new URL('../../../', import.meta.url));
export const dataDir = process.env.ESTUDOTECA_DATA_DIR || path.join(workspace, 'docs', 'estudoteca');

export const loadCatalog = () => JSON.parse(fs.readFileSync(path.join(dataDir, 'books.json'), 'utf8'));

export function loadRoadmap(id = 'dev-senior') {
  const dir = path.join(dataDir, 'roadmaps', id);
  const files = {};
  for (const name of fs.readdirSync(dir, { recursive: true })) {
    const file = path.join(dir, name);
    if (fs.statSync(file).isFile()) files[name.replace(/\\/g, '/')] = fs.readFileSync(file, 'utf8');
  }
  return assembleRoadmap(files);
}
