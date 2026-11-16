// Análise automática de um repositório (sem IA): stack, boas práticas, atividade, nota de 0 a 10 e pontos a melhorar.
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

const TESTS = /(^|\/)(tests?|__tests__|specs?)\/|\.(test|spec)\.[cm]?[jt]sx?$|_test\.(go|py|rs)$|(^|\/)test_[^/]+\.py$|Tests?\.cs$|\.Tests?\/|Test\.java$|_spec\.rb$/;
const CI = /^\.github\/workflows\/[^/]+\.ya?ml$|^\.gitlab-ci\.yml$|^azure-pipelines\.ya?ml$|^\.circleci\/|^Jenkinsfile$/;
const LINT = /(^|\/)(\.eslintrc(\.\w+)?|eslint\.config\.[cm]?[jt]s|\.prettierrc(\.\w+)?|prettier\.config\.[cm]?js|biome\.jsonc?|\.editorconfig|\.?rustfmt\.toml|clippy\.toml|\.flake8|ruff\.toml|\.pylintrc|\.golangci\.ya?ml|\.stylelintrc(\.\w+)?|\.clang-format|checkstyle\.xml|\.rubocop\.yml)$/;
const LINT_IN_MANIFEST = /"(eslint|prettier|@biomejs\/biome)"\s*:|\[tool\.(ruff|black|pylint|flake8)\]/;
const ARTIFACTS = [
  ['node_modules/', /(^|\/)node_modules\//],
  ['__pycache__/', /(^|\/)__pycache__\//],
  ['venv/', /(^|\/)\.?venv\//],
  ['target/ (Rust)', /^target\/(debug|release)\//],
  ['bin/ e obj/ (.NET)', /(^|\/)(bin|obj)\/(Debug|Release)\//],
];
const SECRET = /(^|\/)(\.env(\.(local|dev|development|prod|production|staging))?|id_(rsa|ed25519)|credentials\.json|[^/]*\.(pem|p12|pfx))$/;
const RUN_SECTION = /^#{1,4}\s*.*(instala|install|como (rodar|executar|usar)|getting started|quick ?start|usage|\buso\b|execu|running|\brun\b|setup|configura|build)/im;

/** fix: texto da tarefa criada quando a checagem falha (estável, para não duplicar nem reabrir na próxima análise). short: nome no resumo. */
const CHECKS = [
  { id: 'readme', weight: 2, label: 'README', short: 'README', fix: 'Escrever um README: o que o projeto faz, stack e como rodar' },
  { id: 'readme-run', weight: 1, label: 'README explica como rodar', short: 'instruções de execução', fix: 'Adicionar ao README a seção "Como executar" com os comandos' },
  { id: 'description', weight: 0.5, label: 'Descrição no GitHub', short: 'descrição', fix: 'Preencher a descrição do repositório no GitHub' },
  { id: 'topics', weight: 0.5, label: 'Tópicos no GitHub', short: 'tópicos', fix: 'Adicionar tópicos ao repositório no GitHub (linguagem, framework, domínio)' },
  { id: 'license', weight: 1, label: 'Licença', short: 'licença', fix: 'Adicionar um arquivo LICENSE (ex.: MIT)' },
  { id: 'gitignore', weight: 0.5, label: '.gitignore', short: '.gitignore', fix: 'Adicionar um .gitignore adequado à stack' },
  { id: 'tests', weight: 2, label: 'Testes automatizados', short: 'testes', fix: 'Adicionar testes automatizados para as regras principais' },
  { id: 'ci', weight: 1.5, label: 'Integração contínua (CI)', short: 'CI', fix: 'Configurar CI (ex.: GitHub Actions) com build e testes a cada push' },
  { id: 'lint', weight: 0.5, label: 'Lint e formatação', short: 'lint', fix: 'Configurar lint e formatação automática para a stack' },
  { id: 'artifacts', weight: 1, label: 'Sem pastas geradas versionadas', short: 'tirar pastas geradas do repositório', fix: 'Tirar do repositório as pastas geradas e listá-las no .gitignore' },
  { id: 'secrets', weight: 1.5, label: 'Sem arquivos de segredo versionados', short: 'tirar arquivos de segredo do repositório', fix: 'Remover arquivos de segredo do repositório, trocar as credenciais expostas e ignorá-los no .gitignore' },
  { id: 'activity', weight: 0.5, label: 'Commits nos últimos 6 meses', short: '', fix: '' },
];
export const CHECK_FIXES = Object.fromEntries(CHECKS.map((c) => [c.id, c.fix]));

const basename = (path) => path.split('/').pop();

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

/** data: saída de github.collectRepo. now: para testes. */
export function analyzeRepo(data, now = Date.now()) {
  const { repo, files, readme, commits, manifests } = data;
  const paths = files.map((f) => f.path);
  const languages = percentages(data.languages);
  const stack = detectStack(files, manifests);
  const lastCommitAt = Math.max(0, ...commits.map((c) => c.at));
  const commits90d = commits.filter((c) => c.at > now - 90 * DAY).length;
  const authors = new Set(commits.map((c) => c.author).filter(Boolean)).size;
  const artifacts = ARTIFACTS.filter(([, re]) => paths.some((p) => re.test(p))).map(([label]) => label);
  const secrets = paths.filter((p) => SECRET.test(p) && !/example|sample|template/i.test(p)).slice(0, 5);
  const hasTests = paths.some((p) => TESTS.test(p));
  const rustNote = !hasTests && languages[0]?.name === 'Rust' ? ' (testes dentro do código com #[cfg(test)] não aparecem nesta análise)' : '';

  const results = {
    readme: [readme.trim().length >= 300, readme.trim() ? `${readme.trim().length.toLocaleString('pt-BR')} caracteres` : 'não encontrado'],
    'readme-run': [RUN_SECTION.test(readme) && /```|^ {4}\S/m.test(readme), ''],
    description: [!!repo.description.trim(), repo.description.trim()],
    topics: [repo.topics.length > 0, repo.topics.join(', ')],
    license: [!!repo.license && repo.license !== 'NOASSERTION', repo.license === 'NOASSERTION' ? 'arquivo de licença não reconhecido' : repo.license],
    gitignore: [paths.some((p) => basename(p) === '.gitignore'), ''],
    tests: [hasTests, hasTests ? '' : `não encontrei arquivos ou pastas de teste${rustNote}`],
    ci: [paths.some((p) => CI.test(p)), ''],
    lint: [paths.some((p) => LINT.test(p)) || manifests.some((m) => LINT_IN_MANIFEST.test(m.text)), ''],
    artifacts: [!artifacts.length, artifacts.join(', ')],
    secrets: [!secrets.length, secrets.join(', ')],
    activity: [repo.archived || lastCommitAt > now - 180 * DAY, lastCommitAt ? `último commit em ${new Date(lastCommitAt).toLocaleDateString('pt-BR')}` : 'sem commits'],
  };
  const checks = CHECKS.map((c) => ({ id: c.id, label: c.label, weight: c.weight, ok: results[c.id][0], detail: results[c.id][1], fix: c.fix }));
  const total = checks.reduce((n, c) => n + c.weight, 0);
  const score = Math.round((checks.reduce((n, c) => n + (c.ok ? c.weight : 0), 0) / total) * 100) / 10;
  const improvements = checks.filter((c) => !c.ok && c.fix).map((c) => ({ id: c.id, text: c.fix, detail: c.detail }));

  const parts = [];
  if (languages.length) parts.push(languages.slice(0, 3).map((l) => `${l.name} (${Math.round(l.pct)}%)`).join(', '));
  if (stack.length) parts.push(stack.slice(0, 6).join(', '));
  parts.push(repo.archived ? 'arquivado' : commits90d ? `${commits90d} commit(s) nos últimos 90 dias` : lastCommitAt ? `sem commits há ${Math.round((now - lastCommitAt) / DAY)} dias` : 'sem commits');
  const shortOf = (id) => CHECKS.find((c) => c.id === id).short;
  const strong = checks.filter((c) => c.ok && c.weight >= 1 && !['artifacts', 'secrets'].includes(c.id)).map((c) => shortOf(c.id));
  const weak = improvements.map((i) => shortOf(i.id));
  const summary = `${parts.join(' · ')}.${strong.length ? ` Tem ${strong.join(', ')}.` : ''}${weak.length ? ` A melhorar: ${weak.join(', ')}.` : ' Cobre todas as boas práticas verificadas.'}`;

  return {
    score,
    summary,
    languages,
    stack,
    checks: checks.map(({ fix, weight, ...c }) => c),
    improvements,
    stats: { files: files.length, truncated: !!data.truncated, commits90d, lastCommitAt, authors, stars: repo.stars, forks: repo.forks, openIssues: repo.openIssues, sizeKb: repo.sizeKb },
  };
}

/** Termos para o classificador da Estudoteca achar a área e as subcategorias do repositório. */
export const repoKeywords = (data, analysis) => [...analysis.languages.map((l) => l.name), ...analysis.stack, ...data.repo.topics];

/** Lista de caminhos para o prompt da IA, sem pastas geradas, até max entradas. */
export function treeOutline(files, max = 200) {
  const skip = /(^|\/)(node_modules|vendor|dist|build|target|bin|obj|\.git|__pycache__|\.?venv)\//;
  const paths = files.map((f) => f.path).filter((p) => !skip.test(p)).sort();
  return paths.length > max ? [...paths.slice(0, max), `… e mais ${paths.length - max} arquivo(s)`] : paths;
}
