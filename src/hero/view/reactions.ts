import { EMOJI_PANEL, SHOWN_REACTIONS, canReact, hasReacted, isPickingAt } from '../reactions';
import type { Conversation, HeroState, Message, Reaction } from '../types';
import { escapeHtml } from './escape';
import { formatNames } from './format';
import { icon } from './icons';
import { activeConversation, activeMessage, emojiText } from './shared';
import { tw } from './tw';

const barButton = tw`grid size-6 shrink-0 place-items-center rounded-full hover:bg-label/12 hover:text-label focus-visible:bg-label/12 focus-visible:text-label focus-visible:outline-none`;
const barButtonOff = tw`text-secondary-label`;
const barButtonOn = tw`bg-label/12 text-label`;

/**
 * Ducko's `MessageHoverBar` beside a bubble, with React nearest to it. The pointer on the row shows it, as does a tap on
 * the message, keyboard focus in the bar, and an open picker, emoji panel or menu at the message. Tab reaches only the
 * newest message's bar, and the arrow keys go on to the others, so the transcript doesn't become a long row of stops.
 */
export function renderBar(state: HeroState, message: Message, isNewest: boolean): string {
  const outgoing = message.direction === 'out';
  const isPicking = isPickingAt(state, message.id);
  const menu = state.contextMenu?.messageId === message.id ? state.contextMenu : null;
  const isShown = isPicking || menu !== null || state.tappedMessageId === message.id;
  const button = (action: string, label: string, content: string, isOn = false) =>
    `<button type="button" data-action="${action}" data-id="${message.id}" aria-label="${label}" title="${label}" tabindex="${isNewest ? 0 : -1}" class="${barButton} ${isOn ? barButtonOn : barButtonOff}">${content}</button>`;
  const buttons = [
    canReact(state) ? button('open-picker', 'React', icon('react'), isPicking) : '',
    button('start-reply', 'Reply', icon('reply')),
    button('bar-menu', 'More', icon('ellipsis'), menu?.fromBar),
  ];
  const visibility = isShown
    ? ''
    : tw`pointer-events-none opacity-0 group-hover/row:pointer-events-auto group-hover/row:opacity-100 has-focus-visible:pointer-events-auto has-focus-visible:opacity-100`;
  return `<div data-bar role="group" aria-label="Message actions" class="${tw`absolute top-1/2 flex -translate-y-1/2 select-none`} ${outgoing ? tw`right-full mr-1.5` : tw`left-full ml-1.5`} ${visibility}">${(outgoing ? buttons.reverse() : buttons).join('')}</div>`;
}

const chip = tw`inline-flex h-[22px] shrink-0 items-center justify-center gap-1 rounded-full px-[7px] text-mac-subheadline leading-none font-semibold tabular-nums inset-ring-1`;
const chipColors = tw`bg-reaction text-reaction-text inset-ring-reaction-border`;
const ownChipColors = tw`bg-own-reaction text-own-reaction-text inset-ring-own-reaction-border`;
/** A ring in the window's color, which sets a chip apart from the bubble under it. */
const chipRing = tw`ring-2 ring-window`;

/** As Ducko names someone in reactions and quotes. */
function personName(state: HeroState, conversation: Conversation, person: string): string {
  if (person === 'me') return 'You';
  return conversation.kind === 'room' ? person : state.contacts[person].name;
}

function peopleNames(state: HeroState, conversation: Conversation, people: string[]): string {
  const youFirst = [...people].sort((a, b) => Number(b === 'me') - Number(a === 'me'));
  return formatNames(youFirst.map((person) => personName(state, conversation, person)));
}

