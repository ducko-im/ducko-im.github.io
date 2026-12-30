import { ACTION_PREFIX } from '../commands';
import { ME } from '../data';
import { groupMessages, type TimelineRow } from '../grouping';
import { canReact, isListingAt } from '../reactions';
import { tabBarScrolls } from '../tabs';
import type { Conversation, HeroState, Message, MessageStatus } from '../types';
import { divider, isKey, titlebar, windowClass } from './chrome';
import { escapeHtml } from './escape';
import { formatDay, formatMinutesAgo, formatTime } from './format';
import { icon } from './icons';
import {
  activeConversation,
  activeMessage,
  activityIndicator,
  avatar,
  chatPresence,
  composerView,
  conversationName,
  displayedPresence,
  menuClass,
  menuItemClass,
  menuSeparatorClass,
  emojiText,
  nicknameStyle,
  participantCaption,
  unreadBadge,
  unreadDescription,
} from './shared';
import { renderBar, renderChips, renderPopover, renderQuote, renderReplyBar } from './reactions';
import type { symbols } from './symbols';
import { tw } from './tw';

/** The placeholder of the composer and of an edited bubble's editor, which hugs it while empty. */
const PLACEHOLDER = 'Message';

const toolButton = tw`grid place-items-center text-label`;
const composerButton = tw`relative -top-px grid h-[18px] place-items-center`;
const secondaryToolButton = tw`grid place-items-center text-secondary-label`;

function hintButton(anchor: string, label: string, content: string, classes = toolButton): string {
  return `<button type="button" data-action="hint" data-hint-anchor="${anchor}" aria-label="${label}" class="${classes}">${content}</button>`;
}

function lockMenu(): string {
  return hintButton(
    'lock',
    'Encryption',
    `${icon('lockOpen')}${icon('chevronDownMenu')}`,
    tw`mr-[5px] ml-[3px] flex items-center gap-0.5 text-secondary-label`,
  );
}

export function renderChatHeader(state: HeroState): string {
  const conversation = activeConversation(state);
  if (!conversation) return '';
  let identity: string;
  let tools: string;
  const room = conversation.kind === 'room' ? state.rooms[conversation.id] : null;
  if (room) {
    const caption = participantCaption(state, room);
    identity = `<span class="${tw`flex min-w-0 flex-col gap-0.5`}">
      <span class="${tw`truncate font-bold`}">${escapeHtml(room.name)}</span>
      ${caption ? `<span class="${tw`text-mac-caption text-secondary-label`}">${caption}</span>` : ''}
    </span>`;
    tools = hintButton('history', 'History', icon('clock')) + lockMenu() + hintButton('participants', 'Participants', icon('person2'), secondaryToolButton);
  } else {
    const contact = state.contacts[conversation.id];
    const { dot, status } = chatPresence(state, contact.id);
    identity = `${avatar(contact.avatar, contact.name, 32, state.duckMode)}
      <span class="${tw`flex min-w-0 flex-col gap-0.5`}">
        <span class="${tw`truncate font-bold`}">${escapeHtml(contact.name)}</span>
        <span class="${tw`flex items-center gap-1`}">${dot}<span class="${tw`truncate text-mac-caption text-secondary-label`}">${emojiText(status)}</span></span>
      </span>`;
    // As in Ducko, the phone shows only while the contact can be called.
    const call = displayedPresence(state, contact.id) === 'offline' ? '' : hintButton('call', 'Call', icon('phone'));
    tools = call + hintButton('info', 'Contact Info', icon('infoCircle')) + hintButton('history', 'History', icon('clock')) + lockMenu();
  }
  const subject = room?.subject
    ? `${divider}<div data-room-subject class="${tw`flex h-[23px] items-center gap-2 px-4 text-mac-callout`}">
        <span class="${tw`min-w-0 flex-1 truncate`}">${emojiText(room.subject)}</span>${hintButton('subject', 'Change Subject', icon('pencilSubject'), secondaryToolButton)}
      </div>`
    : '';
  const strip =
    state.ownPresence === 'offline'
      ? `<div data-offline-strip class="${tw`bg-mac-orange/12 px-4 py-1 text-mac-caption text-secondary-label`}">You're offline. Messages can't be sent until you're connected.</div>`
      : '';
  return `<div class="${tw`flex items-center gap-2 px-4 py-2`}">
    ${identity}
    <span class="${tw`flex-1`}"></span>
    <span class="${tw`flex items-center gap-2`}">${tools}</span>
  </div>${subject}${strip}`;
}

