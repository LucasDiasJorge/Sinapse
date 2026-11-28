// 🪄 Organizar a biblioteca: descrições limpas (sem propaganda de patrocinador nem o texto genérico do site),
// subcategorias completas, categorias revistas com a descrição limpa, os projetos do GitHub ligados aos estudos de
// mesmo assunto e, para o que as regras não resolvem, uma revisão pela IA (o pedido e a leitura da resposta). Funções
// puras: quem aplica é app/organize.js.
import { DIRECT_ANSWER, jsonObjects, oneLine, pickNoteReply } from './prompt.js';
import { hostOf, normalizeText, uniqueStrings } from './util.js';

// Marcas que não dizem do que o estudo trata (ficam, mas não contam como subcategoria do assunto).
export const META_TAGS = ['Roadmap Dev Sênior'];
const PROMO = /(cupom|coupon|desconto|discount|patroc|sponsor|oferta|aproveite|black ?friday|\d+\s?% ?off|link na descri|use o c[oó]digo|inscreva-se|subscribe|afiliad|garanta a sua|acesse e garanta|compre (já|agora)|curso de |combo |recomenda[cç][oõ]es de livros|contato:|instagram|tiktok|linkedin|discord\.gg|t\.me\/|pix com taxa|vem (pra|para|aprender)|por apenas|matricul|escola de|r?\$\s?\d)/i;
// Numa descrição com propaganda, as linhas que começam com emoji também são dela (o anúncio vem em tópicos assim).
const EMOJI_START = /^\p{Extended_Pictographic}/u;
// Uma linha de texto corrido: palavras suficientes, sem cara de código, de data de atualização ou de crédito.
const PROSE = (line) =>
  line.length >= 40 && line.split(/\s+/).length >= 7 && !/[{};<>=]|^\+|^\d+\s/.test(line) && !/^(last updated|updated|published|fonte:|source:|by )/i.test(line) && /^[^a-z]*[A-ZÀ-Ýa-zà-ý]/.test(line) && line.replace(/[^\p{L}\s]/gu, '').length / line.length > 0.75 && (line.match(/\p{Lu}/gu) || []).length / line.length < 0.25;
// O texto que o site põe em toda página (não descreve o estudo).
const BOILERPLATE = [/^claude is anthropic'?s ai/i, /^your all-in-one learning portal/i, /^conversa no modo ia$/i, /^chatgpt (helps|is)/i, /^google gemini/i];
const URL_RE = /https?:\/\/\S+/g;
const MIN_DESCRIPTION = 25;
const MAX_DESCRIPTION = 240;
const MAX_LINKS = 5;
// Um estudo ligado a projetos demais deixa de dizer algo sobre cada um (as ligações que já existem contam).
const MAX_PROJECTS_PER_ITEM = 12;
// Páginas em que o texto salvo não serve de descrição (uma conversa, uma busca).
const NOT_A_DOCUMENT = /(^|\.)(claude\.ai|chatgpt\.com|chat\.openai\.com|gemini\.google\.com|google\.[a-z.]+)$/;

/** Um texto em até max letras, cortado no fim de uma frase ou de uma palavra. */
export function shortText(text, max = MAX_DESCRIPTION) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max + 1);
  const sentence = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? '));
  if (sentence >= max * 0.5) return cut.slice(0, sentence + 1);
  return `${cut.slice(0, cut.lastIndexOf(' ') > 0 ? cut.lastIndexOf(' ') : max).replace(/[,;:\s]+$/, '')}…`;
}

/**
 * A descrição sem propaganda: tira as linhas de patrocínio, cupom, links de cursos e redes, os links soltos e o texto
 * genérico do site. shared: as descrições repetidas em vários estudos do mesmo site (também genéricas). → { text,
 * junk } (junk: havia algo a tirar).
 */
export function cleanDescription(description, { title = '', shared = false } = {}) {
  const original = String(description || '').trim();
  if (!original) return { text: '', junk: false };
  const firstLine = original.split('\n')[0].trim();
  if (shared || BOILERPLATE.some((re) => re.test(firstLine))) return { text: '', junk: true };
  const promo = PROMO.test(original);
  const lines = original
    .split(/\n+/)
    .map((line) => line.trim())
    .filter((line) => line && !PROMO.test(line) && !(promo && EMOJI_START.test(line)))
    .map((line) => line.replace(URL_RE, '').replace(/\s+/g, ' ').trim())
    .filter((line) => line.replace(/[\p{Extended_Pictographic}\p{P}\s]/gu, '').length >= 12);
  let text = shortText(lines.join(' '));
  if (text.length < MIN_DESCRIPTION || normalizeText(text) === normalizeText(title)) text = '';
  return { text, junk: text !== shortText(original) };
}

