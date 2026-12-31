// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startHero } from './client';
import { initialState } from './data';
import { renderChatWindow } from './view/chat';
import { renderContactsWindow } from './view/contacts';

let intersect: (isIntersecting: boolean) => void;
const resizeCallbacks = new Map<Element, () => void>();
const jonas = '[data-action="select-row"][data-id="jonas"]';
const ownBubble = '[data-bubble][data-id="lena-1488"]';

function mount({ reducedMotion = false, finePointer = false } = {}) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query.includes('reduced-motion') ? reducedMotion : finePointer && query.includes('pointer: fine'),
  }));
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(callback: (entries: { isIntersecting: boolean }[]) => void) {
        intersect = (isIntersecting) => callback([{ isIntersecting }]);
      }
      observe() {}
    },
  );
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(private callback: () => void) {}
      observe(element: Element) {
        resizeCallbacks.set(element, this.callback);
      }
    },
  );
  const state = initialState();
  document.body.innerHTML = `<main data-hero>
    <button type="button" data-hero-icon><img alt="" /><svg data-bubble-burst><line /></svg><span data-dock-badge></span></button>
    <section data-windows-frame>
      <div data-windows data-front="${state.frontWindow}">
        <div class="hero-slot" data-slot="contacts">${renderContactsWindow(state)}</div>
        <div class="hero-slot" data-slot="chat">${renderChatWindow(state)}</div>
      </div>
    </section>
  </main>`;
  const hero = document.querySelector<HTMLElement>('[data-hero]')!;
  startHero(hero);
  const $ = <T extends HTMLElement = HTMLElement>(selector: string) => hero.querySelector<T>(selector)!;
  return {
    $,
    input: $<HTMLTextAreaElement>('[data-composer-input]'),
    messageCount: () => $('[data-region="timeline"]').querySelectorAll('[data-message-id]').length,
    jonasUnread: () => hero.querySelector('[data-tab="jonas"] [data-unread]'),
    resize: (element: Element) => resizeCallbacks.get(element)!(),
  };
}

/** Gives an element the layout happy-dom does not compute. */
function layout(element: HTMLElement, rect: { left: number; top: number; width: number; height: number }, offsetWidth = rect.width) {
  element.getBoundingClientRect = () => DOMRect.fromRect({ x: rect.left, y: rect.top, width: rect.width, height: rect.height });
  Object.defineProperty(element, 'offsetWidth', { value: offsetWidth, configurable: true });
}

function type(input: HTMLTextAreaElement, text: string) {
  input.value = text;
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

function click(target: HTMLElement, init: MouseEventInit = {}) {
  target.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1, ...init }));
}

/** Whether the hero cancelled the press, keeping focus and any text selection where they were. */
function mouseDown(target: HTMLElement): boolean {
  const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
  target.dispatchEvent(down);
  return down.defaultPrevented;
}

function selectText(element: HTMLElement) {
  const range = document.createRange();
  range.selectNodeContents(element);
  getSelection()!.addRange(range);
}

function pointerDown(target: HTMLElement, pointerType: string) {
  target.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType }));
}

function press(target: HTMLElement, key: string, init: KeyboardEventInit = {}) {
  target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }));
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(document.documentElement, 'clientWidth', 'get').mockReturnValue(1440);
  vi.spyOn(document.documentElement, 'clientHeight', 'get').mockReturnValue(900);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  getSelection()!.removeAllRanges();
});

describe('the intro', () => {
  it('builds the conversation up from empty once the windows come into view', () => {
    const { messageCount } = mount();
    expect(messageCount()).toBe(0);
    intersect(true);
    vi.advanceTimersByTime(10_000);
    expect(messageCount()).toBe(4);
  });

  it('puts the caret in the input once the windows have built up, with a mouse or trackpad but not a touch screen', () => {
    const mouse = mount({ finePointer: true });
    intersect(true);
    vi.advanceTimersByTime(5000);
    expect(document.activeElement).not.toBe(mouse.input);
    vi.advanceTimersByTime(5000);
    expect(document.activeElement).toBe(mouse.input);

    const touch = mount();
    intersect(true);
    vi.advanceTimersByTime(10_000);
    expect(document.activeElement).not.toBe(touch.input);
  });

  it('leaves the caret alone when the visitor cut the intro short', () => {
    const { $, input } = mount({ finePointer: true });
    intersect(true);
    vi.advanceTimersByTime(2000);
    $('[data-region="timeline"]').click();
    expect(document.activeElement).not.toBe(input);
  });

  it('puts the caret in the input at first view under reduced motion', () => {
    const { input } = mount({ reducedMotion: true, finePointer: true });
    expect(document.activeElement).not.toBe(input);
    intersect(true);
    expect(document.activeElement).toBe(input);
  });

  it('plays nothing under reduced motion, whatever the visitor does', () => {
    const { $, input, messageCount } = mount({ reducedMotion: true });
    intersect(true);
    $('[data-slot="contacts"] [data-action="select-row"][data-id="lena"]').click();
    input.focus();
    // A draft pauses the ambient stream, so only the intro could add to the transcript.
    type(input, 'hi');
    vi.advanceTimersByTime(10_000);
    expect(messageCount()).toBe(4);
    expect($('[data-dock-badge]').textContent).toBe('3');
  });
});

