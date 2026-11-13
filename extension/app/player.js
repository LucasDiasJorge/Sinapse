// Controla o player embutido pelo protocolo postMessage do YouTube (o script iframe_api é remoto e a CSP da extensão o bloqueia).
const ORIGIN = 'https://www.youtube-nocookie.com';
let nextId = 1;

export const PLAYER_ERRORS = {
  2: 'parâmetro inválido',
  5: 'erro do player HTML5',
  100: 'vídeo removido ou privado',
  101: 'o dono do vídeo não permite incorporar',
  150: 'o dono do vídeo não permite incorporar',
  152: 'incorporação recusada pelo YouTube',
  153: 'configuração do player recusada pelo YouTube',
};

export class YouTubePlayer {
  constructor(container, { videoId = null, playlistId = null, start = 0, onTime, onState, onReady, onError } = {}) {
    this.id = nextId++;
    this.time = start || 0;
    this.duration = 0;
    this.state = -1;
    this.ready = false;
    this.handlers = { onTime, onState, onReady, onError };
    const params = new URLSearchParams({ enablejsapi: '1', rel: '0', playsinline: '1', origin: location.origin, widgetid: String(this.id) });
    if (start > 5) params.set('start', String(Math.floor(start)));
    let path = `/embed/${videoId}`;
    if (videoId && playlistId) params.set('list', playlistId);
    if (!videoId) {
      path = '/embed/videoseries';
      params.set('list', playlistId);
    }
    this.iframe = document.createElement('iframe');
    this.iframe.className = 'player-iframe';
    this.iframe.src = `${ORIGIN}${path}?${params}`;
    this.iframe.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen; clipboard-write';
    this.iframe.referrerPolicy = 'strict-origin-when-cross-origin';
    this.iframe.title = 'Player do YouTube';
    this.onMessage = this.onMessage.bind(this);
    window.addEventListener('message', this.onMessage);
    this.iframe.addEventListener('load', () => this.handshake());
    container.append(this.iframe);
  }

  post(payload) {
    this.iframe.contentWindow?.postMessage(JSON.stringify({ ...payload, id: this.id, channel: 'widget' }), ORIGIN);
  }

  handshake() {
    clearInterval(this.handshakeTimer);
    let tries = 0;
    this.post({ event: 'listening' });
    this.handshakeTimer = setInterval(() => {
      if (this.ready || ++tries > 40) {
        clearInterval(this.handshakeTimer);
        return;
      }
      this.post({ event: 'listening' });
    }, 250);
  }

  onMessage(event) {
    if (event.source !== this.iframe.contentWindow) return;
    let data;
    try {
      data = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
    } catch {
      return;
    }
    if (!data || typeof data !== 'object') return;
    if ((data.event === 'onReady' || data.event === 'initialDelivery') && !this.ready) {
      this.ready = true;
      this.handlers.onReady?.();
    }
    if (data.event === 'onError') {
      this.handlers.onError?.(Number(data.info));
      return;
    }
    const info = data.info;
    if (data.event === 'onStateChange' && typeof info === 'number') this.setState(info);
    if (info && typeof info === 'object') {
      if (typeof info.duration === 'number' && info.duration > 0) this.duration = info.duration;
      if (typeof info.currentTime === 'number') {
        this.time = info.currentTime;
        this.handlers.onTime?.(info.currentTime, this.duration);
      }
      if (typeof info.playerState === 'number') this.setState(info.playerState);
    }
  }

  setState(state) {
    if (state === this.state) return;
    this.state = state;
    this.handlers.onState?.(state);
  }

  command(func, args = []) {
    this.post({ event: 'command', func, args });
  }

  seek(seconds, play = true) {
    this.time = Math.max(0, seconds);
    this.command('seekTo', [this.time, true]);
    if (play) this.command('playVideo');
  }

  play() {
    this.command('playVideo');
  }

  pause() {
    this.command('pauseVideo');
  }

  setRate(rate) {
    this.command('setPlaybackRate', [rate]);
  }

  destroy() {
    clearInterval(this.handshakeTimer);
    window.removeEventListener('message', this.onMessage);
    this.iframe.remove();
  }
}
