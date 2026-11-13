import { getFile } from '../lib/files.js';

/** URL temporária (blob:) de um arquivo guardado; null se ele não estiver nesta máquina. Revogue ao sair. */
export async function fileUrl(fileId) {
  const record = fileId ? await getFile(fileId) : null;
  return record?.blob ? URL.createObjectURL(record.blob) : null;
}

export const isAudioMime = (mime) => /^audio\//i.test(mime || '');

/** Duração (s) de um vídeo ou áudio, lida dos metadados; 0 se não der. */
export function probeDuration(blob, timeoutMs = 10000) {
  return new Promise((resolve) => {
    const el = document.createElement(isAudioMime(blob.type) ? 'audio' : 'video');
    const url = URL.createObjectURL(blob);
    let timer = 0;
    const done = (value) => {
      clearTimeout(timer);
      el.removeAttribute('src');
      el.load();
      URL.revokeObjectURL(url);
      resolve(value);
    };
    timer = setTimeout(() => done(0), timeoutMs);
    el.preload = 'metadata';
    el.muted = true;
    el.onloadedmetadata = () => done(Number.isFinite(el.duration) ? Math.round(el.duration) : 0);
    el.onerror = () => done(0);
    el.src = url;
  });
}

/** Player de arquivo local com a interface do YouTubePlayer: time, duration, seek, setRate, destroy. */
export class MediaPlayer {
  constructor(container, { src, audio = false, start = 0, autoplay = false, onTime, onEnded } = {}) {
    this.time = start;
    this.duration = 0;
    this.el = document.createElement(audio ? 'audio' : 'video');
    this.el.className = audio ? 'media-audio' : 'media-video';
    this.el.controls = true;
    this.el.preload = 'metadata';
    this.el.addEventListener(
      'loadedmetadata',
      () => {
        this.duration = Number.isFinite(this.el.duration) ? this.el.duration : 0;
        if (start > 1 && (!this.duration || start < this.duration - 2)) this.el.currentTime = start;
        if (autoplay) this.play();
      },
      { once: true },
    );
    this.el.addEventListener('timeupdate', () => {
      this.time = this.el.currentTime;
      if (Number.isFinite(this.el.duration)) this.duration = this.el.duration;
      onTime?.(this.time, this.duration);
    });
    if (onEnded) this.el.addEventListener('ended', onEnded);
    this.el.src = src;
    container.append(this.el);
  }

  seek(seconds, play = true) {
    this.el.currentTime = Math.max(0, seconds);
    this.time = this.el.currentTime;
    if (play) this.play();
  }

  play() {
    this.el.play().catch(() => {});
  }

  pause() {
    this.el.pause();
  }

  setRate(rate) {
    this.el.playbackRate = rate;
  }

  destroy() {
    this.el.pause();
    this.el.removeAttribute('src');
    this.el.load();
    this.el.remove();
  }
}