function senderName(state: HeroState, conversation: Conversation, message: Message): string {
  if (message.direction === 'out') return ME.name;
  return conversation.kind === 'room' ? message.sender : state.contacts[message.sender].name;
}

/** Ducko's `DeliveryIcon`: a circle, dashed while sending, with a check once the message reached the contact, filled once they read it. */
const DELIVERY_ICONS = {
  sending: { label: 'Sending', symbol: 'circleDashedSending' },
  sent: { label: 'Sent', symbol: 'circleSent' },
  delivered: { label: 'Delivered', symbol: 'checkmarkCircleDelivered' },
  read: { label: 'Read', symbol: 'checkmarkCircleFillRead' },
} as const satisfies Record<MessageStatus, { label: string; symbol: keyof typeof symbols }>;

/** The pieces of Ducko's `MessageMetadataView`, shared by the metadata and its reserve. */
interface MetadataPieces {
  edited: boolean;
  time: string;
  /** Null for an incoming message, which has no delivery icon. */
  delivery: MessageStatus | null;
}

function metadataPieces(state: HeroState, message: Message): MetadataPieces {
  return { edited: message.edited, time: formatTime(message.time, state.format), delivery: message.direction === 'out' ? message.status : null };
}

const metadataText = tw`text-mac-metadata leading-[11px] font-medium tabular-nums`;

/**
 * The metadata, in the bubble's bottom trailing corner. Whether that corner is beside the last line or below it is the
 * probe's decision. Only the text is selectable, as in Ducko.
 */
function renderMetadata(state: HeroState, message: Message, { edited, time, delivery }: MetadataPieces): string {
  // Ducko reads "Edited" out with how long ago the edit happened, which only the lab's fixtures know.
  const editedName =
    message.editedSecondsAgo === undefined ? '' : `<span class="${tw`sr-only`}">Edited ${formatMinutesAgo(message.editedSecondsAgo, state.format)}</span>`;
  const editedLabel = edited ? `<em${editedName ? ' aria-hidden="true"' : ''}>Edited</em>${editedName}` : '';
  const mark = delivery
    ? `<span aria-label="${DELIVERY_ICONS[delivery].label}" title="${DELIVERY_ICONS[delivery].label}" data-delivery="${delivery}">${icon(DELIVERY_ICONS[delivery].symbol)}</span>`
    : '';
  const color = message.direction === 'out' ? tw`text-bubble-out-secondary` : tw`text-bubble-in-secondary`;
  return `<span data-metadata class="${tw`col-start-1 row-start-1 flex items-center gap-1 self-end justify-self-end select-none`} ${metadataText} ${color}">${editedLabel}<span>${time}</span>${mark}</span>`;
}

/**
 * Ducko's reserve: the metadata as one run. An en space of the body's font comes before it (6.5 px), and one of the
 * metadata's font (4.5 px) between its pieces. Appended to the probe's text, it decides whether the metadata fits beside
 * the last line. Alone on a line it is as tall as Ducko's 2 pt line spacing and the metadata: 11 pt, or 12 pt with the
 * delivery icon.
 */
function renderReserve({ edited, time, delivery }: MetadataPieces): string {
  const mark = delivery ? `<span class="${tw`w-3`}"></span>` : '';
  return `<span class="${tw`inline-flex items-end gap-[4.5px] pl-[6.5px] align-bottom`} ${delivery ? tw`h-[14px]` : tw`h-[13px]`} ${metadataText}">${edited ? '<em>Edited</em>' : ''}<span>${time}</span>${mark}</span>`;
}

/** The open context menu, drawn in a layer over the chat window so it can reach past the window's edge, as Ducko's does. */
export function renderContextMenu(state: HeroState): string {
  const { contextMenu } = state;
  if (!contextMenu) return '';
  if ('tabId' in contextMenu) return renderTabMenu(state, contextMenu.tabId);
  const message = activeMessage(state, contextMenu.messageId);
  if (!message) return '';
  const { fromBar } = contextMenu;
  const items = [menuItem('Copy', 'data-action="hint" data-hint-anchor="copy"')];
  if (!fromBar) items.push(menuItem('Reply', `data-action="start-reply" data-id="${message.id}"`));
  if (!fromBar && canReact(state)) items.push(menuItem('React…', `data-action="open-picker" data-id="${message.id}"`));
  if (message.direction === 'out')
    items.push(menuItem('Edit', `data-action="start-edit" data-id="${message.id}"`), menuItem('Retract', 'data-action="hint" data-hint-anchor="retract"'));
  return `<div role="menu" aria-label="Message" data-anchor="${message.id}" ${fromBar ? 'data-from-bar' : ''} class="${menuClass} ${tw`pointer-events-auto`}">${items.join('')}</div>`;
}

