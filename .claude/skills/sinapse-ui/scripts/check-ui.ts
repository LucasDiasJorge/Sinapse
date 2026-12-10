#!/usr/bin/env node
// Confere se uma tela (HTML/CSS/JS/TS) segue a linguagem da Sinapse. Rode depois de escrever ou mudar a UI:
//   node scripts/check-ui.ts <arquivo> [outros arquivos…]
// ERRO (exit 1): variável CSS que não existe, <html> sem lang, <img> sem alt.
// AVISO: classe que não existe no kit, cor fixa fora dos tokens, caixa-alta em texto corrido, fonte fixa, outline removido,
//        !important, botão só com ícone sem rótulo acessível, mais de um .btn-primary na mesma área.
import { readFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const skill = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const files = process.argv.slice(2);
if (!files.length) {
  console.error('Uso: node scripts/check-ui.ts <arquivo> [...]');
  process.exit(1);
}

const kit = [await readFile(join(skill, 'assets', 'sinapse.css'), 'utf8'), await readFile(join(skill, 'assets', 'components.css'), 'utf8')].join('\n');
const KIT_NAMES = new Set(['sinapse.css', 'components.css']);
const knownClasses = new Set([...kit.matchAll(/\.([a-zA-Z_][\w-]*)/g)].map((m) => m[1]));
const knownVars = new Set([...kit.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]));
// Classes que o JS/CSS do kit aplicam sozinhos ou que são ganchos de estado/utilidade sem regra própria.
const EXTRA_CLASSES = new Set(['is-app', 'is-on', 'is-off', 'is-up', 'is-down', 'is-ok', 'is-warn', 'is-danger', 'is-done', 'is-doing', 'is-peek', 'is-collapsed', 'is-selected', 'is-discarded', 'is-seen', 'is-current', 'is-right', 'is-wrong', 'is-better', 'is-worse', 'is-changed', 'is-today', 'is-star', 'is-discard', 'is-stale', 'is-entering', 'is-leaving', 'is-dim', 'is-hot', 'is-add', 'is-remove', 'is-change', 'is-dashed', 'is-fail', 'is-faint', 'is-loading', 'is-break', 'is-compact', 'is-resizing', 'no-media', 'tone-accent', 'tone-ok', 'tone-warn', 'tone-danger', 'tone-violet', 'tone-sand', 'tone-ink', 'tone-blue', 'tone-green', 'tone-red', 'tone-amber', 'term', 'takeaways', 'compare', 'today', 'tb-fill', 'cs-x', 'cs-nodes', 'cs-links', 'cs-flows', 'cs-link-labels', 'dash']);

let errors = 0;
let warnings = 0;
const report = (level: 'erro' | 'aviso', file: string, line: number, message: string): void => {
  console.log(`${level === 'erro' ? '✗' : '!'} ${file}:${line}  ${message}`);
  if (level === 'erro') errors++; else warnings++;
};
const lineOf = (text: string, index: number): number => text.slice(0, index).split('\n').length;

