// As contribuições do GitHub guardadas neste computador (chrome.storage.local), por ano: o quadro do Painel
// (app/github-board.js) e o comando de voz "fiz commit hoje?" (background.js) leem daqui. Os anos fechados ficam
// guardados; o atual é lido de novo a cada STALE_MS, ou na hora com force. Com a sessão do GitHub, pela API GraphQL
// (inclui as contribuições privadas, como no perfil); sem ela, pela página pública do perfil. Sem DOM.
import { fetchContributionCalendar, fetchPublicContributions, fetchPublicCreatedAt, getAuth } from './github.js';

export const CONTRIBUTIONS_KEY = 'github:contributions';
export const STALE_MS = 30 * 60_000;

/** O usuário das contribuições: o configurado ou, vazio, o da sessão do GitHub ('' sem nenhum). */
export async function contributionsLogin(settings = {}) {
  const auth = await getAuth().catch(() => null);
  return String(settings.githubLogin || auth?.login || '').trim();
}

export async function readContributions() {
  const { [CONTRIBUTIONS_KEY]: cache } = await chrome.storage.local.get(CONTRIBUTIONS_KEY);
  return cache && typeof cache === 'object' ? cache : null;
}

/** Os dias de todos os anos guardados: { 'AAAA-MM-DD': contagem }. */
export const allDays = (cache) => Object.assign({}, ...Object.values(cache?.years || {}).map((y) => y.days || {}));

/**
 * Lê do GitHub os anos que faltam e os ainda abertos (o atual, e o anterior se foi lido antes de acabar), a cada
 * STALE_MS ou na hora com force, e guarda. Devolve o cache { login, source ('api' ou 'public'), createdAt, fetchedAt,
 * years: { AAAA: { fetchedAt, days } } }.
 */
export async function loadContributions(login, { force = false } = {}) {
  const auth = await getAuth().catch(() => null);
  const source = auth?.token ? 'api' : 'public';
  let cache = await readContributions();
  if (!cache || cache.login?.toLowerCase() !== login.toLowerCase() || cache.source !== source) cache = { login, source, createdAt: 0, years: {} };
  const now = Date.now();
  const thisYear = new Date().getFullYear();
  if (!cache.createdAt) {
    if (source === 'api') {
      const first = await fetchContributionCalendar(auth.token, login, [thisYear]);
      cache.createdAt = first.createdAt;
      cache.years[thisYear] = { fetchedAt: now, days: first.days };
    } else cache.createdAt = await fetchPublicCreatedAt(login);
  }
  const firstYear = new Date(cache.createdAt || now).getFullYear();
  const years = Array.from({ length: thisYear - firstYear + 1 }, (_, i) => firstYear + i);
  const open = (year) => (cache.years[year]?.fetchedAt || 0) < Date.UTC(year + 1, 0, 2);
  const due = years.filter((year) => !cache.years[year] || (open(year) && (force || now - cache.years[year].fetchedAt > STALE_MS)));
  if (due.length) {
    if (source === 'api') {
      const { days } = await fetchContributionCalendar(auth.token, login, due);
      for (const year of due) cache.years[year] = { fetchedAt: now, days: Object.fromEntries(Object.entries(days).filter(([d]) => d.startsWith(String(year)))) };
    } else {
      const results = await Promise.all(due.map((year) => fetchPublicContributions(login, year)));
      due.forEach((year, i) => (cache.years[year] = { fetchedAt: now, days: results[i] }));
    }
    cache.fetchedAt = now;
    await chrome.storage.local.set({ [CONTRIBUTIONS_KEY]: cache });
  }
  return cache;
}
