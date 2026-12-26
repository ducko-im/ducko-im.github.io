import { describe, expect, it } from 'vitest';
import { EMOJI_PANEL, countUse, suggestedEmojis, withReaction, withoutReaction } from './reactions';
import { NO_EMOJIS, PERSONAS, VOTE, YES_EMOJIS } from './script';

describe('suggestedEmojis', () => {
  const after = (...used: string[]) => suggestedEmojis(used.reduce(countUse, {}));

  it('starts with Ducko’s six and moves up what the visitor uses', () => {
    expect(after()).toEqual(['👍', '❤️', '😂', '😮', '😢', '🎉']);
    expect(after('🎉', '🎉')[0]).toBe('🎉');
  });

  it('takes a new emoji in only after its second use', () => {
    expect(after('🦆')).not.toContain('🦆');
    expect(after('🦆', '🦆')).toEqual(['👍', '❤️', '😂', '🦆', '😮', '😢']);
  });
});

describe('withReaction and withoutReaction', () => {
  it('keep the order of the emoji and drop one that nobody has anymore', () => {
    let reactions = withReaction([], 'lena', '❤️');
    reactions = withReaction(withReaction(reactions, 'me', '😂'), 'me', '❤️');
    expect(reactions).toEqual([
      { emoji: '❤️', people: ['lena', 'me'] },
      { emoji: '😂', people: ['me'] },
    ]);
    expect(withReaction(reactions, 'me', '❤️')).toBe(reactions);
    expect(withoutReaction(withoutReaction(reactions, 'lena', '❤️'), 'me', '❤️')).toEqual([{ emoji: '😂', people: ['me'] }]);
  });
});

describe('EMOJI_PANEL', () => {
  const offered = new Set([...EMOJI_PANEL.flatMap(([, emojis]) => emojis), ...suggestedEmojis({})]);

  it('has every emoji the cast has an answer to, written the same way', () => {
    const answered = Object.values(PERSONAS).flatMap((persona) => [
      ...persona.joins.map((join) => (typeof join === 'string' ? join : join[1])),
      ...Object.keys(persona.remarks ?? {}),
      ...persona.beats.flatMap((beat) => (typeof beat === 'object' && 'ask' in beat ? (beat.picks ?? []) : [])).flatMap(({ match }) => match),
    ]);
    const emojis = [...answered, ...YES_EMOJIS, ...NO_EMOJIS, ...Object.keys(VOTE.spots)].filter((text) => !/^\w/.test(text));
    expect(emojis.filter((emoji) => !offered.has(emoji))).toEqual([]);
  });
});
