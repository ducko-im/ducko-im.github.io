import type { HeroState, Message, Popover, Reaction } from './types';

export const DUCK = '🦆';

/** How many different emoji a message shows before "+N". */
export const SHOWN_REACTIONS = 5;

/** The emoji panel's sections. The emoji are written as the cast writes them, since a reaction is matched by its exact text. */
export const EMOJI_PANEL: [section: string, emojis: string[]][] = [
  ['Animals & Nature', ['🦆', '🪿', '🦢', '🐣', '🐸', '🐟', '🦊', '🐼', '🐻', '🦉', '🪶', '🌳', '🪨', '🌾', '☀️', '🌧️']],
  ['Food & Drink', ['🫛', '🍞', '🥖', '🥨', '🍟', '🍕', '🍰', '🍪', '🍓', '🥪', '🍋', '☕️']],
  [
    'Smileys & People',
    ['😄', '😂', '🤣', '😊', '😍', '🥹', '😎', '🤔', '😮', '😱', '😢', '😭', '😅', '🙈', '👀', '👍', '👎', '👋', '👏', '🙌', '🙏', '💪', '🤝', '🙋'],
  ],
  ['Objects & Symbols', ['❤️', '💙', '🎉', '🎶', '🔋', '🧺', '🚀', '🔥', '✅', '🚨', '💯', '💤']],
];

const DEFAULT_EMOJIS = ['👍', '❤️', '😂', '😮', '😢', '🎉'];
/** What the default six have ahead of the others, by rank. The last is more than one use counts, so an emoji never enters the six by a single use. */
const HEAD_STARTS = [3, 2.6, 2.2, 1.8, 1.5, 1.2];
const FADING = 0.97;

/** `uses` after the visitor added `emoji` to a message, as Ducko's `ReactionSuggestions` counts. */
export function countUse(uses: HeroState['emojiUses'], emoji: string): HeroState['emojiUses'] {
  const faded = Object.fromEntries(Object.entries(uses).map(([key, count]) => [key, count * FADING]));
  return { ...faded, [emoji]: (faded[emoji] ?? 0) + 1 };
}

/** The six emoji the picker offers, best first. */
export function suggestedEmojis(uses: HeroState['emojiUses']): string[] {
  const others = Object.keys(uses).filter((emoji) => !DEFAULT_EMOJIS.includes(emoji));
  return [...DEFAULT_EMOJIS, ...others]
    .map((emoji, rank) => ({ emoji, score: (uses[emoji] ?? 0) + (HEAD_STARTS[rank] ?? 0) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, DEFAULT_EMOJIS.length)
    .map(({ emoji }) => emoji);
}

/** What `kind` opens at a message. */
export function popoverAt(kind: Popover['kind'], message: Message, uses: HeroState['emojiUses']): Popover {
  if (kind === 'panel') return { kind, messageId: message.id };
  return { kind, messageId: message.id, emojis: kind === 'picker' ? suggestedEmojis(uses) : message.reactions.map((r) => r.emoji) };
}

/** Whether the picker, or the emoji panel behind it, is open at a message. */
export function isPickingAt({ popover }: HeroState, messageId: string): boolean {
  return popover?.messageId === messageId && popover.kind !== 'reactions';
}

/** Whether the list of all reactions is open at a message. */
export function isListingAt(state: HeroState, messageId: string): state is HeroState & { popover: Extract<Popover, { emojis: string[] }> } {
  return state.popover?.messageId === messageId && state.popover.kind === 'reactions';
}

/** Not while the visitor is offline. Ducko still offers it in a one-to-one chat then, but the click only ends in an error. */
export function canReact(state: HeroState): boolean {
  return state.ownPresence !== 'offline';
}

export function hasReacted(reactions: Reaction[], person: string, emoji: string): boolean {
  return reactions.some((r) => r.emoji === emoji && r.people.includes(person));
}

export function emojisOf(reactions: Reaction[], person: string): string[] {
  return reactions.filter((r) => r.people.includes(person)).map((r) => r.emoji);
}

export function withReaction(reactions: Reaction[], person: string, emoji: string): Reaction[] {
  if (hasReacted(reactions, person, emoji)) return reactions;
  if (!reactions.some((r) => r.emoji === emoji)) return [...reactions, { emoji, people: [person] }];
  return reactions.map((r) => (r.emoji === emoji ? { ...r, people: [...r.people, person] } : r));
}

export function withoutReaction(reactions: Reaction[], person: string, emoji: string): Reaction[] {
  return reactions.map((r) => (r.emoji === emoji ? { ...r, people: r.people.filter((p) => p !== person) } : r)).filter((r) => r.people.length > 0);
}
