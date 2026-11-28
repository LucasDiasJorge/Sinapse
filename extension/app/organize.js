// 🪄 Organizar a biblioteca: a prévia do que muda (descrições sem propaganda, subcategorias completas, estudos que saem
// de "Outros" e os projetos do GitHub ligados aos estudos do mesmo assunto), aplicada só com o que você marcar; e a
// revisão pela IA, no navegador ao lado, para o que as regras não resolvem (descrição que falta, área duvidosa), também
// com prévia antes de aplicar. As regras ficam em lib/organize.js.
import { html } from '../lib/dom.js';
import { classify } from '../lib/classifier.js';
import { META_TAGS, buildOrganizePrompt, parseOrganizeAnswer, pickOrganizeAnswer, planItems, planLinks } from '../lib/organize.js';
import { providerOf } from '../lib/ai.js';
import { hostOf, uniqueStrings } from '../lib/util.js';
import * as store from './store.js';
import { askInBrowser, cancelAiJob } from './ai-browser.js';
import { openDialog, toast } from './ui.js';

const AI_KEY = 'organize';
// Estudos por pedido à IA: cabe folgado no limite de um pedido e numa resposta.
const AI_BATCH = 20;
const LIST_LIMIT = 60;

const categoryName = (id) => store.category(id).name;
const short = (text, max = 110) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

/** O plano local de agora: os estudos e, com as subcategorias já completas, as ligações dos projetos. */
async function buildPlan() {
  const items = store.allItems();
  const contents = new Map();
  for (const it of items) if (it.hasArticle || it.hasPdfText) contents.set(it.id, (await store.getContent(it.id)) || {});
  const { categories, hints } = store.state.meta;
  const cls = (input) => classify(input, categories, hints);
  const itemPlan = planItems(items, { classify: cls, contents });
  const after = new Map(itemPlan.map((p) => [p.id, p.after]));
  const planned = items.map((it) => (after.has(it.id) ? { ...it, ...after.get(it.id) } : it));
  const links = planLinks(store.allProjects(), planned, { classify: cls, categories });
  return { itemPlan, links };
}

function itemRow(p) {
  const parts = [];
  if (p.changes.includes('descricao')) parts.push(p.after.description ? html`<span class="org-new">${short(p.after.description)}</span>` : html`<span class="org-gone">descrição removida (era propaganda ou texto do site)</span>`);
  if (p.changes.includes('categoria')) parts.push(html`<span>${categoryName(p.before.category)} → <b>${categoryName(p.after.category)}</b></span>`);
  if (p.changes.includes('subcategorias')) parts.push(html`<span>＋ ${p.after.subcategories.filter((s) => !p.before.subcategories.includes(s)).join(', ')}</span>`);
  return html`<li><b class="org-title">${p.title}</b>${parts.map((part) => html`<span class="org-change">${part}</span>`)}</li>`;
}

function linkRow(l) {
  return html`<li><b class="org-title">${l.name}</b><span class="org-change">＋ ${l.add.map((id) => store.getItem(id)?.title || id).join(' · ')}</span></li>`;
}

const section = (key, label, count, rows, hint = '') =>
  count
    ? html`<details class="org-section">
        <summary><label class="check"><input type="checkbox" data-org="${key}" checked /> ${label}</label></summary>
        ${hint ? html`<p class="small muted">${hint}</p>` : ''}
        <ul class="org-list">${rows.slice(0, LIST_LIMIT)}</ul>
        ${rows.length > LIST_LIMIT ? html`<p class="small faint">e mais ${String(rows.length - LIST_LIMIT)}…</p>` : ''}
      </details>`
    : '';

/** Grava o que foi marcado: o patch de cada estudo e os estudos novos de cada projeto. → { items, projects, links }. */
async function applyPlan({ itemPlan, links }, chosen) {
  const patches = {};
  for (const p of itemPlan) {
    const patch = {};
    if (chosen.has('descricao') && p.changes.includes('descricao')) patch.description = p.after.description;
    if (chosen.has('categoria') && p.changes.includes('categoria')) patch.category = p.after.category;
    if (chosen.has('subcategorias') && p.changes.includes('subcategorias')) patch.subcategories = p.after.subcategories;
    if (Object.keys(patch).length) patches[p.id] = patch;
  }
  if (Object.keys(patches).length) await store.updateItems(patches, 'organize');
  let linked = 0;
  const projects = chosen.has('projetos') ? links : [];
  for (const l of projects) {
    await store.updateProject(l.projectId, (current) => ({ itemIds: uniqueStrings([...current.itemIds, ...l.add]) }), 'organize');
    linked += l.add.length;
  }
  return { items: Object.keys(patches).length, projects: projects.length, links: linked };
}

