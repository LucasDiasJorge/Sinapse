// O texto de onde sai a aula de um estudo que não tem artigo, transcrição nem PDF salvos (library/contents/<id>.json).
// Um conhecimento do roadmap (id rm-<roadmap>-<conhecimento>) usa o briefing e o estudo escrito por IA de
// roadmaps/<roadmap>/topics/<conhecimento>(.md|.estudo.md); os outros usam os materiais do item e, por último, a
// descrição e as notas (material raso: a aula fica curta, sobre o conceito). Quem tem texto marcado no item
// (hasArticle, hasPdfText, hasTranscript) mas sem o arquivo em contents/ ainda não sincronizou: fica de fora.
import fs from 'node:fs';
import path from 'node:path';

const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, ''));
const readText = (file) => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8').replace(/^﻿/, '').trim() : '');

function roadmapTopic(dataRoot, id) {
  const dir = path.join(dataRoot, 'roadmaps');
  if (!fs.existsSync(dir)) return null;
  for (const roadmap of fs.readdirSync(dir)) {
    if (!id.startsWith(`rm-${roadmap}-`)) continue;
    const base = path.join(dir, roadmap, 'topics', id.slice(roadmap.length + 4));
    const parts = [readText(`${base}.md`), readText(`${base}.estudo.md`)].filter(Boolean);
    if (parts.length) return parts.join('\n\n---\n\n');
  }
  return null;
}

/** → { kind, text } ou null, para um estudo sem contents/<id>.json. */
export function fallbackLessonText(dataRoot, item) {
  if (item.hasArticle || item.hasPdfText || item.hasTranscript) return null;
  const topic = roadmapTopic(dataRoot, item.id);
  if (topic) return { kind: 'roadmap', text: topic };
  const materials = (item.materials || []).map((m) => String(m.text || '').trim()).filter(Boolean);
  if (materials.length) return { kind: 'materiais', text: materials.join('\n\n---\n\n') };
  const short = [item.description, item.notes].map((t) => String(t || '').trim()).filter(Boolean).join('\n\n');
  if (short.length >= 60) return { kind: 'descrição', text: `${short}\n\n(Material raso: só a descrição do estudo. Faça uma aula curta sobre o conceito.)` };
  return null;
}

/** O estudo tem texto para virar aula (salvo em contents/ ou pelo fallback acima)? */
export function hasLessonText(dataRoot, id) {
  const library = path.join(dataRoot, 'library');
  if (fs.existsSync(path.join(library, 'contents', `${id}.json`))) return true;
  const itemFile = path.join(library, 'items', `${id}.json`);
  return fs.existsSync(itemFile) && !!fallbackLessonText(dataRoot, readJson(itemFile));
}
