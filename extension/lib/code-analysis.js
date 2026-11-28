// 🧪 Análise do código de um repositório, sem IA: lê uma amostra dos arquivos de código e mede o código em si
// (organização, tamanho e complexidade das funções, duplicação, tratamento de erros, segurança, legibilidade e testes),
// com uma nota de 0 a 100 por dimensão, achados com arquivo e linha e os trechos que mais merecem atenção (para a IA
// ver o código de verdade). Funções puras: escolher os arquivos a ler (pickSourceFiles) e analisá-los (analyzeCode) não
// tocam na rede nem no DOM. As medidas são heurísticas por linguagem (sem compilador): servem para comparar e evoluir,
// não como verdade absoluta.

// ---------- linguagens ----------

// family: como achar as funções (chaves, indentação do Python ou def…end do Ruby). single: o que é a aspa simples
// (string, literal de caractere, lifetime do Rust ou nada). As demais chaves ligam as strings especiais da linguagem.
const LANGS = {
  js: { family: 'brace', label: 'JavaScript', fence: 'js', single: 'string', template: true, regex: true, slash: true },
  ts: { family: 'brace', label: 'TypeScript', fence: 'ts', single: 'string', template: true, regex: true, slash: true },
  java: { family: 'brace', label: 'Java', fence: 'java', single: 'char', triple: true, slash: true },
  kotlin: { family: 'brace', label: 'Kotlin', fence: 'kotlin', single: 'char', triple: true, slash: true },
  scala: { family: 'brace', label: 'Scala', fence: 'scala', single: 'char', triple: true, slash: true },
  csharp: { family: 'brace', label: 'C#', fence: 'csharp', single: 'char', verbatim: true, triple: true, slash: true },
  go: { family: 'brace', label: 'Go', fence: 'go', single: 'char', backtick: true, slash: true },
  rust: { family: 'brace', label: 'Rust', fence: 'rust', single: 'lifetime', rawRust: true, nested: true, slash: true },
  c: { family: 'brace', label: 'C', fence: 'c', single: 'char', slash: true },
  cpp: { family: 'brace', label: 'C++', fence: 'cpp', single: 'char', slash: true },
  swift: { family: 'brace', label: 'Swift', fence: 'swift', single: 'none', triple: true, nested: true, slash: true },
  php: { family: 'brace', label: 'PHP', fence: 'php', single: 'string', hash: true, slash: true },
  dart: { family: 'brace', label: 'Dart', fence: 'dart', single: 'string', triple: true, slash: true },
  python: { family: 'python', label: 'Python', fence: 'python', single: 'string', triple: true, hash: true },
  ruby: { family: 'ruby', label: 'Ruby', fence: 'ruby', single: 'string', hash: true, beginEnd: true },
};
const EXTENSIONS = {
  js: 'js', jsx: 'js', mjs: 'js', cjs: 'js', vue: 'js', svelte: 'js',
  ts: 'ts', tsx: 'ts', mts: 'ts', cts: 'ts',
  java: 'java', kt: 'kotlin', kts: 'kotlin', scala: 'scala',
  cs: 'csharp', go: 'go', rs: 'rust',
  c: 'c', h: 'c', cpp: 'cpp', cc: 'cpp', cxx: 'cpp', hpp: 'cpp', hh: 'cpp', hxx: 'cpp',
  swift: 'swift', php: 'php', dart: 'dart', py: 'python', rb: 'ruby',
};

// Pastas de dependências, de saída do build e de código gerado: não são o código da pessoa.
const VENDOR = /(^|\/)(node_modules|bower_components|vendor|vendors|third[_-]?party|external|deps|dist|build|out|target|obj|coverage|\.next|\.nuxt|\.svelte-kit|\.angular|\.gradle|\.idea|\.vscode|__pycache__|\.?venv|site-packages|Pods|Carthage|DerivedData|wwwroot\/lib|generated|[Mm]igrations|\.git)\//;
const NET_OUTPUT = /(^|\/)bin\/(Debug|Release|x64|x86)\//;
const GENERATED = /(\.min\.[cm]?js|\.bundle\.js|\.d\.ts|\.g\.cs|\.g\.i\.cs|\.designer\.cs|AssemblyInfo\.cs|\.pb\.go|_pb2(_grpc)?\.py|\.generated\.\w+)$/i;
// Arquivos de configuração do build em linguagem de programação: não são o código do projeto.
const BUILD_SCRIPT = /(^|\/)([\w.-]+\.config\.[cm]?[jt]s|gulpfile\.[jt]s|gruntfile\.js|karma\.conf\.js|setup\.py|conftest\.py|[\w.-]+\.gradle\.kts|Package\.swift)$/i;
const TEST_PATH = /(^|\/)(tests?|__tests__|specs?|e2e|testing)\/|\.(test|spec)\.[cm]?[jt]sx?$|_test\.(go|py|rs)$|(^|\/)test_[^/]+\.py$|\wTests?\.(cs|java|kt|swift|scala)$|\.Tests?\/|(^|\/)src\/test\/|_spec\.rb$|\wSpec\.(scala|kt|groovy)$/;
// Configuração que costuma guardar senhas e chaves: lida só para procurar segredos.
const CONFIG = /(^|\/)(appsettings(\.[\w-]+)?\.json|application(-[\w-]+)?\.(properties|ya?ml)|\.env(\.[\w-]+)?|config\.(json|ya?ml)|settings\.py|docker-compose(\.[\w-]+)?\.ya?ml|web\.config)$/i;
const NOT_REAL = /example|sample|template|exemplo|modelo|\.dist$/i;
// Arquivo de segredo versionado (pelo nome).
const SECRET_FILE = /(^|\/)(\.env(\.(local|dev|development|prod|production|staging))?|id_(rsa|ed25519)|credentials\.json|[^/]*\.(pem|p12|pfx|key))$/;
// Acima disso, o arquivo provavelmente é gerado ou de dados: não entra na amostra.
const MAX_FILE_BYTES = 150_000;

const extensionOf = (path) => (path.match(/\.([a-z0-9]+)$/i)?.[1] || '').toLowerCase();

/** A linguagem do arquivo (chave de LANGS) ou '' se não é código que a análise lê. */
export function languageOf(path) {
  const p = String(path || '');
  if (VENDOR.test(p) || NET_OUTPUT.test(p) || GENERATED.test(p) || BUILD_SCRIPT.test(p)) return '';
  return EXTENSIONS[extensionOf(p)] || '';
}

export const languageLabel = (lang) => LANGS[lang]?.label || lang;
export const fenceOf = (path) => LANGS[languageOf(path)]?.fence || '';
export const isTestPath = (path) => TEST_PATH.test(String(path || ''));
const isConfigPath = (path) => CONFIG.test(path) && !NOT_REAL.test(path) && !VENDOR.test(path);
const dirOf = (path) => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '.');

/** Os arquivos da árvore separados: código, testes (em linguagem de código) e configuração com possíveis segredos. */
export function classifyFiles(files = []) {
  const source = [];
  const tests = [];
  const config = [];
  for (const file of files) {
    const path = String(file?.path || '');
    const lang = languageOf(path);
    if (lang) (isTestPath(path) ? tests : source).push({ path, size: Number(file.size) || 0, lang });
    else if (isConfigPath(path)) config.push({ path, size: Number(file.size) || 0 });
  }
  return { source, tests, config };
}

/**
 * Os arquivos a ler para a análise, até maxFiles e maxBytes: os maiores arquivos de código (onde os problemas se
 * concentram), depois um de cada pasta ainda não lida (para a amostra cobrir o projeto), depois os maiores que sobrarem;
 * por fim, até maxTests testes (para a IA ver como eles são escritos) e maxConfig configurações (para procurar segredos).
 */
export function pickSourceFiles(files = [], { maxFiles = 40, maxBytes = 900_000, maxTests = 2, maxConfig = 3 } = {}) {
  const { source, tests, config } = classifyFiles(files);
  const bySize = (list) => list.filter((f) => f.size >= 30 && f.size <= MAX_FILE_BYTES).sort((a, b) => b.size - a.size || a.path.localeCompare(b.path));
  const picked = new Set();
  let bytes = 0;
  const take = (file, limit) => {
    if (picked.size >= limit || picked.has(file.path) || bytes + file.size > maxBytes) return false;
    picked.add(file.path);
    bytes += file.size;
    return true;
  };
  const code = bySize(source);
  for (const file of code) if (picked.size < Math.ceil(maxFiles * 0.6)) take(file, maxFiles);
  const covered = new Set([...picked].map(dirOf));
  for (const file of code) if (!covered.has(dirOf(file.path)) && take(file, maxFiles)) covered.add(dirOf(file.path));
  for (const file of code) take(file, maxFiles);
  const sourceCount = picked.size;
  for (const file of bySize(tests).filter((f) => f.size <= 60_000)) take(file, sourceCount + maxTests);
  const before = picked.size;
  const configs = config.filter((f) => f.size > 0 && f.size <= 60_000).sort((a, b) => a.path.split('/').length - b.path.split('/').length || a.path.localeCompare(b.path));
  for (const file of configs) take(file, before + maxConfig);
  return [...picked];
}

