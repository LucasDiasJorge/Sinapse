import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyzeCode, classifyHeader, codeExcerpt, findFunctions, pickSourceFiles, scanCode } from '../extension/lib/code-analysis.js';

const lines = (...rows) => rows.join('\n');

test('a leitura tira comentários e esvazia strings sem mudar as linhas (regex, template, lifetime, verbatim, docstring)', () => {
  const js = scanCode(lines('const re = /a{2}"/g; // { comentário', 'const s = `x ${ {a: 1}.a } }`;', '/* bloco {', '} */ const b = 1;'), 'js');
  assert.equal(js.code.split('\n').length, 4);
  assert.doesNotMatch(js.code, /comentário|bloco|\{2\}|\{a/);
  assert.match(js.code, /const b = 1;/);
  assert.deepEqual(js.comments.map((c) => c.line), [1, 3, 4]);
  const rust = scanCode(lines("fn f<'a>(x: &'a str) -> char { let c = '{'; let r = r#\"}\"#; c }"), 'rust');
  assert.equal((rust.code.match(/\{/g) || []).length, (rust.code.match(/\}/g) || []).length);
  assert.match(rust.code, /&'a str/);
  const cs = scanCode('var p = @"C:\\pasta\\""{"; var q = 1;', 'csharp');
  assert.doesNotMatch(cs.code, /pasta|\{/);
  const py = scanCode(lines('def f():', '    """Doc {"""', '    return "#" # fim'), 'python');
  assert.deepEqual(py.comments.map((c) => c.text), ['Doc {', 'fim']);
  assert.doesNotMatch(py.code, /Doc|fim/);
});

test('cabeçalhos: função, controle ou outro, nas linguagens de chaves', () => {
  const kind = (h, lang = 'java') => {
    const k = classifyHeader(h, lang);
    return k.type === 'function' ? `${k.name}/${k.params}` : k.type;
  };
  assert.equal(kind('@Override public List<User> findAll(int page, @Param("x") String q) throws IOException'), 'findAll/2');
  assert.equal(kind('} else if (a && b)'), 'control');
  assert.equal(kind('for (int i = 0; i < n; i++)'), 'control');
  assert.equal(kind('public class UserService extends Base'), 'other');
  assert.equal(kind('new Runnable()'), 'other');
  assert.equal(kind('public Foo(int x) : base(x)', 'csharp'), 'Foo/1');
  assert.equal(kind('public int? Find(string id)', 'csharp'), 'Find/1');
  assert.equal(kind('func (s *Server) Handle(w http.ResponseWriter, r *http.Request)', 'go'), 'Handle/2');
  assert.equal(kind('if err := f(); err != nil', 'go'), 'control');
  assert.equal(kind('pub async fn handle(&self, req: Request) -> Result<(), Error>', 'rust'), 'handle/1');
  assert.equal(kind('if let Some(v) = opt', 'rust'), 'control');
  assert.equal(kind('items.iter().map(|x|', 'rust'), 'other');
  assert.equal(kind('const handler = async (req, res) =>', 'js'), 'handler/2');
  assert.equal(kind('app.get("", (req, res) =>', 'js'), '(anônima)/2');
  assert.equal(kind('async getUser(id: string): Promise<User>', 'ts'), 'getUser/1');
  assert.equal(kind('setState({', 'js'), 'other');
  assert.equal(kind('override fun onCreate(savedInstanceState: Bundle?)', 'kotlin'), 'onCreate/1');
  assert.equal(kind('when (x)', 'kotlin'), 'control');
});

test('funções: tamanho, complexidade e aninhamento (Allman, Go com ; no for, Python e o módulo de testes do Rust)', () => {
  const csharp = findFunctions(
    scanCode(
      lines('public class A', '{', '    public int Run(int x)', '    {', '        if (x > 0)', '        {', '            for (var i = 0; i < x; i++)', '            {', '                if (i % 2 == 0 && x > 3) return i;', '            }', '        }', '        return 0;', '    }', '}'),
      'csharp',
    ).code,
    'csharp',
  );
  assert.deepEqual(csharp.map((f) => [f.name, f.line, f.end, f.cc, f.nest, f.params]), [['Run', 3, 13, 5, 2, 1]]);
  const go = findFunctions(scanCode(lines('func sum(xs []int) int {', '\ttotal := 0', '\tfor i := 0; i < len(xs); i++ {', '\t\tif xs[i] > 0 {', '\t\t\ttotal += xs[i]', '\t\t}', '\t}', '\treturn total', '}'), 'go').code, 'go');
  assert.deepEqual(go.map((f) => [f.name, f.length, f.cc, f.nest]), [['sum', 9, 3, 2]]);
  const py = findFunctions(
    scanCode(lines('class A:', '    def run(self, a, b=(1, 2)):', '        for x in a:', '            if x and b:', '                yield x', '        return None', '', 'def outro(): return 1'), 'python').code,
    'python',
  );
  assert.deepEqual(py.map((f) => [f.name, f.line, f.end, f.params, f.cc, f.nest]), [['run', 2, 6, 2, 4, 2], ['outro', 8, 8, 0, 1, 0]]);
  // No Rust, o módulo #[cfg(test)] é teste: os unwrap dele não contam como erro e ele conta como arquivo de teste.
  const rust = analyzeCode({
    sources: [{ path: 'src/lib.rs', text: lines('pub fn parse(s: &str) -> u32 {', '    s.parse().unwrap()', '}', '#[cfg(test)]', 'mod tests {', '    #[test]', '    fn ok() { assert_eq!(super::parse("1"), 1); "2".parse::<u32>().unwrap(); }', '}') }],
  });
  assert.equal(rust.dimensions.find((d) => d.id === 'errors').detail, '1 unwrap/expect');
  assert.equal(rust.metrics.testFiles, 1);
});

/** Um repositório de mentira: a árvore (com tamanhos) e o texto dos arquivos lidos. */
function repo(entries) {
  const sources = Object.entries(entries).map(([path, text]) => ({ path, text }));
  return { files: sources.map((s) => ({ path: s.path, size: s.text.length })), sources };
}

test('achados com arquivo e linha: função longa, erro engolido (o comentado não), SQL concatenado, segredos e falta de testes', () => {
  const longBody = Array.from({ length: 70 }, (_, i) => `        total += item.price * ${i + 1};`).join('\n');
  const data = repo({
    'src/main/java/app/OrderService.java': lines(
      'package app;',
      'public class OrderService {',
      '    public int process(Order item) {',
      '        int total = 0;',
      longBody,
      '        return total;',
      '    }',
      '    public void save(Order o) {',
      '        try { repo.save(o); } catch (Exception e) { }',
      '        try { repo.flush(); } catch (Exception e) { /* o flush pode falhar sem problema */ }',
      '        jdbc.query("SELECT * FROM orders WHERE id = " + o.id);',
      '    }',
      '}',
    ),
    'src/main/resources/application.properties': 'spring.datasource.url=jdbc:mysql://localhost/db\nspring.datasource.password=root123\napp.secret=${APP_SECRET}\n',
    '.env': 'TOKEN=abc',
  });
  const result = analyzeCode(data);
  const texts = result.findings.map((f) => `${f.severity}|${f.dim}|${f.file}:${f.line}|${f.text}`);
  // Linha 3: a função; 5 a 74: o corpo longo; 78: o catch vazio; 79: o catch com comentário; 80: o SQL.
  assert.ok(texts.includes('media|functions|src/main/java/app/OrderService.java:3|Função process com 74 linhas'), texts.join('\n'));
  assert.ok(texts.includes('media|errors|src/main/java/app/OrderService.java:78|Erro engolido (catch vazio ou except: pass)'), texts.join('\n'));
  assert.ok(!texts.some((t) => t.includes('OrderService.java:79|Erro engolido')), 'o catch com comentário não vira achado');
  assert.ok(texts.some((t) => t.startsWith('alta|security|src/main/java/app/OrderService.java:80|SQL montado concatenando valores')), texts.join('\n'));
  assert.ok(texts.some((t) => t.startsWith('media|security|src/main/resources/application.properties:2|')), texts.join('\n'));
  assert.ok(!texts.some((t) => t.includes('application.properties:3')), 'placeholder ${…} não é segredo');
  assert.ok(texts.includes('alta|security|.env:0|Arquivo de segredo versionado em .env'), texts.join('\n'));
  assert.equal(result.dimensions.find((d) => d.id === 'tests').score, null, 'projeto pequeno: testes não avaliados');
  const errors = result.dimensions.find((d) => d.id === 'errors');
  assert.match(errors.detail, /1 erro engolido · 1 erro ignorado com comentário · 2 capturas genéricas/);
  assert.deepEqual(result.hotspots[0], { file: 'src/main/java/app/OrderService.java', line: 3, end: 76, name: 'process', why: 'a mais longa' });
  assert.equal(new Set(result.findings.map((f) => f.id)).size, result.findings.length, 'ids estáveis e únicos');
  assert.deepEqual(analyzeCode(data).findings.map((f) => f.id), result.findings.map((f) => f.id));
});

test('duplicação entre arquivos (mesmo com strings diferentes), testes medidos pela árvore e a nota ponderada', () => {
  // As duas funções só diferem no nome e no texto das strings: 10 linhas iguais (2 a 11).
  const block = (name) =>
    lines(
      `export function ${name}(rows) {`,
      '  const out = [];',
      '  let skipped = 0;',
      '  for (const row of rows) {',
      '    if (!row.active) { skipped += 1; continue; }',
      `    const label = row.name + "${name}";`,
      '    const weight = row.size * row.count;',
      '    out.push({ id: row.id, label, weight });',
      '    console.info("processado", row.id);',
      '  }',
      '  console.info("ignorados", skipped);',
      '  return out.sort((a, b) => a.weight - b.weight);',
      '}',
    );
  const filler = (prefix, n) => Array.from({ length: n }, (_, i) => `export const ${prefix}${i} = compute(${i}, ${i * 7});`).join('\n');
  const data = repo({ 'src/a.js': `${block('alpha')}\n${filler('a', 80)}`, 'src/b.js': `${filler('b', 70)}\n${block('beta')}` });
  data.files.push({ path: 'test/a.test.js', size: 900 });
  const result = analyzeCode(data);
  const dup = result.dimensions.find((d) => d.id === 'duplication');
  assert.ok(result.metrics.duplicatePct > 5 && dup.score < 100, JSON.stringify(dup));
  assert.ok(result.findings.some((f) => f.dim === 'duplication' && f.text === 'Trecho de 10 linhas repetido em a.js:2 e b.js:72'), JSON.stringify(result.findings));
  const tests = result.dimensions.find((d) => d.id === 'tests');
  assert.equal(result.metrics.testFiles, 1);
  assert.match(tests.detail, /1 arquivo de teste/);
  const scored = result.dimensions.filter((d) => d.score != null);
  assert.ok(result.score >= Math.min(...scored.map((d) => d.score)) && result.score <= Math.max(...scored.map((d) => d.score)));
});

test('escolha dos arquivos: sem dependências, build nem gerados; os maiores e uma de cada pasta; testes e configuração à parte', () => {
  const files = [
    { path: 'node_modules/lib/index.js', size: 50_000 },
    { path: 'dist/app.min.js', size: 80_000 },
    { path: 'src/Migrations/2024_Init.cs', size: 9_000 },
    { path: 'obj/Debug/Gen.cs', size: 4_000 },
    { path: 'webpack.config.js', size: 3_000 },
    { path: 'types/index.d.ts', size: 2_000 },
    { path: 'src/big.ts', size: 40_000 },
    { path: 'src/mid.ts', size: 20_000 },
    { path: 'src/util/small.ts', size: 900 },
    { path: 'src/huge.json', size: 500_000 },
    { path: 'scripts/tool.py', size: 1_500 },
    { path: 'test/big.test.ts', size: 30_000 },
    { path: 'appsettings.Development.json', size: 400 },
    { path: 'appsettings.example.json', size: 400 },
  ];
  assert.deepEqual(pickSourceFiles(files, { maxFiles: 3 }), ['src/big.ts', 'src/mid.ts', 'scripts/tool.py', 'test/big.test.ts', 'appsettings.Development.json']);
  assert.deepEqual(pickSourceFiles(files, { maxFiles: 10, maxBytes: 45_000, maxTests: 0, maxConfig: 0 }), ['src/big.ts', 'scripts/tool.py', 'src/util/small.ts']);
  assert.equal(codeExcerpt('a\nb\nc\nd', 2, 3), '2 | b\n3 | c');
});
