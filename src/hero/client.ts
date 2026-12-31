import { appIconSources, sleepsWhenIdle } from '../lib/appIcon';
import { initialState } from './data';
import { createEngine } from './engine';
import { createIntro, introState } from './intro';
import { morph } from './morph';
import { type AnchorPoint, layerScale, contextMenuSizes, placeContextMenu, placePopover, pointIn, shiftOntoScreen } from './placement';
import { isListingAt, isPickingAt } from './reactions';
import { createAmbient } from './scheduler';
import { createStore } from './store';
import { TAB_BAR_INSET } from './tabs';
import { createTabStrip } from './tabStrip';
import { createTimers } from './timers';
import type { HeroState, HeroWindow, Presence } from './types';
import { renderChatHeader, renderContextMenu, renderHiddenUnread, renderTabs, renderTimeline } from './view/chat';
import { renderTitlebar } from './view/chrome';
import { SELECTABLE_PRESENCES, contactsWindowHeight, renderContactsList, renderStatusHeader, renderStatusMenu } from './view/contacts';
import { renderPopover, renderReplyBar } from './view/reactions';
import { activeConversation, composerView, messageMenuAt, totalUnread } from './view/shared';
import { tw } from './view/tw';

const REGIONS: [name: string, render: (state: HeroState) => string][] = [
  ['contacts-titlebar', (s) => renderTitlebar(s, 'contacts')],
  ['status', renderStatusHeader],
  ['status-menu', renderStatusMenu],
  ['contacts-list', renderContactsList],
  ['chat-titlebar', (s) => renderTitlebar(s, 'chat')],
  ['chat-header', renderChatHeader],
  ['timeline', renderTimeline],
  ['reply-bar', renderReplyBar],
  ['tabs', renderTabs],
  ['context-menu', renderContextMenu],
  ['popover', renderPopover],
];

const LONG_PRESS_MS = 500;

/** How long the visitor gives no input before the duck falls asleep. Ducko waits five minutes. */
const IDLE_AFTER_MS = 60_000;

/** How long the duck sleeps on once the visitor is back, so they see it. Ducko looks for the user's return every second. */
const WAKE_AFTER_MS = 1000;

/**
 * Ducko's `BubblePop`: each drop flies outward and shrinks to nothing, over its 8 frames of 40 ms. The first dash is the
 * drops' length in `DockIcon.astro`.
 */
const BUBBLE_BURST: Keyframe[] = [
  { opacity: 1, transform: 'translateX(0)', strokeDasharray: '55 100' },
  { opacity: 1, transform: 'translateX(60px)', strokeDasharray: '0 100' },
];
const BUBBLE_BURST_MS = 320;

const EDITOR = '[data-edit-input]';

/** Controls that close what they opened on a second click. The click handler must not close it for them first, or they would open it again. */
const TOGGLES = ['status-menu', 'overflow-menu', 'open-picker', 'bar-menu', 'list-reactions'];

/** AppKit's `animationResizeTime`: 0.2 s per 150 pt, the duration Ducko gives the Contacts window's resize and the rows sliding with it. */
function resizeTime(delta: number): number {
  return (0.2 * Math.abs(delta)) / 150;
}

/** What tells a control apart from the others in its region. */
interface ControlData {
  action?: string;
  id?: string;
  emoji?: string;
}

interface HintPlacement {
  slot: HTMLElement;
  anchorId: string;
  left: number;
  top: number;
}

