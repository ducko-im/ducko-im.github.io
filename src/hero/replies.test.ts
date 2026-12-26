import { describe, expect, it } from 'vitest';
import { initialState } from './data';
import { type Situation, type VisitorReaction, createReplyBook } from './replies';
import { EGG_LINES, type Line, PERSONAS, PILE_LINE, type Question, SEEDED_QUESTIONS, TAKEN_BACK_LINE, VOTE } from './script';

const { lena, jonas, noah } = PERSONAS;

function bodyOf(line: Line): string {
  return typeof line === 'string' ? line : line[1];
}

function beatBody(beat: Line | Question): string {
  return bodyOf(typeof beat === 'object' && 'ask' in beat ? beat.ask : beat);
}

const [blanket, cups] = lena.beats as Question[];

function setup() {
  const book = createReplyBook((id) => id);
  return {
    book,
    reply: (id: string, text: string, situation: Situation = 'available') => book.reply(id, text, situation, false),
    /** Has the conversation bring up its next beat, and returns the id of the message that says it. */
    tell(id: string): string {
      const { said, take } = book.beat(id)!;
      take();
      if (said.question) book.asked(id, said.body, said.question);
      return said.body;
    },
    react: (id: string, reaction: Partial<VisitorReaction> & Pick<VisitorReaction, 'emoji'>) =>
      book.answerReaction(id, { messageId: 'some-message', added: true, own: reaction.added === false ? [] : [reaction.emoji], ...reaction }),
    relay: () => book.relay(() => true),
  };
}

describe('createReplyBook', () => {
  it('answers what a message is about, the most specific first', () => {
    const { reply } = setup();
    expect(reply('lena', 'Hey, how are you?').body).toBe(lena.lines.howAreYou![0]);
    expect(reply('lena', 'Thanks! See you at six').body).toBe(lena.lines.coming![0]);
    expect(reply('lena', '🦆🦆').body).toBe(lena.lines.emoji![0]);
  });

  it('moves on to its own topics when nothing fits, German included', () => {
    const { reply } = setup();
    expect(reply('lena', 'Hallo, wie geht es dir').body).toBe(blanket.ask);
    expect(reply('lena', 'I’ll bring my sister').body).toBe(cups.ask);
  });

  it('never says the same line twice in a conversation, and keeps each conversation’s lines its own', () => {
    const { reply } = setup();
    const bodies = ['what time?', 'what time?', 'what time?', 'what time?', 'what time?'].map((text) => reply('lena', text).body);
    expect(bodies).toEqual([...lena.lines.when!, ...lena.lines.question!, blanket.ask]);
    expect(reply('lena', 'thanks').body).toBe('Any time 😊');
    expect(reply('marco', 'haha').body).toBe('😂');
  });

  it('fills in the item, capitalized at the start, and leaves other lines as written', () => {
    const { reply } = setup();
    expect(reply('lena', 'I’ll bring cake').body).toBe("Cake?! You're the best 🙌");
    expect(reply('noah', 'lol').body).toBe('haha');
  });

  it('signs off past its budget, or once its material runs out', () => {
    const chatty = setup();
    const texts = ['hi', 'how are you?', 'thanks', 'sorry', 'where?', 'coffee', 'haha', 'yes'];
    texts.forEach((text) => expect(chatty.reply('lena', text).signsOff).toBe(false));
    expect(chatty.reply('lena', 'nice weather')).toMatchObject({ body: lena.signOff, signsOff: true });
    expect(chatty.book.isSignedOff('lena')).toBe(true);

    const quiet = setup();
    const gibberish = ['asdf', 'qwer', 'zxcv', 'uiop', 'hjkl'].map((text) => quiet.reply('noah', text).body);
    expect(gibberish).toEqual([...noah.beats.map(beatBody), noah.signOff]);
  });

  it('opens with the away line once, and says the arrival line once however it comes up', () => {
    const { book, reply } = setup();
    expect(reply('jonas', 'hi', 'away').body).toBe(jonas.away);
    expect(reply('jonas', 'hi', 'away').body).toBe(jonas.lines.greeting![0]);
    expect(reply('noah', 'hi', 'arriving').body).toBe(noah.arrive);
    expect(book.arrival('noah')).toBeNull();
  });

  it('says each duck line once across every conversation', () => {
    const { book } = setup();
    const ducks = ['lena', 'jonas', 'marco', 'priya', 'lena'].map((id) => book.reply(id, 'quack', 'available', true).body);
    expect(ducks.slice(0, 4)).toEqual(EGG_LINES);
    expect(EGG_LINES).not.toContain(ducks[4]);
  });

  it('refuses an offered beat once a reply has said it', () => {
    const { book, reply } = setup();
    const offer = book.beat('noah')!;
    expect(reply('noah', 'asdf').body).toBe(offer.said.body);
    expect(offer.take()).toBe(false);
    expect(book.beat('noah')!.said.body).toBe(beatBody(noah.beats[1]));
  });

  it('offers a heard plan until one conversation takes it, never back to where it was said', () => {
    const { book, relay } = setup();
    book.hear('jonas', 'I’ll bring cake');
    expect(book.relay(() => false)).toBeNull();
    const offer = relay()!;
    expect(offer).toMatchObject({ conversationId: 'lena', said: { sender: 'lena', body: "Heard you're bringing cake! 🙌" } });
    expect(relay()?.conversationId).toBe('lena');
    expect(offer.take()).toBe(true);
    expect(relay()).toBeNull();
  });

  it('takes the first of coming or not coming as the plan', () => {
    const { book, relay } = setup();
    book.hear('lena', 'count me in');
    book.hear('lena', 'actually I can’t make it');
    const offer = relay()!;
    expect(offer).toMatchObject({ conversationId: 'pond-club', said: { sender: 'Mateo' } });
    offer.take();
    expect(relay()).toBeNull();
  });
});