/** Abre a prévia da organização e aplica o que for marcado. */
export async function openOrganizer() {
  const working = toast('Analisando a biblioteca…', { timeout: 0 });
  let plan;
  try {
    plan = await buildPlan();
  } finally {
    working.remove();
  }
  const { itemPlan, links } = plan;
  const of = (change) => itemPlan.filter((p) => p.changes.includes(change));
  const descriptions = of('descricao');
  const categories = of('categoria');
  const subs = of('subcategorias');
  const needsAi = itemPlan.filter((p) => p.needsAi);
  const linkCount = links.reduce((n, l) => n + l.add.length, 0);
  const nothing = !descriptions.length && !categories.length && !subs.length && !links.length;
  const choice = await openDialog({
    title: '🪄 Organizar a biblioteca',
    wide: true,
    body: html`
      <p class="small muted">A Sinapse lê o que você já salvou e propõe as mudanças abaixo. Nada muda até você aplicar; desmarque o que não quiser. A área que você escolheu à mão não muda.</p>
      ${nothing ? html`<p class="dialog-text">Nada a arrumar pelas regras: a biblioteca está em ordem.</p>` : ''}
      <div class="org">
        ${section('descricao', html`Trocar <b>${String(descriptions.length)}</b> descrição(ões)`, descriptions.length, descriptions.map(itemRow), 'Propaganda de patrocinador, links de cursos e o texto genérico do site saem. A descrição nova vem das suas notas ou do texto salvo; sem nada bom, fica vazia para a IA escrever.')}
        ${section('subcategorias', html`Completar as subcategorias de <b>${String(subs.length)}</b> estudo(s)`, subs.length, subs.map(itemRow), 'Para os estudos sem nenhuma subcategoria de assunto (só a marca do roadmap, por exemplo).')}
        ${section('categoria', html`Tirar <b>${String(categories.length)}</b> estudo(s) de "Outros"`, categories.length, categories.map(itemRow))}
        ${section('projetos', html`Ligar <b>${String(links.length)}</b> projeto(s) a <b>${String(linkCount)}</b> estudo(s) do mesmo assunto`, links.length, links.map(linkRow), 'Pelas linguagens, a stack, o nome e a descrição de cada projeto, contra as subcategorias dos estudos. Só acrescenta (até 5 estudos por projeto); uma linguagem em comum sozinha não basta.')}
      </div>
      ${needsAi.length ? html`<p class="callout small">✨ <b>${String(needsAi.length)}</b> estudo(s) ainda ficam sem descrição, sem subcategoria de assunto ou em "Outros". <b>Revisar com IA</b> aplica o que está marcado e pede à IA, no navegador ao lado, a área, as subcategorias e uma descrição curta de cada um (você confere antes de aplicar).</p>` : ''}`,
    actions: [
      { label: 'Cancelar', value: null },
      ...(needsAi.length ? [{ label: `✨ Aplicar e revisar ${needsAi.length} com IA`, collect: (dialog) => ({ ai: true, chosen: marked(dialog) }) }] : []),
      ...(nothing ? [] : [{ label: 'Aplicar', primary: true, collect: (dialog) => ({ ai: false, chosen: marked(dialog) }) }]),
    ],
  });
  if (!choice) return;
  const result = await applyPlan(plan, choice.chosen);
  if (result.items || result.links) toast(`Organizado: ${result.items} estudo(s) atualizado(s)${result.links ? ` e ${result.links} estudo(s) ligado(s) a ${result.projects} projeto(s)` : ''}.`, { type: 'ok', timeout: 8000 });
  if (choice.ai) await reviewWithAi(needsAi.map((p) => p.id));
}

const marked = (dialog) => new Set([...dialog.querySelectorAll('[data-org]:checked')].map((input) => input.dataset.org));

// ---------- revisão pela IA ----------