describe('the Dock icon', () => {
  it('wakes the duck once the intro brings the visitor online', () => {
    const { $ } = mount();
    const face = $<HTMLImageElement>('[data-hero-icon] img');
    expect(face.srcset).toContain('/app-icon-offline-256.png');
    intersect(true);
    vi.advanceTimersByTime(300);
    expect(face.srcset).toContain('/app-icon-256.png');
  });

  it.each([
    ['away', '/app-icon-away-256.png'],
    ['xa', '/app-icon-away-256.png'],
    ['dnd', '/app-icon-dnd-256.png'],
    ['offline', '/app-icon-offline-256.png'],
  ])('shows the face for the status %s', (presence, file) => {
    const { $ } = mount({ reducedMotion: true });
    $('[data-action="status-menu"]').click();
    $(`[data-action="set-presence"][data-presence="${presence}"]`).click();
    expect($<HTMLImageElement>('[data-hero-icon] img').srcset).toContain(file);
  });

  it.each([
    ['available', '/app-icon-idle-256.png', '/app-icon-256.png'],
    ['away', '/app-icon-away-idle-256.png', '/app-icon-away-256.png'],
    ['dnd', '/app-icon-dnd-idle-256.png', '/app-icon-dnd-256.png'],
  ])('puts the duck to sleep in the status %s after a minute without input, and wakes it a second after the next', (presence, asleep, awake) => {
    const { $ } = mount({ reducedMotion: true });
    const face = $<HTMLImageElement>('[data-hero-icon] img');
    $('[data-action="status-menu"]').click();
    $(`[data-action="set-presence"][data-presence="${presence}"]`).click();
    vi.advanceTimersByTime(40_000);
    press(document.body, 'Shift');
    vi.advanceTimersByTime(59_000);
    expect(face.srcset).toContain(awake);
    vi.advanceTimersByTime(1000);
    expect(face.srcset).toContain(asleep);
    pointerDown(document.body, 'mouse');
    vi.advanceTimersByTime(900);
    expect(face.srcset).toContain(asleep);
    pointerDown(document.body, 'mouse');
    vi.advanceTimersByTime(100);
    expect(face.srcset).toContain(awake);
  });

  it('keeps the Offline face while the visitor is idle', () => {
    const { $ } = mount({ reducedMotion: true });
    $('[data-action="status-menu"]').click();
    $('[data-action="set-presence"][data-presence="offline"]').click();
    vi.advanceTimersByTime(60_000);
    expect($<HTMLImageElement>('[data-hero-icon] img').srcset).toContain('/app-icon-offline-256.png');
  });

  it.each([
    ['ran on', () => vi.advanceTimersByTime(60_000)],
    ['was frozen', () => vi.setSystemTime(Date.now() + 60_000)],
  ])('shows the duck asleep for a second when the visitor is back after a minute in which the hidden page %s', (_, passAMinute) => {
    const { $ } = mount({ reducedMotion: true });
    const face = $<HTMLImageElement>('[data-hero-icon] img');
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    document.dispatchEvent(new Event('visibilitychange'));
    passAMinute();
    hidden.mockReturnValue(false);
    document.dispatchEvent(new Event('visibilitychange'));
    vi.advanceTimersByTime(900);
    expect(face.srcset).toContain('/app-icon-idle-256.png');
    vi.advanceTimersByTime(100);
    expect(face.srcset).toContain('/app-icon-256.png');
  });

  it.each([
    ['bursts the bubble as the duck wakes up', false, true],
    ['bursts no bubble under reduced motion', true, false],
  ])('%s', (_, reducedMotion, bursts) => {
    const { $ } = mount({ reducedMotion });
    intersect(true);
    const animate = vi.spyOn(Element.prototype, 'animate');
    const drop = $('[data-bubble-burst] line');
    pointerDown(document.body, 'mouse');
    vi.advanceTimersByTime(60_000);
    expect(animate.mock.contexts).not.toContain(drop);
    pointerDown(document.body, 'mouse');
    vi.advanceTimersByTime(1000);
    expect(animate.mock.contexts.includes(drop)).toBe(bursts);
  });
});

describe('clicks', () => {
  it('shows the hint for a traffic light of the window behind and brings that window forward', () => {
    const { $ } = mount({ reducedMotion: true });
    $('[data-region="contacts-titlebar"] [data-action="hint"]').click();
    expect($('[data-windows]').dataset.front).toBe('contacts');
    expect($('[data-slot="contacts"] [role="status"]').textContent).toContain('real app');
  });

  // The window is drawn at half size: 140 px on screen for its 280 px layout. The hint stays 80 px from its edges.
  it.each([
    [160, '126px'],
    [104, '80px'],
    [230, '200px'],
  ])('places the hint for a control at %i px in the window’s unscaled coordinates, at %s', (anchorLeft, left) => {
    const { $ } = mount({ reducedMotion: true });
    layout($('[data-slot="contacts"]'), { left: 100, top: 50, width: 140, height: 235 }, 280);
    const light = $('[data-region="contacts-titlebar"] [data-action="hint"]');
    layout(light, { left: anchorLeft, top: 54, width: 6, height: 6 });
    light.click();
    const hint = $('[data-slot="contacts"] [role="status"]');
    expect(hint.style.left).toBe(left);
    expect(hint.style.top).toBe('26px');
  });

  // The chat window is drawn at half size: 250 px on screen for its 500 px layout.
  it('opens the context menu at the pointer in the window’s unscaled coordinates and keeps it on that spot of its bubble', () => {
    const { $, resize } = mount({ reducedMotion: true });
    const bubble = $(ownBubble);
    layout($('[data-region="context-menu"]'), { left: 100, top: 50, width: 250, height: 225 }, 500);
    layout(bubble, { left: 300, top: 150, width: 40, height: 20 });
    bubble.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 310, clientY: 155 }));
    const menu = $('[role="menu"][aria-label="Message"]');
    expect(menu.style.left).toBe('420px');
    expect(menu.style.top).toBe('204.5px');

    const timeline = $('[data-region="timeline"]');
    layout(bubble, { left: 300, top: 100, width: 40, height: 20 });
    timeline.dispatchEvent(new Event('scroll'));
    expect(menu.style.top).toBe('104.5px');
    layout(bubble, { left: 280, top: 100, width: 40, height: 20 });
    resize(timeline);
    expect(menu.style.left).toBe('380px');
  });

  // The window is drawn at half size here too, so 20 px past the edge are 40 px in the layout, and the margin adds 6.
  it.each([
    ['a message', ownBubble, '[role="menu"][aria-label="Message"]'],
    ['a tab', '[data-tab="marco"]', '[role="menu"][aria-label="Tab"]'],
  ])('moves the menu of %s onto the screen as it opens and when a size changes, but not when the page has scrolled', (_, selector, menu) => {
    const { $, resize } = mount({ reducedMotion: true });
    layout($('[data-region="context-menu"]'), { left: 1100, top: 600, width: 250, height: 225 }, 500);
    layout($(selector), { left: 1300, top: 800, width: 40, height: 20 });
    let bottom = 920;
    const measure = HTMLElement.prototype.getBoundingClientRect;
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      return this.matches(menu) ? DOMRect.fromRect({ x: 1410, y: bottom - 60, width: 50, height: 60 }) : measure.call(this);
    });
    $(selector).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 1310, clientY: 805 }));
    const placed = [`${420 - 46}px`, `${410 - 5.5 - 46}px`];
    expect([$(menu).style.left, $(menu).style.top]).toEqual(placed);
    bottom = 1000;
    resize($('[data-region="timeline"]'));
    expect([$(menu).style.left, $(menu).style.top]).toEqual(placed);
    vi.spyOn(document.documentElement, 'clientHeight', 'get').mockReturnValue(1100);
    window.dispatchEvent(new Event('resize'));
    expect($(menu).style.top).toBe('404.5px');
    Object.defineProperty($(menu), 'offsetHeight', { value: 80 });
    bottom = 1110;
    resize($('[data-region="timeline"]'));
    expect($(menu).style.top).toBe(`${404.5 - 26}px`);
  });

  it('closes an open menu on a click outside the hero', () => {
    const { $ } = mount({ reducedMotion: true });
    $('[data-action="status-menu"]').click();
    expect($('[role="menu"][aria-label="Status"]')).not.toBeNull();
    document.body.click();
    expect($('[role="menu"][aria-label="Status"]')).toBeNull();
  });

  // Three 90 px tabs and their gaps need 278 px: a 290 px bar fits them only if its 24 px insets are ignored.
  it('scrolls the tabs and shows the overflow menu once the tab bar is too narrow for them', () => {
    const { $, resize } = mount({ reducedMotion: true });
    const tabs = $('[data-region="tabs"]');
    expect($('[data-action="overflow-menu"]')).toBeNull();
    Object.defineProperty(tabs, 'clientWidth', { value: 290 });
    resize(tabs);
    expect($('[data-action="overflow-menu"]')).not.toBeNull();
  });
});

