// A atividade dos projetos: quando cada repositório recebeu o último push (o GitHub informa numa consulta só) e o
// "atualizar todos" (git pull nos clones do PC). Cada aparelho grava o próprio arquivo, plano/projetos/<aparelho>.json,
// e lê os dos outros (só o dono escreve: nada a mesclar):
// - android.json: { pull: { at } }, o pedido do celular;
// - desktop.json: { pull: { at, doneAt, state, message, warnings }, pushed: { "dono/nome": quando },
//   contributions: { "AAAA-MM-DD": quantas } }, o resultado do PC e o que ele leu do GitHub (para a sequência).
// O Android tem uma cópia destas regras (ProjectActivity.kt): mudou aqui, mude lá.

export const ACTIVITY_FILE = /^plano\/projetos\/[\w-]+\.json$/;
export const activityFile = (device) => `plano/projetos/${device}.json`;
export const PHONE_ACTIVITY_FILE = activityFile('android');
// Um pedido parado há mais que isso não vale mais: o PC ficou desligado.
const REQUEST_TTL_MS = 3 * 24 * 60 * 60 * 1000;
const MAX_WARNINGS = 30;

/** O último push de cada repositório, juntando as fontes: { "dono/nome" em minúsculas: quando }. */
export function mergePushed(...maps) {
  const out = {};
  for (const map of maps) {
    for (const [name, at] of Object.entries(map || {})) {
      const key = name.toLowerCase();
      if (Number(at) > (out[key] || 0)) out[key] = Number(at);
    }
  }
  return out;
}

/** Só os dias com contribuição: é o que a sequência precisa (e o arquivo fica pequeno). */
export const activeDays = (days) => Object.fromEntries(Object.entries(days || {}).filter(([, count]) => count > 0).sort(([a], [b]) => a.localeCompare(b)));

/** O commit mais recente que se conhece do projeto: o da análise do código ou o último push. 0: nenhum. */
export const lastCommitAt = (project, fullName, pushed) => Math.max(Number(project.repo?.analysis?.stats?.lastCommitAt) || 0, pushed[String(fullName || '').toLowerCase()] || 0);

/** Quando o celular pediu o "atualizar todos" que este PC ainda não fez; 0 se não há pedido. */
export function pendingPull(phone, mine, now = Date.now()) {
  const at = Number(phone?.pull?.at) || 0;
  return at > (Number(mine?.pull?.at) || 0) && now - at < REQUEST_TTL_MS ? at : 0;
}

/** O resumo de um "atualizar todos". results: [{ path, status, detail }]; statuses: a ordem; ok: os que não pedem atenção. */
export function pullSummary(results, statuses, ok) {
  const counts = {};
  for (const { status } of results) counts[status] = (counts[status] || 0) + 1;
  return {
    message: [...ok, ...statuses.filter((status) => !ok.includes(status))].filter((status) => counts[status]).map((status) => `${status}: ${counts[status]}`).join(' · '),
    warnings: results
      .filter(({ status }) => !ok.includes(status))
      .sort((a, b) => statuses.indexOf(a.status) - statuses.indexOf(b.status))
      .slice(0, MAX_WARNINGS)
      .map(({ path, status, detail }) => `${path.split('/').pop()}: ${status}${detail ? `. ${String(detail).slice(0, 200)}` : ''}`),
  };
}