/** One emoji on a message, with how many people have it there. A click adds or removes the visitor's own. */
function renderChip(state: HeroState, conversation: Conversation, message: Message, { emoji, people }: Reaction, classes: string): string {
  const isOwn = people.includes('me');
  const names = people.length === 0 ? '' : escapeHtml(peopleNames(state, conversation, people));
  const count = people.length > 1 ? `<span>${people.length}</span>` : '';
  const label = [emoji, ...(people.length > 1 ? [people.length] : []), names || 'removed'].join(', ');
  const content = `<span class="${tw`text-mac-body leading-none`}">${emojiText(emoji)}</span>${count}`;
  const look = `${chip} ${isOwn ? ownChipColors : chipColors} ${classes}`;
  if (!canReact(state)) return `<span role="img" aria-label="${label}" title="${names}" class="${look}">${content}</span>`;
  return `<button type="button" data-action="toggle-reaction" data-id="${message.id}" data-emoji="${emoji}" aria-label="${label}" aria-pressed="${isOwn}" title="${names}" class="${look} ${tw`hover:brightness-95 dark:hover:brightness-110`}">${content}</button>`;
}

/**
 * Ducko's `ReactionChips` over the bubble's lower edge: the first few emoji, then "+N", which lists them all. The row
 * makes itself as wide as the chips but adds no height, since the chips reach into the space the bubble leaves for them.
 */
export function renderChips(state: HeroState, conversation: Conversation, message: Message): string {
  const { reactions } = message;
  const hidden = reactions.slice(SHOWN_REACTIONS);
  const hidesOwn = hidden.some((r) => r.people.includes('me'));
  const more =
    hidden.length === 0
      ? ''
      : `<button type="button" data-action="list-reactions" data-id="${message.id}" aria-label="${hidden.length} more ${hidden.length === 1 ? 'reaction' : 'reactions'}${hidesOwn ? ', including yours' : ''}" title="Show all reactions" class="${chip} ${hidesOwn ? ownChipColors : chipColors} ${chipRing}">+${hidden.length}</button>`;
  const shown = reactions.slice(0, SHOWN_REACTIONS).map((reaction) => renderChip(state, conversation, message, reaction, chipRing));
  return `<div data-chips class="${tw`flex h-0 gap-1 self-stretch px-2 select-none *:relative *:-top-1.5`}">${shown.join('')}${more}</div>`;
}

const popoverEmoji = tw`grid size-8 place-items-center rounded-lg text-[20px] leading-none hover:bg-label/10 focus-visible:bg-label/10 focus-visible:outline-none`;

function emojiButton(message: Message, emoji: string): string {
  const isOwn = hasReacted(message.reactions, 'me', emoji);
  return `<button type="button" data-action="pick-emoji" data-id="${message.id}" data-emoji="${emoji}" aria-label="${emoji}" aria-pressed="${isOwn}" class="${popoverEmoji} ${isOwn ? tw`bg-own-reaction inset-ring-1 inset-ring-own-reaction-border` : ''}"><span class="${tw`text-[1.1em] leading-0 webkit:text-[1em]`}">${emoji}</span></button>`;
}

function renderPicker(message: Message, emojis: string[]): string {
  return `<div class="${tw`flex items-center gap-0.5 p-1.5`}">
    ${emojis.map((emoji) => emojiButton(message, emoji)).join('')}
    <span class="${tw`mx-[3px] h-5 w-px bg-reaction-border`}"></span>
    <button type="button" data-action="more-emoji" data-id="${message.id}" aria-label="More Emoji" title="More Emoji" class="${popoverEmoji} ${tw`text-secondary-label`}">${icon('moreEmoji')}</button>
  </div>`;
}

/** Stands in for the emoji panel of macOS, which a page can't open. */
function renderEmojiPanel(message: Message): string {
  const sections = EMOJI_PANEL.map(
    ([section, emojis]) =>
      `<h3 class="${tw`px-1.5 pt-2 pb-1 text-mac-subheadline font-semibold text-secondary-label`}">${escapeHtml(section)}</h3><div class="${tw`grid grid-cols-8 gap-0.5`}">${emojis.map((emoji) => emojiButton(message, emoji)).join('')}</div>`,
  );
  return `<div class="${tw`h-[230px] [scrollbar-width:thin] overflow-y-auto overscroll-contain px-2 pb-2`}">${sections.join('')}</div>`;
}