describe('a tab bar that scrolls', () => {
  /** Gives each tab 120 px and the strip a viewport of 236, so the three tabs end at 368 and the last offset is 132. */
  function mountScrolling() {
    vi.spyOn(HTMLElement.prototype, 'offsetLeft', 'get').mockImplementation(function (this: HTMLElement) {
      return this.dataset.tab ? [...this.parentElement!.children].indexOf(this) * 124 : 0;
    });
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) {
      return this.dataset.tab ? 120 : 236;
    });
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      return DOMRect.fromRect({ width: this.offsetWidth });
    });
    const hero = mount({ reducedMotion: true });
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (this: HTMLElement) {
      return this.getAttribute('role') === 'tablist' ? 236 : 290;
    });
    hero.resize(hero.$('[data-region="tabs"]'));
    const strip = () => hero.$('[aria-label="Conversations"]');
    const fades = () => ['leading', 'trailing'].map((edge) => strip().style.getPropertyValue(`--fade-${edge}`) === 'transparent');
    const scrollTo = (offset: number) => {
      strip().scrollLeft = offset;
      strip().dispatchEvent(new Event('scroll'));
    };
    return { ...hero, strip, fades, scrollTo };
  }

  it('fades out at the edges that hide tabs', () => {
    const { fades, scrollTo } = mountScrolling();
    expect(fades()).toEqual([false, true]);
    scrollTo(60);
    expect(fades()).toEqual([true, true]);
    scrollTo(132);
    expect(fades()).toEqual([true, false]);
  });

  it('lists the tabs out of view in the overflow menu and scrolls to the one picked', () => {
    const { $, strip } = mountScrolling();
    click($('[data-action="overflow-menu"]'));
    const listed = [...$('[role="menu"]').querySelectorAll<HTMLElement>('[role="menuitem"]')];
    expect(listed.map((item) => item.dataset.id)).toEqual(['marco', 'pond-club']);
    click(listed[1]);
    expect(strip().scrollLeft).toBe(132);
    expect($('[data-tab="pond-club"]').getAttribute('aria-selected')).toBe('true');
  });

  it('counts the unread messages of the tabs scrolled out of view on the overflow button', () => {
    const { $, scrollTo } = mountScrolling();
    const count = () => $('[data-hidden-unread]').textContent;
    const pondClub = $('[data-tab="pond-club"] [data-unread]').textContent;
    expect(count()).toBe(pondClub);
    const badge = $('[data-hidden-unread]').firstChild;
    scrollTo(1);
    expect($('[data-hidden-unread]').firstChild).toBe(badge);
    scrollTo(132);
    expect(count()).toBe('');
    scrollTo(0);
    expect(count()).toBe(pondClub);
  });

  /** Drags with the mouse from an element at 180, 56 px into Marco's tab, and clicks there as a browser does on release. */
  function drag({ $, strip }: ReturnType<typeof mountScrolling>, selector: string, to: number) {
    $('[data-region="tabs"]').setPointerCapture = () => {};
    const pointer = (type: string, clientX: number) => new PointerEvent(type, { bubbles: true, pointerId: 1, pointerType: 'mouse', clientX });
    $(selector).dispatchEvent(pointer('pointerdown', 180));
    document.dispatchEvent(pointer('pointermove', to));
    document.dispatchEvent(pointer('pointerup', to));
    click($('[data-tab="marco"] [data-action="activate-tab"]'));
    return [...strip().querySelectorAll<HTMLElement>('[data-tab]')].map((tab) => tab.dataset.tab);
  }

  it.each([
    [184, ['lena', 'marco', 'pond-club']],
    [116, ['marco', 'lena', 'pond-club']],
  ])('moves a tab dragged to %i once it passes a neighbor, without selecting it', (to, order) => {
    const hero = mountScrolling();
    expect(drag(hero, '[data-tab="marco"] [data-action="activate-tab"]', to)).toEqual(order);
    expect(hero.$('[data-tab="lena"]').getAttribute('aria-selected')).toBe('true');
  });

  it('does not drag a tab by its close button', () => {
    const hero = mountScrolling();
    expect(drag(hero, '[data-tab="marco"] [data-action="close-tab"]', 30)).toEqual(['lena', 'marco', 'pond-club']);
  });

  it('stays where it was scrolled when a tab repaints, and shows the active tab again when it is picked', () => {
    const { $, strip, scrollTo } = mountScrolling();
    scrollTo(100);
    click($('[data-action="overflow-menu"]'));
    expect(strip().scrollLeft).toBe(100);
    click($('[data-tab="lena"] [data-action="activate-tab"]'));
    expect(strip().scrollLeft).toBe(0);
  });
});

