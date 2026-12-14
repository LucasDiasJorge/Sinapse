// ⚡ Perfis de desempenho: a Sinapse do jeito que está num PC forte, mais leve num mediano e o mínimo num fraco, para
// rodar em qualquer máquina. O perfil é deste computador (fica no localStorage, não vai na sincronização nem no backup):
// "Automático" (o padrão) escolhe pelo hardware (núcleos e memória que o Chrome informa). Cada perfil diz o que liga e
// os limites dos pontos mais pesados:
//   - visual: o desfoque (backdrop-filter) das barras fixas é refeito a cada quadro de rolagem; o dos menus, avisos e
//     diálogos só quando aparecem; o fundo translúcido pede o papel de parede ao host; animações e transições;
//   - grafo: o canvas em alta resolução, quantos passos da simulação por quadro, quão rápido ela assenta e os rótulos;
//   - PDF em páginas: quantas páginas desenhadas à frente e guardadas, e a resolução de cada uma;
//   - leitura em voz alta: quanto áudio gerar à frente; trabalhos em paralelo (ler o código, atualizar os clones);
//   - a nota automática da IA, que abre uma aba da IA em segundo plano a cada estudo salvo.
// Os perfis e a detecção são funções puras; o resto aplica na página (data-perf no <html>, para o CSS).

export const PERF_KEY = 'estudoteca:performance';
// Espelho em chrome.storage.local: o service worker (que não tem localStorage) lê se pode pedir a nota automática.
export const PERF_STORAGE_KEY = 'performance';
export const PERF_MODES = ['auto', 'forte', 'medio', 'leve'];

export const PROFILES = {
  forte: {
    id: 'forte',
    label: 'PC forte',
    hint: 'Tudo como está: vidro desfocado, fundo aurora (ou com o papel de parede), animações e o máximo de qualidade.',
    blur: 'all',
    wallpaper: true,
    motion: true,
    lazyLists: false,
    graph: { dpr: 2, ticksPerFrame: 10, frameBudgetMs: 10, labels: 250, alphaDecay: 0.0228 },
    pdf: { ahead: 2, keep: 6, maxPixels: 12e6, dpr: Infinity },
    readAheadSeconds: 45,
    parallelReads: 2,
    parallelUpdates: 4,
    autoScore: true,
  },
  medio: {
    id: 'medio',
    label: 'PC mediano',
    hint: 'Barras fixas sem desfoque (o mais caro ao rolar), listas longas desenhadas aos poucos, grafo e PDF em resolução menor.',
    blur: 'floating',
    wallpaper: true,
    motion: true,
    lazyLists: true,
    graph: { dpr: 1.5, ticksPerFrame: 6, frameBudgetMs: 8, labels: 150, alphaDecay: 0.03 },
    pdf: { ahead: 1, keep: 4, maxPixels: 6e6, dpr: 1.5 },
    readAheadSeconds: 30,
    parallelReads: 2,
    parallelUpdates: 3,
    autoScore: true,
  },
  leve: {
    id: 'leve',
    label: 'PC fraco',
    hint: 'O mínimo: sem desfoque, fundo sólido, sem animações, grafo e PDF leves, um trabalho por vez e sem a nota automática da IA em segundo plano.',
    blur: 'none',
    wallpaper: false,
    motion: false,
    lazyLists: true,
    graph: { dpr: 1, ticksPerFrame: 3, frameBudgetMs: 5, labels: 80, alphaDecay: 0.05 },
    pdf: { ahead: 1, keep: 2, maxPixels: 3e6, dpr: 1 },
    readAheadSeconds: 15,
    parallelReads: 1,
    parallelUpdates: 2,
    autoScore: false,
  },
};

/**
 * O perfil para o hardware: memory em GB (navigator.deviceMemory, que o Chrome arredonda e limita a 8; pode faltar) e
 * cores (navigator.hardwareConcurrency, os núcleos lógicos). Até 4 GB ou 4 núcleos: fraco; menos de 8: mediano.
 */
export function detectProfile({ memory, cores } = {}) {
  const ram = Number(memory) || 0;
  const cpu = Number(cores) || 0;
  if ((ram && ram <= 4) || (cpu && cpu <= 4)) return 'leve';
  if ((ram && ram < 8) || (cpu && cpu < 8)) return 'medio';
  return 'forte';
}

/** O perfil em uso: o escolhido ou, em "auto" (ou valor desconhecido), o do hardware. */
export const resolveMode = (mode, hardware) => (PROFILES[mode] ? mode : detectProfile(hardware));

// ---------- na página ----------

export const hardware = () => ({ memory: globalThis.navigator?.deviceMemory, cores: globalThis.navigator?.hardwareConcurrency });

/** O modo escolhido neste computador: 'auto' (o padrão), 'forte', 'medio' ou 'leve'. */
export function performanceMode() {
  try {
    const saved = JSON.parse(globalThis.localStorage?.getItem(PERF_KEY) || 'null');
    return PERF_MODES.includes(saved?.mode) ? saved.mode : 'auto';
  } catch {
    return 'auto';
  }
}

/** O perfil em uso (objeto de PROFILES). */
export const perfProfile = () => PROFILES[resolveMode(performanceMode(), hardware())];

/** Marca o perfil no <html> (data-perf, para o CSS) e o guarda para o theme-boot.js e o service worker. */
export function applyPerformance(root = globalThis.document?.documentElement) {
  const mode = performanceMode();
  const profile = PROFILES[resolveMode(mode, hardware())];
  if (root) root.dataset.perf = profile.id;
  try {
    const value = JSON.stringify({ mode, resolved: profile.id });
    if (globalThis.localStorage.getItem(PERF_KEY) !== value) globalThis.localStorage.setItem(PERF_KEY, value);
  } catch {
    // Sem localStorage: vale só nesta janela.
  }
  const mirror = { mode, resolved: profile.id, autoScore: profile.autoScore };
  globalThis.chrome?.storage?.local
    ?.get(PERF_STORAGE_KEY)
    .then((saved) => {
      if (JSON.stringify(saved[PERF_STORAGE_KEY]) !== JSON.stringify(mirror)) return globalThis.chrome.storage.local.set({ [PERF_STORAGE_KEY]: mirror });
      return null;
    })
    .catch(() => {});
  return profile;
}

/** Escolhe o modo neste computador ('auto', 'forte', 'medio' ou 'leve') e aplica. */
export function setPerformanceMode(mode) {
  const value = PERF_MODES.includes(mode) ? mode : 'auto';
  try {
    globalThis.localStorage.setItem(PERF_KEY, JSON.stringify({ mode: value, resolved: resolveMode(value, hardware()) }));
  } catch {
    // Sem localStorage: vale só nesta janela.
  }
  return applyPerformance();
}