describe('questions', () => {
  it('answers a yes or a no as the question it asked wants, once', () => {
    const { tell, reply } = setup();
    tell('lena');
    expect(reply('lena', 'Yes, I do').body).toBe(blanket.yes);
    expect(reply('lena', 'yes').body).toBe(lena.lines.yes![0]);
    tell('lena');
    expect(reply('lena', 'nope').body).toBe(cups.no);
  });

  it('keeps the question open while the visitor asks or announces something else', () => {
    const { tell, reply } = setup();
    tell('lena');
    expect(reply('lena', 'ok, but when?').body).toBe(lena.lines.when![0]);
    expect(reply('lena', "sure, I'll bring cake").body).toBe("Cake?! You're the best 🙌");
    expect(reply('lena', 'sure').body).toBe(blanket.yes);
  });

  it('answers a choice by its word or its emoji', () => {
    const typed = setup();
    typed.tell('jonas');
    expect(typed.reply('jonas', 'Pretzels, obviously').body).toBe('Pretzels it is 🥨 The ducks will be jealous.');
    const reacted = setup();
    const messageId = reacted.tell('jonas');
    expect(reacted.react('jonas', { messageId, emoji: '🍟' }).offer?.said.body).toBe('Crisps. A person of taste.');
  });

  it('takes a reaction as a yes or a no, and an answer to the quoted question over the latest one', () => {
    const { book, tell, react } = setup();
    const first = tell('lena');
    const second = tell('lena');
    expect(react('lena', { messageId: second, emoji: '👎' }).offer?.said.body).toBe(cups.no);
    expect(book.reply('lena', 'yes', 'available', false, first).body).toBe(blanket.yes);
  });

  it('asks about messages that are there, in the words they have', () => {
    const messages = Object.values(initialState().conversations).flatMap((c) => c.messages);
    for (const [id, { ask }] of Object.entries(SEEDED_QUESTIONS)) expect(messages.find((m) => m.id === id)?.body).toBe(ask);
    expect(messages.find((m) => m.id === VOTE.messageId)).toMatchObject({ sender: VOTE.host, reactions: [{ emoji: '🌳' }, { emoji: '🪨' }] });
  });

  it('passes on a no to the pond as the visitor not coming', () => {
    const { react, relay } = setup();
    expect(react('lena', { messageId: 'lena-1580', emoji: '😢' }).offer?.said.body).toBe(SEEDED_QUESTIONS['lena-1580'].no);
    expect(relay()?.said.body).toContain('is skipping tonight');
  });
});