describe('the menu of a tab', () => {
  const marco = '[data-tab="marco"] [data-action="activate-tab"]';
  const menu = '[role="menu"][aria-label="Tab"]';
  const tabs = ($: ReturnType<typeof mount>['$']) =>
    [...$('[aria-label="Conversations"]').querySelectorAll<HTMLElement>('[data-tab]')].map((tab) => tab.dataset.tab);

  it.each([
    ['close-tab', '', ['lena', 'pond-club']],
    ['move-tab', '[data-index="0"]', ['marco', 'lena', 'pond-club']],
    ['move-tab', '[data-index="2"]', ['lena', 'pond-club', 'marco']],
  ])('opens on a right-click and does %s%s without selecting the tab', (action, index, expected) => {
    const { $ } = mount({ reducedMotion: true });
    const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    $(marco).dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    click($(`${menu} [data-action="${action}"]${index}`));
    expect(tabs($)).toEqual(expected);
    expect($(menu)).toBeNull();
    expect($('[data-tab="lena"]').getAttribute('aria-selected')).toBe('true');
  });

  it('opens on a long press, and lifting the finger clicks nothing', () => {
    const { $ } = mount({ reducedMotion: true });
    /** Whether the hero keeps the browser from turning the touch into a click. */
    const touch = (duration: number) => {
      pointerDown($(marco), 'touch');
      vi.advanceTimersByTime(duration);
      const end = new Event('touchend', { bubbles: true, cancelable: true });
      $(marco).dispatchEvent(end);
      $(marco).dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerType: 'touch' }));
      return end.defaultPrevented;
    };
    expect(touch(100)).toBe(false);
    expect($(menu)).toBeNull();
    expect(touch(500)).toBe(true);
    expect($(menu)).not.toBeNull();
    expect(touch(100)).toBe(false);
  });
});

describe('windows', () => {
  it('selects a contact on a click, keeping Contacts key, and opens its chat on a double-click', () => {
    const { $ } = mount({ reducedMotion: true });
    click($(jonas));
    expect($('[data-windows]').dataset.front).toBe('contacts');
    expect($(jonas).getAttribute('aria-pressed')).toBe('true');
    expect($('[data-tab="jonas"]')).toBeNull();
    click($(jonas), { detail: 2 });
    expect($('[data-windows]').dataset.front).toBe('chat');
    expect($('[data-tab="jonas"]')).not.toBeNull();
  });

  it('deselects the selected contact on a Command-click, and selects another', () => {
    const { $ } = mount({ reducedMotion: true });
    const lena = '[data-action="select-row"][data-id="lena"]';
    click($(lena), { metaKey: true });
    expect($(lena).getAttribute('aria-pressed')).toBe('false');
    click($(jonas), { metaKey: true });
    expect($(jonas).getAttribute('aria-pressed')).toBe('true');
  });

  it('keeps a focused row focused when selecting it repaints the roster', () => {
    const { $ } = mount({ reducedMotion: true });
    $(jonas).focus();
    click($(jonas));
    expect(document.activeElement).toBe($(jonas));
  });

  it('moves the selection with the arrow keys and opens it with Return while Contacts is key', () => {
    const { $ } = mount({ reducedMotion: true });
    intersect(true);
    click($(jonas));
    press(document.body, 'ArrowDown');
    expect($('[data-action="select-row"][data-id="lena"]').getAttribute('aria-pressed')).toBe('true');
    press(document.body, 'Enter');
    expect($('[data-windows]').dataset.front).toBe('chat');
    expect($('[data-tab="lena"]').getAttribute('aria-selected')).toBe('true');
  });

  it('keeps a transcript selection when the mouse goes down in Contacts or on the chat window’s chrome', () => {
    const { $ } = mount({ reducedMotion: true });
    expect(mouseDown($(jonas))).toBe(false);
    const bubble = $('[data-region="timeline"] [data-bubble]');
    pointerDown(bubble, 'mouse');
    selectText(bubble);
    expect(mouseDown($(jonas))).toBe(true);
    pointerDown($(jonas), 'mouse');
    expect(bubble.classList.contains('select-text')).toBe(true);
    pointerDown($('[data-region="chat-titlebar"]'), 'mouse');
    expect(bubble.classList.contains('select-text')).toBe(true);
  });

  it('leaves Return on a focused row to the row, and the arrow keys to the page once a click lands outside the windows', () => {
    const { $ } = mount({ reducedMotion: true });
    intersect(true);
    click($(jonas));
    const lena = $('[data-action="select-row"][data-id="lena"]');
    lena.focus();
    const enter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    lena.dispatchEvent(enter);
    expect(enter.defaultPrevented).toBe(false);
    lena.blur();
    $('[data-windows-frame]').click();
    press(document.body, 'ArrowDown');
    expect($(jonas).getAttribute('aria-pressed')).toBe('true');
  });

  it('keeps the transcript where the visitor scrolled it when the key window changes', () => {
    const { $ } = mount({ reducedMotion: true });
    const timeline = $('[data-region="timeline"]');
    timeline.scrollTop = -300;
    $('[data-region="contacts-titlebar"]').click();
    expect($('[data-windows]').dataset.front).toBe('contacts');
    expect(timeline.scrollTop).toBe(-300);
  });

  it('opens a chat on a tap', () => {
    const { $ } = mount({ reducedMotion: true });
    pointerDown($(jonas), 'touch');
    click($(jonas));
    expect($('[data-windows]').dataset.front).toBe('chat');
    expect($('[data-tab="jonas"]')).not.toBeNull();
  });

  it('closes the chat window, blurring its input, and brings it back with its tabs', () => {
    const { $, input } = mount({ reducedMotion: true });
    input.focus();
    $('[data-action="close-chat-window"]').click();
    expect($('[data-slot="chat"]').hidden).toBe(true);
    expect($('[data-windows]').dataset.front).toBe('contacts');
    expect(document.activeElement).not.toBe(input);
    click($(jonas), { detail: 2 });
    expect($('[data-slot="chat"]').hidden).toBe(false);
    expect($('[data-tab="lena"]')).not.toBeNull();
  });
});