/** Pede à IA, em lotes de 20, a área, as subcategorias e a descrição dos estudos; mostra a prévia e aplica. */
export async function reviewWithAi(ids, { providerId = store.settings().aiProvider } = {}) {
  const provider = providerOf(providerId);
  const items = ids.map((id) => store.getItem(id)).filter(Boolean);
  if (!items.length) return;
  const { categories } = store.state.meta;
  const categoryIds = categories.map((c) => c.id);
  const suggestions = new Map();
  const job = { cancelled: false };
  const batches = Math.ceil(items.length / AI_BATCH);
  const working = toast('', { timeout: 0, action: { label: 'Cancelar', onClick: () => ((job.cancelled = true), cancelAiJob(AI_KEY)) } });
  try {
    for (let b = 0; b < batches && !job.cancelled; b++) {
      working.querySelector('.grow').textContent = `✨ Organizando com o ${provider.name}: lote ${b + 1} de ${batches} (${items.length} estudos)…`;
      const batch = items.slice(b * AI_BATCH, (b + 1) * AI_BATCH);
      const refs = new Map(batch.map((it, i) => [String(b * AI_BATCH + i + 1), it.id]));
      const entries = [];
      for (const [ref, id] of refs) {
        const it = store.getItem(id);
        const content = it.hasArticle ? (await store.getContent(id))?.article?.text || '' : '';
        entries.push({ ref, title: it.title, host: hostOf(it.url), type: it.type, category: it.category, subcategories: it.subcategories, description: it.description, excerpt: content.slice(0, 400), notes: it.notes });
      }
      const text = await askInBrowser({ key: AI_KEY, providerId: provider.id, prompt: buildOrganizePrompt({ entries, categories }), pick: pickOrganizeAnswer, label: 'Organizar a biblioteca' });
      if (text == null) break;
      for (const [id, s] of parseOrganizeAnswer(text, { refs, categoryIds })) suggestions.set(id, s);
    }
  } catch (error) {
    toast(`A revisão pela IA parou: ${error.message}`, { type: 'error', timeout: 10000 });
  } finally {
    working.remove();
  }
  if (!suggestions.size) {
    if (!job.cancelled) toast('A IA não devolveu sugestões que deem para usar.', { type: 'error' });
    return;
  }
  await confirmAiSuggestions(suggestions);
}

async function confirmAiSuggestions(suggestions) {
  const rows = [];
  const patches = {};
  for (const [id, s] of suggestions) {
    const it = store.getItem(id);
    if (!it) continue;
    const patch = {};
    if (s.category && s.category !== it.category && it.categorySource !== 'user') patch.category = s.category;
    if (s.subcategories.length) {
      const subcategories = uniqueStrings([...s.subcategories, ...it.subcategories.filter((sub) => META_TAGS.includes(sub))]);
      if (subcategories.join('|') !== it.subcategories.join('|')) patch.subcategories = subcategories;
    }
    if (s.description && s.description !== it.description) patch.description = s.description;
    if (!Object.keys(patch).length) continue;
    patches[id] = patch;
    rows.push(html`<li><b class="org-title">${it.title}</b>
      ${patch.category ? html`<span class="org-change">${categoryName(it.category)} → <b>${categoryName(patch.category)}</b></span>` : ''}
      ${patch.subcategories ? html`<span class="org-change">${patch.subcategories.join(', ')}</span>` : ''}
      ${patch.description ? html`<span class="org-change org-new">${patch.description}</span>` : ''}</li>`);
  }
  if (!rows.length) {
    toast('A IA concordou com o que já estava: nada a mudar.', { type: 'ok' });
    return;
  }
  const ok = await openDialog({
    title: `✨ Sugestões da IA para ${rows.length} estudo(s)`,
    wide: true,
    body: html`<p class="small muted">Confira antes de aplicar. A área que você escolheu à mão não muda.</p><ul class="org-list org-ai">${rows}</ul>`,
    actions: [
      { label: 'Descartar', value: null },
      { label: 'Aplicar', value: true, primary: true },
    ],
  });
  if (!ok) return;
  await store.updateItems(patches, 'organize-ai');
  toast(`✨ ${Object.keys(patches).length} estudo(s) organizado(s) com a IA.`, { type: 'ok', timeout: 8000 });
}