describe('reactions', () => {
  it('reacts once to each topic, a room’s members one after the other', () => {
    const { book } = setup();
    const reactions = () => book.reactTo('pond-club', "I'll bring cake", false).reactions;
    expect(reactions()).toEqual(['Amara', 'Kai', 'Mateo'].map((person) => ({ person, emoji: '🎉' })));
    expect(reactions()).toEqual([]);
  });

  it('leaves it at a reaction only when that answers all of the message and nothing was asked', () => {
    const { book, tell } = setup();
    expect(book.reactTo('lena', 'haha', false)).toEqual({ reactions: [{ person: 'lena', emoji: '😂' }], isAnswer: true });
    expect(book.reactTo('lena', 'thanks! what time?', false).isAnswer).toBe(false);
    tell('jonas');
    expect(book.reactTo('jonas', 'haha', false).isAnswer).toBe(false);
    expect(book.reactTo('lena', 'thanks', false, 'lena-1580').isAnswer).toBe(false);
    expect(setup().book.reactTo('lena', 'thanks', false, 'lena-1452').isAnswer).toBe(true);
  });

  it('joins in with an emoji once, and Priya puts her ✅ beside anything', () => {
    const { react } = setup();
    expect(react('lena', { emoji: '❤️' }).reactions).toEqual([{ person: 'lena', emoji: '❤️' }]);
    expect(react('lena', { emoji: '❤️' }).reactions).toEqual([]);
    expect(react('priya', { emoji: '😂' }).reactions).toEqual([{ person: 'priya', emoji: '✅' }]);
    expect(react('priya', { emoji: '🎉' }).reactions).toEqual([]);
  });

  it('comments on a reaction taken back and on a pile of them, once per visit', () => {
    const { react } = setup();
    const takenBack = react('lena', { emoji: '👍', added: false }).offer!;
    expect(takenBack.said.body).toBe(TAKEN_BACK_LINE);
    takenBack.take();
    expect(react('marco', { emoji: '👍', added: false }).offer).toBeNull();
    const own = ['👍', '❤️', '😂', '😮', '😢', '🎉'];
    expect(react('marco', { emoji: '🎉', own }).offer?.said.body).toBe(PILE_LINE);
  });

  it('has something to say to special emoji', () => {
    const { react } = setup();
    expect(react('marco', { emoji: '🪿' }).offer?.said.body).toBe("That's a goose. It won't compile 🪿");
    expect(react('pond-club', { emoji: '🍞' }).offer?.said).toMatchObject({ sender: 'Kai', body: 'NOT. BREAD.' });
    expect(react('pond-club', { emoji: '🦆' }).reactions).toHaveLength(3);
  });
});

describe('the vote', () => {
  const { room, messageId, spots } = VOTE;

  it('is decided by the visitor’s reaction, and three conversations hear of it', () => {
    const { book, react, relay } = setup();
    expect(book.voteNudge()?.said.sender).toBe('lena');
    const result = react(room, { messageId, emoji: '🪨' }).offer!;
    expect(result.said.body).toBe(spots['🪨'].result[1]);
    result.take();
    const heard = [relay(), relay()].map((offer) => offer!.said.body);
    expect(heard[0]).toBe(heard[1]);
    const echoes = spots['🪨'].echoes.map(() => {
      const offer = relay()!;
      offer.take();
      return offer.conversationId;
    });
    expect(echoes).toEqual(['pond-club', 'lena', 'jonas']);
    expect(relay()).toBeNull();
    expect(book.voteNudge()).toBeNull();
    expect(book.voteSettlement('🌳')).toBeNull();
  });

  it('counts a spot named in a message', () => {
    const { reply } = setup();
    expect(reply(room, 'willow or rocks, hmm').body).not.toBe(spots['🌳'].result[1]);
    expect(reply(room, 'The willow please').body).toBe(spots['🌳'].result[1]);
  });

  it('takes no vote for both, then the one that is left, and none once it is decided', () => {
    const { react } = setup();
    expect(react(room, { messageId, emoji: '🪨', own: ['🌳', '🪨'] }).offer?.said.body).toBe(VOTE.both[1]);
    const result = react(room, { messageId, emoji: '🪨', added: false, own: ['🌳'] }).offer!;
    expect(result.said.body).toBe(spots['🌳'].result[1]);
    result.take();
    expect(react(room, { messageId, emoji: '🪨', own: ['🌳', '🪨'] }).offer?.said.body).toBe(VOTE.late[1]);
    expect(react(room, { messageId, emoji: '👍', own: ['🌳', '👍'] }).offer?.said.body).toBe(VOTE.offBallot[1]);
  });

  it('drops the host’s own decision when the visitor votes first', () => {
    const { book, react } = setup();
    const settlement = book.voteSettlement('🌳')!;
    react(room, { messageId, emoji: '🪨' }).offer!.take();
    expect(settlement.take()).toBe(false);
  });
});