describe('the transcript', () => {
  it('lets only the pressed bubble take a text selection', () => {
    const { $ } = mount({ reducedMotion: true });
    const [first, second] = $('[data-region="timeline"]').querySelectorAll<HTMLElement>('[data-bubble]');
    pointerDown(first, 'mouse');
    pointerDown(second, 'mouse');
    expect(first.classList.contains('select-text')).toBe(false);
    expect(second.classList.contains('select-text')).toBe(true);
  });

  it('keeps an unchanged message’s nodes, and its bubble selectable, when the transcript repaints', () => {
    const { $, input } = mount({ reducedMotion: true });
    const bubble = $('[data-region="timeline"] [data-bubble]');
    pointerDown(bubble, 'mouse');
    type(input, 'hi');
    press(input, 'Enter');
    vi.advanceTimersByTime(600);
    expect($('[data-region="timeline"] [data-bubble]')).toBe(bubble);
    expect(bubble.classList.contains('select-text')).toBe(true);
  });
});

describe('the Contacts window', () => {
  const work = '[data-action="toggle-group"][data-id="work"]';
  const resizeTime = (slot: HTMLElement) => parseFloat(slot.style.getPropertyValue('--contacts-resize-time'));

  /**
   * Stands in for two things happy-dom lacks. One is Chromium's `getAnimations()`, which returns only running
   * animations and skips detached elements. The other is a height for the Work rows: 80 px at rest, `reached` while
   * they slide, none once detached.
   */
  function motion() {
    const animate = vi.spyOn(Element.prototype, 'animate');
    const getAnimations = Element.prototype.getAnimations;
    vi.spyOn(Element.prototype, 'getAnimations').mockImplementation(function (this: Element) {
      return this.isConnected ? getAnimations.call(this).filter((animation) => animation.playState === 'running') : [];
    });
    const heights = { reached: 80 };
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) {
      if (!this.isConnected || !this.matches('[data-group-rows]')) return 0;
      return this.getAnimations().length > 0 ? heights.reached : 80;
    });
    const animations = (selector: string) =>
      animate.mock.results.flatMap(({ value }, index) => {
        const target = animate.mock.contexts[index] as HTMLElement;
        if (!target.matches(selector)) return [];
        const [keyframes, options] = animate.mock.calls[index] as [Keyframe[], KeyframeAnimationOptions];
        // happy-dom leaves a cancelled animation's `finished` rejection unhandled; browsers mark it handled.
        (value as Animation).finished.catch(() => {});
        return [{ target, animation: value as Animation, keyframes, duration: options.duration as number, easing: options.easing }];
      });
    return { heights, slides: () => animations('[data-group-rows]'), turns: () => animations('[data-chevron]') };
  }

  it('fits its height to the expanded groups and slides the collapsing rows up into their header', () => {
    const { slides, turns } = motion();
    const { $ } = mount();
    const slot = $('[data-slot="contacts"]');
    expect(slot.style.getPropertyValue('--contacts-window-h')).toBe('395px');
    $(work).click();
    expect(slot.style.getPropertyValue('--contacts-window-h')).toBe('315px');
    expect($(work).getAttribute('aria-expanded')).toBe('false');

    // 0.2 s per 150 pt, for the window's transition and the slide alike.
    const [slide] = slides();
    expect(resizeTime(slot)).toBeCloseTo(0.1067, 4);
    expect(slide.duration).toBeCloseTo(106.67, 2);
    expect(slide.easing).toBe('ease-in-out');
    expect(slide.keyframes).toEqual([{ height: '80px' }, { height: '0px' }]);
    expect(slide.target.inert).toBe(true);
    expect(slide.target.previousElementSibling).toBe($(work));
    expect(slide.target.style.overflow).toBe('hidden');
    // Tailwind's rotate-90 sets `rotate`, so the chevron's turn animates that property: a `transform` would add to it.
    expect(turns()[0].keyframes).toEqual([{ rotate: '90deg' }, { rotate: '0deg' }]);

    slide.animation.finish();
    expect($('[data-group-rows="work"]')).toBeNull();
  });

  it('slides an expanding group’s rows down out of their header, then leaves them as rendered', () => {
    const { heights, slides, turns } = motion();
    const { $ } = mount();
    $(work).click();
    slides()[0].animation.finish();
    $(work).click();
    const slide = slides()[1];
    expect(slide.keyframes).toEqual([{ height: '0px' }, { height: '80px' }]);
    expect(slide.target).toBe($('[data-group-rows="work"]'));
    expect(slide.target.style.overflow).toBe('hidden');
    expect(turns()[1].keyframes).toEqual([{ rotate: '0deg' }, { rotate: '90deg' }]);

    slide.animation.finish();
    expect(slide.target.isConnected).toBe(true);
    expect(slide.target.getAttribute('style')).toBeNull();

    // At rest again, the rows collapse from their full height, whatever the finished slide passed through.
    heights.reached = 50;
    $(work).click();
    expect(slides()[2].keyframes).toEqual([{ height: '80px' }, { height: '0px' }]);
  });

  // The repaint detaches the sliding rows before the next slide starts, so the old slide has to be cancelled through
  // its animation. Left running, it would finish first and strip the styles of the rows sliding again.
  it('continues an interrupted slide from the height it reached, at the pace of the distance left', () => {
    const { heights, slides } = motion();
    const { $ } = mount();
    const slot = $('[data-slot="contacts"]');
    $(work).click();
    slides()[0].animation.finish();

    $(work).click();
    const expanding = slides()[1];
    heights.reached = 50;
    $(work).click();
    const collapsing = slides()[2];
    expect(expanding.animation.playState).toBe('idle');
    expect(collapsing.target).toBe(expanding.target);
    expect(collapsing.keyframes).toEqual([{ height: '50px' }, { height: '0px' }]);
    expect(collapsing.duration).toBeCloseTo(66.67, 2);
    expect(collapsing.target.style.overflow).toBe('hidden');
    expect(slot.style.getPropertyValue('--contacts-window-h')).toBe('315px');

    heights.reached = 20;
    $(work).click();
    const [, , , again] = slides();
    expect(collapsing.animation.playState).toBe('idle');
    expect(again.keyframes).toEqual([{ height: '20px' }, { height: '80px' }]);
    expect(again.duration).toBeCloseTo(80, 2);
    again.animation.finish();
    expect(again.target.getAttribute('style')).toBeNull();
    expect(document.querySelectorAll('[data-group-rows="work"]')).toHaveLength(1);
  });

  it('starts from the rows in the list when another repaint dropped the sliding ones', () => {
    const { heights, slides } = motion();
    const { $ } = mount();
    $(work).click();
    slides()[0].animation.finish();
    $(work).click();
    heights.reached = 50;
    $(jonas).click();
    expect(slides()[1].target.isConnected).toBe(false);

    $(work).click();
    expect(slides()[2].keyframes).toEqual([{ height: '80px' }, { height: '0px' }]);
  });

  it('resizes without sliding under reduced motion', () => {
    const { slides, turns } = motion();
    const { $ } = mount({ reducedMotion: true });
    const slot = $('[data-slot="contacts"]');
    $(work).click();
    expect(slot.style.getPropertyValue('--contacts-window-h')).toBe('315px');
    expect($('[data-group-rows="work"]')).toBeNull();
    $(work).click();
    expect(slot.style.getPropertyValue('--contacts-window-h')).toBe('395px');
    expect($('[data-group-rows="work"]').getAttribute('style')).toBeNull();
    expect([...slides(), ...turns()]).toEqual([]);
  });
});

