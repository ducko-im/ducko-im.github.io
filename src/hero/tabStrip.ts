import { layerScale } from './placement';
import {
  draggedTabIndex,
  draggedTabLeft,
  edgeStep,
  hiddenEdges,
  revealOffset,
  startTabDrag,
  type TabBarView,
  type TabDrag,
  tabsHidingCount,
  tabsNotFullyInView,
} from './tabs';

const DRAG_DISTANCE = 3;
const GLIDE: KeyframeAnimationOptions = { duration: 200, easing: 'ease-in-out' };
/** One step of the edge scrolling is meant for a 60th of a second. Slightly less, so a frame that comes a little early still counts. */
const STEP_MS = 15;

interface TabStripOptions {
  reducedMotion: () => boolean;
  onDragStart: () => void;
  moveTab: (id: string, index: number) => void;
  renderHiddenUnread: (hidden: string[]) => string;
}

/**
 * Scrolls and rearranges the tab bar in `region`. Only the browser knows how wide the names are, so the tabs' places and
 * the scroll offset are measured here instead of being part of the state.
 */
export function createTabStrip(region: HTMLElement, { reducedMotion, onDragStart, moveTab, renderHiddenUnread }: TabStripOptions) {
  const strip = () => region.querySelector<HTMLElement>('[role="tablist"]')!;
  const tabElements = () => [...strip().querySelectorAll<HTMLElement>('[data-tab]')];
  const tabElement = (id: string) => tabElements().find((tab) => tab.dataset.tab === id);

  let press: { id: string; pointerId: number; clientX: number } | null = null;
  let drag: TabDrag | null = null;
  // The tab dragged last. It stays on top, since it still covers its neighbors when it is released.
  let topId: string | undefined;
  let glides: Animation[] = [];
  let edgeScroll: number | undefined;

  function view(): TabBarView {
    const element = strip();
    return {
      tabs: tabElements().map((tab) => ({ id: tab.dataset.tab!, left: tab.offsetLeft, width: tab.offsetWidth })),
      offset: element.scrollLeft,
      viewport: element.clientWidth,
    };
  }

  /** The distance of `clientX` from the strip's leading edge, in the strip's own unscaled pixels. */
  function xInStrip(clientX: number): number {
    const rect = strip().getBoundingClientRect();
    return (clientX - rect.left) / layerScale(strip(), rect);
  }

  /** Where each tab is drawn, glides and the drag included. */
  function drawnPlaces(): Map<string, number> {
    return new Map(tabElements().map((tab) => [tab.dataset.tab!, xInStrip(tab.getBoundingClientRect().left) + strip().scrollLeft]));
  }

  function syncEdges() {
    const current = view();
    const { leading, trailing } = hiddenEdges(current);
    strip().style.setProperty('--fade-leading', leading ? 'transparent' : '#000');
    strip().style.setProperty('--fade-trailing', trailing ? 'transparent' : '#000');
    const count = region.querySelector('[data-hidden-unread]');
    const html = renderHiddenUnread(tabsHidingCount(current, drag));
    if (count && count.innerHTML !== html) count.innerHTML = html;
  }

  function scrollTo(offset: number) {
    strip().scrollLeft = offset;
    syncEdges();
  }

  /** Scrolls the tab fully into view, at once as Ducko does, but never during a drag. */
  function reveal(id: string | null) {
    if (id !== null && !drag) scrollTo(revealOffset(view(), id));
  }

  function glide(tab: HTMLElement, distance: number) {
    if (Math.abs(distance) < 0.5 || reducedMotion()) return;
    glides.push(tab.animate([{ translate: `${distance}px` }, { translate: '0px' }], GLIDE));
  }

  function drawTopTab() {
    const tab = topId === undefined ? undefined : tabElement(topId);
    if (!tab) return;
    tab.style.zIndex = '1';
    if (!drag) return;
    tab.dataset.lifted = '';
    tab.style.translate = `${draggedTabLeft(view(), drag) - tab.offsetLeft}px`;
  }

  /** Lets the tabs glide from where they were drawn, except for the one under the pointer. */
  function glideFrom(drawn: Map<string, number>, { tabs }: TabBarView) {
    for (const { id, left } of tabs) {
      if (id !== drag?.id) glide(tabElement(id)!, drawn.get(id)! - left);
    }
  }

  /**
   * Runs `repaint`, which replaces the strip, and scrolls the new one to where the old one was. After a reorder the tabs
   * glide to their new places, and a glide the repaint interrupted goes on. When a tab opened or closed or a width changed
   * instead, `activeId` stays in view if it was.
   */
  function keepPlace(activeId: string | null, repaint: () => void) {
    const before = view();
    const drawn = drawnPlaces();
    const gliding = glides.some((animation) => animation.playState === 'running');
    const wasInView = activeId !== null && !tabsNotFullyInView(before).includes(activeId);
    repaint();
    glides = [];
    scrollTo(before.offset);
    const after = view();
    const sameTabs = after.tabs.length === before.tabs.length && after.tabs.every(({ id }) => drawn.has(id));
    const reordered = sameTabs && after.tabs.some(({ id }, index) => id !== before.tabs[index].id);
    const placesChanged = JSON.stringify(after.tabs) !== JSON.stringify(before.tabs);
    if (reordered || (sameTabs && gliding)) glideFrom(drawn, after);
    else if (wasInView && placesChanged) reveal(activeId);
    drawTopTab();
  }

  function placeDraggedTab() {
    if (!drag) return;
    const current = view();
    if (!current.tabs.some((tab) => tab.id === drag!.id)) return endDrag();
    const index = draggedTabIndex(current, drag);
    if (current.tabs[index].id !== drag.id) moveTab(drag.id, index);
    drawTopTab();
    syncEdges();
  }

  /** Scrolls for as long as the tab is held at an edge, also while the pointer rests there. */
  function scrollAtEdge(time: number, last: number) {
    const step = drag ? edgeStep(view(), drag) : 0;
    if (step === 0) {
      edgeScroll = undefined;
      return;
    }
    const due = time - last >= STEP_MS;
    if (due) {
      strip().scrollLeft += step;
      placeDraggedTab();
    }
    edgeScroll = requestAnimationFrame((next) => scrollAtEdge(next, due ? time : last));
  }

  function endDrag() {
    press = null;
    if (!drag) return;
    const tab = tabElement(drag.id);
    const distance = tab ? draggedTabLeft(view(), drag) - tab.offsetLeft : 0;
    drag = null;
    syncEdges();
    if (!tab) return;
    delete tab.dataset.lifted;
    tab.style.translate = '';
    glide(tab, distance);
  }

  /** The click that follows a drag's release would select the tab, which a drag never does. */
  function ignoreNextClick() {
    const ignore = (event: Event) => event.stopPropagation();
    document.addEventListener('click', ignore, { capture: true, once: true });
    setTimeout(() => document.removeEventListener('click', ignore, { capture: true }));
  }

  // A touch swipes the bar instead of dragging a tab, and a Control-click opens the tab's menu.
  region.addEventListener('pointerdown', (event) => {
    const target = event.target as HTMLElement;
    if (target.closest('[data-action="close-tab"]')) return;
    const id = target.closest<HTMLElement>('[data-tab]')?.dataset.tab;
    if (id && event.button === 0 && !event.ctrlKey && event.pointerType !== 'touch') press = { id, pointerId: event.pointerId, clientX: event.clientX };
  });
  document.addEventListener('pointermove', (event) => {
    if (!press || event.pointerId !== press.pointerId) return;
    if (!drag) {
      if (Math.abs(event.clientX - press.clientX) < DRAG_DISTANCE) return;
      drag = startTabDrag(view(), press.id, xInStrip(press.clientX));
      if (!drag) {
        press = null;
        return;
      }
      topId = drag.id;
      // Keeps the tabs under the pointer from showing their close buttons.
      region.setPointerCapture(event.pointerId);
      onDragStart();
    }
    drag.pointerX = xInStrip(event.clientX);
    placeDraggedTab();
    edgeScroll ??= requestAnimationFrame((time) => scrollAtEdge(time, time));
  });
  document.addEventListener('pointerup', (event) => {
    if (event.pointerId !== press?.pointerId) return;
    if (drag) ignoreNextClick();
    endDrag();
  });
  document.addEventListener('pointercancel', endDrag);
  window.addEventListener('blur', endDrag);

  // A scroll event doesn't bubble, and a repaint replaces the strip.
  region.addEventListener('scroll', syncEdges, { capture: true });

  return { keepPlace, reveal, tabsNotFullyInView: () => tabsNotFullyInView(view()) };
}