/** As descrições que se repetem em mais de um estudo do mesmo site: chaves "site\u0000descrição". */
export function sharedDescriptions(items) {
  const count = new Map();
  for (const it of items) {
    const desc = normalizeText(it.description || '');
    if (desc.length < MIN_DESCRIPTION) continue;
    const key = `${hostOf(it.url)}\u0000${desc}`;
    count.set(key, (count.get(key) || 0) + 1);
  }
  return new Set([...count].filter(([, n]) => n > 1).map(([key]) => key));
}
const sharedKey = (it) => `${hostOf(it.url)}\u0000${normalizeText(it.description || '')}`;

/** A primeira linha que conta (com letras suficientes), sem marcação de Markdown. */
function firstMeaningful(text) {
  for (const line of String(text || '').split('\n').slice(0, 40)) {
    // Título de seção (das notas ou do texto) não descreve o estudo.
    if (/^\s*#/.test(line)) continue;
    const clean = line.replace(/^[>*\-\s]+/, '').replace(URL_RE, '').replace(/\s+/g, ' ').trim();
    if (PROSE(clean) && !PROMO.test(clean)) return clean;
  }
  return '';
}

/**
 * Uma descrição feita com o que já está salvo, na ordem: as notas (o que você escreveu), o resumo e, de um artigo (não de
 * uma conversa ou busca), o começo do texto. O PDF não entra: as primeiras páginas são capa e créditos. '' se nada
 * servir (fica para a IA).
 */
export function describeFromSaved(item, content = {}) {
  const fromNotes = firstMeaningful(item.notes);
  if (fromNotes) return shortText(fromNotes);
  const fromSummary = firstMeaningful(item.summary);
  if (fromSummary) return shortText(fromSummary);
  if (NOT_A_DOCUMENT.test(hostOf(item.url))) return '';
  const fromText = firstMeaningful(content?.article?.text);
  return fromText ? shortText(fromText) : '';
}

const topical = (subs) => subs.filter((s) => !META_TAGS.includes(s));

/**
 * O plano local (sem IA) para os estudos: classify(input) é o classificador com as categorias e as dicas.
 * contents: id → conteúdo salvo. → [{ id, title, before, after, changes: ['descricao' | 'categoria' | 'subcategorias'],
 * needsAi }] só dos que mudam ou precisam da IA. A categoria escolhida por você não muda.
 */
export function planItems(items, { classify, contents = new Map() }) {
  const shared = sharedDescriptions(items);
  const plan = [];
  for (const it of items) {
    if (it.status === 'discarded') continue;
    const content = contents.get(it.id) || {};
    const cleaned = cleanDescription(it.description, { title: it.title, shared: shared.has(sharedKey(it)) });
    let description = it.description || '';
    if (cleaned.junk || !String(it.description || '').trim()) description = cleaned.text || describeFromSaved(it, content);
    // Pelo título e pela descrição limpa (o texto do vídeo começa com o patrocínio; as notas podem falar de outra coisa).
    const result = classify({ title: it.title, url: it.url, description });
    // A área só muda de "Outros" para uma de verdade: trocar uma área por outra fica para a revisão pela IA.
    const category = it.categorySource !== 'user' && it.category === 'outros' && result.category !== 'outros' ? result.category : it.category;
    const subs = topical(it.subcategories).length ? it.subcategories : uniqueStrings([...result.subcategories.slice(0, 3), ...it.subcategories]).slice(0, 12);
    const changes = [];
    if (description !== (it.description || '')) changes.push('descricao');
    if (category !== it.category) changes.push('categoria');
    if (subs.length !== it.subcategories.length) changes.push('subcategorias');
    const needsAi = !description.trim() || category === 'outros' || !topical(subs).length;
    if (changes.length || needsAi) plan.push({ id: it.id, title: it.title, before: { description: it.description || '', category: it.category, subcategories: it.subcategories }, after: { description, category, subcategories: subs }, changes, needsAi });
  }
  return plan;
}

/**
 * Os estudos de cada projeto pelo assunto: as subcategorias do projeto (do classificador, a partir do nome, da descrição,
 * das linguagens e da stack) contra as dos estudos. Só acrescenta, até 5 por projeto, os de mais assuntos em comum
 * primeiro, e só com um assunto em comum (ou duas linguagens). → [{ projectId, name, add: [itemId] }].
 */
export function planLinks(projects, items, { classify, categories = [], max = MAX_LINKS, perItem = MAX_PROJECTS_PER_ITEM }) {
  // Uma linguagem em comum sozinha não basta (todo projeto em C# ligaria aos mesmos estudos de C#): vale 1; um assunto, 2.
  const generic = new Set(categories.filter((c) => c.id === 'linguagens').flatMap((c) => c.subcategories.map((s) => s.name.toLowerCase())));
  const weight = (sub) => (generic.has(sub) ? 1 : 2);
  const pool = items.filter((it) => it.status !== 'discarded').map((it) => ({ it, subs: new Set(topical(it.subcategories).map((s) => s.toLowerCase())) }));
  // Todas as ligações possíveis, as de mais assuntos em comum primeiro (e, empatadas, os estudos mais específicos);
  // depois, cada projeto e cada estudo recebem até o seu limite.
  const candidates = [];
  for (const p of projects) {
    const analysis = p.repo?.analysis;
    const tags = uniqueStrings([...(analysis?.languages || []).map((l) => l.name), ...(analysis?.stack || [])]);
    const { subcategories } = classify({ title: p.name.replace(/[-_.]+/g, ' '), description: [p.description, p.goal, analysis?.summary].filter(Boolean).join('\n'), tags });
    const wanted = new Set(topical(subcategories).map((s) => s.toLowerCase()));
    if (!wanted.size || p.itemIds.length >= max) continue;
    const linked = new Set(p.itemIds);
    for (const { it, subs } of pool) {
      if (linked.has(it.id)) continue;
      const shared = [...subs].filter((sub) => wanted.has(sub)).reduce((n, sub) => n + weight(sub), 0);
      if (shared >= 2) candidates.push({ p, it, shared, specific: shared / Math.max(1, subs.size) });
    }
  }
  candidates.sort((a, b) => b.shared - a.shared || b.specific - a.specific || Number(b.it.status === 'doing') - Number(a.it.status === 'doing'));
  const perProject = new Map();
  const perStudy = new Map();
  for (const p of projects) for (const id of p.itemIds) perStudy.set(id, (perStudy.get(id) || 0) + 1);
  for (const c of candidates) {
    const list = perProject.get(c.p) || [];
    if (c.p.itemIds.length + list.length >= max || (perStudy.get(c.it.id) || 0) >= perItem) continue;
    list.push(c.it.id);
    perProject.set(c.p, list);
    perStudy.set(c.it.id, (perStudy.get(c.it.id) || 0) + 1);
  }
  return [...perProject].map(([p, add]) => ({ projectId: p.id, name: p.name, add }));
}

// ---------- revisão pela IA ----------

/**
 * O pedido à IA: para cada estudo (ref curta), o título, o site, o tipo, a área e as subcategorias de agora, a descrição
 * limpa e um trecho do texto salvo; as áreas e subcategorias possíveis. Pede um JSON com a área, as subcategorias e uma
 * descrição de 1 ou 2 frases.
 */
export function buildOrganizePrompt({ entries, categories }) {
  const areas = categories.map((c) => `- ${c.id} (${c.name}): ${c.subcategories.map((s) => s.name).join(', ')}`).join('\n');
  const list = entries
    .map((e) => [`[${e.ref}] ${oneLine(e.title, 140)}`, `   site: ${e.host || '—'} · tipo: ${e.type} · área: ${e.category} · subcategorias: ${e.subcategories.join(', ') || '—'}`, e.description ? `   descrição: ${oneLine(e.description, 240)}` : '', e.excerpt ? `   trecho: ${oneLine(e.excerpt, 300)}` : '', e.notes ? `   minhas notas: ${oneLine(e.notes, 200)}` : ''].filter(Boolean).join('\n'))
    .join('\n');
  return `Você organiza a minha biblioteca de estudos de programação. Para cada estudo abaixo, diga a área, as subcategorias e uma descrição curta.

Regras:
- "categoria": um dos ids das áreas abaixo. Mantenha a atual se ela já estiver certa.
- "subcategorias": de 1 a 4 nomes, de preferência os da lista da área (pode criar um nome curto se nenhum servir).
- "descricao": 1 ou 2 frases, em português, dizendo do que o estudo trata e o que eu aprendo com ele. Sem propaganda, sem links, sem "este vídeo". Se não der para saber, use o título e diga só o que for certo.
- ${DIRECT_ANSWER}

Responda com UM bloco de código JSON, assim (troque cada <…>):
\`\`\`json
{"itens": [{"r": "<ref>", "categoria": "<id da área>", "subcategorias": ["<nome>"], "descricao": "<1 ou 2 frases>"}]}
\`\`\`

Áreas e subcategorias:
${areas}

Estudos (${entries.length}):
${list}`;
}

/** As sugestões da IA: ref → { category, subcategories, description }; só refs conhecidas e áreas que existem. */
export function parseOrganizeAnswer(text, { refs, categoryIds }) {
  const out = new Map();
  for (const object of jsonObjects(String(text || ''))) {
    for (const row of Array.isArray(object?.itens) ? object.itens : []) {
      const id = refs.get(String(row?.r ?? '').trim());
      if (!id) continue;
      const category = categoryIds.includes(row.categoria) ? row.categoria : null;
      const subcategories = uniqueStrings((Array.isArray(row.subcategorias) ? row.subcategorias : []).map((s) => oneLine(s, 40))).slice(0, 4);
      const description = shortText(String(row.descricao || '').replace(URL_RE, ''));
      out.set(id, { category, subcategories, description: description.length >= MIN_DESCRIPTION ? description : '' });
    }
  }
  return out;
}

/** A resposta lida da página da IA, só quando o JSON com os itens já chegou ('' antes). */
export function pickOrganizeAnswer(read) {
  const reply = pickNoteReply(read);
  return jsonObjects(reply).some((o) => Array.isArray(o?.itens)) ? reply : '';
}
