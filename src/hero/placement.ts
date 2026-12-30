/** How far above the anchor point Ducko's context menu starts, so its first item sits under the pointer. */
const CONTEXT_MENU_LIFT = 5.5;

/** A point in a bubble or a layer, in unscaled points from its top-left corner. */
export interface AnchorPoint {
  x: number;
  y: number;
}

/** How far the hero's scale shrinks `layer` on screen. */
export function layerScale(layer: HTMLElement, layerRect = layer.getBoundingClientRect()): number {
  return layerRect.width / layer.offsetWidth;
}

export function pointIn(layer: HTMLElement, anchor: HTMLElement, clientX: number, clientY: number): AnchorPoint {
  const scale = layerScale(layer);
  const rect = anchor.getBoundingClientRect();
  return { x: (clientX - rect.left) / scale, y: (clientY - rect.top) / scale };
}

/** Where the menu of the bar's "…" starts, from the button's bottom-left corner. */
const BAR_MENU_OFFSET = { x: -5, y: 3 };

/** The room a popover's arrow takes between it and its anchor. */
const ARROW_HEIGHT = 12.5;
/** How close the edges of a popover or a context menu come to the screen's. */
const SCREEN_MARGIN = 6;
/** "+N" is as tall as a chip. */
const LIST_ANCHOR_HEIGHT = 22;
/** How near the arrow's middle comes to a popover's end, where the corner is still round. */
const ARROW_INSET = 30;

/**
 * Places the open context menu in its layer, moved by `shift`. A message's menu opens at `point` in its bubble, where the
 * pointer was, as Ducko's opens at the pointer. Without a point it sits at the center of the bubble's text, where the
 * captures click. The menu of the bar's "…" hangs from that button. A tab's menu opens at `point` in the layer.
 *
 * The bubble moves with the timeline, so call this again after every paint, scroll and resize of the timeline. `layer`
 * and the chat window must share a parent. Measurements are divided by the layer's scale, so a scaled hero places
 * correctly.
 */
export function placeContextMenu(layer: HTMLElement, point?: AnchorPoint, shift: AnchorPoint = { x: 0, y: 0 }) {
  const menu = layer.querySelector<HTMLElement>('[role="menu"]');
  if (!menu) return;
  const { anchor: messageId } = menu.dataset;
  const atMessage = (selector: string) => layer.parentElement!.querySelector<HTMLElement>(`${selector}[data-id="${messageId}"]`);
  const fromBar = 'fromBar' in menu.dataset;
  const anchor = messageId === undefined ? layer : atMessage(fromBar ? '[data-action="bar-menu"]' : '[data-bubble]');
  if (!anchor) return;
  const layerRect = layer.getBoundingClientRect();
  const scale = layerScale(layer, layerRect);
  const rect = anchor.getBoundingClientRect();
  let { x, y } = BAR_MENU_OFFSET;
  if (fromBar) {
    y += rect.height / scale;
  } else {
    ({ x, y } = point ?? textCenter(layer, anchor));
    y -= CONTEXT_MENU_LIFT;
  }
  menu.style.left = `${(rect.left - layerRect.left) / scale + x + shift.x}px`;
  menu.style.top = `${(rect.top - layerRect.top) / scale + y + shift.y}px`;
}

/** The sizes that decide how the open context menu fits the screen. */
export function contextMenuSizes(layer: HTMLElement): string {
  const menu = layer.querySelector<HTMLElement>('[role="menu"]');
  const { clientWidth, clientHeight } = document.documentElement;
  return [menu?.offsetWidth, menu?.offsetHeight, clientWidth, clientHeight].join();
}

/** How far the just placed context menu has to move left and up to be on the screen, as macOS moves its menus. */
export function shiftOntoScreen(layer: HTMLElement): AnchorPoint {
  const menu = layer.querySelector('[role="menu"]');
  if (!menu) return { x: 0, y: 0 };
  const scale = layerScale(layer);
  const { right, bottom } = menu.getBoundingClientRect();
  const { clientWidth, clientHeight } = document.documentElement;
  return {
    x: Math.min(0, (clientWidth - right) / scale - SCREEN_MARGIN),
    y: Math.min(0, (clientHeight - bottom) / scale - SCREEN_MARGIN),
  };
}

/**
 * Places the open popover above its anchor, or below it where the screen has no room above. The picker and the emoji panel
 * are anchored at React, and the list of all reactions at "+N". While the page shows no such button, as during an edit,
 * which hides the bars, the bubble is the anchor. A click in the list can make "+N" move or go, so for the list `point` is
 * the spot in the bubble where "+N" was. Like the menu, a popover follows its bubble.
 */
export function placePopover(layer: HTMLElement, point?: AnchorPoint) {
  const popover = layer.querySelector<HTMLElement>('[data-popover]');
  if (!popover) return;
  const { popover: kind, anchor: messageId } = popover.dataset;
  const isList = kind === 'reactions';
  const atMessage = (selector: string) => layer.parentElement!.querySelector(`${selector}[data-id="${messageId}"]`);
  const button = isList && point ? null : atMessage(`[data-action="${isList ? 'list-reactions' : 'open-picker'}"]`);
  const anchor = button ?? atMessage('[data-bubble]');
  if (!anchor) return;
  const layerRect = layer.getBoundingClientRect();
  const scale = layerScale(layer, layerRect);
  let rect = anchor.getBoundingClientRect();
  if (isList && point) rect = new DOMRect(rect.left + point.x * scale, rect.top + point.y * scale, 0, LIST_ANCHOR_HEIGHT * scale);
  const { offsetWidth: width, offsetHeight: height } = popover;
  const isBelow = rect.top - (height + ARROW_HEIGHT + SCREEN_MARGIN) * scale < 0;
  const middle = (rect.left + rect.width / 2 - layerRect.left) / scale;
  const screenLeft = -layerRect.left / scale + SCREEN_MARGIN;
  const screenRight = (document.documentElement.clientWidth - layerRect.left) / scale - SCREEN_MARGIN;
  const left = Math.max(screenLeft, Math.min(middle - width / 2, screenRight - width));
  const top = isBelow ? (rect.bottom - layerRect.top) / scale + ARROW_HEIGHT : (rect.top - layerRect.top) / scale - ARROW_HEIGHT - height;
  popover.toggleAttribute('data-below', isBelow);
  popover.style.left = `${left}px`;
  popover.style.top = `${top}px`;
  const arrow = popover.querySelector<HTMLElement>('[data-arrow]')!;
  arrow.style.left = `${Math.max(ARROW_INSET, Math.min(middle - left, width - ARROW_INSET))}px`;
}

/**
 * The center of the bubble's text, not of its box: the box stretches to the probe, which the reserve can make wider or
 * taller than the text. Every bubble renders a `[data-body]`.
 */
function textCenter(layer: HTMLElement, bubble: HTMLElement): AnchorPoint {
  const range = document.createRange();
  range.selectNodeContents(bubble.querySelector('[data-body]')!);
  const text = range.getBoundingClientRect();
  return pointIn(layer, bubble, text.left + text.width / 2, text.top + text.height / 2);
}

/** Settles statically rendered chat windows the way the live hero does after a paint: newest message in view, context menu and popover placed. */
export function settleChatWindows(root: ParentNode) {
  root.querySelectorAll<HTMLElement>('[data-region="timeline"]').forEach((timeline) => (timeline.scrollTop = 0));
  root.querySelectorAll<HTMLElement>('[data-region="context-menu"]').forEach((layer) => placeContextMenu(layer));
  root.querySelectorAll<HTMLElement>('[data-region="popover"]').forEach((layer) => placePopover(layer));
}
