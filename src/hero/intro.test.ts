import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FIXTURE_NOW, initialState } from './data';
import { createEngine } from './engine';
import { createIntro, introState } from './intro';
import { createStore } from './store';
import { createTimers } from './timers';

function setup() {
  const target = initialState(FIXTURE_NOW);
  const store = createStore(introState(target));
  const timers = createTimers();
  const engine = createEngine(store, timers, { now: () => FIXTURE_NOW });
  const onDone = vi.fn();
  return { target, store, onDone, intro: createIntro(engine, timers, target, onDone) };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('createIntro', () => {
  it('builds up to the full hero', () => {
    const { target, store, onDone, intro } = setup();
    expect(store.getState().conversations.lena.messages).toHaveLength(0);
    intro.start();
    vi.runAllTimers();
    expect(store.getState()).toEqual(target);
    expect(onDone).toHaveBeenCalledExactlyOnceWith(true);
  });

  it('jumps to the full hero when skipped midway, leaving nothing scheduled', () => {
    const { target, store, onDone, intro } = setup();
    intro.start();
    vi.advanceTimersByTime(2500);
    intro.skip();
    expect(store.getState()).toEqual(target);
    expect(onDone).toHaveBeenCalledExactlyOnceWith(false);
    expect(vi.getTimerCount()).toBe(0);
  });
});