// ---------- leitura: sem comentários e sem o conteúdo das strings ----------

const REGEX_BEFORE = '(,=:[!&|?{};+-*%<>~^';
const REGEX_KEYWORDS = /^(return|typeof|case|do|else|in|of|new|delete|void|throw|yield|await)$/;
const isWordChar = (ch) => !!ch && /[\w$]/.test(ch);

/**
 * O código sem os comentários e com as strings vazias ("" no lugar do texto), com as quebras de linha no lugar: os
 * números de linha continuam valendo, e chaves, palavras e operadores dentro de strings e comentários não contam.
 * comments: o texto de cada linha de comentário (as docstrings do Python contam como comentário).
 */
export function scanCode(text, lang) {
  const cfg = LANGS[lang] || LANGS.c;
  const src = String(text || '').replace(/\r\n?/g, '\n');
  const n = src.length;
  const out = [];
  const comments = [];
  let line = 1;
  let prev = '';
  let word = '';
  let i = 0;
  const comment = (start, body) => {
    body.split('\n').forEach((part, k) => {
      const t = part.trim();
      if (t) comments.push({ line: start + k, text: t });
    });
  };
  // Pula um trecho (comentário ou string) deixando só as quebras de linha.
  const skip = (from, to) => {
    for (let k = from; k < to; k++) {
      if (src[k] === '\n') {
        out.push('\n');
        line++;
      }
    }
  };
  const atLineStart = (k) => {
    for (let j = k - 1; j >= 0 && src[j] !== '\n'; j--) if (src[j] !== ' ' && src[j] !== '\t') return false;
    return true;
  };
  const emit = (literal, from, to) => {
    out.push(literal);
    skip(from, to);
    prev = literal.at(-1);
    word = '';
    i = to;
  };
  while (i < n) {
    const ch = src[i];
    const next = src[i + 1];
    if (ch === '\n') {
      out.push('\n');
      line++;
      i++;
      continue;
    }
    // Comentário de linha (// ou #; no PHP, #[ é atributo).
    if ((cfg.slash && ch === '/' && next === '/') || (cfg.hash && ch === '#' && !(lang === 'php' && next === '['))) {
      let end = src.indexOf('\n', i);
      if (end < 0) end = n;
      comment(line, src.slice(i + (ch === '#' ? 1 : 2), end));
      i = end;
      continue;
    }
    // Comentário de bloco (aninhado no Rust e no Swift).
    if (cfg.slash && ch === '/' && next === '*') {
      const start = line;
      let depth = 1;
      let k = i + 2;
      while (k < n && depth > 0) {
        if (cfg.nested && src[k] === '/' && src[k + 1] === '*') {
          depth++;
          k += 2;
        } else if (src[k] === '*' && src[k + 1] === '/') {
          depth--;
          k += 2;
        } else k++;
      }
      comment(start, src.slice(i + 2, Math.max(i + 2, k - 2)).replace(/^\s*\*+ ?/gm, ''));
      skip(i, k);
      i = k;
      continue;
    }
    if (cfg.beginEnd && ch === '=' && src.startsWith('=begin', i) && atLineStart(i)) {
      const found = src.indexOf('\n=end', i);
      const k = found < 0 ? n : found + 5;
      comment(line, src.slice(i + 6, Math.max(i + 6, k - 4)));
      skip(i, k);
      i = k;
      continue;
    }
    // Strings de três aspas (Python, Kotlin, blocos de texto do Java, Swift, Dart, C# 11, Scala).
    if (cfg.triple && (ch === '"' || (ch === "'" && cfg.single === 'string')) && next === ch && src[i + 2] === ch) {
      const quote = ch.repeat(3);
      let k = i + 3;
      while (k < n && !src.startsWith(quote, k)) k += src[k] === '\\' && lang !== 'csharp' ? 2 : 1;
      k = Math.min(n, k + 3);
      if (lang === 'python' && atLineStart(i)) comment(line, src.slice(i + 3, Math.max(i + 3, k - 3)));
      emit(ch + ch, i, k);
      continue;
    }
    // C#: @"…" e $@"…" (sem escapes; "" é uma aspa).
    if (cfg.verbatim && ch === '"' && (src[i - 1] === '@' || (src[i - 1] === '$' && src[i - 2] === '@'))) {
      let k = i + 1;
      while (k < n) {
        if (src[k] === '"') {
          if (src[k + 1] === '"') {
            k += 2;
            continue;
          }
          break;
        }
        k++;
      }
      emit('""', i, Math.min(n, k + 1));
      continue;
    }
    // Rust: r"…" e r#"…"# (também br"…").
    if (cfg.rawRust && ch === 'r' && (next === '"' || next === '#') && !isWordChar(src[i - 1] === 'b' ? src[i - 2] : src[i - 1])) {
      let k = i + 1;
      while (src[k] === '#') k++;
      if (src[k] === '"') {
        const close = `"${'#'.repeat(k - i - 1)}`;
        const end = src.indexOf(close, k + 1);
        emit('r""', i, end < 0 ? n : end + close.length);
        continue;
      }
    }
    // Strings com crase: as do Go (cruas) e os template literals do JS (com ${…}).
    if ((cfg.backtick || cfg.template) && ch === '`') {
      let k = i + 1;
      let depth = 0;
      while (k < n) {
        const c = src[k];
        if (cfg.template) {
          if (c === '\\') {
            k += 2;
            continue;
          }
          if (depth === 0 && c === '`') break;
          if (c === '$' && src[k + 1] === '{') {
            depth++;
            k += 2;
            continue;
          }
          if (depth > 0 && c === '{') depth++;
          else if (depth > 0 && c === '}') depth--;
        } else if (c === '`') break;
        k++;
      }
      emit('``', i, Math.min(n, k + 1));
      continue;
    }
    if (ch === '"' || (ch === "'" && cfg.single === 'string')) {
      let k = i + 1;
      while (k < n && src[k] !== ch) {
        if (src[k] === '\\') k++;
        else if (src[k] === '\n' && lang !== 'ruby' && lang !== 'php') break;
        k++;
      }
      emit(ch + ch, i, Math.min(n, k + 1));
      continue;
    }
    // Literal de caractere ('a', '\n', '😀'). No Rust, 'a sem fechar é um lifetime: fica como código.
    if (ch === "'" && (cfg.single === 'char' || cfg.single === 'lifetime')) {
      let k = i + 1;
      if (src[k] === '\\') {
        k += 2;
        while (k < n && k < i + 14 && src[k] !== "'" && src[k] !== '\n') k++;
      } else {
        k += (src.codePointAt(k) || 0) > 0xffff ? 2 : 1;
      }
      if (src[k] === "'") {
        emit("''", i, k + 1);
        continue;
      }
    }
    // Regex literal do JavaScript: / depois de um operador, de um abre-parêntese ou de return.
    if (cfg.regex && ch === '/' && next !== '/' && next !== '*' && (!prev || REGEX_BEFORE.includes(prev) || (isWordChar(prev) && REGEX_KEYWORDS.test(word)))) {
      let k = i + 1;
      let inClass = false;
      while (k < n && src[k] !== '\n') {
        const c = src[k];
        if (c === '\\') {
          k += 2;
          continue;
        }
        if (c === '[') inClass = true;
        else if (c === ']') inClass = false;
        else if (c === '/' && !inClass) break;
        k++;
      }
      if (src[k] === '/') {
        k++;
        while (/[a-z]/i.test(src[k] || '')) k++;
        emit('/r/', i, k);
        continue;
      }
    }
    out.push(ch);
    if (isWordChar(ch)) word = isWordChar(src[i - 1]) ? word + ch : ch;
    else if (!/\s/.test(ch)) word = '';
    if (!/\s/.test(ch)) prev = ch;
    i++;
  }
  return { code: out.join(''), comments };
}

// ---------- funções ----------

