// Pedidos de um projeto que este PC executa: reanalisar o código (GitHub), puxar o repositório (git pull no clone) e a
// análise pelo Claude Code. O celular não roda nada disso: ele grava o pedido no projeto (requests.<tipo>), sincroniza,
// e a Sinapse aberta no PC faz o trabalho e grava o resultado no mesmo lugar. O Android tem uma cópia destas regras
// (ProjectRequests em Model.kt e Merge.kt) — mudou aqui, mude lá.

export const REQUEST_KINDS = {
  analyze: { label: 'Reanalisar o código', icon: '🔎' },
  pull: { label: 'Puxar o repositório', icon: '⤓' },
  claude: { label: 'Análise do Claude Code', icon: '🤖' },
};
export const REQUEST_STATES = ['pending', 'running', 'done', 'error'];
// Um pedido "rodando" há mais que isso ficou para trás (a Sinapse fechou no meio): volta a ser um erro.
export const STALE_RUNNING_MS = 40 * 60 * 1000;

const int = (value) => Math.max(0, Math.floor(Number(value) || 0));

/** Um pedido: { at (quando foi pedido), from ('desktop' | 'android'), state, message, doneAt }. */
function normalizeRequest(raw) {
  if (!raw || typeof raw !== 'object' || !int(raw.at)) return null;
  return {
    at: int(raw.at),
    from: raw.from === 'android' ? 'android' : 'desktop',
    state: REQUEST_STATES.includes(raw.state) ? raw.state : 'pending',
    message: String(raw.message || '').slice(0, 600),
    doneAt: int(raw.doneAt),
  };
}

/** Os pedidos do projeto, só os tipos conhecidos; null quando não há nenhum (o campo não aparece no arquivo). */
export function normalizeRequests(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const out = {};
  for (const kind of Object.keys(REQUEST_KINDS)) {
    const request = normalizeRequest(raw[kind]);
    if (request) out[kind] = request;
  }
  return Object.keys(out).length ? out : null;
}

const lastTouch = (request) => Math.max(request?.at || 0, request?.doneAt || 0);

/** Junta os pedidos de duas máquinas: por tipo, fica o mais recente (pedido ou resultado). */
export function mergeRequests(a, b) {
  const left = normalizeRequests(a) || {};
  const right = normalizeRequests(b) || {};
  const out = {};
  for (const kind of Object.keys(REQUEST_KINDS)) {
    const x = left[kind];
    const y = right[kind];
    if (x || y) out[kind] = !y || (x && lastTouch(x) >= lastTouch(y)) ? x : y;
  }
  return Object.keys(out).length ? out : null;
}

/** Um pedido novo, esperando o PC. */
export const newRequest = (from = 'desktop', now = Date.now()) => ({ at: now, from, state: 'pending', message: '', doneAt: 0 });

/** Os tipos com pedido esperando (ou rodando há tempo demais, que é tratado de novo como erro antes). */
export const pendingKinds = (project) => Object.entries(project?.requests || {}).filter(([, r]) => r.state === 'pending').map(([kind]) => kind);

/** Os tipos "rodando" há mais de STALE_RUNNING_MS: a Sinapse que rodava fechou no meio. */
export const staleKinds = (project, now = Date.now()) =>
  Object.entries(project?.requests || {})
    .filter(([, r]) => r.state === 'running' && now - r.at > STALE_RUNNING_MS)
    .map(([kind]) => kind);

/** Texto curto do estado de um pedido para a tela. */
export function describeRequest(request) {
  if (!request) return '';
  const where = request.from === 'android' ? ' (pedido no celular)' : '';
  if (request.state === 'pending') return `esperando o PC${where}`;
  if (request.state === 'running') return `rodando no PC${where}`;
  if (request.state === 'error') return `falhou: ${request.message || 'erro desconhecido'}`;
  return request.message || 'feito';
}