function menuItem(label: string, attrs: string): string {
  return `<button type="button" role="menuitem" ${attrs} class="${menuItemClass}">${label}</button>`;
}

/** As in Ducko, a move the tab can't make is left out rather than disabled. */
function renderTabMenu({ openTabs }: HeroState, id: string): string {
  const index = openTabs.indexOf(id);
  const move = (label: string, to: number) => menuItem(label, `data-action="move-tab" data-id="${id}" data-index="${to}"`);
  const items = [menuItem('Close Tab', `data-action="close-tab" data-id="${id}"`)];
  if (openTabs.length > 1) items.push(`<div class="${menuSeparatorClass} ${tw`ml-[11px]`}" role="separator"></div>`);
  if (index > 0) items.push(move('Move Tab Left', index - 1));
  if (index < openTabs.length - 1) items.push(move('Move Tab Right', index + 1));
  return `<div role="menu" aria-label="Tab" class="${menuClass} ${tw`pointer-events-auto`}">${items.join('')}</div>`;
}

/**
 * The colors of selected text, as AppKit highlights it: tinted in a key window, gray in an inactive one. `live` styles
 * the browser's selection, and `forced` draws the lab's forced selection as markup.
 */
function selectionColors(state: HeroState): { live: string; forced: string } {
  if (isKey(state, 'chat')) return { live: tw`selection:bg-text-selection`, forced: tw`bg-text-selection` };
  return { live: tw`selection:bg-selection-inactive`, forced: tw`bg-selection-inactive` };
}

/** The body, with the lab's forced selection wrapped in a highlighted span. */
function bodyText(state: HeroState, message: Message): string {
  const selection = state.forcedSelection?.messageId === message.id ? state.forcedSelection : null;
  if (!selection) return emojiText(message.body);
  const before = emojiText(message.body.slice(0, selection.start));
  const selected = emojiText(message.body.slice(selection.start, selection.end));
  const after = emojiText(message.body.slice(selection.end));
  return `${before}<span class="${selectionColors(state).forced}">${selected}</span>${after}`;
}

/** Whether a message has room for reactions below its bubble. It stays while the open list takes them away, so the list keeps its place. */
function hasChipRoom(state: HeroState, message: Message): boolean {
  return message.reactions.length > 0 || isListingAt(state, message.id);
}

function renderBubble(state: HeroState, conversation: Conversation, message: Message, isNewest: boolean): string {
  const outgoing = message.direction === 'out';
  const body = message.action
    ? `<em>* ${escapeHtml(senderName(state, conversation, message))} ${emojiText(message.body.slice(ACTION_PREFIX.length))}</em>`
    : bodyText(state, message);
  const participant =
    conversation.kind === 'room' && !outgoing ? state.rooms[conversation.id].participants.find((p) => p.nickname === message.sender) : undefined;
  const nickname = participant
    ? `<span class="${tw`pl-1 text-mac-caption leading-[13px] font-semibold text-(--nick-light) dark:text-(--nick-dark)`}" style="${nicknameStyle(participant)}">${escapeHtml(participant.nickname)}</span>`
    : '';
  const bubbleColors = outgoing ? tw`bg-bubble-out text-white` : tw`bg-bubble-in text-bubble-in-text`;
  const pieces = metadataPieces(state, message);
  // The probe is the text followed by the reserve, and it never shows. It shares the grid cell with the text and the
  // metadata, so the cell takes its size.
  const probe = `<span aria-hidden="true" class="${tw`invisible col-start-1 row-start-1 leading-0 select-none`}"><span class="${tw`leading-4`}">${body}</span>${renderReserve(pieces)}</span>`;
  const text = `<div class="${tw`grid leading-4 break-words whitespace-pre-wrap`}">${probe}<span data-body class="${tw`col-start-1 row-start-1 cursor-text`}">${body}</span>${renderMetadata(state, message, pieces)}</div>`;
  const bubble = `<div class="${tw`rounded-xl px-3 py-2`} ${bubbleColors}" data-bubble data-id="${message.id}">${renderQuote(state, conversation, message)}${text}</div>`;
  // Ducko's bar is centered on the bubble, whatever the nickname above and the reactions below it add.
  const bar = conversation.edit ? '' : renderBar(state, message, isNewest);
  return `<div class="${tw`flex min-w-0 flex-col gap-1`} ${outgoing ? tw`items-end` : tw`items-start`}">
    ${nickname}
    <div class="${tw`flex max-w-full flex-col`} ${outgoing ? tw`items-end` : tw`items-start`}"><div class="${tw`relative max-w-full min-w-0`}">${bubble}${bar}</div>${hasChipRoom(state, message) ? renderChips(state, conversation, message) : ''}</div>
  </div>`;
}