// Abre um bloco de controle (conta no aninhamento): if, for, while, switch, try… (e o else, o catch e o finally).
const CONTROL_START = /^(?:else\b|if\b|for\b|foreach\b|while\b|do\b|switch\b|try\b|catch\b|finally\b|using\b|lock\b|fixed\b|synchronized\b|match\b|loop\b|select\b|when\b|guard\b|case\b|default\b|unless\b|checked\b|unchecked\b|with\b|repeat\b)/;
// Corpo de classe, interface, módulo…: não é função.
const TYPE_DECL = /\b(?:class|struct|interface|enum|namespace|impl|trait|record|object|module|extension|protocol|union|package)\b/;
const NOT_A_NAME = new Set(['if', 'for', 'foreach', 'while', 'switch', 'catch', 'using', 'lock', 'fixed', 'synchronized', 'return', 'sizeof', 'typeof', 'nameof', 'when', 'match', 'checked', 'unchecked', 'await', 'new', 'throw', 'else', 'do', 'try', 'case', 'default', 'guard', 'in', 'of', 'constexpr', 'super', 'this', 'base', 'delete', 'void', 'yield', 'assert', 'with', 'select', 'go', 'defer', 'not', 'and', 'or', 'function', 'fn', 'func', 'fun', 'def']);
// Depois dos parâmetros: const, throws, o tipo de retorno (": T", "-> T"), restrições (where) ou o inicializador do
// construtor do C# (": base(x)").
const SIGNATURE_TAIL = /^\s*(?:(?:const|noexcept|override|final|mutable|async|throws\s+[\w.,\s<>?]+|where\b[^{]*)\s*)*(?:(?::|->)\s*[^{;]*)?$/;
const ANONYMOUS = '(anônima)';

/** Fecha o parêntese aberto em open: o índice do ) correspondente, ou -1. */
function closingParen(text, open) {
  let depth = 0;
  for (let k = open; k < text.length; k++) {
    if (text[k] === '(') depth++;
    else if (text[k] === ')' && --depth === 0) return k;
  }
  return -1;
}

/** Quantos parâmetros (vírgulas no nível de cima), sem contar self, this e cls. */
function countParams(list) {
  const t = String(list || '').trim().replace(/,\s*$/, '');
  if (!t) return 0;
  let depth = 0;
  let count = 1;
  for (const ch of t) {
    if ('(<[{'.includes(ch)) depth++;
    else if (')>]}'.includes(ch)) depth--;
    else if (ch === ',' && depth === 0) count++;
  }
  if (/^(?:&?\s*(?:mut\s+)?self|cls|this)\b/.test(t.split(',')[0].trim())) count--;
  return Math.max(0, count);
}

/** Método, construtor ou função das linguagens de chaves sem palavra-chave (Java, C#, C, C++, Dart, métodos do JS). */
function plainFunction(header) {
  const s = header
    .replace(/@[\w.]+(?:\s*\((?:[^()]|\([^()]*\))*\))?/g, ' ')
    .replace(/^\s*(?:\[[^\]]*\]\s*)+/, ' ')
    .trim();
  const m = s.match(/(~?[A-Za-z_$][\w$]*)\s*(?:<[^()]*?>)?\s*\(/);
  if (!m || NOT_A_NAME.has(m[1])) return null;
  const prefix = s.slice(0, m.index);
  if (/[=+\-/%!(){}"'`|]/.test(prefix) || /\.\s*$/.test(prefix) || /\b(?:return|new|throw|await|yield|else|case|let|var|const)\s*$/.test(prefix)) return null;
  const open = m.index + m[0].length - 1;
  const close = closingParen(s, open);
  if (close < 0 || !SIGNATURE_TAIL.test(s.slice(close + 1))) return null;
  return { name: m[1], params: countParams(s.slice(open + 1, close)) };
}

/** Os parâmetros do primeiro parêntese depois de from (para as funções com palavra-chave). */
function paramsAfter(header, from = 0) {
  const open = header.indexOf('(', from);
  const close = open < 0 ? -1 : closingParen(header, open);
  return close < 0 ? 0 : countParams(header.slice(open + 1, close));
}

/** O que a chave que vem depois deste cabeçalho abre: { type: 'function', name, params }, { type: 'control' } ou outro. */
export function classifyHeader(raw, lang) {
  const h = String(raw || '').replace(/^[\s}]+/, '').replace(/\s+/g, ' ').trim();
  if (!h) return { type: 'other' };
  const head = h.split('(')[0];
  const keyword = head.match(/\b(fn|func|fun|function|def)\b/);
  if (TYPE_DECL.test(head) && !keyword) return { type: 'other' };
  if (keyword) {
    const at = keyword.index;
    const rest = h.slice(at);
    const named =
      rest.match(/^fn\s+([A-Za-z_]\w*)/) ||
      rest.match(/^func\s+(?:\([^)]*\)\s*)?([A-Za-z_]\w*)\s*[(<]/) ||
      rest.match(/^fun\s+(?:<[^>]*>\s*)?(?:[\w.<>]+\.)?([A-Za-z_]\w*)/) ||
      rest.match(/^def\s+([A-Za-z_]\w*)/) ||
      rest.match(/^function\b\s*\*?\s*([A-Za-z_$][\w$]*)/);
    const assigned = h.slice(0, at).match(/([A-Za-z_$][\w$.]*)\s*[:=]\s*(?:async\s+)?$/);
    // Os parâmetros vêm depois do nome (no Go, o primeiro parêntese pode ser o receptor do método).
    const from = named ? at + named.index + named[0].length - 1 : at;
    return { type: 'function', name: named?.[1] || assigned?.[1] || ANONYMOUS, params: paramsAfter(h, from) };
  }
  if (/=>\s*$/.test(h) && ['js', 'ts', 'csharp', 'dart'].includes(lang)) {
    const assigned = h.match(/(?:^|[\s,{(])([A-Za-z_$][\w$]*)\s*(?::[^=()]+)?[:=]\s*(?:async\s+)?(?:\([^()]*\)|[A-Za-z_$][\w$]*)\s*(?::\s*[^=]+)?=>\s*$/);
    const open = h.lastIndexOf('(');
    const params = /\)\s*(?::\s*[^=]+)?=>\s*$/.test(h) && open >= 0 ? countParams(h.slice(open + 1, h.lastIndexOf(')'))) : 1;
    return { type: 'function', name: assigned?.[1] || ANONYMOUS, params };
  }
  if (/->\s*$/.test(h) && lang === 'java') return { type: 'function', name: ANONYMOUS, params: 1 };
  const plain = plainFunction(h);
  if (plain) return { type: 'function', ...plain };
  return CONTROL_START.test(h) ? { type: 'control' } : { type: 'other' };
}

/**
 * As funções das linguagens de chaves, sobre as linhas já sem comentários nem strings: cada { recebe o cabeçalho que
 * vem antes dele (desde o último ;, { ou }, ou a linha anterior no estilo Allman, com a chave sozinha na linha). nest:
 * quantos blocos de controle (if, for, try…) chegam a ficar um dentro do outro na função.
 */
function braceFunctions(lines, lang) {
  const fns = [];
  const stack = [];
  let header = '';
  let headerLine = 0;
  let lastLine = '';
  let lastLineStart = 0;
  let parens = 0;
  // No Go, o ; separa as partes do if e do for (sem parênteses): não encerra o cabeçalho.
  const semicolonEnds = lang !== 'go';
  const owner = () => {
    for (let k = stack.length - 1; k >= 0; k--) if (stack[k].fn >= 0) return stack[k];
    return null;
  };
  for (let ln = 0; ln < lines.length; ln++) {
    const text = lines[ln];
    for (let c = 0; c < text.length; c++) {
      const ch = text[c];
      if (ch === '{') {
        const own = !!header.trim();
        const kind = classifyHeader(own ? header : lastLine, lang);
        const ctl = (stack.at(-1)?.ctl || 0) + (kind.type === 'control' ? 1 : 0);
        let fn = -1;
        if (kind.type === 'function') {
          fn = fns.length;
          fns.push({ name: kind.name, params: kind.params, line: (own ? headerLine : lastLineStart) + 1, body: ln + 1, end: 0, ctl, nest: 0 });
        } else if (kind.type === 'control') {
          const host = owner();
          if (host) fns[host.fn].nest = Math.max(fns[host.fn].nest, ctl - host.ctl);
        }
        stack.push({ fn, ctl });
        header = '';
        lastLine = '';
        parens = 0;
      } else if (ch === '}') {
        const top = stack.pop();
        if (top && top.fn >= 0) fns[top.fn].end = ln + 1;
        header = '';
        lastLine = '';
        parens = 0;
      } else if (ch === ';' && parens === 0 && semicolonEnds) {
        header = '';
        lastLine = '';
      } else {
        if (ch === '(') parens++;
        else if (ch === ')') parens = Math.max(0, parens - 1);
        if (!header.trim() && ch.trim()) headerLine = ln;
        header += ch;
      }
    }
    if (parens === 0) {
      if (header.trim()) {
        lastLine = header;
        lastLineStart = headerLine;
      }
      header = '';
    } else header += ' ';
  }
  return fns.filter((f) => f.end).map(({ ctl, ...f }) => f);
}

const indentOf = (line) => {
  let width = 0;
  for (const ch of line) {
    if (ch === ' ') width++;
    else if (ch === '\t') width += 4;
    else break;
  }
  return width;
};
const PY_BLOCK = /^(?:if|elif|else|for|while|try|except|finally|with|match|case|async\s+(?:for|with))\b.*:\s*$/;

/** Onde a assinatura do def termina (os parênteses fecham e vem o ":"), os parâmetros e se o corpo está na mesma linha. */
function pythonSignature(lines, start) {
  let depth = 0;
  let params = '';
  let opened = false;
  for (let j = start; j < lines.length && j < start + 60; j++) {
    const text = lines[j];
    for (let c = j === start ? text.indexOf('(') : 0; c >= 0 && c < text.length; c++) {
      const ch = text[c];
      if ('([{'.includes(ch)) {
        depth++;
        if (!opened) {
          opened = true;
          continue;
        }
      } else if (')]}'.includes(ch) && --depth === 0) {
        const rest = text.slice(c + 1);
        const colon = rest.indexOf(':');
        return { end: j, params, inline: colon >= 0 && rest.slice(colon + 1).trim() !== '' };
      }
      if (opened) params += ch;
    }
    params += ' ';
  }
  return { end: start, params: '', inline: true };
}

/** As funções do Python: o corpo é o que vem depois do def com indentação maior. nest: blocos de controle encaixados. */
function pythonFunctions(lines) {
  const fns = [];
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^(\s*)(?:async\s+)?def\s+([A-Za-z_]\w*)\s*\(/);
    if (!m) continue;
    const indent = indentOf(m[1]);
    const sig = pythonSignature(lines, i);
    let end = sig.end;
    let nest = 0;
    if (!sig.inline) {
      const open = [];
      for (let k = sig.end + 1; k < lines.length; k++) {
        const t = lines[k];
        if (!t.trim()) continue;
        const ind = indentOf(t);
        if (ind <= indent) break;
        end = k;
        while (open.length && open.at(-1) >= ind) open.pop();
        nest = Math.max(nest, open.length);
        if (PY_BLOCK.test(t.trim())) open.push(ind);
      }
    }
    fns.push({ name: m[2], params: countParams(sig.params), line: i + 1, body: sig.end + 1, end: end + 1, nest });
  }
  return fns;
}

/** As funções do Ruby: do def até o end na mesma indentação. */
function rubyFunctions(lines) {
  const fns = [];
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^(\s*)def\s+((?:self\.)?[A-Za-z_]\w*[?!=]?)\s*(\(([^)]*)\))?/);
    if (!m) continue;
    const indent = indentOf(m[1]);
    let end = -1;
    let nest = 0;
    for (let k = i + 1; k < lines.length; k++) {
      const t = lines[k];
      if (!t.trim()) continue;
      if (indentOf(t) === indent && /^\s*end\b/.test(t)) {
        end = k;
        break;
      }
      if (indentOf(t) <= indent) break;
      nest = Math.max(nest, Math.floor((indentOf(t) - indent) / 2) - 1);
    }
    if (end > i) fns.push({ name: m[2], params: countParams(m[4] || ''), line: i + 1, body: i + 1, end: end + 1, nest });
  }
  return fns;
}

