// 🧪 Análise automática de um repositório (sem IA): linguagens, stack, atividade e a análise do código em si
// (lib/code-analysis.js), com a nota de 0 a 100, as dimensões, os achados e os trechos para a IA ler. Não verifica a
// vitrine do repositório (README, licença, tópicos, CI): ela não mede o código.
import { analyzeCode } from './code-analysis.js';

const DAY = 86_400_000;

// [tecnologia, manifesto onde procurar, padrão no conteúdo]
const PACKAGE = /package\.json$/;
const CARGO = /Cargo\.toml$/;
const PYTHON = /(requirements\.txt|pyproject\.toml)$/;
const GO = /go\.mod$/;
const DOTNET = /\.csproj$/;
const JVM = /(pom\.xml|build\.gradle(\.kts)?)$/;
const npm = (name) => new RegExp(`"${name.replace(/[/.]/g, '\\$&')}"\\s*:`);
const crate = (name) => new RegExp(`^\\s*${name}\\s*=`, 'm');
const pip = (name) => new RegExp(`(^|["'\\s])${name}\\s*([=<>~!\\[;"']|$)`, 'im');
const TECH = [
  ['React', PACKAGE, npm('react')], ['Next.js', PACKAGE, npm('next')], ['Vue', PACKAGE, npm('vue')], ['Nuxt', PACKAGE, npm('nuxt')],
  ['Angular', PACKAGE, npm('@angular/core')], ['Svelte', PACKAGE, npm('svelte')], ['Express', PACKAGE, npm('express')],
  ['NestJS', PACKAGE, npm('@nestjs/core')], ['Fastify', PACKAGE, npm('fastify')], ['Vite', PACKAGE, npm('vite')],
  ['TypeScript', PACKAGE, npm('typescript')], ['Tailwind CSS', PACKAGE, npm('tailwindcss')], ['Prisma', PACKAGE, npm('@prisma/client')],
  ['Electron', PACKAGE, npm('electron')], ['Jest', PACKAGE, npm('jest')], ['Vitest', PACKAGE, npm('vitest')],
  ['Playwright', PACKAGE, npm('@playwright/test')], ['Cypress', PACKAGE, npm('cypress')],
  ['Tokio', CARGO, crate('tokio')], ['Axum', CARGO, crate('axum')], ['Actix Web', CARGO, crate('actix-web')], ['Rocket', CARGO, crate('rocket')],
  ['Serde', CARGO, crate('serde')], ['SQLx', CARGO, crate('sqlx')], ['Diesel', CARGO, crate('diesel')], ['Clap', CARGO, crate('clap')],
  ['Reqwest', CARGO, crate('reqwest')], ['Tauri', CARGO, crate('tauri')],
  ['Django', PYTHON, pip('django')], ['Flask', PYTHON, pip('flask')], ['FastAPI', PYTHON, pip('fastapi')], ['Pandas', PYTHON, pip('pandas')],
  ['NumPy', PYTHON, pip('numpy')], ['PyTorch', PYTHON, pip('torch')], ['TensorFlow', PYTHON, pip('tensorflow')],
  ['scikit-learn', PYTHON, pip('scikit-learn')], ['SQLAlchemy', PYTHON, pip('sqlalchemy')], ['pytest', PYTHON, pip('pytest')],
  ['Gin', GO, /gin-gonic\/gin/], ['Echo', GO, /labstack\/echo/], ['Fiber', GO, /gofiber\/fiber/], ['GORM', GO, /gorm\.io\/gorm/],
  ['ASP.NET Core', DOTNET, /Microsoft\.NET\.Sdk\.Web|Microsoft\.AspNetCore/], ['Entity Framework Core', DOTNET, /Microsoft\.EntityFrameworkCore/],
  ['xUnit', DOTNET, /"xunit"|Include="xunit/i], ['NUnit', DOTNET, /Include="NUnit/i], ['MediatR', DOTNET, /Include="MediatR/], ['Dapper', DOTNET, /Include="Dapper/],
  ['Serilog', DOTNET, /Include="Serilog/], ['MassTransit', DOTNET, /Include="MassTransit/], ['FluentValidation', DOTNET, /Include="FluentValidation/],
  ['Spring Boot', JVM, /spring-boot/], ['JUnit', JVM, /junit/i],
  ['Laravel', /composer\.json$/, /laravel\/framework/], ['Symfony', /composer\.json$/, /symfony\/framework-bundle/],
  ['Ruby on Rails', /Gemfile$/, /gem ['"]rails['"]/], ['Flutter', /pubspec\.yaml$/, /^\s*flutter:/m],
];
// [tecnologia, arquivo que denuncia]
const TOOLING = [
  ['Docker', /(^|\/)(Dockerfile|docker-compose\.ya?ml|compose\.ya?ml)$/],
  ['GitHub Actions', /^\.github\/workflows\/[^/]+\.ya?ml$/],
  ['Terraform', /\.tf$/],
  ['Helm', /(^|\/)Chart\.yaml$/],
];

// As tarefas que a análise antiga criava (README, licença, CI, lint…): saem dos projetos enquanto não foram feitas
// (lib/db.js), porque não medem o código. A de arquivos de segredo versionados continua: é um problema real.
export const LEGACY_TASKS = [
  'Escrever um README: o que o projeto faz, stack e como rodar',
  'Adicionar ao README a seção "Como executar" com os comandos',
  'Preencher a descrição do repositório no GitHub',
  'Adicionar tópicos ao repositório no GitHub (linguagem, framework, domínio)',
  'Adicionar um arquivo LICENSE (ex.: MIT)',
  'Adicionar um .gitignore adequado à stack',
  'Adicionar testes automatizados para as regras principais',
  'Configurar CI (ex.: GitHub Actions) com build e testes a cada push',
  'Configurar lint e formatação automática para a stack',
  'Tirar do repositório as pastas geradas e listá-las no .gitignore',
];

export const ANALYSIS_VERSION = 2;

function percentages(languages) {
  const total = Object.values(languages || {}).reduce((a, b) => a + b, 0);
  if (!total) return [];
  return Object.entries(languages)
    .map(([name, bytes]) => ({ name, pct: Math.round((bytes / total) * 1000) / 10 }))
    .filter((l) => l.pct >= 1)
    .sort((a, b) => b.pct - a.pct)
    .slice(0, 6);
}

function detectStack(files, manifests) {
  const found = new Set();
  for (const [name, file, pattern] of TECH) {
    if (manifests.some((m) => file.test(m.path) && pattern.test(m.text))) found.add(name);
  }
  for (const [name, pattern] of TOOLING) if (files.some((f) => pattern.test(f.path))) found.add(name);
  return [...found];
}

const lower = (text) => text.charAt(0).toLowerCase() + text.slice(1);

/** O resumo da análise em uma linha: linguagens, stack, atividade e a nota do código, com o melhor e o pior. */
function summarize({ languages, stack, repo, commits90d, lastCommitAt, code, now }) {
  const parts = [];
  if (languages.length) parts.push(languages.slice(0, 3).map((l) => `${l.name} (${Math.round(l.pct)}%)`).join(', '));
  if (stack.length) parts.push(stack.slice(0, 6).join(', '));
  parts.push(repo.archived ? 'arquivado' : commits90d ? `${commits90d} commit(s) nos últimos 90 dias` : lastCommitAt ? `sem commits há ${Math.round((now - lastCommitAt) / DAY)} dias` : 'sem commits');
  const head = `${parts.join(' · ')}.`;
  const m = code.metrics;
  if (!m.sampledFiles) return `${head} Não deu para ler o código: repositório vazio ou sem arquivos de código reconhecidos.`;
  const measured = code.dimensions.filter((d) => d.score != null).sort((a, b) => b.score - a.score);
  const best = measured.filter((d) => d.score >= 75).slice(0, 2).map((d) => lower(d.label));
  const worst = measured.filter((d) => d.score < 60).slice(-2).reverse().map((d) => lower(d.label));
  const read = `Código ${code.score}/100, lido em ${m.sampledFiles} de ${m.sourceFiles} arquivo(s) (~${m.estimatedLines.toLocaleString('pt-BR')} linhas)`;
  const verdict = [best.length ? `melhor em ${best.join(' e ')}` : '', worst.length ? `a melhorar: ${worst.join(' e ')}` : ''].filter(Boolean).join('; ');
  return `${head} ${read}${verdict ? `: ${verdict}` : ''}.`;
}

/**
 * data: saída de github.collectRepo (com sources, o código lido). now: para testes. A nota (0 a 100) é a do código
 * (code-analysis.js); README, licença, tópicos e CI não entram.
 */
export function analyzeRepo(data, now = Date.now()) {
  const { repo, files, commits, manifests } = data;
  const languages = percentages(data.languages);
  const stack = detectStack(files, manifests);
  const lastCommitAt = Math.max(0, ...commits.map((c) => c.at));
  const commits90d = commits.filter((c) => c.at > now - 90 * DAY).length;
  const authors = new Set(commits.map((c) => c.author).filter(Boolean)).size;
  const code = analyzeCode({ files, sources: data.sources || [] });
  return {
    version: ANALYSIS_VERSION,
    score: code.score,
    summary: summarize({ languages, stack, repo, commits90d, lastCommitAt, code, now }),
    languages,
    stack,
    ref: repo.defaultBranch || '',
    lowConfidence: code.lowConfidence,
    dimensions: code.dimensions,
    metrics: code.metrics,
    findings: code.findings,
    hotspots: code.hotspots,
    stats: { files: files.length, truncated: !!data.truncated, commits90d, lastCommitAt, authors, stars: repo.stars, forks: repo.forks, openIssues: repo.openIssues, sizeKb: repo.sizeKb },
  };
}

/** Termos para o classificador da Sinapse achar a área e as subcategorias do repositório. */
export const repoKeywords = (data, analysis) => [...analysis.languages.map((l) => l.name), ...analysis.stack, ...data.repo.topics];

/** Lista de caminhos para o prompt da IA, sem pastas geradas, até max entradas. */
export function treeOutline(files, max = 200) {
  const skip = /(^|\/)(node_modules|vendor|dist|build|target|bin|obj|\.git|__pycache__|\.?venv)\//;
  const paths = files.map((f) => f.path).filter((p) => !skip.test(p)).sort();
  return paths.length > max ? [...paths.slice(0, max), `… e mais ${paths.length - max} arquivo(s)`] : paths;
}
