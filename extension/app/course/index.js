// As aulas que vêm com a Sinapse. As outras moram no workspace, em docs/estudoteca/aulas/<área>/<id>.json, escritas
// pelo Claude Code (skill /criar-aula) a partir dos seus estudos; as duas juntas formam as trilhas (catalog.js).
// area é o id de uma categoria da biblioteca; topic agrupa as aulas dentro da trilha; order, a ordem nela.
import escalar from './lessons/escalar.js';
import cache from './lessons/cache.js';
import indices from './lessons/indices.js';
import replicas from './lessons/replicas.js';
import filas from './lessons/filas.js';
import resiliencia from './lessons/resiliencia.js';

const builtin = (lesson, area, topic, order) => ({ ...lesson, area, topic, order, origin: 'builtin' });

export const BUILTIN_LESSONS = [
  builtin(escalar, 'arquitetura', 'System Design', 10),
  builtin(cache, 'arquitetura', 'Cache & CDN', 20),
  builtin(filas, 'arquitetura', 'Mensageria & Eventos', 30),
  builtin(resiliencia, 'arquitetura', 'Resiliência', 40),
  builtin(indices, 'dados', 'Índices & Performance', 10),
  builtin(replicas, 'dados', 'Replicação', 20),
];
