/**
 * Regras declarativeNetRequest restritas às requisições feitas pela própria extensão (initiatorDomains):
 * 1. A API do YouTube recusa (403) o Origin chrome-extension://; usamos o Origin do próprio YouTube.
 * 2. O player embutido exige um Referer (sem ele mostra "Erro 153"); usamos a identidade HTTPS da extensão.
 * 3. Remove X-Frame-Options/CSP só dos iframes abertos na tela da extensão, para ler a página original ali.
 */
export async function installNetworkRules() {
  const id = chrome.runtime.id;
  const rules = [
    {
      id: 1,
      priority: 1,
      action: { type: 'modifyHeaders', requestHeaders: [{ header: 'origin', operation: 'set', value: 'https://www.youtube.com' }] },
      condition: { urlFilter: '||youtube.com/youtubei/', initiatorDomains: [id], resourceTypes: ['xmlhttprequest', 'other'] },
    },
    {
      id: 2,
      priority: 2,
      action: { type: 'modifyHeaders', requestHeaders: [{ header: 'referer', operation: 'set', value: `https://${id}.chromiumapp.org/` }] },
      condition: { regexFilter: '^https://www\\.youtube(-nocookie)?\\.com/embed/', initiatorDomains: [id], resourceTypes: ['sub_frame'] },
    },
    {
      id: 3,
      priority: 1,
      action: {
        type: 'modifyHeaders',
        responseHeaders: [
          { header: 'x-frame-options', operation: 'remove' },
          { header: 'content-security-policy', operation: 'remove' },
        ],
      },
      condition: { initiatorDomains: [id], resourceTypes: ['sub_frame'] },
    },
  ];
  const existing = await chrome.declarativeNetRequest.getDynamicRules();
  await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds: existing.map((r) => r.id), addRules: rules });
}
