// Roadmap → Markdown de estudo: visão geral, ordem sugerida, grafo em Mermaid e uma seção por conhecimento,
// com referências, livros (os do workspace com capítulo e página do PDF), subtópicos e briefing.
import { LEVELS, SUBTOPIC_LEVELS, bookById, byImportance, chapterOf, connectionsOf, phasesOf, readingMinutes } from './roadmap.js';

const LANGUAGES = { en: 'inglês', pt: 'português' };

export function roadmapToMarkdown(roadmap, catalog = { books: [] }) {
  const phases = phasesOf(roadmap);
  const connections = connectionsOf(roadmap);
  const byId = new Map(roadmap.topics.map((topic) => [topic.id, topic]));
  const trackById = new Map(roadmap.tracks.map((track) => [track.id, track]));
  const number = new Map(roadmap.topics.map((topic, index) => [topic.id, index + 1]));
  const level = (topic) => `${LEVELS[topic.importance].stars} ${LEVELS[topic.importance].label}`;
  const score = (topic) => (Number.isInteger(topic.score) ? `${topic.score}/10` : '—');
  const link = (id) => `[${byId.get(id).title}](#${id})`;
  const list = (ids, empty) => (ids.length ? ids.map(link).join(', ') : empty);
  const reference = (item) => `[${item.title}](${item.url}), ${item.source} (${LANGUAGES[item.lang]})`;
  const chapter = (ref) => {
    const found = chapterOf(catalog, ref);
    return found ? `${found.book.title}, cap. ${found.chapter.n} (p. ${found.chapter.page} do PDF)` : ref;
  };
  const bookLine = (entry) => {
    const book = bookById(catalog, entry.book);
    const note = entry.note ? ` ${entry.note}` : '';
    if (!book) return `- [${entry.title}](${entry.url}), ${entry.author} (${LANGUAGES[entry.lang]}).${note}`;
    const chapters = (entry.chapters ?? []).map((n) => chapterOf(catalog, `${book.id}:${n}`)).filter(Boolean);
    const where = chapters.length ? `: ${chapters.map(({ chapter: item }) => `cap. ${item.n}, ${item.title} (p. ${item.page})`).join('; ')}` : '';
    return `- **${book.title}**, ${book.author}, no workspace em \`books/${book.file}\`${where}.${note}`;
  };
  const subtopics = roadmap.topics.reduce((total, topic) => total + topic.subtopics.length, 0);
  const out = [
    `# ${roadmap.title}`,
    '',
    roadmap.subtitle,
    '',
    `> Gerado de \`roadmaps/${roadmap.id}/\` (repositório de dados) por \`scripts/build-roadmap-md.mjs\` (repositório da Sinapse).`,
    '> Não edite à mão: altere os dados e gere de novo. O mesmo conteúdo aparece na Sinapse, em **Roadmap**.',
    '',
    roadmap.about,
    '',
    '## Níveis de importância',
    '',
    ...Object.entries(LEVELS).reverse().map(([, item]) => `- **${item.stars} ${item.label} (nota ${item.scores[0]} a ${item.scores[1]}):** ${item.hint}`),
    '',
    '## Visão geral',
    '',
    `${roadmap.topics.length} conhecimentos e ${subtopics} subtópicos, do intermediário ao especialista.`,
    '',
    '| # | Conhecimento | Trilha | Importância | Nota | Etapa | Estude antes |',
    '|---|---|---|---|---|---|---|',
    ...roadmap.topics.map((topic) => `| ${number.get(topic.id)} | ${link(topic.id)} | ${trackById.get(topic.track).title} | ${level(topic)} | ${score(topic)} | ${phases.get(topic.id)} | ${list(topic.requires, '—')} |`),
    '',
    '## Ordem sugerida',
    '',
    'Cada etapa só depende das anteriores. Dentro da etapa, comece pelos de nota maior.',
  ];
  for (let phase = 1; phase <= Math.max(...phases.values()); phase++) {
    const topics = roadmap.topics.filter((topic) => phases.get(topic.id) === phase).sort(byImportance);
    out.push('', `### Etapa ${phase}`, '', ...topics.map((topic) => `- [ ] ${link(topic.id)} (${level(topic)}, nota ${score(topic)}): ${topic.summary}`));
  }

  // Ids sem hífen: no Mermaid, "a-b" pode ser lido como ligação.
  const node = (id) => id.replace(/-/g, '_');
  out.push('', '## Grafo de conexões', '', 'Seta cheia: estude a origem antes do destino. Linha pontilhada: assuntos relacionados.', '', '```mermaid', 'flowchart LR');
  for (const track of roadmap.tracks) {
    out.push(`  subgraph ${node(track.id)}_trilha["${track.icon} ${track.title}"]`);
    for (const topic of roadmap.topics.filter((item) => item.track === track.id)) out.push(`    ${node(topic.id)}["${topic.title} ${LEVELS[topic.importance].stars}"]`);
    out.push('  end');
  }
  for (const topic of roadmap.topics) for (const id of topic.requires) out.push(`  ${node(id)} --> ${node(topic.id)}`);
  for (const topic of roadmap.topics) for (const id of topic.related) out.push(`  ${node(topic.id)} -.- ${node(id)}`);
  out.push('```');

  for (const track of roadmap.tracks) {
    out.push('', `## ${track.icon} ${track.title}`, '', track.description);
    for (const topic of roadmap.topics.filter((item) => item.track === track.id)) {
      const { unlocks, related } = connections.get(topic.id);
      out.push(
        '',
        `<a id="${topic.id}"></a>`,
        '',
        `### ${number.get(topic.id)}. ${topic.title}`,
        '',
        `- **Importância:** ${level(topic)} · nota ${score(topic)}`,
        ...(topic.scoreReason ? [`- **Por que essa nota:** ${topic.scoreReason}`] : []),
        `- **Trilha:** ${track.title} · **Etapa:** ${phases.get(topic.id)}`,
        `- **Resumo:** ${topic.summary}`,
        `- **Nas suas tasks:** ${topic.evidence}`,
        `- **Estude antes:** ${list(topic.requires, 'nada, pode começar por aqui')}`,
        `- **Abre caminho para:** ${list(unlocks, 'nenhum outro tópico do roadmap')}`,
        `- **Relacionados:** ${list(related, 'nenhum')}`,
        ...(topic.study
          ? [`- **Estudo escrito por IA:** [${topic.study.title}](../estudoteca/roadmaps/${roadmap.id}/topics/${topic.id}.estudo.md): artigo de ${readingMinutes(topic.study)} min, resumo de 5 minutos e ${topic.study.cards.length} flashcards`]
          : []),
        '',
        '**Artigos**',
        '',
        ...topic.articles.map((item, index) => `${index + 1}. ${reference(item)}`),
        '',
        '**Cursos**',
        '',
        ...topic.courses.map((item) => `- ${reference(item)}`),
        '',
        '**Fontes primárias**',
        '',
        ...topic.sources.map((item) => `- ${reference(item)}`),
        '',
        '**Livros**',
        '',
        ...topic.books.map(bookLine),
        '',
        '**Subtópicos**',
      );
      for (const [id, label] of Object.entries(SUBTOPIC_LEVELS)) {
        const subs = topic.subtopics.filter((sub) => sub.level === Number(id));
        if (!subs.length) continue;
        out.push('', `*${label}*`, '');
        for (const sub of subs) {
          const reading = sub.books?.length ? ` *Leitura:* ${sub.books.map(chapter).join('; ')}.` : '';
          out.push(`- [ ] **${sub.title}.** ${sub.study} *Prova de domínio:* ${sub.proof}${reading}`);
        }
      }
      out.push('', '**Briefing**', '', topic.briefing);
    }
  }
  return `${out.join('\n')}\n`;
}