/**
 * Ducko's `MessageEditBubble`. Its outline is Ducko's accent, which is the outgoing bubble's blue. An invisible copy of
 * the text, or of the placeholder while there is none, sizes the editor as the sent bubble's text would be, and the textarea
 * fills it. The textarea's trailing padding is 1 px short of the copy's, leaving room for the caret after the last
 * character, as Ducko's trailing inset does.
 */
function renderEditBubble(text: string): string {
  const field = tw`col-start-1 row-start-1 py-2 pl-3 leading-4 break-words whitespace-pre-wrap`;
  return `<div class="${tw`flex min-w-0 flex-col items-end gap-1`}">
    <div class="${tw`grid max-w-full min-w-0 rounded-xl bg-window-background inset-ring-2 inset-ring-bubble-out`}">
      <span aria-hidden="true" class="${field} ${tw`invisible max-h-[calc(10lh+1rem)] overflow-hidden pr-3`}">${escapeHtml(text || PLACEHOLDER)}\u200b</span>
      <textarea rows="1" aria-label="Edit message" placeholder="${PLACEHOLDER}" class="${field} ${tw`h-full w-0 min-w-full resize-none [scrollbar-width:none] overflow-y-auto bg-transparent pr-[11px] text-field-text caret-insertion-point outline-none placeholder:text-tertiary-label`}" data-edit-input>${escapeHtml(text)}</textarea>
    </div>
    <div class="${tw`flex items-center gap-1.5`}">
      <button type="button" data-action="cancel-edit" aria-label="Cancel Edit" class="${tw`grid place-items-center text-secondary-label`}">${icon('xmarkCircleFillEdit')}</button>
      <button type="button" data-action="save-edit" aria-label="Save Edit" class="${tw`grid place-items-center text-bubble-out disabled:text-tertiary-label disabled:opacity-50`}" ${text.trim() === '' ? 'disabled' : ''}>${icon('checkmarkCircleFillEdit')}</button>
    </div>
  </div>`;
}

function renderSenderAvatar(state: HeroState, conversation: Conversation, row: TimelineRow): string {
  if (!row.isLastInGroup) return `<span class="${tw`size-8 shrink-0`}"></span>`;
  if (conversation.kind === 'chat') {
    const contact = state.contacts[conversation.id];
    return avatar(contact.avatar, contact.name, 32, state.duckMode);
  }
  const participant = state.rooms[conversation.id].participants.find((p) => p.nickname === row.message.sender)!;
  return avatar(participant.avatar, participant.nickname, 32, state.duckMode);
}

function renderRow(state: HeroState, conversation: Conversation, row: TimelineRow): string {
  const outgoing = row.message.direction === 'out';
  const { edit } = conversation;
  const isEditing = edit?.messageId === row.message.id;
  // Ducko's `MessageRowSpacer`: with the row's gap, 78 px, which the bar takes beside the widest bubble. It then ends where
  // the other side's messages do.
  const spacer = `<span class="${tw`min-w-[70px] flex-1`}"></span>`;
  const day = row.startsDay
    ? `<div class="${tw`py-2 text-center text-mac-caption text-secondary-label`}">${formatDay(row.message.time, state.format)}</div>`
    : '';
  const content = isEditing ? renderEditBubble(edit.text) : renderBubble(state, conversation, row.message, row.message === conversation.messages.at(-1));
  const inner = outgoing ? spacer + content : renderSenderAvatar(state, conversation, row) + content + spacer;
  const dimmed = edit && !isEditing ? tw`opacity-45` : '';
  // Ducko rounds a row's height up to a whole point and centers it, which puts half a point above and below a bubble. The
  // room for reactions is the row's too, so the avatar lines up with the bubble and not with them.
  const paddingBottom = !isEditing && hasChipRoom(state, row.message) ? tw`pb-[16.5px]` : tw`pb-[0.5px]`;
  return `${day}<div data-message-id="${row.message.id}" class="${tw`group/row flex items-end gap-2 px-4`} ${paddingBottom} ${row.isFirstInGroup ? tw`pt-[8.5px]` : tw`pt-[2.5px]`} ${dimmed}">${inner}</div>`;
}

