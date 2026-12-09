// Prepara um estudo da biblioteca para virar aula: grava o texto limpo (artigo, transcrição ou páginas do PDF) em
// .cache/aulas/<id>.md (na pasta do app), com os dados do estudo no topo, e mostra no terminal o tamanho e o sumário
// (títulos, capítulos ou minutos, com o número da linha), para ler só o que interessa de um livro inteiro.
// Os dados vêm do repositório de dados (veja paths.mjs). Uso (na pasta do app):
//   node scripts/aula-conteudo.mjs <id do estudo>
//   node scripts/aula-conteudo.mjs --lista      (estudos com texto, por área, e se já têm aula)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { appDir, dataRoot as dataDir } from './paths.mjs';
import { fallbackLessonText } from '../host/lesson-text.js';

const library = path.join(dataDir, 'library');
const lessonsDir = path.join(dataDir, 'aulas');
const cacheDir = fileURLToPath(new URL('../.cache/aulas/', import.meta.url));

const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, ''));
const clock = (seconds) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', hellip: '…', mdash: '—', ndash: '–', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“' };
const decode = (text) =>
  text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, code) => {
    if (code[0] === '#') return String.fromCodePoint(code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : Number(code.slice(1)));
    return ENTITIES[code.toLowerCase()] ?? match;
  });

/** HTML do artigo → Markdown simples: títulos, listas, blocos de código e parágrafos (o resto vira texto). */
export function htmlToMarkdown(html) {
  const blocks = [];
  let text = String(html)
    .replace(/<(script|style|svg|noscript)[\s\S]*?<\/\1>/gi, '')
    .replace(/<pre[^>]*>([\s\S]*?)<\/pre>/gi, (_, code) => {
      blocks.push(decode(code.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '')));
      return `\n\n@@CODE${blocks.length - 1}@@\n\n`;
    })
    .replace(/<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/gi, (_, level, inner) => `\n\n${'#'.repeat(Number(level))} ${inner.replace(/<[^>]+>/g, '').trim()}\n\n`)
    .replace(/<li[^>]*>/gi, '\n- ')
    .replace(/<\/(p|div|section|article|ul|ol|table|tr|blockquote|figure)>/gi, '\n\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<(td|th)[^>]*>/gi, ' | ')
    .replace(/<code[^>]*>([\s\S]*?)<\/code>/gi, '`$1`')
    .replace(/<[^>]+>/g, '');
  text = decode(text)
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/@@CODE(\d+)@@/g, (_, i) => `\`\`\`\n${blocks[Number(i)].trim()}\n\`\`\``);
  return text.trim();
}

function body(content) {
  const article = content.article;
  if (article?.html) return { kind: 'artigo', text: htmlToMarkdown(article.html) };
  if (article?.text) return { kind: 'artigo', text: article.text };
  const segments = content.transcript?.segments;
  if (segments?.length) {
    // Um parágrafo por minuto, com o tempo: o sumário de um vídeo são os minutos.
    const lines = [];
    let current = null;
    for (const segment of segments) {
      const minute = Math.floor(segment.s / 60);
      if (!current || current.minute !== minute) {
        current = { minute, start: segment.s, parts: [] };
        lines.push(current);
      }
      current.parts.push(segment.t);
    }
    return { kind: 'transcrição', text: lines.map((line) => `## [${clock(line.start)}]\n${line.parts.join(' ')}`).join('\n\n') };
  }
  const pages = content.pdfText?.pages;
  if (pages?.length) return { kind: 'pdf', text: pages.map((page, i) => `## [página ${i + 1}]\n${page}`).join('\n\n') };
  return null;
}

function lessonsByItem() {
  const out = new Map();
  if (!fs.existsSync(lessonsDir)) return out;
  for (const area of fs.readdirSync(lessonsDir, { withFileTypes: true }).filter((d) => d.isDirectory())) {
    for (const file of fs.readdirSync(path.join(lessonsDir, area.name)).filter((f) => f.endsWith('.json'))) {
      try {
        const lesson = readJson(path.join(lessonsDir, area.name, file));
        const id = lesson.source?.itemId;
        if (id) out.set(id, [...(out.get(id) || []), `aulas/${area.name}/${file}`]);
      } catch {
        // aula ilegível: o check-aulas.mjs aponta
      }
    }
  }
  return out;
}