export function startHero(hero: HTMLElement) {
  const { timeZone } = Intl.DateTimeFormat().resolvedOptions();
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const finePointer = matchMedia('(pointer: fine)');
  const target = initialState(Date.now(), { locale: navigator.language, timeZone });
  const store = createStore(reducedMotion.matches ? target : introState(target));
  const timers = createTimers();
  const engine = createEngine(store, timers);
  const ambient = createAmbient(engine, timers);
  const intro = reducedMotion.matches
    ? null
    : createIntro(engine, timers, target, (playedOut) => {
        ambient.setPaused('intro', false);
        if (playedOut) focusComposerOnFirstView();
      });
  if (intro) ambient.setPaused('intro', true);

  const $ = <T extends HTMLElement>(selector: string) => hero.querySelector<T>(selector)!;
  const frame = $('[data-windows-frame]');
  const dockIcon = $('[data-hero-icon]');
  const dockFace = $<HTMLImageElement>('[data-hero-icon] img');
  const dockBadge = $('[data-dock-badge]');
  const deck = $('[data-windows]');
  const contactsSlot = $('[data-slot="contacts"]');
  const chatSlot = $('[data-slot="chat"]');
  const input = $<HTMLTextAreaElement>('[data-composer-input]');
  const sendButton = $<HTMLButtonElement>('[data-action="send"]');
  const conversationView = $('[data-view="conversation"]');
  const emptyView = $('[data-view="empty"]');
  const regions = new Map(REGIONS.map(([name]) => [name, $(`[data-region="${name}"]`)]));
  const timeline = regions.get('timeline')!;
  const tabStrip = createTabStrip(regions.get('tabs')!, {
    reducedMotion: () => reducedMotion.matches,
    moveTab: engine.moveTab,
    onDragStart: takeKeyByDrag,
    renderHiddenUnread: (hidden) => renderHiddenUnread(store.getState(), hidden),
  });
  const painted = new Map<string, string>();
  // Each group's latest slide, so a toggle that interrupts one continues from the height its rows reached.
  const sliding = new Map<string, { rows: HTMLElement; animation: Animation }>();
  let hintBubble: HTMLElement | null = null;
  let pressedBubbleId: string | undefined;
  let lastPointerType = '';
  let onScreen = false;
  let viewed = false;
  let duckState: 'awake' | 'asleep' | 'waking' = 'awake';
  let lastInputAt = Date.now();
  // Whether the last click or tab drag was in a window, so the windows have the keyboard rather than the rest of the page.
  let windowsHaveKeyboard = false;
  let menuPoint: AnchorPoint | undefined;
  let menuShift: AnchorPoint | undefined;
  // What `menuShift` was found for.
  let menuSizes: string | undefined;
  // The middle of the top of "+N" as it opened the list of all reactions.
  let listPoint: AnchorPoint | undefined;
  // The control in the transcript that opened a menu or popover from the keyboard. `paint` gives it the focus back as that closes.
  let keyboardOpener: ControlData | null = null;
  // Whether the newest message was in view as the transcript last scrolled.
  let showsNewest = true;
  // The chat window's text field that last had the keyboard: the input, or an edited bubble's editor.
  let chatField: HTMLTextAreaElement = input;

  function animate(element: Element | null, className: string) {
    if (!element || reducedMotion.matches) return;
    element.classList.remove(className);
    void (element as HTMLElement).offsetWidth;
    element.classList.add(className);
    element.addEventListener('animationend', () => element.classList.remove(className), { once: true });
  }

  function autosize() {
    input.style.height = 'auto';
    input.style.height = `${input.scrollHeight}px`;
  }

  function syncComposer(state: HeroState) {
    const { draft, canSend } = composerView(state);
    if (input.value !== draft) {
      input.value = draft;
      autosize();
    }
    sendButton.disabled = !canSend;
  }

  // Ducko fits the Contacts window to its expanded groups, keeping its top-left corner in place.
  function fitContacts(state: HeroState, previous: HeroState | null) {
    const height = contactsWindowHeight(state);
    const delta = previous ? height - contactsWindowHeight(previous) : 0;
    if (previous && delta === 0) return;
    contactsSlot.style.setProperty('--contacts-resize-time', `${resizeTime(delta)}s`);
    contactsSlot.style.setProperty('--contacts-window-h', `${height}px`);
  }

  function togglingGroups(state: HeroState, previous: HeroState) {
    return state.groups.filter((group) => previous.groups.find((was) => was.id === group.id)?.collapsed !== group.collapsed);
  }

  // Measured before the repaint, which drops a collapsing group's rows. It keeps those rows, so they can slide up into
  // their header, and the height a slide in progress has reached. When another repaint has dropped the sliding rows
  // since, the rows in the list count instead.
  function measureSlides(state: HeroState, previous: HeroState) {
    const list = regions.get('contacts-list')!;
    return togglingGroups(state, previous).map((group) => {
      const rows = group.collapsed ? list.querySelector<HTMLElement>(`[data-group-rows="${group.id}"]`) : null;
      const slide = sliding.get(group.id);
      return { group, rows, from: (slide?.rows.isConnected ? slide.rows : rows)?.offsetHeight ?? 0 };
    });
  }

  // As in Ducko, the rows slide up into their group header or down out of it in step with the window's edge, and the
  // chevron turns in 0.2 s (`GroupHeaderRow`). A slide takes the resize time of the distance it covers, as a reversed
  // CSS transition does, so a toggle that interrupts one stays in step with the window too.
  function slideGroups(slides: ReturnType<typeof measureSlides>) {
    if (reducedMotion.matches) return;
    const list = regions.get('contacts-list')!;
    for (const { group, rows: collapsing, from } of slides) {
      const header = list.querySelector<HTMLElement>(`[data-action="toggle-group"][data-id="${group.id}"]`)!;
      const turns = ['90deg', '0deg'].map((rotate) => ({ rotate }));
      header.querySelector('[data-chevron]')!.animate(group.collapsed ? turns : turns.reverse(), { duration: 200, easing: 'ease-in-out' });
      // Cancelled through the animation itself: the repaint has detached its rows, and Chromium's getAnimations() skips
      // detached elements. A cancelled slide fires no finish, so it can't touch rows that slide again.
      sliding.get(group.id)?.animation.cancel();
      const rows = group.collapsed ? collapsing : list.querySelector<HTMLElement>(`[data-group-rows="${group.id}"]`);
      if (!rows) continue;
      if (group.collapsed) {
        rows.inert = true;
        header.after(rows);
      }
      const to = group.collapsed ? 0 : rows.offsetHeight;
      Object.assign(rows.style, { display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', overflow: 'hidden' });
      const animation = rows.animate([{ height: `${from}px` }, { height: `${to}px` }], { duration: resizeTime(to - from) * 1000, easing: 'ease-in-out' });
      sliding.set(group.id, { rows, animation });
      animation.onfinish = () => (group.collapsed ? rows.remove() : rows.removeAttribute('style'));
    }
  }

  function markSelectable() {
    for (const bubble of timeline.querySelectorAll<HTMLElement>('[data-bubble]')) {
      bubble.classList.toggle(tw`select-text`, bubble.dataset.id === pressedBubbleId);
    }
  }

  function splash() {
    if (reducedMotion.matches) return;
    for (let i = 0; i < 14; i++) {
      const duck = document.createElement('span');
      duck.textContent = '🦆';
      duck.className = tw`emoji-drop pointer-events-none absolute top-0 z-50 text-2xl`;
      duck.style.left = `${Math.random() * 90}%`;
      duck.style.animationDelay = `${Math.random() * 0.6}s`;
      duck.addEventListener('animationend', () => duck.remove());
      chatSlot.append(duck);
    }
  }

  function showFace() {
    Object.assign(dockFace, appIconSources(store.getState().ownPresence, duckState !== 'awake'));
  }

  // With the icon's own `sizes`, the browser picks the file the icon will use.
  function preloadFace(presence: Presence, isIdle = false) {
    const face = new Image();
    face.sizes = dockFace.sizes;
    Object.assign(face, appIconSources(presence, isIdle));
  }

  // Animated through the Web Animations API, since the `animationend` of a CSS animation would bubble to the icon and cut
  // its wiggle or bounce short.
  function burstBubble() {
    if (reducedMotion.matches || !sleepsWhenIdle(store.getState().ownPresence)) return;
    for (const drop of dockIcon.querySelectorAll('[data-bubble-burst] line')) drop.animate(BUBBLE_BURST, BUBBLE_BURST_MS);
  }

  function fallAsleep() {
    duckState = 'asleep';
    showFace();
  }

  function wakeUp() {
    duckState = 'awake';
    showFace();
    burstBubble();
  }

  function noticeVisitor() {
    // Browsers can freeze a page in the background, and its timers with it, so the duck may have yet to fall asleep.
    if (duckState === 'awake' && Date.now() - lastInputAt >= IDLE_AFTER_MS) fallAsleep();
    lastInputAt = Date.now();
    timers.cancelOwner('idle');
    timers.schedule('idle', IDLE_AFTER_MS, fallAsleep);
    if (duckState !== 'asleep') return;
    duckState = 'waking';
    timers.schedule('wake', WAKE_AFTER_MS, wakeUp);
  }

  function focusControl(region: HTMLElement, { action, id, emoji }: ControlData) {
    if (!action) return;
    const selector = `[data-action="${CSS.escape(action)}"]${id ? `[data-id="${CSS.escape(id)}"]` : ''}${emoji ? `[data-emoji="${CSS.escape(emoji)}"]` : ''}`;
    region.querySelector<HTMLElement>(selector)?.focus({ preventScroll: true });
  }

  // A focused control keeps its focus across a repaint, so a keyboard user stays on the row they selected.
  function replaceKeepingFocus(region: HTMLElement, html: string) {
    const focused: ControlData = region.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset : {};
    region.innerHTML = html;
    focusControl(region, focused);
  }

  function placeMenus() {
    const layer = regions.get('context-menu')!;
    const sizes = contextMenuSizes(layer);
    // Moved onto the screen as it opens, and again only when it or the screen changes size, so a page scroll doesn't move it.
    if (sizes !== menuSizes) {
      menuSizes = sizes;
      placeContextMenu(layer, menuPoint);
      menuShift = shiftOntoScreen(layer);
    }
    placeContextMenu(layer, menuPoint, menuShift);
    placePopover(regions.get('popover')!, listPoint);
  }

  const isOpenAtMessage = (state: HeroState | null) => !!state && ((state.contextMenu !== null && 'messageId' in state.contextMenu) || state.popover !== null);

  const newestMessageId = (state: HeroState) => activeConversation(state)?.messages.at(-1)?.id;

  const editOf = (state: HeroState) => activeConversation(state)?.edit ?? null;

  /** Scrolls the transcript just enough to show `element`, leaving the page where it is. */
  function revealInTimeline(element: HTMLElement) {
    const view = timeline.getBoundingClientRect();
    const rect = element.getBoundingClientRect();
    const scale = layerScale(timeline, view);
    if (rect.bottom > view.bottom) timeline.scrollTop += (rect.bottom - view.bottom) / scale;
    else if (rect.top < view.top) timeline.scrollTop += (rect.top - view.top) / scale;
  }

  /**
   * Gives a just-opened edit's editor the keyboard with the cursor at the end, and brings its bubble into view. The
   * store repaints synchronously, so the editor is in place once the engine call that opened it returns.
   */
  function focusEditor() {
    const editor = timeline.querySelector<HTMLTextAreaElement>(EDITOR);
    if (!editor) return;
    editor.focus({ preventScroll: true });
    editor.setSelectionRange(editor.value.length, editor.value.length);
    revealInTimeline(editor);
  }

  function paint(state: HeroState, previous: HeroState | null) {
    const slides = previous ? measureSlides(state, previous) : [];
    const closesAtMessage = isOpenAtMessage(previous) && !isOpenAtMessage(state);
    const focusWasInside = ['context-menu', 'popover'].some((name) => regions.get(name)!.contains(document.activeElement));
    for (const [name, render] of REGIONS) {
      const html = render(state);
      if (painted.get(name) === html) continue;
      const region = regions.get(name)!;
      painted.set(name, html);
      if (name === 'timeline') {
        // Patched in place, so a text selection in a message that stays the same survives the repaint. The patch resets
        // each bubble's classes, so the pressed bubble is marked again. Only a new message or another conversation brings
        // the newest message into view, so a change of key window, an edit or a reaction leaves the transcript where it is.
        morph(region, html, 'data-message-id');
        const sameChat = previous?.activeConversationId === state.activeConversationId;
        if (!sameChat || newestMessageId(previous!) !== newestMessageId(state)) region.scrollTop = 0;
        markSelectable();
      } else if (name === 'tabs') {
        tabStrip.keepPlace(state.activeConversationId, () => replaceKeepingFocus(region, html));
      } else {
        replaceKeepingFocus(region, html);
      }
    }
    if (closesAtMessage) {
      if (focusWasInside && keyboardOpener) focusControl(timeline, keyboardOpener);
      keyboardOpener = null;
    }
    fitContacts(state, previous);
    slideGroups(slides);
    placeMenus();
    conversationView.hidden = state.activeConversationId === null;
    emptyView.hidden = state.activeConversationId !== null;
    deck.dataset.front = state.frontWindow;
    chatSlot.hidden = !state.chatWindowOpen;
    if (previous?.tabReveals !== state.tabReveals) tabStrip.reveal(state.activeConversationId);
    // The key window has the keyboard.
    const focused = document.activeElement;
    if (state.frontWindow !== 'chat' && focused instanceof HTMLElement && chatSlot.contains(focused)) focused.blur();
    syncComposer(state);
    if (previous && state.splash !== previous.splash) splash();
    if (!state.hint) hintBubble?.remove();
    if (previous?.ownPresence !== state.ownPresence) showFace();
    const unread = totalUnread(state);
    dockBadge.textContent = String(unread);
    dockBadge.hidden = unread === 0;
    if (previous && unread > totalUnread(previous)) animate(dockIcon, 'dock-bounce');
    ambient.setPaused('offline', state.ownPresence === 'offline');
    ambient.setPaused('draft', composerView(state).canSend);
    ambient.setPaused('edit', editOf(state) !== null);
    ambient.setPaused('popover', state.popover !== null);
  }

  /** Not with a touch screen, where focus would raise the on-screen keyboard. */
  function focusComposer() {
    if (finePointer.matches) input.focus({ preventScroll: true });
  }

  /**
   * As macOS restores a window's first responder, the key chat window's text field that last had the keyboard takes it
   * back: an edited bubble's editor, else the input. Not with a touch screen.
   */
  function restoreChatField() {
    const { chatWindowOpen, frontWindow, activeConversationId } = store.getState();
    if (!chatWindowOpen || frontWindow !== 'chat' || activeConversationId === null || !finePointer.matches) return;
    (chatField.isConnected ? chatField : input).focus({ preventScroll: true });
  }

  const chatIsKey = () => windowsHaveKeyboard && store.getState().frontWindow === 'chat';

  /** The click that ends a tab's drag is ignored, so the drag itself does what a click in the chat window does. */
  function takeKeyByDrag() {
    const restoresCaret = !chatIsKey() && !hasTranscriptSelection();
    windowsHaveKeyboard = true;
    intro?.skip();
    engine.setFrontWindow('chat');
    engine.closeMenus();
    if (restoresCaret) restoreChatField();
  }

  /** The caret waits in the key chat window's input, unless something else already has focus. */
  function focusComposerOnFirstView() {
    if (document.activeElement === document.body) restoreChatField();
  }

  // Measured before the click repaints anything: a repaint can detach the anchor, which then has no slot or position.
  function placeHint(anchor: HTMLElement, slot: HTMLElement): HintPlacement {
    const slotRect = slot.getBoundingClientRect();
    const scale = layerScale(slot, slotRect);
    const anchorRect = anchor.getBoundingClientRect();
    return {
      slot,
      anchorId: anchor.dataset.hintAnchor!,
      left: Math.min(Math.max((anchorRect.left + anchorRect.width / 2 - slotRect.left) / scale, 80), slot.offsetWidth - 80),
      top: (anchorRect.bottom - slotRect.top) / scale + 6,
    };
  }

  function showHint({ slot, anchorId, left, top }: HintPlacement) {
    hintBubble?.remove();
    hintBubble = document.createElement('div');
    hintBubble.setAttribute('role', 'status');
    hintBubble.className = tw`fade-in pointer-events-none absolute z-50 -translate-x-1/2 rounded-md bg-slate-900/90 px-2 py-1 font-mac text-[11px] whitespace-nowrap text-white shadow-lg`;
    hintBubble.textContent = 'That’s in the real app 🦆';
    hintBubble.style.left = `${left}px`;
    hintBubble.style.top = `${top}px`;
    slot.append(hintBubble);
    engine.showHint(anchorId);
  }

  function send() {
    const id = store.getState().activeConversationId;
    if (id !== null) engine.send(id, input.value);
  }

  /** As in Ducko, closing an edit by saving or cancelling it gives the composer the keyboard back. */
  function editClosed() {
    chatField = input;
    focusComposer();
  }

  function saveEdit() {
    if (engine.saveEdit()) editClosed();
  }

  function cancelEdit() {
    engine.cancelEdit();
    editClosed();
  }

  function openChat(id: string) {
    engine.openChat(id);
    focusComposer();
  }

  /** Focuses the first control of the menu or popover just opened. */
  function focusFirstItem() {
    for (const name of ['context-menu', 'popover']) regions.get(name)!.querySelector('button')?.focus({ preventScroll: true });
  }

  /** Opens a menu or popover at a message, or closes it when it `isOpen`, as a second click on what opened it does. */
  function toggleAtMessage(isOpen: boolean, open: () => void, opener: HTMLElement, event: MouseEvent) {
    if (isOpen) return engine.closeMenus();
    const fromKeyboard = event.detail === 0;
    // An item of a menu that goes on to a popover leaves the button that opened the menu as the opener.
    if (timeline.contains(opener)) keyboardOpener = fromKeyboard ? { ...opener.dataset } : null;
    open();
    if (fromKeyboard) focusFirstItem();
  }

  function handleAction(target: HTMLElement, event: MouseEvent) {
    const { action, id = '' } = target.dataset;
    const state = store.getState();
    switch (action) {
      case 'select-row':
        // A double-click opens the chat, as does Return or Space on a focused row (a click of detail 0). A tap opens it at once.
        if (event.detail !== 1 || lastPointerType === 'touch') return openChat(id);
        // Command-click deselects the selected row, as in Ducko's table, which allows an empty selection.
        return engine.selectRow(event.metaKey && state.selectedRowId === id ? null : id);
      case 'toggle-group':
        return engine.toggleGroup(id);
      case 'status-menu':
        return state.openMenu === 'status' ? engine.closeMenus() : engine.openStatusMenu();
      case 'overflow-menu':
        return state.openMenu === 'overflow' ? engine.closeMenus() : engine.openOverflowMenu(tabStrip.tabsNotFullyInView());
      case 'set-presence':
        return engine.setPresence(target.dataset.presence as HeroState['ownPresence']);
      case 'activate-tab':
        engine.activateTab(id);
        return focusComposer();
      case 'close-tab':
        engine.closeMenus();
        return engine.closeTab(id);
      case 'move-tab':
        engine.closeMenus();
        return engine.moveTab(id, Number(target.dataset.index));
      case 'close-chat-window':
        return engine.closeChatWindow();
      case 'open-picker':
        return toggleAtMessage(isPickingAt(state, id), () => engine.openPicker(id), target, event);
      case 'bar-menu':
        return toggleAtMessage(
          messageMenuAt(state, id) !== null,
          () => openMenuAt(undefined, () => engine.openMessageMenu(id, { fromBar: true })),
          target,
          event,
        );
      case 'list-reactions': {
        const { left, width, top } = target.getBoundingClientRect();
        listPoint = pointIn(regions.get('popover')!, timeline.querySelector<HTMLElement>(`[data-bubble][data-id="${id}"]`)!, left + width / 2, top);
        return toggleAtMessage(isListingAt(state, id), () => engine.listReactions(id), target, event);
      }
      case 'more-emoji':
        engine.openEmojiPanel(id);
        if (event.detail === 0) focusFirstItem();
        return;
      case 'pick-emoji':
        engine.closeMenus();
        return engine.toggleReaction(id, target.dataset.emoji!);
      case 'toggle-reaction':
        return engine.toggleReaction(id, target.dataset.emoji!);
      case 'start-reply':
        engine.startReply(id);
        chatField = input;
        return event.detail === 0 ? input.focus({ preventScroll: true }) : focusComposer();
      case 'cancel-reply':
        engine.cancelReply();
        return focusComposer();
      case 'start-edit':
        if (engine.startEdit(id)) focusEditor();
        return;
      case 'cancel-edit':
        return cancelEdit();
      case 'save-edit':
        return saveEdit();
      case 'send':
        send();
        return input.focus();
      case 'poke':
        engine.pokeDuck();
        return animate(target.querySelector('[data-avatar]'), 'wiggle');
    }
  }

  let heroClick: Event | undefined;

  // A click changes the front window, not its pointerdown: a repaint between the two would replace the pressed element
  // and the click would never reach it.
  hero.addEventListener('click', (event) => {
    heroClick = event;
    const slot = (event.target as HTMLElement).closest<HTMLElement>('[data-slot]');
    // As macOS restores a window's first responder, a click that makes the chat window key, from Contacts or from the
    // rest of the page, gives the keyboard back to its text field. It doesn't when the click lands in the transcript, a selection
    // waits there or the keyboard pressed a control (a click of detail 0). Read before this click hands out the keyboard.
    const restoresCaret = slot === chatSlot && !chatIsKey() && event.detail > 0 && !timeline.contains(event.target as Node) && !hasTranscriptSelection();
    windowsHaveKeyboard = slot !== null;
    const target = (event.target as HTMLElement).closest<HTMLElement>('[data-action], [data-hero-icon]');
    const hint = slot && target?.dataset.action === 'hint' ? placeHint(target, slot) : null;
    if (slot) {
      intro?.skip();
      engine.setFrontWindow(slot.dataset.slot as HeroWindow);
    }
    if (target?.hasAttribute('data-hero-icon')) {
      engine.pokeDuck();
      return animate(target, 'wiggle');
    }
    const action = target?.dataset.action;
    const inTranscript = event.target instanceof Node && timeline.contains(event.target);
    const inMenu = (event.target as HTMLElement).closest('[role="menu"], [data-popover]');
    if (!inMenu && !(action && TOGGLES.includes(action))) engine.closeMenus();
    // A touch screen has no pointer to follow, so a tap on a message shows its bar and the next tap hides it.
    if (!target && !inMenu) {
      const tapped = lastPointerType === 'touch' && inTranscript ? (event.target as HTMLElement).closest<HTMLElement>('[data-message-id]') : null;
      const id = tapped?.dataset.messageId ?? null;
      engine.tapMessage(id === store.getState().tappedMessageId ? null : id);
    }
    if (hint) showHint(hint);
    else if (target) handleAction(target, event);
    if (restoresCaret) restoreChatField();
  });

  // Compared by event rather than by target: by the time the click bubbles here, a repaint may have detached its target.
  document.addEventListener('click', (event) => {
    if (event === heroClick) return;
    windowsHaveKeyboard = false;
    engine.closeMenus();
  });

  function openMenuAt(point: AnchorPoint | undefined, open: () => void) {
    menuPoint = point;
    menuSizes = undefined;
    open();
  }

  const menuAnchorOf = (event: Event) => (event.target as HTMLElement).closest<HTMLElement>('[data-bubble], [data-tab]');

  function openContextMenu(anchor: HTMLElement, clientX: number, clientY: number) {
    const layer = regions.get('context-menu')!;
    const { id, tab } = anchor.dataset;
    keyboardOpener = null;
    // The tab bar can scroll under an open menu, which stays where it is.
    if (tab) openMenuAt(pointIn(layer, layer, clientX, clientY), () => engine.openTabMenu(tab));
    else openMenuAt(pointIn(layer, anchor, clientX, clientY), () => engine.openMessageMenu(id!));
  }

  deck.addEventListener('contextmenu', (event) => {
    const anchor = menuAnchorOf(event);
    // On a touch screen, the browser's own long press can follow the hero's and land on the menu it just opened.
    if (anchor || (event.target as HTMLElement).closest('[role="menu"]')) event.preventDefault();
    if (anchor) openContextMenu(anchor, event.clientX, event.clientY);
  });

  function hasTranscriptSelection(): boolean {
    const selection = getSelection();
    return !!selection && !selection.isCollapsed && timeline.contains(selection.anchorNode);
  }

  // As in Ducko, a click in the Contacts window leaves a selection in the transcript in place, drawn inactive. Cancelling
  // the mousedown keeps the browser from collapsing it.
  contactsSlot.addEventListener('mousedown', (event) => {
    if (hasTranscriptSelection()) event.preventDefault();
  });

  // Ducko's buttons and window chrome don't take the keyboard, so a press in the chat window outside its text fields and
  // message text leaves the caret and a transcript selection where they were. An edited bubble's buttons count as buttons.
  chatSlot.addEventListener('mousedown', (event) => {
    const target = event.target as HTMLElement;
    if (target !== input && (!timeline.contains(target) || target.closest('button'))) event.preventDefault();
  });

  // A text field taking the keyboard makes the chat window key and skips the intro.
  chatSlot.addEventListener('focusin', (event) => {
    if (!(event.target instanceof HTMLTextAreaElement)) return;
    chatField = event.target;
    intro?.skip();
    engine.setFrontWindow('chat');
  });

  let longPress: ReturnType<typeof setTimeout> | undefined;
  let longPressOpenedMenu = false;
  deck.addEventListener('pointerdown', (event) => {
    lastPointerType = event.pointerType;
    if (event.pointerType === 'touch') {
      const anchor = menuAnchorOf(event);
      if (!anchor) return;
      longPressOpenedMenu = false;
      longPress = setTimeout(() => {
        longPressOpenedMenu = true;
        openContextMenu(anchor, event.clientX, event.clientY);
      }, LONG_PRESS_MS);
      // Lifting the finger would otherwise click what is under it, which can be an item of the menu just opened. Heard on
      // the target itself, since a repaint can detach it and its events then no longer reach the deck.
      event.target!.addEventListener('touchend', (end) => longPressOpenedMenu && end.preventDefault(), { once: true });
      return;
    }
    const bubble = (event.target as HTMLElement).closest<HTMLElement>('[data-bubble]');
    // A selection a press outside the transcript kept stays drawn: its bubble stays selectable.
    if (!timeline.contains(event.target as Node) && hasTranscriptSelection()) return;
    // As in Ducko, a message's text is selectable within its own bubble: only the pressed bubble takes a selection.
    if (bubble?.dataset.id === pressedBubbleId) return;
    pressedBubbleId = bubble?.dataset.id;
    markSelectable();
  });
  for (const type of ['pointerup', 'pointercancel', 'pointermove'] as const) deck.addEventListener(type, () => clearTimeout(longPress));

  input.addEventListener('input', () => {
    engine.setDraft(input.value);
    autosize();
  });

  /** Return submits, Option-Return types a line break and Shift-Return keeps the textarea's own, as in Ducko's composer. */
  function handleReturn(field: HTMLTextAreaElement, event: KeyboardEvent, submit: () => void) {
    if (event.key !== 'Enter' || event.isComposing || event.shiftKey) return;
    event.preventDefault();
    if (event.altKey) {
      field.setRangeText('\n', field.selectionStart, field.selectionEnd, 'end');
      field.dispatchEvent(new Event('input', { bubbles: true }));
    } else {
      submit();
    }
  }

  input.addEventListener('keydown', (event) => {
    // As in Ducko, Escape in the composer drops the reply, once nothing is open that it closes first.
    const { openMenu, contextMenu, popover } = store.getState();
    if (event.key === 'Escape' && !event.isComposing && !openMenu && !contextMenu && !popover) return engine.cancelReply();
    // As in Ducko, ↑ in an empty composer edits the newest message when it is the visitor's own.
    if (event.key === 'ArrowUp' && !event.shiftKey && !event.altKey && !event.metaKey && !event.ctrlKey && engine.editLastMessage()) {
      event.preventDefault();
      return focusEditor();
    }
    handleReturn(input, event, send);
  });

  const editorOf = (event: Event) => (event.target instanceof HTMLTextAreaElement && event.target.matches(EDITOR) ? event.target : null);

  timeline.addEventListener('input', (event) => {
    const editor = editorOf(event);
    if (editor) engine.setEditText(editor.value);
  });

  function moveFocus(event: KeyboardEvent, controls: HTMLElement[], step: number) {
    const next = controls[controls.indexOf(document.activeElement as HTMLElement) + step];
    event.preventDefault();
    next?.focus({ preventScroll: true });
    if (next && timeline.contains(next)) revealInTimeline(next);
  }

  // The arrow keys move through the controls of a bar, menu or popover. Up and down go to the same button at the next
  // message from a bar, and to the next row in a popover's grid of emoji.
  hero.addEventListener('keydown', (event) => {
    const focused = event.target as HTMLElement;
    const step = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[event.key];
    if (step === undefined) return;
    const isVertical = event.key === 'ArrowUp' || event.key === 'ArrowDown';
    const bar = focused.closest<HTMLElement>('[data-bar]');
    const menu = focused.closest<HTMLElement>('[data-region="context-menu"], [data-popover]');
    if (bar && isVertical) {
      moveFocus(event, [...timeline.querySelectorAll<HTMLElement>(`[data-bar] [data-action="${focused.dataset.action}"]`)], step);
    } else if (bar) {
      moveFocus(event, [...bar.querySelectorAll('button')], step);
    } else if (menu) {
      const columns = isVertical ? getComputedStyle(focused.parentElement!).gridTemplateColumns.split(' ').length : 1;
      moveFocus(event, [...menu.querySelectorAll('button')], step * columns);
    }
  });

  timeline.addEventListener('keydown', (event) => {
    const editor = editorOf(event);
    if (!editor) return;
    if (event.key === 'Escape' && !event.isComposing) {
      event.preventDefault();
      return cancelEdit();
    }
    handleReturn(editor, event, saveEdit);
  });

  // As in Ducko's table, the arrow keys move the Contacts window's selection while it is key, and Return opens the
  // selected chat. They do so only while the windows are on screen and the last click landed in one, so elsewhere they
  // still scroll the page. A focused row makes Contacts key, and Return on it stays with the row's own button.
  document.addEventListener('keydown', (event) => {
    const focused = document.activeElement;
    const onRow = focused instanceof HTMLElement && focused.matches('[data-action="select-row"]');
    const hasKeyboard = onScreen && (onRow || (focused === document.body && windowsHaveKeyboard));
    if (!hasKeyboard || event.metaKey || event.altKey || event.ctrlKey) return;
    const arrow = event.key === 'ArrowDown' || event.key === 'ArrowUp';
    if (onRow && arrow) engine.setFrontWindow('contacts');
    const { frontWindow, selectedRowId } = store.getState();
    if (frontWindow !== 'contacts') return;
    if (arrow) {
      engine.selectAdjacentRow(event.key === 'ArrowDown' ? 1 : -1);
      const selected = store.getState().selectedRowId;
      if (onRow && selected) focusControl(regions.get('contacts-list')!, { action: 'select-row', id: selected });
    } else if (event.key === 'Enter' && !onRow && selectedRowId) {
      openChat(selectedRowId);
    } else {
      return;
    }
    event.preventDefault();
  });

  hero.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') engine.closeMenus();
  });

  for (const type of ['pointermove', 'pointerdown', 'keydown', 'wheel'] as const) document.addEventListener(type, noticeVisitor);
  noticeVisitor();

  ambient.setPaused('hidden', document.hidden);
  document.addEventListener('visibilitychange', () => {
    ambient.setPaused('hidden', document.hidden);
    // Loaded before the browser freezes the page, so the duck is seen asleep as soon as the visitor is back.
    if (document.hidden) preloadFace(store.getState().ownPresence, true);
    else noticeVisitor();
  });
  new IntersectionObserver(([entry]) => {
    onScreen = entry.isIntersecting;
    ambient.setPaused('offscreen', !entry.isIntersecting);
    if (!entry.isIntersecting) return;
    // Under reduced motion there's no intro to wait for.
    if (!intro && !viewed) focusComposerOnFirstView();
    viewed = true;
    intro?.start();
  }).observe(deck);

  // The reply bar, a multi-line draft or a narrower window resizes the timeline. Its newest message stays in view, unless
  // the visitor scrolled up, and what is open at a message stays there.
  new ResizeObserver(() => {
    if (showsNewest) timeline.scrollTop = 0;
    placeMenus();
  }).observe(timeline);
  timeline.addEventListener('scroll', () => {
    showsNewest = timeline.scrollTop > -1;
    placeMenus();
  });

  const tabs = regions.get('tabs')!;
  // A closed chat window has no tab bar to measure.
  new ResizeObserver(() => {
    if (tabs.clientWidth === 0) return;
    engine.setTabBarWidth(Math.round(tabs.clientWidth - 2 * TAB_BAR_INSET));
    tabStrip.reveal(store.getState().activeConversationId);
  }).observe(tabs);

  // Side by side, the grid sets the frame's width and height, so both bound the scale. Stacked, the frame's height follows the windows, so only its width does.
  function fit() {
    const sideBySide = getComputedStyle(frame.parentElement!).display === 'grid';
    const heightScale = sideBySide ? frame.clientHeight / deck.offsetHeight : 1;
    hero.style.setProperty('--hero-scale', String(Math.min(1, frame.clientWidth / deck.offsetWidth, heightScale)));
    placeMenus();
  }
  new ResizeObserver(fit).observe(frame);
  // Stacked, a new scale resizes the frame, so setting it only from the observer's callback trips the ResizeObserver loop
  // error. The window's resize event runs before ResizeObserver delivery and sets the scale first.
  addEventListener('resize', fit);
  fit();

  store.subscribe(paint);
  paint(store.getState(), null);
  // Loaded up front, so the Dock icon's face changes along with the status.
  for (const presence of SELECTABLE_PRESENCES) preloadFace(presence);
}
