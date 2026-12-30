// The tab bar's classes in view/chat.ts must match these: px-3 insets, gap-1 spacing and min-w-[90px] tabs. Ducko shrinks
// no tab below 90 points either, but a tab whose full name needs less is narrower. Every name here needs at least that.
export const TAB_BAR_INSET = 12;
const MIN_TAB_WIDTH = 90;
const TAB_SPACING = 4;
/** Browsers round a scroll offset and a measured place, so a tab cut off by less than this counts as in view. */
const VIEW_TOLERANCE = 1;
/** Where a tab's leading slot, which shows its unread count, sits in the tab: its pl-1 padding and size-4 slot. */
const LEADING_SLOT = { start: 4, end: 20 };
/** A count closer than this to an edge with hidden tabs is all but lost in the fade. */
const FADED_MARGIN = 3;
/** Shows a piece of the neighbor beside a revealed tab. */
const REVEAL_MARGIN = 26;
const EDGE_ZONE = 34;
/** How deep into an edge zone, and past the edge, a pointer still speeds up the scrolling. */
const MAX_EDGE_DEPTH = 60;

/** Where the tabs sit, measured from the leading edge of the first one, and how far the bar is scrolled. */
export interface TabBarView {
  tabs: { id: string; left: number; width: number }[];
  offset: number;
  viewport: number;
}

const clamp = (value: number, lowest: number, highest: number) => Math.min(Math.max(value, lowest), highest);

/** Whether the bar scrolls and shows the overflow menu, as in Ducko's `ChatTabLayout`, which it does once the tabs don't fit even at their smallest. */
export function tabBarScrolls(available: number, count: number): boolean {
  return count * MIN_TAB_WIDTH + (count - 1) * TAB_SPACING > available;
}

function maxOffset({ tabs, viewport }: TabBarView): number {
  const last = tabs.at(-1);
  return last ? Math.max(0, last.left + last.width - viewport) : 0;
}

export function tabsNotFullyInView({ tabs, offset, viewport }: TabBarView): string[] {
  return tabs.filter((tab) => tab.left < offset - VIEW_TOLERANCE || tab.left + tab.width > offset + viewport + VIEW_TOLERANCE).map((tab) => tab.id);
}

/** The edges beyond which tabs are hidden, where the bar fades out. */
export function hiddenEdges(view: TabBarView): { leading: boolean; trailing: boolean } {
  return { leading: view.offset > VIEW_TOLERANCE, trailing: view.offset < maxOffset(view) - VIEW_TOLERANCE };
}

/** The tabs whose leading slot, the place of the unread count, is out of view or all but lost in the fade. A dragged tab is judged by where it is held. */
export function tabsHidingCount(view: TabBarView, drag: TabDrag | null): string[] {
  const { leading, trailing } = hiddenEdges(view);
  return view.tabs
    .filter((tab) => {
      const left = (tab.id === drag?.id ? draggedTabLeft(view, drag) : tab.left) - view.offset;
      return (leading && left + LEADING_SLOT.start < FADED_MARGIN) || (trailing && left + LEADING_SLOT.end > view.viewport - FADED_MARGIN);
    })
    .map((tab) => tab.id);
}

/** The nearest offset that shows the tab in full, provided it fits, with a margin beside it where there is more to scroll to. */
export function revealOffset(view: TabBarView, id: string): number {
  const { tabs, offset, viewport } = view;
  const tab = tabs.find((candidate) => candidate.id === id)!;
  const margin = Math.min(REVEAL_MARGIN, (viewport - tab.width) / 2);
  const lowest = tab.left + tab.width + margin - viewport;
  const highest = tab.left - margin;
  return clamp(clamp(offset, lowest, highest), 0, maxOffset(view));
}

/** A tab being dragged. `startX` and `pointerX` are measured from the leading edge of the viewport. */
export interface TabDrag {
  id: string;
  /** How far into the tab the pointer took hold of it. */
  grabOffset: number;
  /** How far the tab stuck out of view at each edge when it was grabbed. */
  overhang: { leading: number; trailing: number };
  startX: number;
  pointerX: number;
}

/** Null for a tab that is gone. */
export function startTabDrag({ tabs, offset, viewport }: TabBarView, id: string, pointerX: number): TabDrag | null {
  const tab = tabs.find((candidate) => candidate.id === id);
  if (!tab) return null;
  const overhang = { leading: Math.max(0, offset - tab.left), trailing: Math.max(0, tab.left + tab.width - offset - viewport) };
  return { id, grabOffset: pointerX + offset - tab.left, overhang, startX: pointerX, pointerX };
}

/**
 * Where the dragged tab sits: under the pointer, but inside the content and no farther out of view than when it was
 * grabbed. The view must still hold the tab.
 */
export function draggedTabLeft({ tabs, offset, viewport }: TabBarView, drag: TabDrag): number {
  const { width } = tabs.find((tab) => tab.id === drag.id)!;
  const underPointer = drag.pointerX + offset - Math.min(drag.grabOffset, width);
  const inView = clamp(underPointer, offset - drag.overhang.leading, offset + viewport + drag.overhang.trailing - width);
  const last = tabs.at(-1)!;
  return clamp(inView, 0, last.left + last.width - width);
}

/** The index the dragged tab belongs at: it passes a neighbor at the neighbor's middle. */
export function draggedTabIndex(view: TabBarView, drag: TabDrag): number {
  const left = draggedTabLeft(view, drag);
  let index = 0;
  // Where the next tab would start without the dragged one.
  let start = 0;
  for (const tab of view.tabs) {
    if (tab.id === drag.id) continue;
    if (start + (tab.width + TAB_SPACING) / 2 < left) index += 1;
    start += tab.width + TAB_SPACING;
  }
  return index;
}

/** Never less than a pixel inside the zone, since a browser may round the scroll offset to whole pixels. */
function stepLength(distanceToEdge: number): number {
  const depth = Math.min(MAX_EDGE_DEPTH, EDGE_ZONE - distanceToEdge);
  return depth > 0 ? 1 + depth / 8 : 0;
}

/**
 * How far to scroll in one 60th of a second, negative toward the leading edge. Zero unless the pointer is near an edge it
 * has moved toward since the grab, and at the end of the content.
 */
export function edgeStep(view: TabBarView, { pointerX, startX }: TabDrag): number {
  if (pointerX < startX) return -Math.min(stepLength(pointerX), Math.max(0, view.offset));
  if (pointerX > startX) return Math.min(stepLength(view.viewport - pointerX), Math.max(0, maxOffset(view) - view.offset));
  return 0;
}
