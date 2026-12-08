// Onde estão os dados da Sinapse para os scripts. O código (este repositório) e os dados (o repositório de dados,
// com library/, aulas/, roadmaps/ e books/) ficam em pastas separadas. A pasta de dados vem, nesta ordem:
// 1. da variável SINAPSE_DADOS (a pasta de dados em si; o host a passa ao Claude Code nas aulas);
// 2. do host/config.json que o install.ps1 grava (workspace + dataDir + booksDir);
// 3. do repositório de dados ao lado deste: ../sinapse-dados.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const appDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function fromConfig() {
  try {
    const config = JSON.parse(fs.readFileSync(path.join(appDir, 'host', 'config.json'), 'utf8'));
    if (typeof config.workspace !== 'string' || !config.workspace) return null;
    return {
      workspace: config.workspace,
      dataRoot: path.resolve(config.workspace, config.dataDir || '.'),
      booksRoot: path.resolve(config.workspace, config.booksDir || 'books'),
    };
  } catch {
    return null;
  }
}

function resolve() {
  if (process.env.SINAPSE_DADOS) {
    const dataRoot = path.resolve(process.env.SINAPSE_DADOS);
    return { workspace: dataRoot, dataRoot, booksRoot: path.join(dataRoot, 'books') };
  }
  const configured = fromConfig();
  if (configured) return configured;
  const sibling = path.resolve(appDir, '..', 'sinapse-dados');
  return { workspace: sibling, dataRoot: sibling, booksRoot: path.join(sibling, 'books') };
}

/** workspace: o repositório de dados; dataRoot: a pasta de dados nele; booksRoot: os PDFs. */
export const { workspace, dataRoot, booksRoot } = resolve();