describe('the composer', () => {
  it('enables Send only while the draft has text', () => {
    const { $, input } = mount({ reducedMotion: true });
    const send = $<HTMLButtonElement>('[data-action="send"]');
    expect(send.disabled).toBe(true);
    type(input, 'hi');
    expect(send.disabled).toBe(false);
    type(input, '  ');
    expect(send.disabled).toBe(true);
  });

  it('keeps the newest message in view when the timeline resizes, and a visitor who scrolled up where they are', () => {
    const { $, resize } = mount({ reducedMotion: true });
    const timeline = $('[data-region="timeline"]');
    // Moved by the resize itself, whose scroll event comes only after the observer.
    timeline.scrollTop = -20;
    resize(timeline);
    expect(timeline.scrollTop).toBe(0);
    timeline.scrollTop = -300;
    timeline.dispatchEvent(new Event('scroll'));
    resize(timeline);
    expect(timeline.scrollTop).toBe(-300);
  });

  it('keeps the newest message in view when one is sent', () => {
    const { $, input } = mount({ reducedMotion: true });
    const timeline = $('[data-region="timeline"]');
    timeline.scrollTop = -300;
    type(input, 'hi');
    press(input, 'Enter');
    expect(timeline.scrollTop).toBe(0);
  });

  it('sends on Return, but not on Shift-Return or while an IME composes', () => {
    const { input, messageCount } = mount({ reducedMotion: true });
    type(input, 'hi');
    press(input, 'Enter', { shiftKey: true });
    press(input, 'Enter', { isComposing: true });
    expect(messageCount()).toBe(4);
    press(input, 'Enter');
    expect(messageCount()).toBe(5);
    expect(input.value).toBe('');
  });

  it('takes focus when a tab is clicked, but not on a touch screen', () => {
    const tab = '[data-action="activate-tab"][data-id="marco"]';
    const mouse = mount({ reducedMotion: true, finePointer: true });
    click(mouse.$(tab));
    expect(document.activeElement).toBe(mouse.input);

    const touch = mount({ reducedMotion: true });
    click(touch.$(tab));
    expect(touch.$('[data-tab="marco"]').getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).not.toBe(touch.input);
  });

  it('keeps the caret through a press on the chat window’s buttons and chrome, but not in the transcript', () => {
    const { $, input } = mount({ reducedMotion: true });
    expect(mouseDown($('[data-slot="chat"] [data-hint-anchor="info"]'))).toBe(true);
    expect(mouseDown($('[data-action="close-tab"][data-id="marco"]'))).toBe(true);
    expect(mouseDown($('[data-region="chat-titlebar"]'))).toBe(true);
    expect(mouseDown(input)).toBe(false);
    expect(mouseDown($('[data-region="timeline"] [data-bubble]'))).toBe(false);
  });

  it('takes focus back when a click makes the chat window key, but not for a click in the transcript or on a touch screen', () => {
    const mouse = mount({ reducedMotion: true, finePointer: true });
    click(mouse.$(jonas));
    click(mouse.$('[data-region="timeline"]'));
    expect(document.activeElement).not.toBe(mouse.input);
    click(mouse.$(jonas));
    click(mouse.$('[data-region="chat-titlebar"]'));
    expect(document.activeElement).toBe(mouse.input);

    const touch = mount({ reducedMotion: true });
    click(touch.$(jonas));
    click(touch.$('[data-region="chat-titlebar"]'));
    expect(touch.$('[data-windows]').dataset.front).toBe('chat');
    expect(document.activeElement).not.toBe(touch.input);
  });

  it('takes focus back when a click comes back to the chat window from the rest of the page, but not within the window', () => {
    const { $, input } = mount({ reducedMotion: true, finePointer: true });
    const titlebar = $('[data-region="chat-titlebar"]');
    click(titlebar);
    input.blur();
    click(titlebar);
    expect(document.activeElement).not.toBe(input);
    click(document.body);
    click(titlebar);
    expect(document.activeElement).toBe(input);
  });

  it('leaves the keyboard to a transcript selection when a click makes the chat window key', () => {
    const { $, input } = mount({ reducedMotion: true, finePointer: true });
    click($(jonas));
    selectText($('[data-region="timeline"] [data-bubble]'));
    click($('[data-region="chat-titlebar"]'));
    expect($('[data-windows]').dataset.front).toBe('chat');
    expect(document.activeElement).not.toBe(input);
  });
});

