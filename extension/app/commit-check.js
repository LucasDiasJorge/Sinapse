// "Fiz commit hoje?" pela tela principal (busca rápida e Configurações): o service worker consulta o GitHub e responde
// como no comando de voz (notificação e, se ligado, em voz alta); aqui a resposta também aparece num aviso.
import { sendMessage } from '../lib/dom.js';
import { toast } from './ui.js';

export async function askCommitToday() {
  const working = toast('Consultando as contribuições de hoje no GitHub…', { timeout: 0 });
  try {
    const answer = await sendMessage({ type: 'commit-check' });
    toast(`${answer.title}: ${answer.message}`, { type: answer.error ? 'error' : answer.done ? 'ok' : 'info', timeout: 10000 });
    return answer;
  } catch (error) {
    toast(`Não consegui consultar o GitHub: ${error.message}`, { type: 'error', timeout: 9000 });
    return null;
  } finally {
    working.remove();
  }
}
