import { describe, expect, it } from 'vitest';
import {
  draggedTabIndex,
  draggedTabLeft,
  edgeStep,
  hiddenEdges,
  revealOffset,
  startTabDrag,
  type TabBarView,
  tabBarScrolls,
  tabsHidingCount,
  tabsNotFullyInView,
} from './tabs';

describe('tabBarScrolls', () => {
  it.each([
    [476, 5, false],
    [476, 6, true],
    [278, 3, false],
    [277, 3, true],
  ])('in %i px with %i tabs: %s', (available, count, expected) => {
    expect(tabBarScrolls(available, count)).toBe(expected);
  });
});

/** Six tabs of 100 px, starting every 104 px, in a viewport of 308: the last offset is 312. */
function six(offset: number): TabBarView {
  return { tabs: ['a', 'b', 'c', 'd', 'e', 'f'].map((id, index) => ({ id, left: index * 104, width: 100 })), offset, viewport: 308 };
}

describe('a scrolled tab bar', () => {
  it.each([
    [0, 'def', false, true],
    [0.5, 'def', false, true],
    [50, 'adef', true, true],
    [102.5, 'adef', true, true],
    [103.5, 'aef', true, true],
    [311.5, 'abc', true, false],
    [312, 'abc', true, false],
  ])('at %f hides the tabs %s, leading %s, trailing %s', (offset, hidden, leading, trailing) => {
    expect(tabsNotFullyInView(six(offset)).join('')).toBe(hidden);
    expect(hiddenEdges(six(offset))).toEqual({ leading, trailing });
  });

  it.each([
    [0, 'def'],
    [2, 'adef'],
    [26, 'adef'],
    [27, 'aef'],
    [312, 'abc'],
  ])('at %i hides the unread counts of the tabs %s', (offset, hidden) => {
    expect(tabsHidingCount(six(offset), null).join('')).toBe(hidden);
  });

  it('counts a dragged tab where it is held', () => {
    const held = { ...startTabDrag(six(0), 'c', 230)!, pointerX: 500 };
    expect(tabsHidingCount(six(0), held).join('')).toBe('def');
    expect(tabsHidingCount(six(110), held).join('')).toBe('abef');
  });

  it.each([
    ['d', 0, 130],
    ['c', 312, 182],
    ['b', 50, 50],
    ['a', 312, 0],
    ['f', 0, 312],
  ])('reveals %s from %i at %i', (id, offset, expected) => {
    expect(revealOffset(six(offset), id)).toBe(expected);
  });

  it('shows a tab with little room beside it in full', () => {
    const tabs = [
      { id: 'a', left: 0, width: 100 },
      { id: 'wide', left: 104, width: 320 },
      { id: 'c', left: 428, width: 100 },
    ];
    const offset = revealOffset({ tabs, offset: 0, viewport: 326 }, 'wide');
    expect(offset).toBe(101);
    expect(tabsNotFullyInView({ tabs, offset, viewport: 326 })).not.toContain('wide');
  });
});

describe('a dragged tab', () => {
  /** The last tab ends at 552, so the bar fits them all. */
  const uneven: TabBarView = {
    tabs: [
      { id: 'a', left: 0, width: 100 },
      { id: 'b', left: 104, width: 200 },
      { id: 'c', left: 308, width: 90 },
      { id: 'd', left: 402, width: 150 },
    ],
    offset: 0,
    viewport: 600,
  };

  function place(view: TabBarView, id: string, from: number, pointerX: number, offset = view.offset) {
    const drag = { ...startTabDrag(view, id, from)!, pointerX };
    return [draggedTabLeft({ ...view, offset }, drag), draggedTabIndex({ ...view, offset }, drag)];
  }

  it.each([
    [40, 0, 0],
    [142, 102, 0],
    [143, 103, 1],
    [291, 251, 1],
    [292, 252, 2],
    [415, 375, 2],
    [416, 376, 3],
    [900, 452, 3],
    [-50, 0, 0],
  ])('passes a neighbor at its middle: at %i the first one sits at %i, index %i', (pointerX, left, index) => {
    expect(place(uneven, 'a', 40, pointerX)).toEqual([left, index]);
  });

  it.each([
    [150, 204, 308, 3],
    [1000, 104, 312, 3],
    [-100, 104, 104, 1],
  ])('follows the scrolling and stays in view: at %i with offset %i it sits at %i, index %i', (pointerX, offset, left, index) => {
    expect(place(six(104), 'c', 150, pointerX, offset)).toEqual([left, index]);
  });

  it('stays as far out of view as it was when grabbed', () => {
    expect(place(six(60), 'a', 20, 23)).toEqual([3, 0]);
    expect(place(six(40), 'd', 300, 297)).toEqual([309, 3]);
  });

  it.each([
    [150, 100, 0],
    [33, 100, -1],
    [275, 100, 1],
    [0, 0, 0],
    [308, 312, 0],
  ])('held at %i with offset %i scrolls in direction %i', (pointerX, offset, direction) => {
    const drag = { ...startTabDrag(six(0), 'b', 150)!, pointerX };
    // `toBe` would tell the -0 at the leading end from 0.
    expect(Math.sign(edgeStep(six(offset), drag))).toBeCloseTo(direction);
  });

  it('grabbed beside an edge scrolls only once it moves toward that edge', () => {
    const drag = startTabDrag(six(100), 'b', 30)!;
    expect(edgeStep(six(100), { ...drag, pointerX: 32 })).toBe(0);
    expect(edgeStep(six(100), { ...drag, pointerX: 5 })).toBeLessThan(0);
  });
});