describe('editing a message', () => {
  const editor = () => document.querySelector<HTMLTextAreaElement>('[data-edit-input]');

  function startEdit($: ReturnType<typeof mount>['$']) {
    $(ownBubble).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    click($('[data-action="start-edit"]'));
  }

  it('opens the bubble’s editor with the caret at the end and leaves the draft in the composer', () => {
    const { $, input } = mount({ reducedMotion: true, finePointer: true });
    type(input, 'On my way');
    startEdit($);
    expect(document.activeElement).toBe(editor());
    expect(editor()!.selectionStart).toBe(editor()!.value.length);
    expect(input.value).toBe('On my way');
  });

  it('saves on Return and gives the composer the keyboard back', () => {
    const { $, input } = mount({ reducedMotion: true, finePointer: true });
    const ownId = $(ownBubble).dataset.id!;
    startEdit($);
    type(editor()!, 'See you at six!');
    press(editor()!, 'Enter');
    expect(editor()).toBeNull();
    expect($(`[data-bubble][data-id="${ownId}"] [data-body]`).textContent).toBe('See you at six!');
    expect(document.activeElement).toBe(input);
  });

  it('cancels on Escape and with ✕, keeping the message as it was', () => {
    const { $, input } = mount({ reducedMotion: true, finePointer: true });
    const ownId = $(ownBubble).dataset.id!;
    const body = $(`[data-bubble][data-id="${ownId}"] [data-body]`).textContent;
    startEdit($);
    type(editor()!, 'changed');
    press(editor()!, 'Escape');
    expect(editor()).toBeNull();
    expect(document.activeElement).toBe(input);
    startEdit($);
    click($('[data-action="cancel-edit"]'));
    expect(editor()).toBeNull();
    expect($(`[data-bubble][data-id="${ownId}"] [data-body]`).textContent).toBe(body);
  });

  it('opens the newest own message on ↑ in an empty composer', () => {
    const { input } = mount({ reducedMotion: true, finePointer: true });
    type(input, 'hi');
    press(input, 'Enter');
    press(input, 'ArrowUp');
    expect(editor()!.value).toBe('hi');
    expect(document.activeElement).toBe(editor());
  });

  it('leaves the transcript where it is while the edit is opened, typed in and closed', () => {
    const { $ } = mount({ reducedMotion: true });
    const timeline = $('[data-region="timeline"]');
    timeline.scrollTop = -50;
    startEdit($);
    type(editor()!, 'See you at six!');
    click($('[data-action="save-edit"]'));
    expect(timeline.scrollTop).toBe(-50);
  });

  it('still shows the newest message of a tab switched to or from one with an open edit', () => {
    const { $ } = mount({ reducedMotion: true });
    const timeline = $('[data-region="timeline"]');
    startEdit($);
    timeline.scrollTop = -50;
    click($('[data-action="activate-tab"][data-id="marco"]'));
    expect(timeline.scrollTop).toBe(0);
    timeline.scrollTop = -50;
    click($('[data-action="activate-tab"][data-id="lena"]'));
    expect(timeline.scrollTop).toBe(0);
  });
});

