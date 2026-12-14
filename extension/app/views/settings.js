import { html, applyAppearance } from '../../lib/dom.js';
import * as db from '../../lib/db.js';
import * as store from '../store.js';
import { DEFAULT_CATEGORIES } from '../../lib/taxonomy.js';
import { DEFAULT_PROMPT_TEMPLATE, PROMPT_VARIABLES } from '../../lib/prompt.js';
import { DEFAULT_RATING_TEMPLATE, RATING_VARIABLES } from '../../lib/rating.js';
import { classify } from '../../lib/classifier.js';
import { downloadBlob, formatBytes, todayKey, slugify, uniqueStrings, formatDate } from '../../lib/util.js';
import { displayPhrase, parsePhrases } from '../../lib/wake.js';
import { toast, confirmDialog, promptDialog, openDialog } from '../ui.js';
import { mountWorkspacePanel } from '../workspace-panel.js';
import { askCommitToday } from '../commit-check.js';
import { describeWake, onWakeChange, requestMic, restartWake, setWakeEnabled, setWakePaused, testWake, wakeEnabled, wakeStatus } from '../wake.js';
import { VOICE_LANGS, installLocal, localStatus } from '../../lib/speech.js';
import { exportBackup, readBackup, importBackup, importMaterialsPack, MATERIALS_PACK } from '../../lib/backup.js';
import { windowsAccent } from '../../lib/accent.js';
import { PROFILES, detectProfile, hardware, performanceMode, perfProfile, setPerformanceMode } from '../../lib/performance.js';
import { PIPER_VOICES, TTS_SAMPLE, parseVoice } from '../../lib/tts.js';
import { call } from '../sync.js';
import { saveFullBackup } from '../full-backup.js';
import { getReminders, setReminders } from '../../lib/plan-store.js';
import { POOL_SIZE } from '../../lib/daily.js';

const hourOptions = (from = 0) => Array.from({ length: 24 }, (_, h) => html`<option value="${String(h + from)}">${String(h + from).padStart(2, '0')}h</option>`);

// As cores de destaque do macOS, para escolher com um clique (fora elas, "Outra cor…" e a do Windows).
const ACCENT_PRESETS = [
  ['#007aff', 'Azul'],
  ['#953d96', 'Roxo'],
  ['#f74f9e', 'Rosa'],
  ['#e0383e', 'Vermelho'],
  ['#f7821b', 'Laranja'],
  ['#ffc600', 'Amarelo'],
  ['#62ba46', 'Verde'],
  ['#8c8c8c', 'Grafite'],
];

const NUMBER_LIMITS = {
  maxPromptChars: [2000, 200000],
  focusMinutes: [5, 120],
  breakMinutes: [1, 60],
  wipLimit: [1, 20],
  readerFontSize: [13, 28],
};

function readSetting(el) {
  const key = el.dataset.set;
  if (el.type === 'checkbox') return el.checked;
  if (key in NUMBER_LIMITS) {
    const [min, max] = NUMBER_LIMITS[key];
    const value = parseInt(el.value, 10);
    return Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : null;
  }
  if (key === 'reviewIntervals') {
    const days = el.value.split(/[,\s]+/).map((d) => parseInt(d, 10)).filter((d) => d > 0 && d < 3650);
    return days.length ? days : null;
  }
  if (key === 'wakePhrase' || key === 'voiceCommitPhrase') return parsePhrases(el.value).length ? el.value.trim() : null;
  // A pergunta e o modelo do overall não ficam vazios: para voltar ao padrão, há "Restaurar o modelo padrão".
  if (key === 'ratingQuestion' || key === 'ratingTemplate') return el.value.trim() ? el.value : null;
  return el.value;
}

function writeSetting(el, settings) {
  const value = settings[el.dataset.set];
  if (el.type === 'checkbox') el.checked = !!value;
  else if (Array.isArray(value)) el.value = value.join(', ');
  else el.value = value ?? '';
}

function parseSubcategories(text) {
  return String(text)
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [name, ...rest] = line.split(':');
      return { name: name.trim(), keywords: uniqueStrings(rest.join(':').split(',')) };
    })
    .filter((s) => s.name);
}

// Perguntas por dia: de 1 em 1 até 10; depois, de 5 em 5.
const QUESTION_CHOICES = Array.from({ length: POOL_SIZE + 1 }, (_, n) => n).filter((n) => n <= 10 || n % 5 === 0);

