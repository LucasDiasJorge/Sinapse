// 🟩 O quadro de contribuições do GitHub no Painel: os quadradinhos de cada dia, no período escolhido (de 3 meses a
// desde o começo, ou só a sequência atual), a sequência de dias seguidos (🔥), a maior, a próxima marca e os números do
// período. Com a sessão do GitHub (Projetos → Importar do GitHub), os dados vêm da API GraphQL e incluem as
// contribuições privadas, como no perfil; sem ela, da página pública do perfil. Os anos já fechados ficam guardados
// neste computador (chrome.storage.local) e só o ano atual é lido de novo, a cada 30 minutos ou no ↻. A cor dos
// quadrados é a de destaque do app, ou a escolhida.
import { html } from '../lib/dom.js';
import { getAuth, GitHubAuthError } from '../lib/github.js';
import { STALE_MS, allDays, contributionsLogin, loadContributions, readContributions } from '../lib/contribution-cache.js';
import {
  BOARD_PERIODS,
  DEFAULT_BOARD_PERIOD,
  addDays,
  boardWeeks,
  daysBetween,
  levelOf,
  levelThresholds,
  localToday,
  nextMilestone,
  periodStart,
  periodStats,
  streaks,
} from '../lib/contributions.js';
import { relativeTime } from '../lib/util.js';
import * as store from './store.js';
import { promptDialog, toast } from './ui.js';

const DAY_LABELS = ['', 'seg', '', 'qua', '', 'sex', ''];

const number = (n) => Math.round(n).toLocaleString('pt-BR');
const plural = (n, one, many) => `${number(n)} ${n === 1 ? one : many}`;
const utc = (date) => new Date(Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10))));
const dateLabel = (date, opts = { day: '2-digit', month: '2-digit', year: 'numeric' }) => (date ? utc(date).toLocaleDateString('pt-BR', { ...opts, timeZone: 'UTC' }) : '');
const dayTitle = (cell) => `${cell.count ? plural(cell.count, 'contribuição', 'contribuições') : 'Nenhuma contribuição'} em ${dateLabel(cell.date, { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' })}`;

/** A cor de destaque do app em #rrggbb (o valor inicial do seletor de cor). */
function accentHex() {
  const probe = document.createElement('span');
  probe.style.color = 'var(--accent)';
  document.body.append(probe);
  const rgb = getComputedStyle(probe).color.match(/\d+/g) || [0, 120, 212];
  probe.remove();
  return `#${rgb
    .slice(0, 3)
    .map((v) => Number(v).toString(16).padStart(2, '0'))
    .join('')}`;
}


// ---------- desenho ----------

function segmentHtml(model, thresholds, today, { year = '', months = true } = {}) {
  return html`<div class="ghb-seg" style="--weeks:${String(model.weeks.length)}">
    ${year ? html`<span class="ghb-year">${year}</span>` : ''}
    ${months ? html`<div class="ghb-months" aria-hidden="true">${model.months.map((m) => html`<span style="grid-column-start:${String(m.week + 1)}">${m.label}</span>`)}</div>` : ''}
    <div class="ghb-days" aria-hidden="true">${DAY_LABELS.map((d) => html`<span>${d}</span>`)}</div>
    <div class="ghb-cells" role="img" aria-label="${year ? `Contribuições de ${year}` : 'Contribuições por dia'}">${model.weeks.map((week) =>
      week.map((cell) =>
        cell ? html`<span class="ghb-cell l${String(levelOf(cell.count, thresholds))}${cell.date === today ? ' is-today' : ''}" title="${dayTitle(cell)}"></span>` : html`<span class="ghb-cell is-out"></span>`,
      ),
    )}</div>
  </div>`;
}

