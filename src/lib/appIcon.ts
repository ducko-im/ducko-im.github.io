import type { Presence } from '../hero/types';

const FACES: Record<Presence, string> = { available: '', away: 'away-', xa: 'away-', dnd: 'dnd-', offline: 'offline-' };

/**
 * The app icon's `srcset` and `src`, with the face Ducko's Dock icon shows for a status. Assign them in this order: Safari
 * starts a request on each change, and `src` alone would load the 256 px file whatever size is needed.
 */
export function appIconSources(presence: Presence) {
  const file = (width: number) => `/app-icon-${FACES[presence]}${width}.png`;
  return { srcset: `${file(128)} 128w, ${file(256)} 256w, ${file(512)} 512w`, src: file(256) };
}