const DECISIONS = {
  brace: /\b(?:if|for|foreach|while|case|catch|when|guard)\b|&&|\|\||\s\?\s/g,
  rust: /\b(?:if|for|while)\b|=>|&&|\|\|/g,
  python: /\b(?:if|elif|for|while|except|and|or|case)\b/g,
  ruby: /\b(?:if|elsif|unless|while|until|for|when|rescue)\b|&&|\|\||\b(?:and|or)\b/g,
};

/** As funções do arquivo, com o tamanho em linhas de código e a complexidade (1 + os pontos de decisão). */
export function findFunctions(code, lang) {
  const cfg = LANGS[lang] || LANGS.c;
  const lines = String(code || '').split('\n');
  const found = cfg.family === 'python' ? pythonFunctions(lines) : cfg.family === 'ruby' ? rubyFunctions(lines) : braceFunctions(lines, lang);
  const decisions = DECISIONS[lang === 'rust' ? 'rust' : cfg.family] || DECISIONS.brace;
  return found.map((f) => {
    const span = lines.slice(f.line - 1, f.end);
    const body = lines.slice(f.body - 1, f.end).join('\n');
    return { ...f, length: span.filter((l) => l.trim()).length, cc: 1 + (body.match(decisions) || []).length };
  });
}

// ---------- cada arquivo ----------

/** A linha (1…) de cada posição do texto. */
function lineFinder(text) {
  const starts = [0];
  for (let k = 0; k < text.length; k++) if (text[k] === '\n') starts.push(k + 1);
  return (pos) => {
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid] <= pos) lo = mid;
      else hi = mid - 1;
    }
    return lo + 1;
  };
}

const matchLines = (text, pattern, lineAt) => [...text.matchAll(pattern)].map((m) => lineAt(m.index));