/** Ducko's `AllReactions`: the chips keep a fixed width and place, and one that nobody has anymore fades. */
function renderAllReactions(state: HeroState, conversation: Conversation, message: Message, emojis: string[]): string {
  const chips = emojis.map((emoji) => {
    const reaction = message.reactions.find((r) => r.emoji === emoji) ?? { emoji, people: [] };
    return renderChip(state, conversation, message, reaction, `${tw`w-[52px]`} ${reaction.people.length === 0 ? tw`opacity-45` : ''}`);
  });
  return `<div class="${tw`grid grid-cols-[repeat(5,auto)] gap-1 p-2`}">${chips.join('')}</div>`;
}

const POPOVER_LABELS = { picker: 'React', panel: 'Emoji', reactions: 'All reactions' };

/** What is open at a message, in a layer over the chat window. `placement.ts` puts it at its anchor and its arrow on the side facing it. */
export function renderPopover(state: HeroState): string {
  const conversation = activeConversation(state);
  const { popover } = state;
  const message = popover && activeMessage(state, popover.messageId);
  if (!popover || !conversation || !message) return '';
  let content: string;
  if (popover.kind === 'panel') content = renderEmojiPanel(message);
  else if (popover.kind === 'picker') content = renderPicker(message, popover.emojis);
  else content = renderAllReactions(state, conversation, message, popover.emojis);
  return `<div role="dialog" aria-label="${POPOVER_LABELS[popover.kind]}" data-popover="${popover.kind}" data-anchor="${message.id}" class="${tw`group/popover pointer-events-auto absolute z-30 cursor-default font-mac text-mac-body leading-[1.25] text-label select-none`}">
    <div class="${tw`overflow-hidden rounded-[21px] bg-popover shadow-popover backdrop-blur-xl backdrop-saturate-150`}">${content}</div>
    <svg data-arrow width="28" height="11" viewBox="0 0 28 11" aria-hidden="true" class="${tw`absolute top-full -ml-3.5 fill-popover stroke-popover-edge group-data-below/popover:top-auto group-data-below/popover:bottom-full group-data-below/popover:rotate-180`}"><path stroke-width="0.5" d="M0 0C6 0 8 3 10.5 6.5C12.5 9.5 13 10.5 14 10.5C15 10.5 15.5 9.5 17.5 6.5C20 3 22 0 28 0"/></svg>
  </div>`;
}

/** Ducko's `ReplyQuoteView`, above the text in a reply's bubble. */
export function renderQuote(state: HeroState, conversation: Conversation, message: Message): string {
  if (!message.quote) return '';
  const outgoing = message.direction === 'out';
  const secondary = outgoing ? tw`text-bubble-out-secondary` : tw`text-bubble-in-secondary`;
  return `<div data-quote class="${tw`mb-1 flex gap-1.5 whitespace-normal select-none`}">
    <span class="${tw`w-[3px] shrink-0 rounded-[1px]`} ${outgoing ? tw`bg-white` : tw`bg-bubble-out`}"></span>
    <span class="${tw`flex min-w-0 flex-col gap-0.5 text-mac-caption leading-[13px]`}">
      <span class="${tw`truncate font-semibold`}">${escapeHtml(personName(state, conversation, message.quote.sender))}</span>
      <span class="${tw`line-clamp-2`} ${secondary}">${emojiText(message.quote.body)}</span>
    </span>
  </div>`;
}

/** Ducko's `ReplyComposeBar` above the message field. */
export function renderReplyBar(state: HeroState): string {
  const conversation = activeConversation(state);
  const message = conversation && activeMessage(state, conversation.replyingTo);
  if (!conversation || !message) return '';
  const whom = message.direction === 'out' ? 'yourself' : personName(state, conversation, message.sender);
  return `<div data-reply-bar class="${tw`flex items-center gap-2 px-3 py-1.5 text-mac-caption leading-[13px]`}">
    <span class="${tw`text-secondary-label`}">${icon('reply')}</span>
    <span class="${tw`flex min-w-0 flex-1 flex-col gap-0.5`}">
      <span class="${tw`truncate font-semibold`}">Replying to ${escapeHtml(whom)}</span>
      <span class="${tw`truncate text-secondary-label`}">${emojiText(message.body)}</span>
    </span>
    <button type="button" data-action="cancel-reply" aria-label="Cancel Reply" class="${tw`grid place-items-center text-secondary-label`}">${icon('xmarkCircleFill')}</button>
  </div>`;
}