function list() {
  const meta = readJson(path.join(library, 'meta.json'));
  const names = Object.fromEntries(meta.categories.map((c) => [c.id, c.name]));
  const made = lessonsByItem();
  const rows = fs
    .readdirSync(path.join(library, 'contents'))
    .map((file) => file.replace(/\.json$/, ''))
    .filter((id) => fs.existsSync(path.join(library, 'items', `${id}.json`)))
    .map((id) => readJson(path.join(library, 'items', `${id}.json`)))
    .filter((item) => item.status !== 'discarded')
    .sort((a, b) => (names[a.category] || '').localeCompare(names[b.category] || '') || a.title.localeCompare(b.title));
  for (const item of rows) console.log(`${made.has(item.id) ? '✓' : '·'} ${item.id}  [${item.category}] ${item.type}  ${item.title}${made.has(item.id) ? `  → ${made.get(item.id).join(', ')}` : ''}`);
  console.log(`\n${rows.length} estudos com texto · ${rows.filter((item) => made.has(item.id)).length} com aula`);
}

function prepare(id) {
  if (!/^[\w-]+$/.test(id || '')) throw new Error('Passe o id do estudo, como itm_mwfcjgv79ba58eb9 (veja com --lista).');
  const itemFile = path.join(library, 'items', `${id}.json`);
  const contentFile = path.join(library, 'contents', `${id}.json`);
  if (!fs.existsSync(itemFile)) throw new Error(`Estudo não encontrado: ${id}`);
  const item = readJson(itemFile);
  const fallback = fs.existsSync(contentFile) ? null : fallbackLessonText(dataDir, item);
  if (!fs.existsSync(contentFile) && !fallback) throw new Error(`O estudo ${id} não tem texto salvo (artigo, transcrição ou PDF): abra-o na Sinapse e busque o texto antes.`);
  const meta = readJson(path.join(library, 'meta.json'));
  const category = meta.categories.find((c) => c.id === item.category);
  const extracted = fallback || body(readJson(contentFile).content || {});
  if (!extracted) throw new Error(`O texto de ${id} está vazio.`);
  const existing = lessonsByItem().get(id) || [];
  const facts = [
    `- id: ${item.id}`,
    `- tipo: ${item.type} (${extracted.kind})`,
    `- área: ${item.category} (${category?.name || '?'})`,
    `- subcategorias: ${(item.subcategories || []).join(', ') || '—'}`,
    `- subcategorias possíveis da área: ${(category?.subcategories || []).map((s) => s.name).join(', ') || '—'}`,
    `- url: ${item.url || '—'}`,
    item.description && `- descrição: ${item.description}`,
    item.notes && `- notas da pessoa: ${String(item.notes).replace(/\s+/g, ' ').slice(0, 1500)}`,
    existing.length && `- aulas que já existem deste estudo: ${existing.join(', ')}`,
  ].filter(Boolean);
  const text = `# ${item.title}\n\n${facts.join('\n')}\n\n---\n\n${extracted.text}\n`;
  fs.mkdirSync(cacheDir, { recursive: true });
  const out = path.join(cacheDir, `${id}.md`);
  fs.writeFileSync(out, text);
  const lines = text.split('\n');
  const headings = lines.map((line, i) => ({ line, n: i + 1 })).filter(({ line }) => /^#{1,3} /.test(line));
  // Num livro, as páginas são muitas: o sumário mostra as que começam com cara de capítulo, e um marco a cada 25.
  const outline =
    extracted.kind === 'pdf'
      ? lines
          .map((line, i) => ({ line, n: i + 1, next: lines[i + 1] || '' }))
          .filter(({ line, next }, i) => /^## \[página \d+\]$/.test(line) && (/^\s*(cap[ií]tulo|chapter|part[e]?)\s+\w+/i.test(next) || Number(line.match(/\d+/)[0]) % 25 === 1))
          .map(({ line, n, next }) => ({ n, line: `${line} ${next.slice(0, 70)}` }))
      : headings;
  console.log(`Texto de "${item.title}" em:\n  ${path.relative(appDir, out).replace(/\\/g, '/')}`);
  console.log(`Aula em: ${path.join(lessonsDir, item.category).split(path.sep).join('/')}/<id>.json  (<dados> = ${dataDir.split(path.sep).join('/')})`);
  console.log(`${extracted.kind} · ${text.length.toLocaleString('pt-BR')} caracteres · ${lines.length.toLocaleString('pt-BR')} linhas · área ${item.category}`);
  if (text.length > 60_000) console.log('Texto longo: leia por partes (offset/limit), guiado pelo sumário abaixo.');
  console.log('\nSumário (linha: título):');
  for (const { n, line } of outline.slice(0, 120)) console.log(`  ${String(n).padStart(6)}: ${line.slice(0, 110)}`);
  if (outline.length > 120) console.log(`  … mais ${outline.length - 120}`);
}

const arg = process.argv[2];
try {
  if (arg === '--lista' || arg === '--list') list();
  else prepare(arg);
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