for (const path of files) {
  const text = await readFile(path, 'utf8');
  const name = basename(path);
  const isKit = KIT_NAMES.has(name);
  const isHtml = /\.html?$/i.test(path);
  const isCss = /\.css$/i.test(path);

  // CSS do arquivo: o inteiro, se for .css; os <style>, se for HTML.
  const cssParts = isCss ? [{ css: text, offset: 0 }] : [...text.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)].map((m) => ({ css: m[1], offset: m.index }));
  const localVars = new Set([...text.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]));
  const localClasses = new Set();
  for (const { css } of cssParts) for (const m of css.matchAll(/\.([a-zA-Z_][\w-]*)/g)) localClasses.add(m[1]);

  // 1. variáveis CSS usadas e não definidas
  for (const m of text.matchAll(/var\(\s*(--[\w-]+)/g)) {
    if (!knownVars.has(m[1]) && !localVars.has(m[1])) report('erro', path, lineOf(text, m.index), `variável ${m[1]} não existe nos tokens (veja reference/design-language.md)`);
  }

  if (!isKit) {
    for (const { css, offset } of cssParts) {
      const at = (i: number): number => lineOf(text, offset + i);
      // 2. cor fixa fora de :root/tokens (valores atribuídos a uma variável --x:… são permitidos)
      for (const m of css.matchAll(/([\w-]+)\s*:\s*([^;{}]*?(?:#[0-9a-fA-F]{3,8}\b|rgba?\()[^;{}]*)/g)) {
        if (m[1].startsWith('--')) continue;
        report('aviso', path, at(m.index), `cor fixa em ${m[1]}: use um token (var(--text), var(--accent), var(--ok)…)`);
      }
      // 3. caixa-alta
      for (const m of css.matchAll(/text-transform\s*:\s*uppercase/g)) report('aviso', path, at(m.index), 'text-transform: uppercase — palavras inteiras em maiúsculas atrapalham a leitura com dislexia (só rótulos de 1–2 palavras)');
      // 4. fonte fixa
      for (const m of css.matchAll(/font-family\s*:\s*([^;}]+)/g)) if (!/var\(--(font|mono)/.test(m[1])) report('aviso', path, at(m.index), 'font-family fixa: use var(--font) ou var(--mono)');
      // 5. outline removido
      for (const m of css.matchAll(/outline\s*:\s*(none|0)\b[^;}]*/g)) report('aviso', path, at(m.index), 'outline removido: mantenha um foco visível (o kit já cuida do :focus-visible)');
      // 6. !important
      for (const m of css.matchAll(/!important/g)) report('aviso', path, at(m.index), '!important: prefira aumentar a especificidade ou usar um token');
    }
    // cor fixa em style="" inline (exceto atribuição a --var)
    for (const m of text.matchAll(/style="([^"]*)"/g)) {
      for (const decl of m[1].split(';')) {
        const [prop, ...rest] = decl.split(':');
        const value = rest.join(':');
        if (prop && !prop.trim().startsWith('--') && /#[0-9a-fA-F]{3,8}\b|rgba?\(/.test(value)) report('aviso', path, lineOf(text, m.index), `cor fixa em style inline (${prop.trim()}): use um token`);
      }
    }
  }

  if (isHtml || /\.[jt]sx?$/.test(path)) {
    // 7. classes desconhecidas (em class="…", tirando as interpolações ${…})
    for (const m of text.matchAll(/class="([^"]*)"/g)) {
      const value = m[1].replace(/\$\{[^}]*\}/g, ' ').replace(/\{\{[^}]*\}\}/g, ' ');
      for (const cls of value.split(/\s+/).filter(Boolean)) {
        if (/^(is-|tone-|kind-|data-)/.test(cls) && (knownClasses.has(cls) || EXTRA_CLASSES.has(cls) || /^(is-|tone-|kind-)/.test(cls))) continue;
        if (!knownClasses.has(cls) && !localClasses.has(cls) && !EXTRA_CLASSES.has(cls)) report('aviso', path, lineOf(text, m.index), `classe .${cls} não existe no kit (nem no CSS deste arquivo): confira components/ ou crie com tokens`);
      }
    }
    // 8. botão só com ícone, sem rótulo acessível
    for (const m of text.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)) {
      const label = m[2].replace(/<svg[\s\S]*?<\/svg>/g, '').replace(/<[^>]+>/g, '').replace(/\$\{[^}]*\}/g, '').trim();
      if (!label && !/aria-label=|title=/.test(m[1])) report('aviso', path, lineOf(text, m.index), 'botão só com ícone sem aria-label/title');
    }
    // 9. mais de um btn-primary por bloco de tela
    const primaries = [...text.matchAll(/class="[^"]*\bbtn-primary\b/g)];
    if (primaries.length > 3) report('aviso', path, lineOf(text, primaries[3].index), `${primaries.length} botões primários: deve haver UM por área visível`);
  }
  if (isHtml && /<html\b/i.test(text)) {
    if (!/<html[^>]*\blang=/i.test(text)) report('erro', path, 1, '<html> sem lang (use lang="pt-BR")');
    for (const m of text.matchAll(/<img\b[^>]*>/gi)) if (!/\balt=/.test(m[0])) report('erro', path, lineOf(text, m.index), '<img> sem alt (use alt="" se for decorativa)');
    if (!/theme-boot\.js/.test(text)) report('aviso', path, 1, 'sem theme-boot.js no <head>: a tela pode piscar no tema errado ao abrir');
  }
}

console.log(errors || warnings ? `\n${errors} erro(s), ${warnings} aviso(s)` : '✓ nenhum problema encontrado');
process.exit(errors ? 1 : 0);