/** Até ~1 ano, um quadro só; mais que isso, uma linha por ano (a mais recente em cima), alinhadas de janeiro a dezembro. */
function boardHtml(days, from, to, today) {
  const inRange = Object.entries(days)
    .filter(([d]) => d >= from && d <= to)
    .map(([, c]) => c);
  const thresholds = levelThresholds(inRange);
  let segments;
  if (daysBetween(from, to) <= 371) segments = segmentHtml(boardWeeks(days, from, to), thresholds, today);
  else {
    const rows = [];
    for (let year = Number(to.slice(0, 4)); year >= Number(from.slice(0, 4)); year--) {
      const gridFrom = `${year}-01-01`;
      const gridTo = `${year}-12-31`;
      rows.push(segmentHtml(boardWeeks(days, from > gridFrom ? from : gridFrom, to < gridTo ? to : gridTo, { gridFrom, gridTo }), thresholds, today, { year: String(year), months: !rows.length }));
    }
    segments = rows;
  }
  const ranges = [`1`, ...thresholds.slice(1).map((t, i) => (i === thresholds.length - 2 ? `${t}+` : `${t}`))];
  return {
    board: segments,
    legend: html`<div class="ghb-legend" title="Contribuições por dia em cada tom: ${ranges.map((r, i) => `nível ${i + 1}: ${r}`).join(', ')}">
      <span>Menos</span>${[0, 1, 2, 3, 4].map((l) => html`<span class="ghb-cell l${String(l)}"></span>`)}<span>Mais</span>
    </div>`,
  };
}

function statsHtml(days, from, to, today, streak) {
  const { current, longest } = streak;
  const p = periodStats(days, from, to);
  const total = Object.values(days).reduce((n, c) => n + c, 0);
  const first = Object.keys(days)
    .filter((d) => days[d] > 0)
    .sort()[0];
  const goal = nextMilestone(current.length);
  const tile = (cls, label, value, sub, title = '') => html`<div class="ghb-stat ${cls}" title="${title}"><span class="ghb-stat-label">${label}</span><b class="ghb-stat-value">${value}</b><span class="ghb-stat-sub">${sub}</span></div>`;
  const todayLine = current.length
    ? current.today
      ? '✓ hoje já conta'
      : 'falta a contribuição de hoje: a sequência continua até a meia-noite'
    : 'comece hoje: um commit já conta';
  return html`
    ${tile(
      `is-streak${current.length && !current.today ? ' is-pending' : ''}`,
      '🔥 Sequência atual',
      current.length ? plural(current.length, 'dia', 'dias') : '0 dias',
      html`${current.length ? html`desde ${dateLabel(current.start)} · ` : ''}<span class="ghb-today">${todayLine}</span>`,
    )}
    ${current.length ? tile('is-goal', '🎯 Próxima marca', `${number(goal.target)} dias`, `faltam ${plural(goal.left, 'dia', 'dias')} (${dateLabel(addDays(current.end, goal.left))})`) : ''}
    ${tile('', '🏆 Maior sequência', plural(longest.length, 'dia', 'dias'), longest.length ? (longest.end === current.end && current.length === longest.length ? 'é a sequência atual' : `${dateLabel(longest.start)} a ${dateLabel(longest.end)}`) : '—')}
    ${tile('', 'No período', plural(p.total, 'contribuição', 'contribuições'), `${number(p.active)} de ${plural(p.days, 'dia ativo', 'dias ativos')} (${Math.round(p.activePct * 100)}%)`)}
    ${tile('', 'Média', `${p.perActiveDay.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} por dia ativo`, p.best.count ? `melhor dia: ${number(p.best.count)} em ${dateLabel(p.best.date)}` : '—')}
    ${tile('', 'Desde o começo', plural(total, 'contribuição', 'contribuições'), first ? `desde ${dateLabel(first, { month: 'short', year: 'numeric' })}` : '—')}`;
}