export function renderTimeline(state: HeroState): string {
  const conversation = activeConversation(state);
  if (!conversation) return '';
  const rows = groupMessages(conversation.messages, state.format.timeZone)
    .map((row) => renderRow(state, conversation, row))
    .join('');
  return `<div class="${tw`pb-2`} ${selectionColors(state).live}">${rows}</div>`;
}

export function renderComposer(state: HeroState): string {
  const { draft, canSend } = composerView(state);
  return `<div class="${tw`flex items-end gap-2 py-[9px] pr-[12.5px] pl-3`}">
    ${hintButton('paperclip', 'Attach file', icon('paperclip'), `${composerButton} ${tw`text-label`}`)}
    <label for="hero-message" class="${tw`sr-only`}">Message</label>
    <textarea id="hero-message" data-composer-input rows="1" placeholder="${PLACEHOLDER}" class="${tw`max-h-[5lh] min-h-[1lh] flex-1 resize-none [scrollbar-width:none] overflow-y-auto bg-transparent leading-[18px] text-field-text caret-insertion-point outline-none placeholder:text-tertiary-label`}">${escapeHtml(draft)}</textarea>
    <button type="button" data-action="send" aria-label="Send" class="${composerButton} ${tw`text-bubble-out disabled:text-tertiary-label disabled:opacity-50`}" ${canSend ? '' : 'disabled'}>${icon('arrowUpCircleFill')}</button>
  </div>`;
}

function tabLeadingSlot(state: HeroState, conversation: Conversation, forcedHover: boolean): string {
  const close = `<button type="button" data-action="close-tab" data-id="${conversation.id}" aria-label="Close tab" class="${tw`absolute inset-0 z-10 place-items-center text-secondary-label`} ${forcedHover ? tw`grid` : tw`hidden group-hover/tab:grid`}">${icon('xmarkCircleFill')}</button>`;
  const idle = conversation.kind === 'room' ? `<span class="${tw`text-secondary-label`}">${icon('number')}</span>` : chatPresence(state, conversation.id).dot;
  const indicator = activityIndicator(conversation, idle);
  return `<span class="${tw`relative grid size-4 shrink-0 place-items-center`}">${close}<span class="${tw`grid place-items-center`} ${forcedHover ? tw`invisible` : tw`group-hover/tab:invisible`}">${indicator}</span></span>`;
}

// A lifted tab covers the others, so its tint is a gradient of a single color over the opaque window color. The pressed
// selected tab uses one too, over its accent color.
const selectedTab = tw`bg-accent/15 data-lifted:from-accent/15 data-lifted:to-accent/15 tab-pressed:bg-linear-to-r tab-pressed:from-label/12 tab-pressed:to-label/12`;
const unselectedTab = tw`data-lifted:from-label/6 data-lifted:to-label/6 tab-pressed:bg-label/12`;

function renderTab(state: HeroState, id: string): string {
  const conversation = state.conversations[id];
  const selected = state.activeConversationId === id;
  const forcedHover = state.forcedHover?.kind === 'tab' && state.forcedHover.id === id;
  const hoverFill = forcedHover ? tw`bg-label/6` : tw`hover:bg-label/6`;
  const name = escapeHtml(conversationName(state, id));
  return `<div role="tab" aria-selected="${selected}" data-tab="${id}" class="${tw`group/tab relative flex max-w-80 min-w-[90px] items-center gap-1 rounded-md py-[5px] pr-2 pl-1 data-lifted:bg-window data-lifted:bg-linear-to-r data-lifted:shadow-[0_1px_5px_rgb(0_0_0/0.3)]`} ${selected ? selectedTab : `${unselectedTab} ${hoverFill}`}" title="${name}">
    ${tabLeadingSlot(state, conversation, forcedHover)}
    <button type="button" data-action="activate-tab" data-id="${id}" class="${tw`min-w-0 flex-1 truncate text-left after:absolute after:inset-0`}">${name}</button>
  </div>`;
}

