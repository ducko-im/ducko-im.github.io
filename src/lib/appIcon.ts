import type { Presence } from '../hero/types';

const FACES: Record<Presence, string> = { available: '', away: 'away-', xa: 'away-', dnd: 'dnd-', offline: 'offline-' };

export const sleepsWhenIdle = (presence: Presence) => presence !== 'offline';

/**
 * The app icon's `srcset` and `src`, with the face Ducko's Dock icon shows for a status. Assign `srcset` before `src`:
 * Safari starts a request on each change, and `src` alone would load the 256 px file whatever size is needed.
 */
export function appIconSources(presence: Presence, isIdle = false) {
  const face = `${FACES[presence]}${isIdle && sleepsWhenIdle(presence) ? 'idle-' : ''}`;
  const file = (width: number) => `/app-icon-${face}${width}.png`;
  return { srcset: `${file(128)} 128w, ${file(256)} 256w, ${file(512)} 512w`, src: file(256) };
}
