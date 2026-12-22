import { node } from '../look/parts';
import { lessMotion } from './logDemo';
import wide1 from './media/film-1.mp4';
import captions1 from './media/film-1.vtt?url';
import tall1 from './media/film-1-tall.mp4';
import wide2 from './media/film-2.mp4';
import captions2 from './media/film-2.vtt?url';
import tall2 from './media/film-2-tall.mp4';
import wide3 from './media/film-3.mp4';
import captions3 from './media/film-3.vtt?url';
import tall3 from './media/film-3-tall.mp4';

const FILMS: Record<string, { name: string; wide: string; tall: string; captions: string }> = {
  1: { name: 'One you', wide: wide1, tall: tall1, captions: captions1 },
  2: { name: 'Your 12 words', wide: wide2, tall: tall2, captions: captions2 },
  3: { name: 'Your key log', wide: wide3, tall: tall3, captions: captions3 },
};

/**
 * Opens a film in a window of the page. The captions are in the picture; the same words are a caption
 * track, read out for a screen reader as the film plays. The controls are under the picture, as the
 * browser's own lie on top of the captions. A person who asked for less motion starts it themselves.
 */
function openFilm({ name, wide, tall, captions }: (typeof FILMS)[string]): void {
  const dialog = node('dialog', '', 'film-window');
  dialog.setAttribute('aria-label', `Film: ${name}`);
  const video = node('video');
  Object.assign(video, { muted: true, playsInline: true, src: innerHeight > innerWidth ? tall : wide });
  video.setAttribute('aria-label', `${name}. The captions are in the picture.`);
  const track = node('track');
  Object.assign(track, { kind: 'captions', srclang: 'en', label: 'English', src: captions });
  video.append(track);
  // `hidden` loads the cues without drawing them over the ones in the picture.
  track.track.mode = 'hidden';
  const spoken = node('p', '', 'unseen');
  spoken.setAttribute('aria-live', 'polite');
  track.addEventListener('cuechange', () => {
    const cue = track.track.activeCues?.[0] as VTTCue | undefined;
    if (cue) spoken.textContent = cue.text.replace(/\s+/g, ' ');
  });

  const close = node('button', 'Close', 'txt');
  const play = node('button', 'Play', 'txt');
  close.type = play.type = 'button';
  const done = node('i');
  const progress = node('div', '', 'progress');
  progress.append(done);
  const top = node('div', '', 'bar');
  top.append(node('span', name), close);
  const bottom = node('div', '', 'bar');
  bottom.append(play, node('span', 'no sound'));
  dialog.append(top, video, progress, bottom, spoken);

  const toggle = () => (video.paused ? void video.play().catch(() => undefined) : video.pause());
  const say = () => (play.textContent = video.ended ? 'Play again' : video.paused ? 'Play' : 'Pause');
  for (const event of ['play', 'pause', 'ended']) video.addEventListener(event, say);
  video.addEventListener('timeupdate', () => (done.style.width = `${(100 * video.currentTime) / video.duration}%`));
  video.addEventListener('click', toggle);
  play.addEventListener('click', toggle);
  close.addEventListener('click', () => dialog.close());
  // A click beside the window closes it.
  dialog.addEventListener('click', (event) => event.target === dialog && dialog.close());
  dialog.addEventListener('close', () => dialog.remove());

  document.body.append(dialog);
  dialog.showModal();
  play.focus();
  if (!lessMotion()) toggle();
}

/** Every link to a film (`data-film`) opens it in the page; without this script it opens the file. */
export function startFilms(root: ParentNode = document): void {
  for (const link of root.querySelectorAll<HTMLAnchorElement>('a[data-film]')) {
    const film = FILMS[link.dataset.film ?? ''];
    link.addEventListener('click', (event) => {
      if (!film || event.ctrlKey || event.metaKey || event.shiftKey) return;
      event.preventDefault();
      openFilm(film);
    });
  }
}