// [id, peso por ocorrência, padrão (no código sem comentários e strings), linguagens]
const ERROR_SMELLS = [
  ['empty-catch', 3, /\bcatch\b\s*(?:\([^()]*\))?\s*\{\s*\}/g, ['js', 'ts', 'java', 'kotlin', 'scala', 'csharp', 'cpp', 'php', 'dart', 'swift']],
  ['empty-catch', 3, /\.catch\(\s*(?:(?:async\s*)?(?:\(\s*[\w$]*\s*\)|[\w$]+)\s*=>\s*\{\s*\}|function\s*\w*\s*\([^)]*\)\s*\{\s*\})\s*\)/g, ['js', 'ts']],
  ['empty-catch', 3, /\bexcept\b[^:\n]*:\s*(?:\n\s*)?pass\b/g, ['python']],
  ['empty-catch', 3, /\brescue\b[^\n]*\n\s*end\b/g, ['ruby']],
  ['broad-catch', 1, /\bcatch\s*\(\s*(?:final\s+)?\\?(?:java\.lang\.)?(?:System\.)?(?:Exception|Throwable|RuntimeException|\.\.\.)\b[^)]*\)|\bcatch\s*\{|\bcatch\s*\(\s*\w+\s*:\s*(?:Exception|Throwable)\s*\)/g, ['java', 'kotlin', 'scala', 'csharp', 'cpp', 'php']],
  ['broad-catch', 2, /\bexcept\s*:/g, ['python']],
  ['broad-catch', 1, /\bexcept\s+(?:Base)?Exception\b/g, ['python']],
  ['broad-catch', 1, /\brescue\s+Exception\b/g, ['ruby']],
  ['unwrap', 0.5, /\.unwrap\(\)/g, ['rust']],
  ['unwrap', 0.25, /\.expect\(/g, ['rust']],
  ['panic', 1, /\bpanic!\s*\(/g, ['rust']],
  ['stack-trace', 1, /\.printStackTrace\(\s*\)/g, ['java', 'kotlin']],
  ['generic-throw', 0.5, /\bthrow\s+new\s+(?:Exception|RuntimeException|Throwable|System\.Exception)\s*\(/g, ['java', 'csharp', 'kotlin']],
  ['ignored-error', 1.5, /,\s*_\s*:?=\s*[\w.]+\(|^\s*_\s*=\s*[\w.]+\(/gm, ['go']],
];

// [id, peso, padrão (no texto original), rótulo]
const SECRETS = [
  ['token', 30, /AKIA[0-9A-Z]{16}/g, 'chave de acesso da AWS'],
  ['token', 30, /\bgh[pousr]_[A-Za-z0-9]{36,}/g, 'token do GitHub'],
  ['token', 30, /\bsk-(?:proj-)?[A-Za-z0-9_-]{20,}/g, 'chave de API'],
  ['token', 30, /\bxox[baprs]-[A-Za-z0-9-]{10,}/g, 'token do Slack'],
  ['token', 30, /\bAIza[0-9A-Za-z_-]{35}\b/g, 'chave de API do Google'],
  ['private-key', 40, /-----BEGIN (?:RSA |EC |OPENSSH |DSA |ENCRYPTED )?PRIVATE KEY-----/g, 'chave privada'],
];
const SECRET_ASSIGN = /\b(?:password|passwd|pwd|senha|secret|api[_-]?key|apikey|access[_-]?key|access[_-]?token|auth[_-]?token|client[_-]?secret|jwt[_-]?secret|secret[_-]?key)\b["']?\s*[:=]\s*["']([^"'\s]{6,})["']/gi;
const CONFIG_SECRET = /^\s*["']?[\w.-]*(?:password|passwd|pwd|secret|api[_-]?key|apikey|token|connectionstring)[\w.-]*["']?\s*[:=]\s*["']?([^\s#"',]{4,})/gim;
const CONNECTION_PASSWORD = /\b(?:Password|Pwd)\s*=\s*([^;"'\s]{3,})/g;
const PLACEHOLDER = /^(?:\$\{|\$\(|%|<|\{\{|your|change|example|exemplo|xxx|\*+$|test|dummy|sample|placeholder|null|none|undefined|password|senha|secret|string|todo|env|process\.env|os\.environ|getenv)/i;
const CODE_RISKS = [
  ['sql', 15, /["'`]\s*(?:SELECT|INSERT|UPDATE|DELETE)\b[^"'`\n]*["'`]\s*\+\s*[\w$(]/gi, 'SQL montado concatenando valores'],
  ['sql', 15, /\bf["'](?:SELECT|INSERT|UPDATE|DELETE)\b[^"'\n]*\{/gi, 'SQL montado com f-string'],
  ['sql', 15, /\$@?"(?:SELECT|INSERT|UPDATE|DELETE)\b[^"\n]*\{/gi, 'SQL montado com interpolação'],
  ['sql', 15, /`(?:SELECT|INSERT|UPDATE|DELETE)\b[^`]*\$\{/gi, 'SQL montado com template string'],
  ['sql', 15, /["'](?:SELECT|INSERT|UPDATE|DELETE)\b[^"'\n]*["']\s*(?:%\s*[\w(]|\.format\()/gi, 'SQL montado com format'],
  ['sql', 15, /String\.format\(\s*"(?:SELECT|INSERT|UPDATE|DELETE)\b/gi, 'SQL montado com String.format'],
  ['eval', 8, /(?<![\w.$])(?:eval|new\s+Function)\s*\(/g, 'eval com código dinâmico'],
  ['command', 12, /\bshell\s*=\s*True\b|\bos\.system\s*\(|Runtime\.getRuntime\(\)\.exec\(|\bexec(?:Sync)?\s*\(\s*(?:`[^`]*\$\{|["'][^"']*["']\s*\+)/g, 'comando do sistema montado com valores'],
  ['tls', 20, /\bverify\s*=\s*False\b|InsecureSkipVerify\s*:\s*true|rejectUnauthorized\s*:\s*false|NODE_TLS_REJECT_UNAUTHORIZED[^\n]*['"]0|ServerCertificate(?:Custom)?ValidationCallback[^\n;]*=>\s*true|danger_accept_invalid_certs\(\s*true/g, 'verificação de certificado TLS desligada'],
  ['weak-hash', 6, /MessageDigest\.getInstance\(\s*"(?:MD5|SHA-?1)"|hashlib\.(?:md5|sha1)\s*\(|\b(?:MD5|SHA1)\.Create\s*\(|createHash\(\s*['"](?:md5|sha1)['"]/gi, 'hash fraco (MD5/SHA-1)'],
];
const EVAL_LANGS = new Set(['js', 'ts', 'python', 'php', 'ruby']);

/** Comentário que parece código desativado (e não um texto). */
function looksLikeCode(text, family) {
  const t = text.trim();
  if (t.length < 4 || /^[-=*#~_/]{3,}$/.test(t) || /^(?:TODO|FIXME|HACK|XXX|NOTE|SAFETY)\b/i.test(t)) return false;
  if (family === 'python') return /^(?:print\(|import\s+[\w.]+$|from\s+[\w.]+\s+import\s|(?:self\.)?[\w.[\]]+\s*(?:[+\-*/]?=)\s*[\w"'([{-][^ ]*$|[\w.]+\([^()]*\)\s*$|(?:if|for|while|elif|def|class)\b[^.!?]*:$|return\s+[\w.()[\]]+\s*$)/.test(t);
  if (family === 'ruby') return /^(?:puts\s|require\s|[\w.@[\]]+\s*=\s*\S+$|[\w.]+\([^()]*\)\s*$|end$)/.test(t);
  return (/[;{}]\s*$/.test(t) && /[=(.]/.test(t)) || /^(?:import|using|#include)\s+[\w.<>"*]+;?$/.test(t) || /^[{}]\s*$/.test(t);
}

/** Uma linha normalizada para procurar repetição; '' para as que não contam (chaves, imports, else…). */
function dupKey(line) {
  const t = line.trim().replace(/\s+/g, ' ');
  if (t.length < 8) return '';
  if (/^(?:[{}()[\];,]+|else|try|finally|do|return;?|break;|continue;|end|pass|\} ?else ?\{|\}\);?|\]\);?|\) ?\{|default:|case [^:]+:)$/.test(t)) return '';
  if (/^(?:import|using|package|#include|from \S+ import|require\(|use |extern crate|namespace|@\w+)/.test(t)) return '';
  return t;
}

/** Mede um arquivo de código lido. */
function analyzeFile({ path, text }) {
  const lang = languageOf(path);
  const cfg = LANGS[lang];
  const raw = String(text || '').replace(/\r\n?/g, '\n');
  const { code, comments } = scanCode(raw, lang);
  const lines = code.split('\n');
  const rawLines = raw.split('\n');
  const isCode = lines.map((l) => !!l.trim());
  const codeLines = isCode.filter(Boolean).length;
  const lineAt = lineFinder(code);
  const rawLineAt = lineFinder(raw);
  // No Rust, os testes ficam no próprio arquivo, no módulo #[cfg(test)]: o que vem depois dele é teste.
  const marker = lang === 'rust' ? raw.indexOf('#[cfg(test)]') : -1;
  const testFrom = marker >= 0 ? marker : raw.length;
  const testLine = testFrom < raw.length ? rawLineAt(testFrom) : Infinity;
  const functions = findFunctions(code, lang).filter((f) => f.line < testLine);
  const errors = [];
  const commentLines = new Set(comments.map((c) => c.line));
  for (const [id, weight, pattern, langs] of ERROR_SMELLS) {
    if (!langs.includes(lang)) continue;
    for (const m of code.matchAll(pattern)) {
      const line = lineAt(m.index);
      if (line >= testLine) continue;
      // Um catch vazio com um comentário explicando é uma decisão registrada: pesa pouco e não vira achado.
      const last = lineAt(m.index + m[0].length - 1);
      let documented = false;
      for (let k = line; k <= last && !documented; k++) documented = commentLines.has(k);
      errors.push(id === 'empty-catch' && documented ? { id: 'quiet-catch', weight: 0.5, line } : { id, weight, line });
    }
  }
  const security = [];
  for (const [id, weight, pattern, label] of SECRETS) for (const line of matchLines(raw, pattern, rawLineAt)) security.push({ id, weight, line, label });
  for (const m of raw.matchAll(SECRET_ASSIGN)) {
    if (!PLACEHOLDER.test(m[1]) && rawLineAt(m.index) < testLine) security.push({ id: 'password', weight: 20, line: rawLineAt(m.index), label: 'senha ou chave escrita no código' });
  }
  for (const [id, weight, pattern, label] of CODE_RISKS) {
    if (id === 'eval' && !EVAL_LANGS.has(lang)) continue;
    for (const line of matchLines(raw, pattern, rawLineAt)) if (line < testLine) security.push({ id, weight, line, label });
  }
  const commented = comments.filter((c) => looksLikeCode(c.text, cfg.family)).map((c) => c.line);
  const todos = comments.filter((c) => /\b(?:TODO|FIXME|HACK|XXX)\b/.test(c.text)).length;
  const commentOnly = new Set(comments.map((c) => c.line).filter((line) => !isCode[line - 1])).size;
  const longLines = rawLines.filter((l, k) => isCode[k] && l.trimEnd().length > 120).length;
  const tabs = rawLines.filter((l, k) => isCode[k] && l.startsWith('\t')).length;
  const spaces = rawLines.filter((l, k) => isCode[k] && /^ {2}/.test(l)).length;
  const dup = [];
  lines.forEach((l, k) => {
    const key = k + 1 < testLine ? dupKey(l) : '';
    if (key) dup.push({ key, line: k + 1 });
  });
  return { path, lang, bytes: raw.length, codeLines, commentOnly, functions, errors, security, commented, todos, longLines, mixedIndent: tabs >= 3 && spaces >= 3, dup, lines: rawLines.length, testBytes: Math.max(0, raw.length - testFrom) };
}

// ---------- o repositório ----------

/** As dimensões, na ordem em que aparecem, com o peso na nota do código. */
export const CODE_DIMENSIONS = [
  { id: 'design', label: 'Organização e arquitetura', short: 'Organização', weight: 1.25 },
  { id: 'functions', label: 'Funções e arquivos enxutos', short: 'Funções', weight: 1 },
  { id: 'complexity', label: 'Complexidade', short: 'Complexidade', weight: 1 },
  { id: 'duplication', label: 'Duplicação', short: 'Duplicação', weight: 1 },
  { id: 'errors', label: 'Tratamento de erros', short: 'Erros', weight: 1 },
  { id: 'security', label: 'Segurança no código', short: 'Segurança', weight: 1.25 },
  { id: 'readability', label: 'Legibilidade', short: 'Legibilidade', weight: 0.75 },
  { id: 'tests', label: 'Testes', short: 'Testes', weight: 0.75 },
];
export const dimensionLabel = (id) => CODE_DIMENSIONS.find((d) => d.id === id)?.label || id;

const LONG_FUNCTION = 60;
const BIG_FILE = 400;
const WINDOW = 6;
const SEVERITY_ORDER = { alta: 0, media: 1, baixa: 2 };

/** Interpolação linear entre os pontos [x, y] (x crescente). */
function curve(x, points) {
  if (x <= points[0][0]) return points[0][1];
  for (let k = 1; k < points.length; k++) {
    const [x1, y1] = points[k];
    if (x <= x1) {
      const [x0, y0] = points[k - 1];
      return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
    }
  }
  return points.at(-1)[1];
}
const percentile = (sorted, p) => (sorted.length ? sorted[Math.max(0, Math.ceil(p * sorted.length) - 1)] : 0);
const clampScore = (value) => (value == null ? null : Math.round(Math.min(100, Math.max(0, value))));
const pct = (value) => `${(Math.round(value * 1000) / 10).toLocaleString('pt-BR')}%`;
const fileName = (path) => path.split('/').pop();
const plural = (n, one, many) => `${n.toLocaleString('pt-BR')} ${n === 1 ? one : many}`;

function hashId(text) {
  let hash = 0x811c9dc5;
  for (let k = 0; k < text.length; k++) hash = Math.imul(hash ^ text.charCodeAt(k), 0x01000193);
  return (hash >>> 0).toString(36);
}

/** Trechos de WINDOW linhas que se repetem (entre arquivos ou no mesmo, sem se sobrepor) e os maiores blocos. */
function duplication(files) {
  const windows = new Map();
  files.forEach((file, f) => {
    for (let i = 0; i + WINDOW <= file.dup.length; i++) {
      const key = file.dup
        .slice(i, i + WINDOW)
        .map((d) => d.key)
        .join('\n');
      let list = windows.get(key);
      if (!list) windows.set(key, (list = []));
      if (list.length < 4) list.push({ f, i });
    }
  });
  const marked = files.map(() => new Set());
  const diagonals = new Map();
  for (const list of windows.values()) {
    if (list.length < 2) continue;
    const [a] = list;
    for (const b of list.slice(1)) {
      if (a.f === b.f && Math.abs(a.i - b.i) < WINDOW) continue;
      for (const o of [a, b]) for (let k = 0; k < WINDOW; k++) marked[o.f].add(o.i + k);
      const key = `${a.f}|${b.f}|${a.i - b.i}`;
      if (!diagonals.has(key)) diagonals.set(key, []);
      diagonals.get(key).push(a.i);
    }
  }
  const blocks = [];
  for (const [key, starts] of diagonals) {
    const [fa, fb, delta] = key.split('|').map(Number);
    starts.sort((x, y) => x - y);
    let begin = starts[0];
    let last = starts[0];
    const flush = () => blocks.push({ fa, fb, ia: begin, ib: begin - delta, len: last - begin + WINDOW });
    for (const start of starts.slice(1)) {
      if (start !== last + 1) {
        flush();
        begin = start;
      }
      last = start;
    }
    flush();
  }
  blocks.sort((x, y) => y.len - x.len);
  const total = files.reduce((n, file) => n + file.dup.length, 0);
  const repeated = marked.reduce((n, set) => n + set.size, 0);
  return {
    total,
    ratio: total ? repeated / total : 0,
    blocks: blocks.slice(0, 5).map((b) => ({ a: files[b.fa].path, la: files[b.fa].dup[b.ia].line, b: files[b.fb].path, lb: files[b.fb].dup[b.ib].line, lines: b.len })),
  };
}

const ROLE_DIRS = [
  ['entrada', /^(controllers?|handlers?|routes?|routers?|endpoints?|api|apis|web|http|rest|resources?|views?|pages?|cli|commands?|grpc|graphql|presentation|ui)$/],
  ['regras', /^(services?|usecases?|use[_-]cases|application|domain|core|business|logic|features?)$/],
  ['dados', /^(repositor(?:y|ies)|repos?|dao|daos|data|persistence|infra|infrastructure|db|database|storage|stores?|adapters?|gateways?|integrations?)$/],
  ['modelos', /^(models?|entities|entity|dtos?|schemas?|types|contracts?|records?|value[_-]?objects?)$/],
];
const ROLE_FILES = [
  ['entrada', /(Controller|Handler|Resource|Endpoint|Router)\.\w+$/],
  ['regras', /(Service|UseCase|Interactor)\.\w+$/],
  ['dados', /(Repository|Repo|Dao|Gateway|Store)\.\w+$/],
  ['modelos', /(Entity|Model|Dto|DTO|Request|Response|Command|Query)\.\w+$/],
];

/** Organização: camadas reconhecíveis, pastas, um arquivo que concentra o código e arquivos enormes. */
function designDimension(tree, analyzed, estimatedLines) {
  const dirs = new Map();
  const roles = new Set();
  for (const file of tree) {
    dirs.set(dirOf(file.path), (dirs.get(dirOf(file.path)) || 0) + 1);
    const segments = file.path.toLowerCase().split('/').slice(0, -1);
    for (const [role, pattern] of ROLE_DIRS) if (segments.some((s) => pattern.test(s))) roles.add(role);
    for (const [role, pattern] of ROLE_FILES) if (pattern.test(fileName(file.path))) roles.add(role);
  }
  const total = tree.reduce((n, f) => n + f.size, 0);
  const largest = tree.reduce((best, f) => (f.size > (best?.size || 0) ? f : best), null);
  const share = total && largest ? largest.size / total : 0;
  const [crowded, crowdedCount] = [...dirs].sort((a, b) => b[1] - a[1])[0] || ['.', 0];
  const huge = analyzed.filter((f) => f.codeLines > 600);
  const parts = [`${plural(tree.length, 'arquivo de código', 'arquivos de código')} em ${plural(dirs.size, 'pasta', 'pastas')}`];
  parts.push(roles.size ? `camadas: ${['entrada', 'regras', 'dados', 'modelos'].filter((r) => roles.has(r)).join(', ')}` : 'sem camadas reconhecíveis');
  if (tree.length <= 3 && estimatedLines < 300) return { score: 60, detail: `${parts[0]} · projeto pequeno: pouca estrutura para avaliar`, roles, share, largest, crowded, crowdedCount, small: true };
  let score = 50 + [0, 12, 22, 28, 32][Math.min(4, roles.size)];
  if (dirs.size >= 2 || tree.length <= 6) score += 8;
  score += crowdedCount <= 20 ? 6 : crowdedCount <= 35 ? 2 : -6;
  if (total > 15_000) score -= curve(share, [[0.35, 0], [0.5, 8], [0.7, 18], [0.9, 28]]);
  score -= Math.min(16, huge.length * 6);
  if (total > 15_000 && share > 0.5) parts.push(`${fileName(largest.path)} tem ${pct(share)} do código`);
  return { score, detail: parts.join(' · '), roles, share, largest, crowded, crowdedCount, total };
}

/** Os trechos que mais merecem ser lidos: a função mais longa, a mais complexa e uma típica do arquivo principal. */
function pickHotspots(functions, analyzed) {
  const spots = [];
  const add = (fn, why) => {
    if (!fn || spots.some((s) => s.file === fn.file && s.line === fn.line)) return;
    spots.push({ file: fn.file, line: fn.line, end: Math.min(fn.end, fn.line + 79), name: fn.name, why });
  };
  const byLength = [...functions].sort((a, b) => b.length - a.length);
  if (byLength[0]?.length >= 20) add(byLength[0], 'a mais longa');
  const byCc = [...functions].sort((a, b) => b.cc - a.cc);
  if (byCc[0]?.cc >= 8) add(byCc[0], 'a mais complexa');
  const main = [...analyzed].sort((a, b) => b.codeLines - a.codeLines)[0];
  const lengths = functions.map((f) => f.length).sort((a, b) => a - b);
  const typical = percentile(lengths, 0.5);
  const candidates = functions.filter((f) => f.file === main?.path && f.length >= 8).sort((a, b) => Math.abs(a.length - typical) - Math.abs(b.length - typical));
  add(candidates[0], 'típica');
  if (!spots.length && main) spots.push({ file: main.path, line: 1, end: Math.min(main.lines, 60), name: '', why: 'início do arquivo principal' });
  return spots;
}

/** As linhas from…to do texto, numeradas ("  42 | código"), até maxChars. */
export function codeExcerpt(text, from, to, { maxChars = 2400 } = {}) {
  const lines = String(text || '').replace(/\r\n?/g, '\n').split('\n');
  const start = Math.max(1, from);
  const end = Math.min(lines.length, Math.max(start, to));
  const width = String(end).length;
  const out = [];
  let used = 0;
  for (let n = start; n <= end; n++) {
    const line = `${String(n).padStart(width)} | ${lines[n - 1].replace(/\t/g, '  ')}`;
    if (used + line.length > maxChars && out.length) {
      out.push(`${' '.repeat(width)} | … (mais ${end - n + 1} linha(s))`);
      break;
    }
    out.push(line);
    used += line.length + 1;
  }
  return out.join('\n');
}

/**
 * A análise do código. files: a árvore inteira ({ path, size }); sources: os arquivos lidos ({ path, text }, de
 * pickSourceFiles). Devolve a nota (0 a 100, média ponderada das dimensões medidas), as dimensões ({ id, label, score
 * ou null quando não dá para medir, detail }), as métricas, os achados ({ id, dim, severity, file, line, text, fix }, do
 * mais grave ao menos) e os trechos para a IA ler (hotspots). lowConfidence: pouco código lido para confiar nas medidas.
 */
export function analyzeCode({ files = [], sources = [] } = {}) {
  const tree = files.length ? files : sources.map((s) => ({ path: s.path, size: String(s.text || '').length }));
  const classified = classifyFiles(tree);
  const read = sources.filter((s) => s && typeof s.text === 'string' && s.path);
  const analyzed = read.filter((s) => languageOf(s.path) && !isTestPath(s.path)).map(analyzeFile);
  const configs = read.filter((s) => isConfigPath(s.path) && !languageOf(s.path));
  const functions = analyzed.flatMap((f) => f.functions.map((fn) => ({ ...fn, file: f.path })));
  const codeLines = analyzed.reduce((n, f) => n + f.codeLines, 0);
  const sourceBytes = classified.source.reduce((n, f) => n + f.size, 0);
  const sampledBytes = analyzed.reduce((n, f) => n + f.bytes, 0);
  const estimatedLines = codeLines ? Math.round((sourceBytes / Math.max(1, sampledBytes)) * codeLines) : Math.round(sourceBytes / 35);
  const kloc = Math.max(codeLines, 200) / 1000;
  const findings = [];
  const find = (dim, severity, file, line, text, fix, key = text) => findings.push({ id: hashId(`${dim}|${file}|${key}`), dim, severity, file, line: line || 0, text, fix });
  const dims = {};

  // Organização
  const design = designDimension(classified.source, analyzed, estimatedLines);
  dims.design = { score: classified.source.length ? design.score : null, detail: classified.source.length ? design.detail : 'nenhum arquivo de código reconhecido' };
  if (!design.small && design.total > 15_000 && design.share > 0.6) {
    find('design', 'media', design.largest.path, 0, `${fileName(design.largest.path)} concentra ${pct(design.share)} do código`, `Separar ${design.largest.path} por responsabilidade (por exemplo: entrada, regras e dados)`, 'god-file');
  }
  if (!design.small && design.crowdedCount > 25) {
    find('design', 'baixa', design.crowded, 0, `${design.crowded === '.' ? 'A raiz' : `${design.crowded}/`} tem ${design.crowdedCount} arquivos de código`, `Organizar ${design.crowded === '.' ? 'a raiz' : `${design.crowded}/`} em subpastas por assunto`, 'crowded');
  }

  // Funções e arquivos
  const lengths = functions.map((f) => f.length).sort((a, b) => a - b);
  const long = functions.filter((f) => f.length > LONG_FUNCTION).sort((a, b) => b.length - a.length);
  const big = analyzed.filter((f) => f.codeLines > BIG_FILE).sort((a, b) => b.codeLines - a.codeLines);
  const manyParams = functions.filter((f) => f.params > 5);
  if (analyzed.length) {
    const fileScore = curve(big.length / analyzed.length, [[0, 100], [0.1, 75], [0.25, 50], [0.5, 20]]);
    let score = fileScore;
    const parts = [];
    if (functions.length) {
      const p90 = percentile(lengths, 0.9);
      const fnScore =
        0.6 * curve(p90, [[15, 100], [25, 90], [40, 72], [60, 52], [90, 30], [150, 10]]) +
        0.4 * curve(long.length / functions.length, [[0, 100], [0.05, 85], [0.15, 60], [0.3, 35], [0.5, 15]]) -
        curve(manyParams.length / functions.length, [[0, 0], [0.05, 4], [0.2, 10]]);
      score = 0.7 * fnScore + 0.3 * fileScore;
      parts.push(
        functions.length >= 3
          ? `${plural(functions.length, 'função', 'funções')}, 90% com até ${plural(p90, 'linha', 'linhas')} (a maior com ${lengths.at(-1)})`
          : `${plural(functions.length, 'função reconhecida', 'funções reconhecidas')}, a maior com ${plural(lengths.at(-1), 'linha', 'linhas')}`,
      );
      if (long.length) parts.push(`${long.length} acima de ${LONG_FUNCTION} linhas`);
      if (manyParams.length) parts.push(`${manyParams.length} com mais de 5 parâmetros`);
    } else parts.push('sem funções reconhecidas');
    if (big.length) parts.push(`${plural(big.length, 'arquivo', 'arquivos')} com mais de ${BIG_FILE} linhas`);
    dims.functions = { score, detail: parts.join(' · ') };
  }
  for (const fn of long.slice(0, 4)) {
    find('functions', fn.length > 120 ? 'alta' : 'media', fn.file, fn.line, `Função ${fn.name} com ${fn.length} linhas`, `Quebrar ${fn.name} (${fn.file}) em funções menores, cada uma com uma responsabilidade`, `long:${fn.name}`);
  }
  for (const file of big.slice(0, 2)) {
    find('functions', file.codeLines > 800 ? 'alta' : 'media', file.path, 0, `${fileName(file.path)} com ${file.codeLines} linhas de código`, `Dividir ${file.path} em módulos ou classes menores`, 'big-file');
  }

  // Complexidade
  if (functions.length) {
    const ccs = functions.map((f) => f.cc).sort((a, b) => a - b);
    const nests = functions.map((f) => f.nest).sort((a, b) => a - b);
    const nestMax = nests.at(-1);
    const score =
      0.55 * curve(percentile(ccs, 0.9), [[4, 100], [6, 90], [10, 70], [15, 50], [25, 25], [40, 5]]) +
      0.45 * curve(percentile(nests, 0.9), [[1, 100], [2, 92], [3, 75], [4, 55], [5, 35], [7, 10]]) -
      (nestMax >= 6 ? 8 : 0);
    const spread = functions.length >= 3 ? `90% das funções com complexidade até ${percentile(ccs, 0.9)} (a maior, ${ccs.at(-1)})` : `complexidade máxima de ${ccs.at(-1)}`;
    dims.complexity = { score, detail: `${spread} · aninhamento máximo de ${plural(nestMax, 'nível', 'níveis')}` };
  } else if (analyzed.length) dims.complexity = { score: null, detail: 'nenhuma função para medir' };
  for (const fn of [...functions].filter((f) => f.cc > 15).sort((a, b) => b.cc - a.cc).slice(0, 3)) {
    find('complexity', fn.cc > 25 ? 'alta' : 'media', fn.file, fn.line, `${fn.name} com complexidade ${fn.cc} (muitos caminhos)`, `Simplificar ${fn.name} (${fn.file}): extrair as condições em funções com nome e usar retorno antecipado`, `cc:${fn.name}`);
  }
  for (const fn of [...functions].filter((f) => f.nest >= 5).sort((a, b) => b.nest - a.nest).slice(0, 2)) {
    find('complexity', 'media', fn.file, fn.line, `${fn.name} com ${fn.nest} níveis de aninhamento`, `Achatar ${fn.name} (${fn.file}) com retornos antecipados (guard clauses)`, `nest:${fn.name}`);
  }

  // Duplicação
  const dup = duplication(analyzed);
  if (dup.total >= 60) {
    dims.duplication = {
      score: curve(dup.ratio, [[0.02, 100], [0.05, 88], [0.1, 70], [0.2, 45], [0.35, 15], [0.5, 0]]),
      detail: `${pct(dup.ratio)} das linhas em trechos repetidos${dup.blocks[0] ? ` (o maior com ${dup.blocks[0].lines} linhas)` : ''}`,
    };
  } else if (analyzed.length) dims.duplication = { score: null, detail: 'pouco código para medir' };
  for (const block of dup.blocks.filter((b) => b.lines >= 8).slice(0, 3)) {
    const where = block.a === block.b ? `${fileName(block.a)} (linhas ${block.la} e ${block.lb})` : `${fileName(block.a)}:${block.la} e ${fileName(block.b)}:${block.lb}`;
    find('duplication', block.lines >= 20 ? 'alta' : 'media', block.a, block.la, `Trecho de ${block.lines} linhas repetido em ${where}`, `Extrair o trecho repetido de ${block.a === block.b ? block.a : `${block.a} e ${block.b}`} para uma função compartilhada`, `dup:${block.b}:${block.lines}`);
  }

  // Tratamento de erros
  const errors = analyzed.flatMap((f) => f.errors.map((e) => ({ ...e, file: f.path })));
  if (analyzed.length) {
    const weight = errors.reduce((n, e) => n + e.weight, 0);
    const count = (id) => errors.filter((e) => e.id === id).length;
    const parts = [
      count('empty-catch') && `${plural(count('empty-catch'), 'erro engolido', 'erros engolidos')}`,
      count('quiet-catch') && `${plural(count('quiet-catch'), 'erro ignorado com comentário', 'erros ignorados com comentário')}`,
      count('broad-catch') && `${plural(count('broad-catch'), 'captura genérica', 'capturas genéricas')}`,
      count('unwrap') && `${count('unwrap')} unwrap/expect`,
      count('panic') && `${count('panic')} panic!`,
      count('ignored-error') && `${plural(count('ignored-error'), 'erro ignorado', 'erros ignorados')}`,
      count('stack-trace') && `${count('stack-trace')} printStackTrace`,
      count('generic-throw') && `${plural(count('generic-throw'), 'exceção genérica lançada', 'exceções genéricas lançadas')}`,
    ].filter(Boolean);
    dims.errors = { score: curve(weight / kloc, [[0, 100], [1, 92], [3, 78], [6, 60], [12, 40], [25, 15], [40, 0]]), detail: parts.length ? parts.join(' · ') : 'nenhum erro engolido ou captura genérica encontrada' };
  }
  for (const e of errors.filter((x) => x.id === 'empty-catch').slice(0, 3)) {
    find('errors', 'media', e.file, e.line, 'Erro engolido (catch vazio ou except: pass)', `Tratar ou registrar o erro em ${e.file}:${e.line} em vez de ignorá-lo`, `empty:${e.line}`);
  }
  const perFile = (id) => Object.entries(Object.groupBy(errors.filter((e) => e.id === id), (e) => e.file)).sort((a, b) => b[1].length - a[1].length);
  for (const [file, list] of perFile('broad-catch').slice(0, 2)) {
    if (list.length >= 2) find('errors', 'baixa', file, list[0].line, `${list.length} capturas genéricas (Exception) em ${fileName(file)}`, `Capturar as exceções específicas em ${file}`, 'broad');
  }
  for (const [file, list] of perFile('unwrap').slice(0, 2)) {
    if (list.length >= 3) find('errors', 'media', file, list[0].line, `${list.length} .unwrap()/.expect() fora dos testes em ${fileName(file)}`, `Trocar os .unwrap() de ${file} por ? ou tratamento explícito do erro`, 'unwrap');
  }
  for (const [file, list] of perFile('ignored-error').slice(0, 2)) {
    find('errors', 'media', file, list[0].line, `${plural(list.length, 'erro ignorado', 'erros ignorados')} com _ em ${fileName(file)}`, `Tratar os erros descartados com _ em ${file}`, 'ignored');
  }

  // Segurança
  const security = [
    ...analyzed.flatMap((f) => f.security.map((s) => ({ ...s, file: f.path }))),
    ...configs.flatMap((c) => configSecrets(c)),
    ...tree.filter((f) => SECRET_FILE.test(f.path) && !NOT_REAL.test(f.path)).map((f) => ({ id: 'secret-file', weight: 30, file: f.path, line: 0, label: 'arquivo de segredo versionado' })),
  ];
  if (analyzed.length || security.length) {
    const byId = Object.groupBy(security, (s) => s.id);
    const penalty = Object.values(byId).reduce((n, list) => n + list[0].weight * Math.min(2, list.length), 0);
    const labels = [...new Set(security.map((s) => s.label))];
    dims.security = { score: 100 - penalty, detail: labels.length ? labels.slice(0, 3).join(' · ') : 'nada encontrado pelas verificações automáticas' };
  }
  const seen = new Set();
  for (const s of security) {
    const key = `${s.id}|${s.file}`;
    if (seen.has(key) || seen.size >= 5) continue;
    seen.add(key);
    const severity = s.id === 'weak-hash' ? 'baixa' : s.id === 'eval' || s.id === 'config-password' ? 'media' : 'alta';
    const fix = {
      'secret-file': `Remover ${s.file} do repositório, trocar o que ele expôs e ignorá-lo no .gitignore`,
      password: `Tirar a senha de ${s.file}:${s.line} do código (variável de ambiente ou cofre de segredos)`,
      'config-password': `Tirar a senha de ${s.file} (variável de ambiente ou user secrets) e trocá-la`,
      token: `Revogar a chave exposta em ${s.file} e lê-la de uma variável de ambiente`,
      'private-key': `Remover a chave privada de ${s.file} e gerar outra`,
      sql: `Usar parâmetros na consulta de ${s.file}:${s.line} em vez de concatenar valores`,
      eval: `Evitar eval em ${s.file}:${s.line}`,
      command: `Passar os argumentos como lista (sem shell) em ${s.file}:${s.line}`,
      tls: `Religar a verificação de certificado em ${s.file}:${s.line}`,
      'weak-hash': `Trocar MD5/SHA-1 por SHA-256 (ou bcrypt/Argon2 para senhas) em ${s.file}:${s.line}`,
    }[s.id];
    find('security', severity, s.file, s.line, `${s.label[0].toUpperCase()}${s.label.slice(1)} em ${fileName(s.file)}${s.line ? `:${s.line}` : ''}`, fix, s.id);
  }

  // Legibilidade
  if (analyzed.length) {
    const longLines = analyzed.reduce((n, f) => n + f.longLines, 0);
    const commented = analyzed.reduce((n, f) => n + f.commented.length, 0);
    const todos = analyzed.reduce((n, f) => n + f.todos, 0);
    const mixed = analyzed.filter((f) => f.mixedIndent).length;
    const penalty =
      curve(longLines / Math.max(1, codeLines), [[0.01, 0], [0.05, 10], [0.1, 20], [0.2, 30]]) +
      curve(commented / kloc, [[2, 0], [8, 12], [20, 25], [40, 35]]) +
      curve(todos / kloc, [[2, 0], [10, 8], [25, 15]]) +
      curve(mixed / analyzed.length, [[0, 0], [0.2, 6], [0.5, 12]]);
    const parts = [`${pct(longLines / Math.max(1, codeLines))} de linhas com mais de 120 caracteres`];
    if (commented) parts.push(plural(commented, 'linha de código comentado', 'linhas de código comentado'));
    if (todos) parts.push(`${todos} TODO/FIXME`);
    if (mixed) parts.push(`${plural(mixed, 'arquivo', 'arquivos')} com tabs e espaços misturados`);
    dims.readability = { score: 100 - penalty, detail: parts.join(' · ') };
    for (const file of [...analyzed].filter((f) => f.commented.length >= 5).sort((a, b) => b.commented.length - a.commented.length).slice(0, 2)) {
      find('readability', 'baixa', file.path, file.commented[0], `${file.commented.length} linhas de código comentado em ${fileName(file.path)}`, `Apagar o código comentado de ${file.path} (o Git guarda o histórico)`, 'commented');
    }
  }

  // Testes
  const testBytes = classified.tests.reduce((n, f) => n + f.size, 0) + analyzed.reduce((n, f) => n + f.testBytes, 0);
  const testRatio = sourceBytes ? testBytes / sourceBytes : 0;
  const testFiles = classified.tests.length + analyzed.filter((f) => f.testBytes > 0).length;
  if (classified.source.length && estimatedLines >= 120) {
    dims.tests = {
      score: curve(testRatio, [[0, 0], [0.02, 25], [0.05, 45], [0.15, 70], [0.3, 88], [0.5, 100]]),
      detail: testFiles ? `${plural(testFiles, 'arquivo', 'arquivos')} de teste · testes com ${pct(testRatio)} do tamanho do código` : 'nenhum teste encontrado',
    };
    if (!testFiles) {
      const main = [...classified.source].sort((a, b) => b.size - a.size)[0];
      find('tests', 'media', main.path, 0, 'Nenhum teste encontrado', `Escrever testes para as regras principais, começando por ${main.path}`, 'no-tests');
    }
  } else if (classified.source.length) dims.tests = { score: null, detail: 'projeto pequeno: testes não avaliados' };

  const dimensions = CODE_DIMENSIONS.map((d) => ({ id: d.id, label: d.label, score: clampScore(dims[d.id]?.score ?? null), detail: dims[d.id]?.detail || 'não deu para medir' }));
  const weighted = dimensions.filter((d) => d.score != null);
  const totalWeight = weighted.reduce((n, d) => n + CODE_DIMENSIONS.find((x) => x.id === d.id).weight, 0);
  const score = totalWeight ? Math.round(weighted.reduce((n, d) => n + d.score * CODE_DIMENSIONS.find((x) => x.id === d.id).weight, 0) / totalWeight) : null;
  findings.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);
  const ccs = functions.map((f) => f.cc).sort((a, b) => a - b);
  const nests = functions.map((f) => f.nest).sort((a, b) => a - b);
  const commentLines = analyzed.reduce((n, f) => n + f.commentOnly, 0);
  return {
    score,
    dimensions,
    findings: findings.slice(0, 16),
    hotspots: pickHotspots(functions, analyzed),
    lowConfidence: codeLines < 150,
    metrics: {
      sourceFiles: classified.source.length,
      testFiles,
      sourceKb: Math.round(sourceBytes / 1024),
      sampledFiles: analyzed.length,
      sampledLines: codeLines,
      estimatedLines,
      functions: functions.length,
      fnP50: percentile(lengths, 0.5),
      fnP90: percentile(lengths, 0.9),
      fnMax: lengths.at(-1) || 0,
      longFunctions: long.length,
      bigFiles: big.length,
      ccP90: percentile(ccs, 0.9),
      ccMax: ccs.at(-1) || 0,
      nestMax: nests.at(-1) || 0,
      duplicatePct: Math.round(dup.ratio * 1000) / 10,
      errorSmells: errors.length,
      securityIssues: security.length,
      commentPct: Math.round((commentLines / Math.max(1, codeLines + commentLines)) * 1000) / 10,
      testPct: Math.round(testRatio * 1000) / 10,
      layers: ['entrada', 'regras', 'dados', 'modelos'].filter((r) => design.roles.has(r)),
    },
  };
}

/** Segredos num arquivo de configuração (appsettings, application.properties, .env…). */
function configSecrets({ path, text }) {
  const raw = String(text || '').replace(/\r\n?/g, '\n');
  const lineAt = lineFinder(raw);
  const out = [];
  const lines = new Set();
  const add = (index, id, weight, label) => {
    const line = lineAt(index);
    if (lines.has(line)) return;
    lines.add(line);
    out.push({ id, weight, file: path, line, label });
  };
  for (const [id, weight, pattern, label] of SECRETS) for (const m of raw.matchAll(pattern)) add(m.index, id, weight, label);
  if (SECRET_FILE.test(path)) return out;
  for (const m of raw.matchAll(CONFIG_SECRET)) if (!PLACEHOLDER.test(m[1])) add(m.index, 'config-password', 12, 'senha ou chave no arquivo de configuração');
  for (const m of raw.matchAll(CONNECTION_PASSWORD)) if (!PLACEHOLDER.test(m[1])) add(m.index, 'config-password', 12, 'senha na connection string');
  return out;
}
