// 💾 Backup geral: um clique salva tudo da Sinapse num .zip (estudos, textos salvos, PDFs, vídeos e áudios, anotações,
// projetos, avaliações, configurações e as preferências das telas). Do menu Arquivo, da busca rápida e das
// Configurações; volta por Configurações → Backup → Importar.
import { exportBackup } from '../lib/backup.js';
import { downloadBlob, formatBytes, todayKey } from '../lib/util.js';
import { toast } from './ui.js';

let running = null;

export function saveFullBackup() {
  if (running) return running;
  const working = toast('Gerando o backup geral…', { timeout: 0 });
  running = (async () => {
    try {
      const result = await exportBackup({ full: true });
      downloadBlob(`sinapse-backup-geral-${todayKey()}.zip`, result.blob);
      const { items, projects, notes } = result.data;
      toast(`Backup geral salvo em Downloads (${formatBytes(result.blob.size)}): ${items.length} estudos, ${projects.length} projetos, ${notes.length} anotações e ${result.files} arquivo(s).`, { type: 'ok', timeout: 9000 });
      if (result.missing) toast(`${result.missing} arquivo(s) não estão nesta máquina e ficaram de fora.`, { timeout: 8000 });
      return result;
    } catch (error) {
      toast(`Falha no backup geral: ${error.message}`, { type: 'error', timeout: 9000 });
      return null;
    } finally {
      working.remove();
      running = null;
    }
  })();
  return running;
}