function renderOverflowMenu(state: HeroState): string {
  const items = state.overflowTabs
    .map((id) => {
      const { unread } = state.conversations[id];
      const count =
        unread > 0
          ? `<span class="${tw`ml-auto pl-4`}"><span class="${tw`grid h-4 min-w-[22px] place-items-center rounded-full bg-label/10 px-1.5 text-[11px] leading-none font-semibold`}" role="img" aria-label="${unreadDescription(unread)}">${unread}</span></span>`
          : '';
      return menuItem(`${escapeHtml(conversationName(state, id))}${count}`, `data-action="activate-tab" data-id="${id}"`);
    })
    .join('');
  return `<div role="menu" aria-label="More tabs" class="${menuClass} ${tw`right-1 bottom-full mb-1`}">${items}</div>`;
}

/** The red count on the overflow button: the unread messages of the tabs in `hidden`. */
export function renderHiddenUnread(state: HeroState, hidden: string[]): string {
  const unread = hidden.reduce((sum, id) => sum + state.conversations[id].unread, 0);
  if (unread === 0) return '';
  return unreadBadge(unread, tw`pointer-events-none absolute -top-[3px] left-[19px] h-3.5 min-w-3.5 px-[3px]`);
}

/** Rendered at the leading end, where a bar that scrolls fades out at its trailing edge. The client scrolls it, moves the fades and fills in the hidden tabs' unread count. */
export function renderTabs(state: HeroState): string {
  const scrolls = tabBarScrolls(state.tabBarWidth, state.openTabs.length);
  const scrolling = tw`[scrollbar-width:none] overflow-x-auto overscroll-x-contain [mask-image:linear-gradient(to_right,var(--fade-leading,#000),#000_22px,#000_calc(100%-22px),var(--fade-trailing,#000))] *:shrink-0`;
  // With its padding, the overflow button takes the 30 px Ducko reserves for it.
  const overflowControl = `<span class="${tw`relative px-1`}">
      <button type="button" data-action="overflow-menu" aria-haspopup="menu" aria-expanded="${state.openMenu === 'overflow'}" aria-label="More tabs" class="${tw`grid size-[22px] place-items-center text-label`}">${icon('chevronDownOverflow')}</button>
      <span data-hidden-unread></span>
      ${state.openMenu === 'overflow' ? renderOverflowMenu(state) : ''}
    </span>`;
  return `<div role="tablist" aria-label="Conversations" ${scrolls ? 'style="--fade-trailing: transparent"' : ''} class="${tw`relative flex h-full min-w-0 flex-1 items-center gap-1`} ${scrolls ? scrolling : ''}">${state.openTabs.map((id) => renderTab(state, id)).join('')}</div>${scrolls ? overflowControl : ''}`;
}

function renderEmptyState(): string {
  return `<div class="${tw`flex flex-1 flex-col items-center justify-center gap-3`}">
    <span class="${tw`text-secondary-label`}">${icon('bubblesEmpty')}</span>
    <span class="${tw`text-secondary-label`}">No conversation open</span>
    <button type="button" data-action="hint" data-hint-anchor="new-chat" class="${tw`h-6 rounded-lg bg-black/7 px-[15px] dark:bg-white/7`}">New Chat</button>
  </div>`;
}

/** The timeline scrolls in reverse so that scrollTop 0 lands exactly on its newest message; scrolling to scrollHeight overshoots a fractional height by up to 1 px. */
export function renderChatWindow(state: HeroState): string {
  const hasConversation = state.activeConversationId !== null;
  return `<div data-window="chat" class="${windowClass}">
    ${titlebar(state, 'chat')}
    <div data-view="conversation" class="${tw`flex min-h-0 flex-1 flex-col`}" ${hasConversation ? '' : 'hidden'}>
      <div data-region="chat-header">${renderChatHeader(state)}</div>
      ${divider}
      <div data-region="timeline" class="${tw`flex min-h-0 flex-1 [scrollbar-width:none] flex-col-reverse overflow-y-auto`}">${renderTimeline(state)}</div>
      ${divider}
      <div data-region="reply-bar">${renderReplyBar(state)}</div>
      <div data-region="composer">${renderComposer(state)}</div>
    </div>
    <div data-view="empty" class="${tw`flex min-h-0 flex-1 flex-col`}" ${hasConversation ? 'hidden' : ''}>${renderEmptyState()}</div>
    ${divider}
    <div data-region="tabs" class="${tw`flex h-[34px] shrink-0 items-center px-3`}">${renderTabs(state)}</div>
  </div>
  <div data-region="context-menu" class="${tw`pointer-events-none absolute inset-0`}">${renderContextMenu(state)}</div>
  <div data-region="popover" class="${tw`pointer-events-none absolute inset-0`}">${renderPopover(state)}</div>`;
}