/** Monta o quadro em el (uma <section>, que sobrevive aos redesenhos do Painel). Devolve a função que o desmonta. */
export function mountGithubBoard(el) {
  el.className = 'panel ghb';
  el.setAttribute('aria-labelledby', 'ghb-title');
  let cache = null;
  let error = '';
  let loading = false;
  let login = '';
  let alive = true;

  const settings = () => store.settings();
  const period = () => (BOARD_PERIODS.some((p) => p.id === settings().githubBoardPeriod) ? settings().githubBoardPeriod : DEFAULT_BOARD_PERIOD);

  const draw = () => {
    if (!alive) return;
    const color = settings().githubBoardColor;
    el.style.setProperty('--ghc', color || 'var(--accent)');
    const today = localToday();
    const days = allDays(cache);
    const streak = streaks(days, today);
    const first = Object.keys(days).sort()[0] || '';
    const from = periodStart(period(), today, { first, streakStart: streak.current.start });
    const fetched = cache?.fetchedAt || Math.max(0, ...Object.values(cache?.years || {}).map((y) => y.fetchedAt || 0));
    const head = html`<header class="ghb-head">
      <div class="ghb-title">
        <h2 id="ghb-title">🟩 Contribuições no GitHub</h2>
        <span class="small muted">${login ? html`<a href="https://github.com/${login}" target="_blank" rel="noopener noreferrer">@${login}</a>` : ''}${fetched ? ` · atualizado ${relativeTime(fetched)}` : ''}${cache?.source === 'public' ? html` · <span title="Sem a sessão do GitHub, só as contribuições públicas aparecem. Entre em Projetos → 🐙 Importar do GitHub para incluir as privadas.">só as públicas</span>` : ''}</span>
      </div>
      <div class="ghb-tools">
        <label class="ghb-tool"><span class="sr-only">Período</span><select id="ghb-period" aria-label="Período do quadro">${BOARD_PERIODS.map(
          (p) => html`<option value="${p.id}" ${p.id === period() ? 'selected' : ''}>${p.id === 'sequencia' && streak.current.length ? `Sequência atual (${plural(streak.current.length, 'dia', 'dias')})` : p.label}</option>`,
        )}</select></label>
        <label class="ghb-color" title="Cor dos quadrados"><input type="color" id="ghb-color" value="${color || accentHex()}" aria-label="Cor dos quadrados" /></label>
        ${color ? html`<button class="btn btn-ghost btn-sm" type="button" data-ghb="accent" title="Volta para a cor de destaque do app">Cor do app</button>` : ''}
        <button class="icon-btn" type="button" data-ghb="refresh" title="Ler as contribuições de novo" aria-label="Atualizar" ${loading ? 'disabled' : ''}>${loading ? html`<span class="spinner" aria-hidden="true"></span>` : '↻'}</button>
        <button class="icon-btn" type="button" data-ghb="login" title="Trocar o usuário do GitHub" aria-label="Trocar o usuário do GitHub">@</button>
      </div>
    </header>`;
    // Sem usuário, nada de cartão inteiro pedindo configuração: só um convite discreto de uma linha.
    el.className = login ? 'panel ghb' : 'ghb ghb-off';
    if (!login) {
      el.innerHTML = String(html`<button class="btn btn-ghost btn-sm" type="button" data-ghb="login" title="Mostre no Painel o seu quadro de contribuições e a sua sequência de dias. Para incluir as privadas, entre com o GitHub em Projetos → Importar do GitHub.">🟩 Mostrar as contribuições do GitHub…</button>`);
      return;
    }
    if (!cache) {
      el.innerHTML = String(html`${head}<p class="small muted ghb-empty">${error ? html`<span class="ghb-error">${error}</span> <button class="btn btn-sm" type="button" data-ghb="refresh">Tentar de novo</button>` : html`<span class="spinner" aria-hidden="true"></span> Lendo as contribuições de @${login}…`}</p>`);
      return;
    }
    const { board, legend } = boardHtml(days, from, today, today);
    el.innerHTML = String(html`${head}
      ${error ? html`<p class="small ghb-error">${error}</p>` : ''}
      <div class="ghb-body">
        <div class="ghb-stats">${statsHtml(days, from, today, today, streak)}</div>
        <div class="ghb-board">${board}</div>
        ${legend}
      </div>`);
    keepAtEnd();
  };

  // O quadro estreito rola de lado: começa no fim (os dias mais recentes) e fica lá ao redesenhar ou mudar a largura,
  // a não ser que a pessoa tenha rolado para trás.
  let stickToEnd = true;
  const keepAtEnd = () => {
    const board = el.querySelector('.ghb-board');
    if (board && stickToEnd) board.scrollLeft = board.scrollWidth;
  };
  const onScroll = (event) => {
    const board = event.target;
    if (board instanceof Element && board.classList.contains('ghb-board')) stickToEnd = board.scrollLeft + board.clientWidth >= board.scrollWidth - 4;
  };
  const resize = new ResizeObserver(() => keepAtEnd());
  resize.observe(el);

  const load = async ({ force = false } = {}) => {
    login = await contributionsLogin(settings());
    if (!login) {
      cache = null;
      draw();
      return;
    }
    if (!cache) cache = await readContributions().then((c) => (c?.login?.toLowerCase() === login.toLowerCase() ? c : null));
    loading = true;
    draw();
    try {
      cache = await loadContributions(login, { force });
      error = '';
    } catch (e) {
      error = e instanceof GitHubAuthError ? 'A sessão do GitHub expirou: entre de novo em Projetos → 🐙 Importar do GitHub.' : e.message;
    } finally {
      loading = false;
      draw();
    }
  };

  const changeLogin = async () => {
    const auth = await getAuth().catch(() => null);
    const value = await promptDialog({
      title: 'Usuário do GitHub',
      label: 'O usuário do quadro de contribuições',
      value: settings().githubLogin || auth?.login || '',
      placeholder: 'ex.: LucasDiasJorge',
      hint: auth?.login ? `Vazio usa o da sessão (@${auth.login}), com as contribuições privadas.` : 'Sem a sessão do GitHub, só as contribuições públicas aparecem.',
      okLabel: 'Usar',
    });
    if (value == null) return;
    const next = value.trim().replace(/^@/, '');
    if (next && !/^[a-z\d](?:[a-z\d-]{0,38})$/i.test(next)) {
      toast('Esse não é um usuário válido do GitHub.', { type: 'error' });
      return;
    }
    cache = null;
    await store.updateSettings({ githubLogin: next }, 'github-board');
  };

  const onClick = async (event) => {
    const action = event.target.closest('[data-ghb]')?.dataset.ghb;
    if (action === 'refresh') await load({ force: true });
    else if (action === 'login') await changeLogin();
    else if (action === 'accent') await store.updateSettings({ githubBoardColor: '' }, 'github-board');
  };
  const onChange = async (event) => {
    if (event.target.id === 'ghb-period') await store.updateSettings({ githubBoardPeriod: event.target.value }, 'github-board');
    else if (event.target.id === 'ghb-color') await store.updateSettings({ githubBoardColor: event.target.value }, 'github-board');
  };
  // A cor muda ao vivo enquanto o seletor está aberto; guardar, só ao escolher (change).
  const onInput = (event) => {
    if (event.target.id === 'ghb-color') el.style.setProperty('--ghc', event.target.value);
  };
  el.addEventListener('click', onClick);
  el.addEventListener('change', onChange);
  el.addEventListener('input', onInput);
  el.addEventListener('scroll', onScroll, true);

  const signature = () => `${settings().githubLogin}|${settings().githubBoardPeriod}|${settings().githubBoardColor}`;
  let last = signature();
  const unsubscribe = store.subscribe((change) => {
    if (!change.meta) return;
    const next = signature();
    if (next === last) return;
    const loginChanged = next.split('|')[0] !== last.split('|')[0];
    last = next;
    if (loginChanged) {
      cache = null;
      error = '';
      load();
    } else draw();
  });
  const timer = setInterval(() => document.visibilityState === 'visible' && load(), STALE_MS);
  load();

  return () => {
    alive = false;
    clearInterval(timer);
    el.removeEventListener('click', onClick);
    el.removeEventListener('change', onChange);
    el.removeEventListener('input', onInput);
    el.removeEventListener('scroll', onScroll, true);
    resize.disconnect();
    unsubscribe();
  };
}
