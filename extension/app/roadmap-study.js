// O estudo do roadmap (artigo, resumo de 5 minutos e flashcards) no tópico da biblioteca. A tela do conhecimento e
// os dias cansados levam o conhecimento para lá quando há algo a guardar: status, notas, "visto" ou progresso.
import * as store from './store.js';
import { buildTopicItem, roadmapScorePatches, studyStatus, topicItemId, withStudyMaterials } from '../lib/roadmap.js';

/** O tópico do conhecimento na biblioteca. Na primeira vez, nasce com os subtópicos como aulas, com o estudo e com a nota. */
export const ensureTopicItem = async ({ roadmap, catalog }, topic) => store.getItem(topicItemId(roadmap, topic.id)) ?? store.addItem(buildTopicItem(roadmap, topic, catalog));

/**
 * Os tópicos já na biblioteca recebem a nota de importância do roadmap (ou a nota nova, se ela mudou). Não conta
 * como edição: a nota tem data própria e não deve passar por cima de um status mudado em outra máquina.
 */
export async function seedRoadmapScores({ roadmap }) {
  const patches = roadmapScorePatches(roadmap, store.getItem);
  if (Object.keys(patches).length) await store.updateItems(patches, 'roadmap', { touch: false });
}

/** Põe (ou atualiza) o artigo, o resumo e os flashcards no tópico da biblioteca; o progresso das revisões fica. */
export async function attachStudy(loaded, topic) {
  const item = await ensureTopicItem(loaded, topic);
  if (studyStatus(loaded.roadmap, topic, item) === 'ok') return item;
  return store.updateItem(item.id, (cur) => ({ materials: withStudyMaterials(loaded.roadmap, topic, cur.materials) }), 'roadmap');
}