export function render(view, route) {
  const openCats = new Set();
  view.innerHTML = String(html`
    <div class="page settings">
      <header class="page-head"><h1>⚙️ Configurações</h1></header>

      <section class="panel" id="workspace-panel"></section>

      <section class="panel" data-secao="lembretes" id="reminders-panel">
        <h2>🔔 Aula do dia e perguntas rápidas</h2>
        <p class="small muted">Notificações deste computador; o celular tem as próprias configurações. A aula vem da trilha do objetivo, e as perguntas vêm dos quizzes das aulas (as que você errou voltam). O plano é montado todo dia pelo <code>scripts/plano-diario.mjs</code>.</p>
        <label class="check"><input type="checkbox" data-rem="lesson" /> 📚 Aula do dia, às <select data-rem="lessonHour">${hourOptions()}</select></label>
        <div class="row row-wrap">
          <label>❓ Perguntas por dia <select data-rem="questions">${QUESTION_CHOICES.map((n) => html`<option value="${String(n)}">${n ? String(n) : 'nenhuma'}</option>`)}</select></label>
          <label>entre <select data-rem="startHour">${hourOptions()}</select></label>
          <label>e <select data-rem="endHour">${hourOptions(1)}</select></label>
        </div>
        <div class="row row-wrap">
          <button class="btn btn-sm" type="button" data-rem-test="lesson">Testar a aula do dia</button>
          <button class="btn btn-sm" type="button" data-rem-test="question">Testar uma pergunta</button>
        </div>
      </section>

      <section class="panel" data-secao="backup">
        <h2>💾 Backup em arquivo</h2>
        <div class="row row-wrap backup-full">
          <button class="btn btn-primary" type="button" data-s="full-backup">💾 Backup geral (salvar tudo)</button>
          <span class="small muted">Um .zip com tudo: estudos, textos salvos, PDFs, vídeos e áudios, anotações, projetos, avaliações, configurações e as preferências das telas. Só a sessão do GitHub não vai junto (entre de novo depois de restaurar).</span>
        </div>
        <p class="small muted">Exporte em uma máquina e importe na outra. A mesclagem não apaga nada: itens iguais (mesmo id, mesma URL ou mesmo PDF) ficam com a versão mais recente, notas diferentes são juntadas e o progresso dos flashcards fica com a revisão mais recente.</p>
        <div class="row row-wrap">
          <button class="btn" type="button" data-s="export">⬇ Exportar com opções</button>
          <label class="check"><input type="radio" name="exp-kind" value="zip" checked /> Completo (.zip): dados + PDFs, vídeos e áudios</label>
          <label class="check"><input type="radio" name="exp-kind" value="json" /> Só dados (.json): menor; os arquivos ficam só aqui</label>
        </div>
        <label class="check"><input type="checkbox" id="exp-content" checked /> Incluir textos salvos (artigos, transcrições e texto dos PDFs) para ler e gerar TL;DR offline</label>
        <div class="row row-wrap">
          <button class="btn" type="button" data-s="import">⬆ Importar backup (.zip ou .json)…</button>
          <input type="file" id="imp-file" accept=".json,.zip,application/json,application/zip" hidden />
          <span class="small faint" id="usage"></span>
        </div>
      </section>

      <section class="panel">
        <h2>✨ IA (TL;DR)</h2>
        <div class="field">
          <label for="s-goal">🎯 Objetivo principal (a IA dá a cada conteúdo uma nota de 0 a 10 segundo ele: no "Priorizar com IA" e nos conteúdos novos)</label>
          <textarea id="s-goal" rows="2" data-set="mainGoal" placeholder="Ex.: ser dev back-end .NET pleno em 6 meses, com foco em APIs, mensageria e testes"></textarea>
          <p class="small faint">Mudou o objetivo? As notas antigas deixam de pesar na prioridade até você priorizar de novo.</p>
        </div>
        <label class="check"><input type="checkbox" data-set="autoScore" /> 🎯 Nota da IA ao adicionar: uns segundos depois de você salvar, a IA padrão recebe só os conteúdos novos (título, tipo, área, status e um trecho da descrição) numa aba em segundo plano, que fecha sozinha. Precisa do objetivo principal; os conteúdos salvos juntos vão num pedido só.</label>
        <div class="field-grid">
          <div class="field">
            <label for="s-ai">IA padrão (TL;DR, resumos, cartões e seleção)</label>
            <select id="s-ai" data-set="aiProvider"><option value="claude">Claude</option><option value="chatgpt">ChatGPT</option></select>
          </div>
          <div class="field">
            <label for="s-max">Limite de caracteres do conteúdo enviado</label>
            <input id="s-max" type="number" min="2000" max="200000" step="1000" data-set="maxPromptChars" />
          </div>
        </div>
        <label class="check"><input type="checkbox" data-set="autoSend" /> Enviar automaticamente (desligado: o prompt é colado e você revisa antes de enviar)</label>
        <div class="field">
          <label for="s-prompt">Modelo do prompt</label>
          <textarea id="s-prompt" class="mono" rows="16" data-set="promptTemplate"></textarea>
          <p class="small faint">Variáveis: ${PROMPT_VARIABLES.map((v) => `{{${v}}}`).join(' ')}</p>
          <div><button class="btn btn-sm" type="button" data-s="reset-prompt">Restaurar o modelo padrão</button></div>
        </div>
        <p class="small muted">O TL;DR abre o Claude (claude.ai) ou o ChatGPT (chatgpt.com) no navegador ao lado, com a sua conta, e a resposta vai para o Resumo IA do estudo. O prompt também pode ser copiado, para usar em outra IA.</p>
      </section>

      <section class="panel" data-secao="overall">
        <h2>📈 Avaliação técnica: a nota do seu código</h2>
        <p class="small muted">Em <a href="#/projetos">Projetos</a>, você escolhe os projetos e a IA padrão dá uma nota de 0 a 100 à pergunta, com as dimensões (arquitetura, qualidade, complexidade, erros, dados, testes, segurança…) e a nota de cada projeto. O pedido leva a análise automática do código de cada projeto e trechos dele, lidos no GitHub: README, licença e CI não contam. Cada avaliação fica no histórico, com o painel da evolução.</p>
        <div class="field">
          <label for="s-rating-q">Pergunta (também dá para mudar no próprio painel)</label>
          <input id="s-rating-q" type="text" maxlength="300" data-set="ratingQuestion" />
        </div>
        <div class="field">
          <label for="s-rating-prompt">Modelo do prompt</label>
          <textarea id="s-rating-prompt" class="mono" rows="18" data-set="ratingTemplate"></textarea>
          <p class="small faint">Variáveis: ${RATING_VARIABLES.map((v) => `{{${v}}}`).join(' ')}. Em {{projetos}} vão só os projetos escolhidos, com a análise do código e os trechos que couberem. A resposta precisa trazer o bloco JSON com "overall" e as "dimensoes" (e, se quiser a nota de cada projeto, "projetos"): é dele que a Sinapse tira a nota.</p>
          <div><button class="btn btn-sm" type="button" data-s="reset-rating-prompt">Restaurar o modelo padrão</button></div>
        </div>
      </section>

      <section class="panel" id="voice-panel" data-secao="voz">
        <h2>🎙 Anotação por voz</h2>
        <p class="small muted">A anotação por voz (<kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>9</kbd> ou a frase “oi jorge”) reconhece a fala no computador, sem internet, com o idioma baixado no Chrome: só uma vez, e nada do que você fala sai do computador.</p>
        <h3 class="voice-sub">Idiomas no computador</h3>
        <ul class="voice-langs" id="voice-langs" aria-live="polite"></ul>
        <label class="check"><input type="checkbox" data-set="voiceCloud" /> Sem o idioma baixado, usar o serviço de voz do Google (a voz vai para a internet)</label>
        <h3 class="voice-sub">Frase de ativação: “oi jorge”</h3>
        <p class="small muted">Diga a frase e a janela de anotação abre e começa a ouvir, de qualquer programa (como o atalho). O que você disser logo depois dela ("oi jorge, estudar Kafka amanhã") já entra na anotação.</p>
        <label class="check"><input type="checkbox" id="wake-enabled" /> Ouvir a frase neste computador (em cada computador liga separado)</label>
        <div class="wake-state" id="wake-state" role="status"></div>
        <div class="wake-test" id="wake-test" hidden>
          <div class="wake-meter" title="Volume do microfone: verde quando a escuta entende que é fala"><span id="wake-level"></span></div>
          <p class="small" id="wake-heard">Fale alguma coisa, ou a frase…</p>
        </div>
        <div class="field-grid wake-fields">
          <div class="field">
            <label for="s-wake-phrase">Frase de ativação</label>
            <input id="s-wake-phrase" type="text" data-set="wakePhrase" placeholder="oi jorge" maxlength="200" spellcheck="false" />
            <p class="small faint">Duas palavras ou mais. Para aceitar outras, separe com ponto e vírgula: oi jorge; ei jorge.</p>
          </div>
          <div class="field">
            <label for="s-wake-sens">Sensibilidade</label>
            <select id="s-wake-sens" data-set="wakeSensitivity"><option value="exact">Exata</option><option value="normal">Normal (recomendada)</option><option value="loose">Tolerante</option></select>
            <p class="small faint">Exata: só a frase como está escrita. Normal: aceita pequenas diferenças. Tolerante: aceita variações e outro cumprimento (pode abrir à toa).</p>
          </div>
          <div class="field">
            <label for="s-wake-lang">Idioma da frase</label>
            <select id="s-wake-lang" data-set="wakeLang">${VOICE_LANGS.map(([code, name]) => html`<option value="${code}">${name}</option>`)}</select>
          </div>
          <div class="field">
            <label for="s-wake-scope">Quando ouvir</label>
            <select id="s-wake-scope" data-set="wakeScope"><option value="chrome">Com o Chrome aberto</option><option value="app">Só com a Sinapse aberta</option></select>
          </div>
        </div>
        <label class="check"><input type="checkbox" data-set="wakeSound" /> Tocar um som curto ao ouvir a frase</label>
        <p class="small faint">Leve: em silêncio, só um medidor de volume fica ligado (quase nada de processador); o reconhecimento de voz liga quando alguém fala e desliga 1,5 s depois. A escuta pausa sozinha com a tela bloqueada e enquanto a janela de anotação está aberta; pausada (pelo botão no pé da barra lateral), solta o microfone.</p>
        <h3 class="voice-sub">Comando: “fiz commit hoje?”</h3>
        <p class="small muted">Na mesma escuta, pergunte em voz alta se já contribuiu hoje no GitHub: a Sinapse consulta na hora e responde numa notificação (e em voz alta, se quiser), com a sequência de dias e quanto falta até a meia-noite. Usa o usuário do quadro de contribuições do Painel; com a sessão do GitHub, conta também as contribuições privadas. Funciona também pela busca rápida (<kbd>Ctrl</kbd>+<kbd>K</kbd> → “Fiz commit hoje?”).</p>
        <label class="check"><input type="checkbox" data-set="voiceCommitEnabled" /> Ouvir o comando</label>
        <div class="field-grid wake-fields">
          <div class="field">
            <label for="s-commit-phrase">Frases do comando</label>
            <input id="s-commit-phrase" type="text" data-set="voiceCommitPhrase" placeholder="jorge, fiz commit hoje" maxlength="300" spellcheck="false" />
            <p class="small faint">Separadas por ponto e vírgula (até 5). Valem a sensibilidade e o idioma da frase de ativação, e também logo depois dela: “oi jorge, fiz commit hoje?”.</p>
          </div>
        </div>
        <label class="check"><input type="checkbox" data-set="voiceCommitSpeak" /> Falar a resposta em voz alta</label>
        <div class="field tts-field">
          <label for="s-tts-voice">Voz da resposta</label>
          <div class="tts-row">
            <select id="s-tts-voice"></select>
            <button class="btn btn-sm" type="button" data-s="tts-listen" id="tts-listen" title="Fala uma frase de exemplo com a voz escolhida">▶ Ouvir</button>
            <button class="btn btn-sm btn-primary" type="button" data-s="tts-install" id="tts-install" hidden>⬇ Baixar a voz</button>
          </div>
          <p class="small faint" id="tts-note" aria-live="polite"></p>
        </div>
        <div><button class="btn btn-sm" type="button" data-s="commit-check" title="Consulta agora e responde como no comando de voz">Perguntar agora</button></div>
      </section>

      <section class="panel">
        <h2>⏱ Estudo, foco e revisões</h2>
        <div class="field-grid">
          <div class="field"><label for="s-focus">Duração do foco (min)</label><input id="s-focus" type="number" min="5" max="120" data-set="focusMinutes" /></div>
          <div class="field"><label for="s-break">Pausa (min)</label><input id="s-break" type="number" min="1" max="60" data-set="breakMinutes" /></div>
          <div class="field"><label for="s-wip">Máximo de estudos em andamento (alerta)</label><input id="s-wip" type="number" min="1" max="20" data-set="wipLimit" /></div>
          <div class="field"><label for="s-font">Fonte do leitor (px)</label><input id="s-font" type="number" min="13" max="28" data-set="readerFontSize" /></div>
          <div class="field"><label for="s-langs">Idiomas preferidos da transcrição</label><input id="s-langs" type="text" data-set="transcriptLangs" placeholder="pt, en" /></div>
          <div class="field"><label for="s-intervals">Revisões (dias após estudar)</label><input id="s-intervals" type="text" data-set="reviewIntervals" placeholder="3, 7, 21, 60" /></div>
        </div>
        <label class="check"><input type="checkbox" data-set="reviewEnabled" /> Agendar revisões espaçadas ao marcar como estudado</label>
      </section>

      <section class="panel">
        <h2>🗂 Categorias e subcategorias</h2>
        <p class="small muted">A categoria principal é sugerida pelas palavras-chave (o título pesa mais que o texto). Quando você corrige a categoria de um item, a fonte (canal, autor ou site) passa a puxar essa categoria.</p>
        <div id="cat-list" class="cat-list"></div>
        <div class="row row-wrap">
          <button class="btn" type="button" data-s="add-cat">＋ Nova categoria</button>
          <button class="btn" type="button" data-s="restore-cats" title="Recoloca categorias e palavras-chave padrão sem apagar as suas">Restaurar padrões</button>
          <button class="btn" type="button" data-s="reclassify" title="Recalcula a categoria dos itens que você não corrigiu manualmente">🪄 Reclassificar itens automáticos</button>
          <button class="btn btn-ghost" type="button" data-s="clear-hints" id="clear-hints"></button>
        </div>
      </section>

      <section class="panel" data-secao="aparencia">
        <h2>🎨 Aparência e abas</h2>
        <div class="field-grid">
          <div class="field">
            <label for="s-theme">Tema</label>
            <select id="s-theme" data-set="theme"><option value="dark">Escuro</option><option value="light">Claro</option><option value="sepia">Sépia</option><option value="system">Do sistema</option></select>
          </div>
          <div class="field">
            <label for="s-typeface">Fonte</label>
            <select id="s-typeface" data-set="font"><option value="opendyslexic">OpenDyslexic (para dislexia)</option><option value="system">Normal (Segoe UI, a do Windows)</option></select>
          </div>
          <div class="field">
            <label for="s-style">Estilo</label>
            <select id="s-style" data-set="style"><option value="mono">Mono (preto e branco, minimalista)</option><option value="aurora">Aurora (brilhos e vidro)</option></select>
          </div>
          <div class="field">
            <label for="s-backdrop">Fundo</label>
            <select id="s-backdrop" data-set="backdrop"><option value="mica">Aurora (brilhos nas cores da Sinapse)</option><option value="wallpaper">Papel de parede (translúcido, como no Windows 11)</option><option value="solid">Sólido</option></select>
          </div>
        </div>
        <div class="field accent-field">
          <span class="field-label" id="accent-label">Cor de destaque</span>
          <div class="accent-pick" id="accent-pick" role="radiogroup" aria-labelledby="accent-label">
            <button type="button" class="accent-swatch accent-windows" role="radio" data-accent="" title="A cor de destaque do Windows"><span></span>Windows</button>
            ${ACCENT_PRESETS.map(([color, name]) => html`<button type="button" class="accent-swatch" role="radio" data-accent="${color}" title="${name}" aria-label="${name}"><span style="background:${color}"></span></button>`)}
            <label class="accent-swatch accent-custom" title="Outra cor…"><span><input type="color" id="s-accent" aria-label="Outra cor de destaque" /></span>Outra…</label>
          </div>
          <p class="small muted" id="accent-note" aria-live="polite"></p>
        </div>
        <p class="small muted">A fonte vale para a tela principal, o painel lateral e a janela de anotação; o fundo (aurora ou papel de parede), para as janelas do app e da anotação (o papel de parede vem do host local). A cor de destaque vale para o app, o painel lateral e a anotação; "Windows" segue a cor de Configurações → Personalização → Cores (lida pelo host local; sem ele, fica o azul padrão). Para abrir a Sinapse como app, numa janela própria: <code>powershell -ExecutionPolicy Bypass -File tools\\estudoteca\\desktop\\install.ps1</code></p>
        <label class="check"><input type="checkbox" data-set="compactTitleBar" /> Barra de título compacta no app: a barra de título do Chrome fica escondida (atrás da barra de tarefas no topo ou acima da borda da tela, em qualquer monitor sem outro logo acima) e só a da Sinapse aparece, com minimizar, maximizar ou restaurar e fechar (como no Windows 11). Restaurada, a janela fica mais estreita e continua sem a barra do Chrome; arrastar a barra a move na horizontal, e puxá-la para baixo solta a janela</label>
        <label class="check"><input type="checkbox" data-set="closeTabsAfterBulk" /> "Salvar todas as abas" já vem com "fechar as abas salvas" marcado</label>
        <label class="check"><input type="checkbox" data-set="skipPinnedTabs" /> Ignorar abas fixadas ao salvar todas</label>
      </section>

      <section class="panel" data-secao="desempenho">
        <h2>⚡ Desempenho</h2>
        <p class="small muted">Deixe a Sinapse leve num computador mais simples. Vale só para este computador (não vai na sincronização nem no backup).</p>
        <div class="perf-options" role="radiogroup" aria-label="Perfil de desempenho" id="perf-options">
          ${['auto', 'forte', 'medio', 'leve'].map(
            (mode) => html`<label class="perf-option" data-perf-option="${mode}">
              <input type="radio" name="perf-mode" value="${mode}" />
              <span class="perf-option-text"><b>${mode === 'auto' ? 'Automático' : PROFILES[mode].label}</b><span class="small muted" data-perf-hint="${mode}">${mode === 'auto' ? '' : PROFILES[mode].hint}</span></span>
            </label>`,
          )}
        </div>
        <p class="small faint" id="perf-note" aria-live="polite"></p>
      </section>

      <section class="panel" data-secao="atalhos">
        <h2>⌨️ Atalhos do teclado</h2>
        <ul class="plain-list" id="shortcuts"></ul>
        <button class="btn btn-sm" type="button" data-s="shortcuts">Alterar atalhos no Chrome</button>
        <p class="small muted">Também há o menu do botão direito: "Salvar página", "Salvar link" e "Salvar seleção como destaque".</p>
      </section>

      <section class="panel danger-panel">
        <h2>⚠️ Zona de perigo</h2>
        <p class="small muted">Exporte um backup antes. Esta ação não pode ser desfeita.</p>
        <button class="btn btn-danger" type="button" data-s="wipe">Apagar todos os dados da Sinapse</button>
      </section>
    </div>`);

  const fillSettings = () => {
    const settings = store.settings();
    for (const el of view.querySelectorAll('[data-set]')) if (document.activeElement !== el) writeSetting(el, settings);
    const hints = Object.keys(store.state.meta.hints).length;
    const clear = view.querySelector('#clear-hints');
    clear.textContent = `Esquecer fontes aprendidas (${hints})`;
    clear.disabled = !hints;
    drawAccent();
    drawTts();
    drawPerformance();
  };

  // As vozes neurais (Piper): o que o host local já instalou ({ python, runtime, voices }) ou o erro dele.
  let ttsInfo = null;
  let ttsBusy = '';
  const systemVoices = () =>
    new Promise((resolve) => (chrome.tts?.getVoices ? chrome.tts.getVoices((list) => resolve(list || [])) : resolve([]))).then((list) =>
      // Só as do Windows em português: as remotas (do Google) dependem de um serviço na internet.
      list.filter((v) => !v.remote && /^pt/i.test(v.lang || '') && v.voiceName),
    );

  const drawTts = async () => {
    const windows = await systemVoices();
    // Depois de esperar as vozes, a tela pode ter mudado.
    const select = view.querySelector('#s-tts-voice');
    const install = view.querySelector('#tts-install');
    const listen = view.querySelector('#tts-listen');
    const note = view.querySelector('#tts-note');
    if (!select || !install || !listen || !note) return;
    const chosen = store.settings().ttsVoice;
    const choice = parseVoice(chosen);
    const installed = new Set(ttsInfo?.voices || []);
    const usable = ttsInfo && !ttsInfo.error && ttsInfo.python;
    if (choice.engine === 'system' && choice.name && !windows.some((v) => v.voiceName === choice.name)) windows.push({ voiceName: choice.name });
    select.innerHTML = String(html`
      <optgroup label="Neurais, no computador (Piper)">${PIPER_VOICES.map((v) => html`<option value="piper:${v.id}" ${usable || installed.has(v.id) ? '' : 'disabled'}>${v.name}${installed.has(v.id) ? '' : ' · baixar (~60 MB)'}</option>`)}</optgroup>
      <optgroup label="Do Windows"><option value="">Padrão do Windows</option>${windows.map((v) => html`<option value="system:${v.voiceName}">${v.voiceName.replace(/^Microsoft /, '').replace(/ - Portuguese \(Brazil\)$/, '')}</option>`)}</optgroup>`);
    select.value = chosen;
    select.disabled = !!ttsBusy;
    const missing = choice.engine === 'piper' && !installed.has(choice.id);
    install.hidden = !missing || !usable;
    install.disabled = !!ttsBusy;
    listen.disabled = !!ttsBusy;
    const name = PIPER_VOICES.find((v) => v.id === choice.id)?.name || choice.id;
    note.textContent = ttsBusy
      ? 'Baixando a voz… Na primeira vez, o Piper é instalado num ambiente Python próprio da Sinapse (1 a 2 min).'
      : !ttsInfo
        ? ''
        : ttsInfo.error
          ? `As vozes neurais precisam do host local (${ttsInfo.error}). Sem ele, a resposta sai com a voz do Windows.`
          : !ttsInfo.python && !installed.size
            ? 'As vozes neurais precisam do Python 3 (python.org ou winget install Python.Python.3.13). Sem ele, a resposta sai com a voz do Windows.'
            : missing
              ? `A voz ${name} ainda não foi baixada: até lá, a resposta sai com a voz do Windows.`
              : choice.engine === 'piper'
                ? `Voz neural ${name}, do Piper: roda no computador, sem internet e sem serviço do Google ou da Microsoft.`
                : 'Voz do Windows (SAPI). As neurais, acima, soam mais naturais.';
  };

  const loadTts = async () => {
    try {
      ttsInfo = await call('ttsStatus');
    } catch (error) {
      ttsInfo = { error: error.message };
    }
    await drawTts();
  };

  const installVoice = async (id) => {
    const name = PIPER_VOICES.find((v) => v.id === id)?.name || id;
    ttsBusy = id;
    await drawTts();
    try {
      const reply = await call('ttsInstall', { voice: id });
      ttsInfo = { ...ttsInfo, runtime: true, voices: reply.voices };
      toast(`Voz ${name} baixada: as respostas já saem com ela.`, { type: 'ok' });
    } catch (error) {
      toast(`Não deu para baixar a voz ${name}: ${error.message}`, { type: 'error', timeout: 12000 });
    } finally {
      ttsBusy = '';
      await drawTts();
    }
  };

  const chooseVoice = async (value) => {
    await store.updateSettings({ ttsVoice: value });
    const choice = parseVoice(value);
    if (choice.engine === 'piper' && !ttsInfo?.voices?.includes(choice.id) && ttsInfo?.python) await installVoice(choice.id);
    else await drawTts();
  };

  const listenVoice = async () => {
    const button = view.querySelector('#tts-listen');
    if (!button) return;
    button.disabled = true;
    try {
      const reply = await chrome.runtime.sendMessage({ type: 'speak', text: TTS_SAMPLE, voice: store.settings().ttsVoice });
      if (reply?.fallback) toast(`A voz neural não falou (${reply.fallback}): saiu a do Windows.`, { timeout: 9000 });
      else if (reply?.error) toast(`Não deu para falar: ${reply.error}`, { type: 'error' });
    } finally {
      button.disabled = !!ttsBusy;
    }
  };

  const drawPerformance = () => {
    const mode = performanceMode();
    const hw = hardware();
    const detected = PROFILES[detectProfile(hw)];
    const facts = [hw.cores ? `${hw.cores} núcleos` : '', hw.memory ? `${hw.memory >= 8 ? '8 GB ou mais' : `${hw.memory} GB`} de memória` : ''].filter(Boolean).join(', ');
    view.querySelector('[data-perf-hint="auto"]').textContent = `Escolhe pelo hardware deste computador: ${detected.label}${facts ? ` (${facts})` : ''}.`;
    for (const input of view.querySelectorAll('input[name="perf-mode"]')) input.checked = input.value === mode;
    for (const option of view.querySelectorAll('[data-perf-option]')) option.classList.toggle('is-on', option.dataset.perfOption === mode);
    const profile = perfProfile();
    view.querySelector('#perf-note').textContent = `Em uso: ${profile.label}.${profile.wallpaper ? '' : ' O fundo fica sólido, qualquer que seja a escolha em Aparência.'}${profile.autoScore ? '' : ' A nota automática da IA ao salvar fica desligada (o "Priorizar com IA" continua).'}`;
  };

  const drawAccent = () => {
    const chosen = store.settings().accentColor;
    const windows = windowsAccent();
    const preset = ACCENT_PRESETS.some(([color]) => color === chosen);
    view.querySelector('.accent-windows span').style.background = windows;
    for (const el of view.querySelectorAll('.accent-swatch')) {
      const on = el.classList.contains('accent-custom') ? !!chosen && !preset : el.dataset.accent === chosen;
      el.classList.toggle('is-on', on);
      el.setAttribute('aria-checked', String(on));
    }
    const custom = view.querySelector('#s-accent');
    if (document.activeElement !== custom) custom.value = chosen || windows;
    const name = ACCENT_PRESETS.find(([color]) => color === chosen)?.[1];
    view.querySelector('#accent-note').textContent = chosen
      ? `${name ?? 'Cor própria'} (${chosen}). "Windows" volta a seguir a cor do sistema.`
      : `Seguindo a cor de destaque do Windows (${windows}).`;
  };

  const setAccent = async (color) => {
    if (color === store.settings().accentColor) return;
    await store.updateSettings({ accentColor: color });
    applyAppearance(store.settings(), { backdrop: true });
    drawAccent();
    toast(color ? 'Cor de destaque salva.' : 'A cor de destaque volta a seguir a do Windows.', { type: 'ok', timeout: 1500 });
  };

  const drawCategories = () => {
    const counts = new Map();
    for (const it of store.allItems()) counts.set(it.category, (counts.get(it.category) || 0) + 1);
    view.querySelector('#cat-list').innerHTML = String(html`${store.state.meta.categories.map(
      (c) => html`
        <details class="cat-edit" data-cat="${c.id}" ${openCats.has(c.id) ? 'open' : ''}>
          <summary><span class="dot" style="background:${c.color}"></span> ${c.icon} ${c.name} <span class="small faint">${String(counts.get(c.id) || 0)} item(ns) · ${String(c.subcategories.length)} subcategoria(s)</span></summary>
          <div class="cat-form">
            <div class="row">
              <input type="text" class="emoji-input" data-f="icon" value="${c.icon}" maxlength="4" title="Ícone (emoji)" />
              <input type="text" data-f="name" value="${c.name}" title="Nome" />
              <input type="color" data-f="color" value="${c.color}" title="Cor" />
            </div>
            <label>Palavras-chave da área (separadas por vírgula)</label>
            <textarea rows="3" data-f="keywords">${c.keywords.join(', ')}</textarea>
            <label>Subcategorias: uma por linha, no formato "Nome: palavra1, palavra2"</label>
            <textarea rows="8" class="mono" data-f="subs">${c.subcategories.map((s) => `${s.name}: ${s.keywords.join(', ')}`).join('\n')}</textarea>
            <div class="row">
              <button class="btn btn-sm btn-primary" type="button" data-cat-act="save">Salvar categoria</button>
              ${c.id !== 'outros' ? html`<button class="btn btn-sm btn-danger" type="button" data-cat-act="delete">Excluir categoria</button>` : html`<span class="small faint">"Outros" é a categoria reserva e não pode ser excluída.</span>`}
            </div>
          </div>
        </details>`,
    )}`);
  };

  const drawUsage = async () => {
    const bytes = await db.bytesInUse();
    const items = store.allItems();
    const fileBytes = items.reduce((total, it) => total + (it.file?.size || 0) + it.materials.reduce((s, m) => s + (m.size || 0), 0), 0);
    const files = items.reduce((total, it) => total + (it.file ? 1 : 0) + it.materials.filter((m) => m.fileId).length, 0);
    view.querySelector('#usage').textContent = `${items.length} itens · ${store.allProjects().length} projetos · ${store.allNotes().length} anotações · ${formatBytes(bytes)} de dados${files ? ` · ${files} arquivo(s), ${formatBytes(fileBytes)}` : ''}`;
  };

  // Os do Chrome (mudam em chrome://extensions/shortcuts) e, depois, os da tela principal.
  const APP_SHORTCUTS = [
    ['Ctrl+K', 'Busca rápida: telas, ações, estudos e projetos'],
    ['Ctrl+\\', 'Mostrar ou esconder a barra lateral'],
    ['Ctrl+,', 'Configurações'],
    ['Alt+← / Alt+→', 'Voltar e avançar'],
    ['/', 'Buscar na tela (na Biblioteca, nas Anotações, no Grafo e no Roadmap)'],
  ];
  const drawShortcuts = async () => {
    const commands = await chrome.commands.getAll();
    const labels = { _execute_action: 'Abrir o painel lateral (salvar com opções)', 'quick-save': 'Salvar a aba atual direto', 'open-app': 'Abrir a tela principal', 'quick-note': 'Anotação por voz, de qualquer programa do Windows' };
    view.querySelector('#shortcuts').innerHTML = String(
      html`${commands.map((c) => html`<li><kbd>${c.shortcut || 'sem atalho'}</kbd> ${labels[c.name] || c.description}</li>`)}${APP_SHORTCUTS.map(([keys, label]) => html`<li><kbd>${keys}</kbd> ${label}</li>`)}`,
    );
  };

  // ---------- 🎙 "oi jorge" ----------

  const ENGINES = { local: 'no computador, sem internet', cloud: 'pela internet (Google)' };
  let testTimer = 0;

  // ---------- idiomas no computador ----------

  let langTimer = 0;
  const installing = new Set();
  const LANG_STATES = {
    available: () => html`<span class="voice-lang-state is-ok">✓ Baixado: reconhece sem internet</span>`,
    downloading: () => html`<span class="voice-lang-state">Baixando… deixe esta tela aberta até terminar</span>`,
    downloadable: (code) => html`<button class="btn btn-sm btn-primary" type="button" data-lang-install="${code}">⬇ Baixar</button>`,
    unavailable: () => html`<span class="voice-lang-state">Este Chrome não reconhece este idioma no computador</span>`,
  };
  /** O estado de cada idioma; enquanto algum baixa, confere de novo a cada 2 s. */
  const drawLanguages = async () => {
    clearTimeout(langTimer);
    const rows = await Promise.all(VOICE_LANGS.map(async ([code, name]) => [code, name, installing.has(code) ? 'downloading' : await localStatus(code)]));
    const list = view.querySelector('#voice-langs');
    if (!list) return;
    list.innerHTML = String(html`${rows.map(([code, name, status]) => html`<li class="voice-lang" data-lang="${code}" data-status="${status}"><span class="voice-lang-name">${name}</span>${(LANG_STATES[status] || LANG_STATES.unavailable)(code)}</li>`)}`);
    if (rows.some(([, , status]) => status === 'downloading')) langTimer = setTimeout(drawLanguages, 2000);
  };

  /** Baixa o idioma (no clique: o Chrome só começa o download com um gesto da pessoa) e recomeça a escuta com ele. */
  async function onInstallLanguage(code) {
    const name = VOICE_LANGS.find(([lang]) => lang === code)?.[1] || code;
    installing.add(code);
    const done = installLocal(code);
    drawLanguages();
    try {
      if (!(await done)) throw new Error('o Chrome não conseguiu baixar (falta de espaço em disco ou de internet?)');
      toast(`${name} baixado: a voz é reconhecida no computador, sem internet.`, { type: 'ok', timeout: 6000 });
      await restartWake();
    } catch (error) {
      const reason = error?.name === 'NotAllowedError' ? 'o Chrome só baixa depois de um clique; clique de novo em “Baixar”.' : error.message;
      toast(`Não deu para baixar o ${name}: ${reason}`, { type: 'error', timeout: 9000 });
    } finally {
      installing.delete(code);
      drawLanguages();
      drawWake();
    }
  }

  const drawWake = async () => {
    const [enabled, status, local] = await Promise.all([wakeEnabled(), wakeStatus(), localStatus(store.settings().wakeLang)]);
    const box = view.querySelector('#wake-state');
    const toggle = view.querySelector('#wake-enabled');
    // Saiu das configurações enquanto lia o estado.
    if (!box || !toggle) return;
    toggle.checked = enabled;
    const shown = describeWake(status, enabled);
    box.dataset.state = shown?.state || 'off';
    const running = ['listening', 'hearing'].includes(status?.state);
    const pausedByYou = status?.state === 'paused' && status.reason === 'paused';
    const engine = status?.engine ? ENGINES[status.engine] : local === 'available' ? ENGINES.local : store.settings().voiceCloud ? ENGINES.cloud : '';
    box.innerHTML = String(html`
      <div class="wake-state-line">
        <span class="wake-dot" aria-hidden="true"></span>
        <b>${shown ? shown.label : 'Desligada neste computador'}</b>
        ${engine && shown ? html`<span class="small muted">· reconhecimento ${engine}</span>` : ''}
      </div>
      ${shown && status?.detail && status.state !== 'listening' && status.state !== 'hearing' ? html`<p class="small muted">${status.detail}</p>` : ''}
      <div class="row row-wrap">
        ${running ? html`<button class="btn btn-sm" type="button" data-wake="test" title="Por 30 s, mostra o volume e o que a escuta entende, sem abrir anotação">🎚 Testar</button>` : ''}
        ${enabled ? html`<button class="btn btn-sm" type="button" data-wake="pause">${pausedByYou ? '▶ Retomar' : '⏸ Pausar'}</button>` : ''}
        ${status?.state === 'attention' && ['blocked', 'no-mic'].includes(status.code) ? html`<button class="btn btn-sm" type="button" data-wake="mic">🎙 Liberar o microfone</button>` : ''}
      </div>`);
  };

  const stopTest = () => {
    clearTimeout(testTimer);
    testTimer = 0;
    testWake(false);
    view.querySelector('#wake-test').hidden = true;
  };
  const startTest = () => {
    const box = view.querySelector('#wake-test');
    box.hidden = false;
    view.querySelector('#wake-heard').textContent = `Fale alguma coisa, ou “${displayPhrase(store.settings().wakePhrase)}”…`;
    testWake(true);
    clearTimeout(testTimer);
    testTimer = setTimeout(stopTest, 30_000);
  };
  // O que a escuta manda durante o teste: o volume (de −70 a −10 dB na barra) e o que ela entendeu.
  const onLive = (message) => {
    if (message?.type !== 'wake-live' || !testTimer) return;
    if (message.level) {
      const bar = view.querySelector('#wake-level');
      bar.style.width = `${Math.max(0, Math.min(100, ((message.level.db + 70) / 60) * 100))}%`;
      bar.classList.toggle('is-speech', !!message.level.speaking);
    } else if (message.text) {
      const matched = message.kind === 'commit' ? ' ✓ é o comando “fiz commit hoje?” (no teste, nada acontece)' : message.matched ? ' ✓ é a frase (no teste, a anotação não abre)' : '';
      view.querySelector('#wake-heard').textContent = `Ouvi: “${message.text}”${matched}`;
    }
  };

  async function onWakeAction(action) {
    if (action === 'pause') {
      const status = await wakeStatus();
      await setWakePaused(!(status?.state === 'paused' && status.reason === 'paused'));
    } else if (action === 'test') startTest();
    else if (action === 'mic') {
      const mic = await requestMic();
      if (!mic.ok) toast(mic.error, { type: 'error', timeout: 9000 });
      else await restartWake();
    }
    drawWake();
  }

  async function onWakeToggle(checkbox) {
    if (!checkbox.checked) {
      stopTest();
      await setWakeEnabled(false);
      toast('Escuta desligada neste computador.', { timeout: 2500 });
      return;
    }
    const mic = await requestMic();
    if (!mic.ok) {
      checkbox.checked = false;
      toast(mic.error, { type: 'error', timeout: 9000 });
      return;
    }
    await setWakeEnabled(true);
    const local = await localStatus(store.settings().wakeLang);
    if (local !== 'available' && !store.settings().voiceCloud) toast('Escuta ligada. Falta baixar o idioma da frase para ela reconhecer no computador: use “Baixar” em Idiomas no computador.', { timeout: 9000 });
    else toast(`Escuta ligada: diga “${displayPhrase(store.settings().wakePhrase)}” para abrir uma anotação.`, { type: 'ok', timeout: 6000 });
  }

  fillSettings();
  drawCategories();
  drawUsage();
  drawShortcuts();
  drawLanguages();
  drawWake();
  loadTts();
  // Aberta numa seção (pelos menus da barra de título, pela escuta): rola até ela e a destaca por um instante, porque
  // nas telas largas as seções ficam em colunas e a rolagem sozinha nem sempre mostra qual é.
  const section = route?.params?.get('secao');
  const target = section && view.querySelector(`[data-secao="${CSS.escape(section)}"]`);
  if (target) {
    requestAnimationFrame(() => target.scrollIntoView({ block: 'start' }));
    target.classList.add('is-target');
    target.addEventListener('animationend', () => target.classList.remove('is-target'), { once: true });
  }

  const onChange = async (e) => {
    const el = e.target;
    if (el.name === 'perf-mode') {
      const profile = setPerformanceMode(el.value);
      applyAppearance(store.settings(), { backdrop: true });
      drawPerformance();
      toast(`Desempenho: ${el.value === 'auto' ? `automático (${profile.label})` : profile.label}.`, { type: 'ok', timeout: 2500 });
      return;
    }
    if (el.id === 's-accent') {
      await setAccent(el.value.toLowerCase());
      return;
    }
    if (el.id === 's-tts-voice') {
      await chooseVoice(el.value);
      return;
    }
    if (el.id === 'wake-enabled') {
      await onWakeToggle(el);
      drawWake();
      return;
    }
    if (el.dataset.set) {
      const value = readSetting(el);
      if (value === null) {
        writeSetting(el, store.settings());
        toast('Valor inválido.', { type: 'error' });
        return;
      }
      await store.updateSettings({ [el.dataset.set]: value });
      if (['theme', 'font', 'backdrop', 'style'].includes(el.dataset.set)) applyAppearance(store.settings(), { backdrop: true });
      writeSetting(el, store.settings());
      toast('Configuração salva.', { type: 'ok', timeout: 1500 });
      return;
    }
    if (el.id === 'imp-file' && el.files?.[0]) await importFile(el.files[0], el);
  };

  const onToggle = (e) => {
    const details = e.target.closest?.('details[data-cat]');
    if (!details) return;
    if (details.open) openCats.add(details.dataset.cat);
    else openCats.delete(details.dataset.cat);
  };

  async function importFile(file, input) {
    input.value = '';
    let backup;
    try {
      backup = await readBackup(file);
    } catch (e) {
      toast(e.message, { type: 'error' });
      return;
    }
    const { data, zip, fileCount, extra } = backup;
    if (data?.app === db.APP_ID && data.kind === MATERIALS_PACK) {
      await importPack(data, zip);
      return;
    }
    let info;
    try {
      info = db.inspectImport(data);
    } catch (e) {
      toast(e.message, { type: 'error' });
      return;
    }
    const mode = await openDialog({
      title: 'Importar backup',
      body: html`
        <p class="dialog-text">Arquivo ${info.exportedAt ? `exportado em ${formatDate(Date.parse(info.exportedAt))}` : 'sem data'}: <b>${String(info.items)}</b> itens, <b>${String(info.projects)}</b> projetos, <b>${String(info.notes)}</b> anotações, <b>${String(info.contents)}</b> conteúdos salvos${zip ? html` e <b>${String(fileCount)}</b> arquivo(s)` : ''}.</p>
        ${zip ? '' : html`<p class="small muted">Backup .json não leva PDFs, vídeos e áudios: itens com arquivo pedem para anexá-lo de novo ao abrir.</p>`}
        ${extra ? html`<p class="small muted">Backup geral: traz também as preferências das telas (painéis, grafo, barra lateral e filtros). Mesclando, só as que ainda não existem aqui.</p>` : ''}
        <p class="dialog-text"><b>Mesclar</b> junta com o que você já tem, sem apagar nada. <b>Substituir</b> apaga a base desta máquina e deixa igual ao arquivo.</p>`,
      actions: [
        { label: 'Cancelar', value: null },
        { label: 'Substituir tudo', value: 'replace', danger: true },
        { label: 'Mesclar (recomendado)', value: 'merge', primary: true },
      ],
    });
    if (!mode) return;
    if (mode === 'replace' && !(await confirmDialog('Substituir apaga todos os itens, notas, anotações e projetos desta máquina. Continuar?', { okLabel: 'Substituir', danger: true }))) return;
    const working = toast('Importando…', { timeout: 0 });
    try {
      const summary = await importBackup({ data, zip, extra }, { mode });
      await store.reload();
      applyAppearance(store.settings(), { backdrop: true });
      fillSettings();
      drawCategories();
      drawUsage();
      const files = summary.files ? `, ${summary.files} arquivo(s)` : '';
      toast(
        mode === 'replace'
          ? `Base substituída: ${summary.added} itens, ${summary.projectsAdded} projetos e ${summary.notesAdded} anotações${files}.`
          : `Mesclado: ${summary.added} novo(s), ${summary.updated} atualizado(s), ${summary.unchanged} sem mudança, ${summary.projectsAdded + summary.projectsUpdated} projeto(s), ${summary.notesAdded + summary.notesUpdated} anotação(ões)${files}.`,
        { type: 'ok', timeout: 8000 },
      );
      if (summary.preferences) toast(`${summary.preferences} preferência(s) das telas restaurada(s): recarregue a Sinapse (F5) para ver todas.`, { timeout: 8000 });
      if (summary.missingFiles) toast(`${summary.missingFiles} arquivo(s) não vieram neste backup: anexe de novo ao abrir o item (ou importe o .zip).`, { timeout: 10000 });
    } catch (e) {
      toast(`Falha ao importar: ${e.message}`, { type: 'error', timeout: 8000 });
    } finally {
      working.remove();
    }
  }

  async function importPack(data, zip) {
    const count = Array.isArray(data.items) ? data.items.length : 0;
    if (!(await confirmDialog(`Pacote de materiais com ${count} item(ns). Os materiais serão acrescentados aos estudos correspondentes (por id, URL ou PDF). Importar?`, { title: 'Importar materiais', okLabel: 'Importar' }))) return;
    try {
      const summary = await importMaterialsPack(data, zip);
      drawUsage();
      toast(`${summary.materials} material(is) em ${summary.items} estudo(s)${summary.files ? `, ${summary.files} arquivo(s)` : ''}.${summary.notFound.length ? ` Não encontrados: ${summary.notFound.slice(0, 3).join(', ')}${summary.notFound.length > 3 ? '…' : ''}` : ''}`, {
        type: summary.notFound.length ? 'info' : 'ok',
        timeout: 10000,
      });
    } catch (e) {
      toast(`Falha ao importar os materiais: ${e.message}`, { type: 'error', timeout: 8000 });
    }
  }

  async function onCategoryAction(details, action) {
    const id = details.dataset.cat;
    if (action === 'save') {
      const field = (name) => details.querySelector(`[data-f="${name}"]`).value;
      const name = field('name').trim();
      if (!name) {
        toast('Dê um nome para a categoria.', { type: 'error' });
        return;
      }
      await store.updateMeta((m) => {
        const cat = m.categories.find((c) => c.id === id);
        if (!cat) return;
        cat.icon = field('icon').trim() || '📁';
        cat.name = name;
        cat.color = field('color');
        cat.keywords = uniqueStrings(field('keywords').split(','));
        cat.subcategories = parseSubcategories(field('subs'));
      }, 'categories');
      toast('Categoria salva. Novos itens já usam as palavras-chave novas.', { type: 'ok' });
      drawCategories();
    } else if (action === 'delete') {
      const cat = store.category(id);
      const inCat = store.allItems().filter((it) => it.category === id);
      if (!(await confirmDialog(`Excluir "${cat.name}"? ${inCat.length} item(ns) vão para "Outros".`, { okLabel: 'Excluir', danger: true }))) return;
      for (const it of inCat) await store.updateItem(it.id, { category: 'outros' });
      await store.updateMeta((m) => {
        m.categories = m.categories.filter((c) => c.id !== id);
        m.settings.focusCategories = m.settings.focusCategories.filter((c) => c !== id);
        for (const [key, value] of Object.entries(m.hints)) if (value === id) delete m.hints[key];
      }, 'categories');
      drawCategories();
    }
  }

  async function reclassifyAll() {
    const targets = store.allItems().filter((it) => it.categorySource === 'auto');
    if (!targets.length) {
      toast('Nenhum item com categoria automática: todas foram escolhidas por você.');
      return;
    }
    const working = toast(`Reclassificando ${targets.length} item(ns)…`, { timeout: 0 });
    let changed = 0;
    for (const it of targets) {
      const content = (await db.getContent(it.id)) || {};
      const text = content.article?.text || (content.transcript?.segments || []).map((s) => s.t).join(' ');
      const result = classify(
        { title: it.title, url: it.url, description: it.description, channel: it.video ? it.source.author : '', content: text, siteName: it.source.siteName },
        store.state.meta.categories,
        store.state.meta.hints,
      );
      const subcategories = uniqueStrings([...result.subcategories, ...it.subcategories]).slice(0, 12);
      if (result.category !== it.category || subcategories.length !== it.subcategories.length) {
        await store.updateItem(it.id, { category: result.category, subcategories });
        changed++;
      }
    }
    working.remove();
    toast(`${changed} de ${targets.length} item(ns) mudaram de categoria ou ganharam subcategorias.`, { type: 'ok' });
    drawCategories();
  }

  const onClick = async (e) => {
    const catAction = e.target.closest('[data-cat-act]');
    if (catAction) {
      await onCategoryAction(catAction.closest('details[data-cat]'), catAction.dataset.catAct);
      return;
    }
    const wakeAction = e.target.closest('[data-wake]');
    if (wakeAction) {
      await onWakeAction(wakeAction.dataset.wake);
      return;
    }
    const swatch = e.target.closest('button[data-accent]');
    if (swatch) {
      await setAccent(swatch.dataset.accent);
      return;
    }
    const langInstall = e.target.closest('[data-lang-install]');
    if (langInstall) {
      langInstall.disabled = true;
      await onInstallLanguage(langInstall.dataset.langInstall);
      return;
    }
    const action = e.target.closest('[data-s]')?.dataset.s;
    if (!action) return;
    if (action === 'export') {
      const includeContent = view.querySelector('#exp-content').checked;
      const includeFiles = view.querySelector('input[name="exp-kind"]:checked')?.value !== 'json';
      const working = toast('Gerando o backup…', { timeout: 0 });
      try {
        const result = await exportBackup({ includeContent, includeFiles });
        downloadBlob(`sinapse-backup-${todayKey()}.${result.extension}`, result.blob);
        const files = result.extension === 'zip' ? `, ${result.files} arquivo(s)` : '';
        toast(`Backup exportado (${formatBytes(result.blob.size)}): ${result.data.items.length} itens, ${result.data.projects.length} projetos e ${result.data.notes.length} anotações${files}.`, { type: 'ok' });
        if (result.missing) toast(`${result.missing} arquivo(s) não estão nesta máquina e ficaram de fora.`, { timeout: 8000 });
      } catch (e) {
        toast(`Falha ao exportar: ${e.message}`, { type: 'error', timeout: 8000 });
      } finally {
        working.remove();
      }
    } else if (action === 'full-backup') {
      await saveFullBackup();
    } else if (action === 'import') {
      view.querySelector('#imp-file').click();
    } else if (action === 'reset-prompt') {
      await store.updateSettings({ promptTemplate: DEFAULT_PROMPT_TEMPLATE });
      fillSettings();
      toast('Modelo do prompt restaurado.', { type: 'ok' });
    } else if (action === 'tts-listen') {
      await listenVoice();
    } else if (action === 'tts-install') {
      const choice = parseVoice(store.settings().ttsVoice);
      if (choice.engine === 'piper') await installVoice(choice.id);
    } else if (action === 'commit-check') {
      await askCommitToday();
    } else if (action === 'reset-rating-prompt') {
      await store.updateSettings({ ratingTemplate: DEFAULT_RATING_TEMPLATE });
      fillSettings();
      toast('Modelo do prompt da avaliação técnica restaurado.', { type: 'ok' });
    } else if (action === 'add-cat') {
      const name = (await promptDialog({ title: 'Nova categoria', label: 'Nome da área de conhecimento', placeholder: 'Ex.: Blockchain', okLabel: 'Criar' }))?.trim();
      if (!name) return;
      const base = slugify(name, 40) || 'categoria';
      let id = base;
      for (let n = 2; store.state.meta.categories.some((c) => c.id === id); n++) id = `${base}-${n}`;
      await store.updateMeta((m) => {
        const index = m.categories.findIndex((c) => c.id === 'outros');
        m.categories.splice(index < 0 ? m.categories.length : index, 0, { id, name, icon: '📁', color: '#64748b', keywords: [name], subcategories: [] });
      }, 'categories');
      openCats.add(id);
      drawCategories();
      toast('Categoria criada. Adicione palavras-chave e subcategorias para a sugestão automática.', { type: 'ok' });
    } else if (action === 'restore-cats') {
      await store.updateMeta((m) => {
        for (const def of DEFAULT_CATEGORIES) {
          const mine = m.categories.find((c) => c.id === def.id);
          if (!mine) {
            const index = m.categories.findIndex((c) => c.id === 'outros');
            m.categories.splice(index < 0 ? m.categories.length : index, 0, structuredClone(def));
            continue;
          }
          mine.keywords = uniqueStrings([...mine.keywords, ...def.keywords]);
          mine.patterns = uniqueStrings([...(mine.patterns || []), ...(def.patterns || [])]);
          for (const s of def.subcategories) {
            const existing = mine.subcategories.find((x) => x.name.toLowerCase() === s.name.toLowerCase());
            if (existing) existing.keywords = uniqueStrings([...existing.keywords, ...s.keywords]);
            else mine.subcategories.push(structuredClone(s));
          }
        }
      }, 'categories');
      drawCategories();
      toast('Categorias padrão restauradas (as suas foram mantidas).', { type: 'ok' });
    } else if (action === 'reclassify') {
      await reclassifyAll();
    } else if (action === 'clear-hints') {
      if (!(await confirmDialog('Esquecer as categorias aprendidas por fonte (canais, autores e sites)?', { okLabel: 'Esquecer' }))) return;
      await store.updateMeta((m) => {
        m.hints = {};
      }, 'hints');
      fillSettings();
    } else if (action === 'shortcuts') {
      await chrome.tabs.create({ url: 'chrome://extensions/shortcuts' });
    } else if (action === 'wipe') {
      const typed = await promptDialog({ title: 'Apagar tudo', label: 'Digite APAGAR para confirmar. Itens, notas, projetos e configurações desta máquina serão removidos.', okLabel: 'Apagar tudo' });
      if (typed?.trim().toUpperCase() !== 'APAGAR') return;
      await db.clearAll();
      location.hash = '#/painel';
      location.reload();
    }
  };

  const unmountWorkspace = mountWorkspacePanel(view.querySelector('#workspace-panel'));
  mountReminders(view.querySelector('#reminders-panel'));
  view.addEventListener('change', onChange);
  view.addEventListener('click', onClick);
  view.addEventListener('toggle', onToggle, true);
  chrome.runtime.onMessage.addListener(onLive);
  const offWake = onWakeChange(drawWake);
  const unsubscribe = store.subscribe((change) => {
    if (!change.meta) return;
    fillSettings();
    drawWake();
    if (!change.local) drawCategories();
  });
  return () => {
    view.removeEventListener('change', onChange);
    view.removeEventListener('click', onClick);
    view.removeEventListener('toggle', onToggle, true);
    chrome.runtime.onMessage.removeListener(onLive);
    if (testTimer) stopTest();
    clearTimeout(langTimer);
    offWake();
    unmountWorkspace();
    unsubscribe();
  };
}

/** Os lembretes ficam em chrome.storage deste computador (o celular tem os dele): lib/plan-store.js. */
async function mountReminders(panel) {
  const fill = (config) => {
    for (const el of panel.querySelectorAll('[data-rem]')) {
      const value = config[el.dataset.rem];
      if (el.type === 'checkbox') el.checked = !!value;
      else el.value = String(value);
    }
    panel.querySelector('[data-rem="lessonHour"]').disabled = !config.lesson;
  };
  fill(await getReminders());
  panel.addEventListener('change', async (event) => {
    const el = event.target.closest('[data-rem]');
    if (!el) return;
    fill(await setReminders({ [el.dataset.rem]: el.type === 'checkbox' ? el.checked : Number(el.value) }));
  });
  panel.addEventListener('click', async (event) => {
    const kind = event.target.closest('[data-rem-test]')?.dataset.remTest;
    if (!kind) return;
    const reply = await chrome.runtime.sendMessage({ type: 'reminder-test', kind });
    if (reply?.error) toast(reply.error, { type: 'error' });
  });
}