describe('reacting and replying', () => {
  const at = (messageId: string, action: string) => `[data-message-id="${messageId}"] [data-action="${action}"]`;
  const popover = () => document.querySelector<HTMLElement>('[data-popover]');
  const chips = ($: ReturnType<typeof mount>['$'], messageId: string) =>
    [...$(`[data-message-id="${messageId}"]`).querySelectorAll('[data-action="toggle-reaction"]')].map((chip) => chip.textContent);

  /** A click as the keyboard makes one, on a control that has the focus. */
  function pressControl(control: HTMLElement) {
    control.focus();
    click(control, { detail: 0 });
  }

  it('adds an emoji from the picker, closes it, and takes the emoji back on its chip', () => {
    const { $ } = mount({ reducedMotion: true });
    click($(at('lena-1580', 'open-picker')));
    expect(popover()!.dataset.popover).toBe('picker');
    click($('[data-action="pick-emoji"][data-emoji="😂"]'));
    expect(popover()).toBeNull();
    expect(chips($, 'lena-1580')).toEqual(['😂']);
    click($(at('lena-1580', 'toggle-reaction')));
    expect(chips($, 'lena-1580')).toEqual([]);
  });

  it('closes the picker on a second click on React, a click elsewhere and Escape', () => {
    const { $ } = mount({ reducedMotion: true });
    const react = () => click($(at('lena-1580', 'open-picker')));
    react();
    react();
    expect(popover()).toBeNull();
    react();
    click($('[data-region="chat-header"]'));
    expect(popover()).toBeNull();
    react();
    press($('[data-popover]'), 'Escape');
    expect(popover()).toBeNull();
  });

  it('goes on to the emoji panel, and rains ducks for a duck', () => {
    const { $ } = mount();
    intersect(true);
    vi.advanceTimersByTime(10_000);
    click($(at('lena-1580', 'open-picker')));
    click($('[data-action="more-emoji"]'));
    expect(popover()!.dataset.popover).toBe('panel');
    click($('[data-action="pick-emoji"][data-emoji="🦆"]'));
    expect(chips($, 'lena-1580')).toEqual(['🦆']);
    expect(document.querySelectorAll('.emoji-drop').length).toBeGreaterThan(0);
  });

  it('keeps the list of all reactions open through its clicks', () => {
    const { $ } = mount({ reducedMotion: true });
    for (const emoji of ['👍', '❤️', '😂', '😮', '😢', '🎉']) {
      click($(at('lena-1580', 'open-picker')));
      click($(`[data-action="pick-emoji"][data-emoji="${emoji}"]`));
    }
    expect($(at('lena-1580', 'list-reactions')).textContent).toBe('+1');
    click($(at('lena-1580', 'list-reactions')));
    const listed = () => popover()!.querySelectorAll('[data-action="toggle-reaction"]');
    click(listed()[0] as HTMLElement);
    click(listed()[1] as HTMLElement);
    expect(listed()).toHaveLength(6);
    expect(listed()[0].getAttribute('aria-pressed')).toBe('false');
    expect(chips($, 'lena-1580')).toEqual(['😂', '😮', '😢', '🎉']);
  });

  it('leaves the transcript where the visitor scrolled it when a reaction comes or goes', () => {
    const { $ } = mount({ reducedMotion: true });
    const timeline = $('[data-region="timeline"]');
    timeline.scrollTop = -50;
    click($(at('lena-1488', 'toggle-reaction')));
    expect(chips($, 'lena-1488')).toEqual(['❤️2']);
    expect(timeline.scrollTop).toBe(-50);
  });

  it('shows a message’s bar on a tap, hides it on the next, and does neither for a mouse', () => {
    const { $ } = mount({ reducedMotion: true });
    const bubble = () => $('[data-bubble][data-id="lena-1580"]');
    const barShows = () => !$('[data-message-id="lena-1580"] [data-bar]').classList.contains('opacity-0');
    click(bubble());
    expect(barShows()).toBe(false);
    pointerDown(bubble(), 'touch');
    click(bubble());
    expect(barShows()).toBe(true);
    click(bubble());
    expect(barShows()).toBe(false);
  });

  it('opens the picker from the menu, which has Edit and Retract only for the visitor’s own messages', () => {
    const { $ } = mount({ reducedMotion: true });
    const items = () => [...document.querySelectorAll('[aria-label="Message"] [role="menuitem"]')].map((item) => item.textContent);
    $('[data-bubble][data-id="lena-1580"]').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    expect(items()).toEqual(['Copy', 'Reply', 'React…']);
    click($('[role="menu"] [data-action="open-picker"]'));
    expect(items()).toEqual([]);
    expect(popover()!.dataset.anchor).toBe('lena-1580');
    click($(at('lena-1488', 'bar-menu')));
    expect(popover()).toBeNull();
    expect(items()).toEqual(['Copy', 'Edit', 'Retract']);
  });

  it('takes the keyboard into the picker and back to React, and from bar to bar', () => {
    const { $ } = mount({ reducedMotion: true, finePointer: true });
    const react = $(at('lena-1375', 'open-picker'));
    pressControl(react);
    const first = document.activeElement as HTMLElement;
    expect(first.dataset).toMatchObject({ action: 'pick-emoji', id: 'lena-1375', emoji: '👍' });
    press(first, 'ArrowRight');
    expect((document.activeElement as HTMLElement).dataset.emoji).toBe('❤️');
    pressControl(document.activeElement as HTMLElement);
    expect(chips($, 'lena-1375')).toEqual(['❤️']);
    expect((document.activeElement as HTMLElement).dataset).toMatchObject({ action: 'open-picker', id: 'lena-1375' });
    press(document.activeElement as HTMLElement, 'ArrowUp');
    expect((document.activeElement as HTMLElement).dataset).toMatchObject({ action: 'open-picker', id: 'lena-1452' });
  });

  it('gives the focus back to the button in the bar on Escape, but not once the focus has gone elsewhere', () => {
    const { $, input } = mount({ reducedMotion: true, finePointer: true });
    pressControl($(at('lena-1375', 'open-picker')));
    press(document.activeElement as HTMLElement, 'Escape');
    expect(popover()).toBeNull();
    expect((document.activeElement as HTMLElement).dataset).toMatchObject({ action: 'open-picker', id: 'lena-1375' });
    pressControl($(at('lena-1375', 'open-picker')));
    input.focus();
    click(input);
    expect(popover()).toBeNull();
    press(input, 'Escape');
    expect(document.activeElement).toBe(input);
  });

  it('leaves the caret in the composer when Escape cancels an edit opened from the bar’s menu with the keyboard', () => {
    const { $, input } = mount({ reducedMotion: true, finePointer: true });
    pressControl($(at('lena-1375', 'bar-menu')));
    pressControl($('[role="menu"] [data-action="start-edit"]'));
    press(document.activeElement as HTMLElement, 'Escape');
    expect(document.querySelector('[data-edit-input]')).toBeNull();
    expect(document.activeElement).toBe(input);
  });

  it('goes from the picker to the list of all reactions of the same message in one click on +N', () => {
    const { $ } = mount({ reducedMotion: true });
    for (const emoji of ['👍', '❤️', '😂', '😮', '😢', '🎉']) {
      click($(at('lena-1580', 'open-picker')));
      click($(`[data-action="pick-emoji"][data-emoji="${emoji}"]`));
    }
    click($(at('lena-1580', 'open-picker')));
    click($(at('lena-1580', 'list-reactions')));
    expect(popover()!.dataset.popover).toBe('reactions');
    click($(at('lena-1580', 'list-reactions')));
    expect(popover()).toBeNull();
  });

  it('places the picker at the bubble while an open edit hides the bars', () => {
    const { $ } = mount({ reducedMotion: true });
    vi.spyOn(document.documentElement, 'clientWidth', 'get').mockReturnValue(1000);
    $(ownBubble).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    click($('[role="menu"] [data-action="start-edit"]'));
    const bubble = $('[data-bubble][data-id="lena-1580"]');
    layout($('[data-region="popover"]'), { left: 0, top: 0, width: 500, height: 600 });
    layout(bubble, { left: 100, top: 300, width: 200, height: 50 });
    bubble.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    click($('[role="menu"] [data-action="open-picker"]'));
    expect(popover()!.style).toMatchObject({ left: '200px', top: '287.5px' });
  });

  it('replies with a quote, with the caret in the composer, until Escape drops it', () => {
    const { $, input } = mount({ reducedMotion: true, finePointer: true });
    const bar = () => document.querySelector('[data-reply-bar]');
    click($(at('lena-1452', 'start-reply')));
    expect(bar()!.textContent).toContain('Replying to Lena Fischer');
    expect(document.activeElement).toBe(input);
    press(input, 'Escape');
    expect(bar()).toBeNull();
    click($(at('lena-1375', 'start-reply')));
    expect(bar()!.textContent).toContain('Replying to yourself');
    type(input, 'really');
    press(input, 'Enter');
    expect(bar()).toBeNull();
    const quotes = document.querySelectorAll('[data-quote]');
    expect(quotes).toHaveLength(1);
    expect(quotes[0].textContent).toMatch(/You\s+See you there!/);
  });
});

describe('the ambient stream', () => {
  // At a roll of 0.6, events come 9.2 s apart, and the story's second line is Jonas's.
  beforeEach(() => vi.spyOn(Math, 'random').mockReturnValue(0.6));

  it('brings background messages while the visitor is online', () => {
    const { jonasUnread } = mount({ reducedMotion: true });
    vi.advanceTimersByTime(20_000);
    expect(jonasUnread()).not.toBeNull();
  });

  it('pauses while the visitor drafts a message, not merely while the input has focus', () => {
    const { input, jonasUnread } = mount({ reducedMotion: true });
    input.focus();
    type(input, 'hel');
    vi.advanceTimersByTime(60_000);
    expect(jonasUnread()).toBeNull();
    type(input, '');
    vi.advanceTimersByTime(20_000);
    expect(jonasUnread()).not.toBeNull();
  });

  it('pauses while the visitor is offline', () => {
    const { $, jonasUnread } = mount({ reducedMotion: true });
    $('[data-action="status-menu"]').click();
    $('[data-action="set-presence"][data-presence="offline"]').click();
    vi.advanceTimersByTime(60_000);
    expect(jonasUnread()).toBeNull();
  });
});
