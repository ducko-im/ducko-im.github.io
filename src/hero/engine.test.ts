import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FIXTURE_NOW, initialState } from './data';
import { createEngine } from './engine';
import { EGG_LINES, PERSONAS, type Question, SEEDED_QUESTIONS, TAKEN_BACK_LINE, VOTE } from './script';
import { createStore } from './store';
import { createTimers } from './timers';
import type { HeroState } from './types';

function setup() {
  const store = createStore(initialState(FIXTURE_NOW));
  const engine = createEngine(store, createTimers(), { random: () => 0.5, now: () => FIXTURE_NOW });
  const state = () => store.getState();
  const last = (id: string) => state().conversations[id].messages.at(-1)!;
  return { store, engine, state, last };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('send', () => {
  it('runs delivered, read, typing, then the reply', () => {
    const { engine, state, last } = setup();
    engine.send('lena', 'hi');
    const sent = last('lena');
    expect(sent).toMatchObject({ direction: 'out', body: 'hi', status: 'sent' });
    vi.advanceTimersByTime(600);
    expect(last('lena').status).toBe('delivered');
    vi.advanceTimersByTime(900);
    expect(last('lena').status).toBe('read');
    vi.advanceTimersByTime(500);
    expect(state().conversations.lena.typing).toBe(true);
    vi.advanceTimersByTime(2250);
    expect(last('lena')).toMatchObject({ direction: 'in', sender: 'lena' });
    expect(state().conversations.lena.typing).toBe(false);
  });

  it('advances every outgoing message in one update and never moves a read one back', () => {
    const { store, engine, state } = setup();
    engine.send('lena', 'hi');
    engine.send('lena', 'there');
    const updates = vi.fn();
    store.subscribe(updates);
    vi.advanceTimersByTime(600);
    expect(updates).toHaveBeenCalledOnce();
    const statuses = state()
      .conversations.lena.messages.filter((m) => m.direction === 'out')
      .map((m) => m.status);
    expect(statuses).toEqual(['read', 'read', 'delivered', 'delivered']);
  });

  it('leaves the state alone when a status would not move', () => {
    const { store, engine } = setup();
    const before = store.getState();
    engine.advanceStatus('lena', 'lena-1375', 'delivered');
    expect(store.getState()).toBe(before);
  });

  it('gives a room message no receipts and a reply from a participant', () => {
    const { engine, state, last } = setup();
    engine.openChat('pond-club');
    engine.send('pond-club', 'peas?');
    vi.runAllTimers();
    const messages = state().conversations['pond-club'].messages;
    expect(messages.at(-2)).toMatchObject({ direction: 'out', body: 'peas?', status: 'sent' });
    const [sender, body] = PERSONAS['pond-club'].lines.pond![0];
    expect(last('pond-club')).toMatchObject({ direction: 'in', sender, body });
  });

  it('answers a burst of messages once, for what they say together', () => {
    const { engine, state, last } = setup();
    engine.send('lena', 'hey');
    engine.send('lena', 'what time again?');
    vi.runAllTimers();
    expect(last('lena').body).toBe(PERSONAS.lena.lines.when![0]);
    expect(state().conversations.lena.messages.filter((m) => m.direction === 'in')).toHaveLength(3);
  });

  it('answers a message as edited before the reply', () => {
    const { engine, last } = setup();
    engine.send('lena', "I'll bring cake");
    engine.startEdit(last('lena').id);
    engine.setEditText("I'll bring pizza");
    engine.saveEdit();
    vi.runAllTimers();
    expect(last('lena').body).toBe("Pizza?! You're the best 🙌");
  });

  it('keeps a line the contact was typing on its own for later when the visitor writes meanwhile', () => {
    const { engine, last } = setup();
    engine.tell('marco');
    vi.advanceTimersByTime(500);
    engine.send('marco', 'hi');
    vi.runAllTimers();
    expect(last('marco').body).toBe(PERSONAS.marco.lines.greeting![0]);
    engine.tell('marco');
    vi.runAllTimers();
    expect(last('marco').body).toBe(PERSONAS.marco.beats[0]);
  });

  it('signs off at a goodbye, goes offline, and leaves later messages undelivered', () => {
    const { engine, state, last } = setup();
    engine.send('lena', 'bye!');
    vi.runAllTimers();
    expect(last('lena').body).toBe(PERSONAS.lena.signOff);
    expect(state().contacts.lena.presence).toBe('offline');
    engine.send('lena', 'wait, one more thing');
    vi.runAllTimers();
    expect(last('lena')).toMatchObject({ direction: 'out', status: 'sent' });
    expect(state().conversations.lena.pendingReply).toBeNull();
  });

  it('has an offline contact sign on before the message is delivered, and answer it', () => {
    const { engine, state, last } = setup();
    engine.openChat('noah');
    engine.send('noah', 'you around?');
    vi.advanceTimersByTime(14_000);
    expect(last('noah').status).toBe('sent');
    expect(state().contacts.noah.presence).toBe('offline');
    vi.advanceTimersByTime(1000);
    expect(state().contacts.noah).toMatchObject({ presence: 'available', lastSeen: null });
    vi.runAllTimers();
    expect(last('noah')).toMatchObject({ direction: 'in', body: PERSONAS.noah.arrive });
  });

  it('has a contact on Do Not Disturb read late and answer briefly, and a second message bring them out', () => {
    const { engine, state, last } = setup();
    engine.openChat('priya');
    engine.send('priya', 'quick question');
    vi.advanceTimersByTime(1500);
    expect(last('priya').status).toBe('delivered');
    vi.runAllTimers();
    expect(last('priya').body).toBe(PERSONAS.priya.dnd);
    expect(state().contacts.priya.presence).toBe('dnd');
    engine.send('priya', 'sorry, really quick');
    vi.runAllTimers();
    expect(last('priya').body).toBe(PERSONAS.priya.arrive);
    expect(state().contacts.priya).toMatchObject({ presence: 'available', status: null });
  });

  it('sends /me as an action, and an edit can turn a message into one', () => {
    const { engine, state, last } = setup();
    engine.send('lena', '/me waves');
    expect(last('lena')).toMatchObject({ body: '/me waves', action: true });
    engine.startEdit('lena-1375');
    engine.setEditText('/me nods');
    engine.saveEdit();
    expect(state().conversations.lena.messages.find((m) => m.id === 'lena-1375')).toMatchObject({ body: '/me nods', action: true, edited: true });
  });

  it('answers a duck word with a splash and an egg reply', () => {
    const { engine, state, last } = setup();
    engine.send('lena', 'quack');
    expect(state().splash).toBe(1);
    vi.runAllTimers();
    expect(last('lena').body).toBe(EGG_LINES[0]);
  });

  it('ignores a blank message', () => {
    const { engine, state } = setup();
    engine.send('lena', '  \n ');
    expect(state().conversations.lena.messages).toHaveLength(4);
  });
});

describe('reactions', () => {
  function reactionsOn(state: HeroState, id: string, messageId: string) {
    return state.conversations[id].messages.find((m) => m.id === messageId)!.reactions;
  }

  it('come from the contact once they read the message, before the reply', () => {
    const { engine, last } = setup();
    engine.send('lena', "I'll bring cake");
    vi.advanceTimersByTime(1500);
    expect(last('lena').reactions).toEqual([]);
    vi.advanceTimersByTime(400);
    expect(last('lena')).toMatchObject({ direction: 'out', reactions: [{ emoji: '❤️', people: ['lena'] }] });
    vi.runAllTimers();
    expect(last('lena').body).toBe("Cake?! You're the best 🙌");
  });

  it('can be the whole answer, which leaves nothing pending', () => {
    const { engine, state, last } = setup();
    engine.send('lena', 'haha');
    vi.runAllTimers();
    expect(last('lena')).toMatchObject({ body: 'haha', reactions: [{ emoji: '😂', people: ['lena'] }] });
    expect(state().conversations.lena).toMatchObject({ pendingReply: null, typing: false });
  });

  it('pile up in a room, and a contact’s next one takes the last one’s place', () => {
    const { engine, state } = setup();
    engine.openChat('pond-club');
    engine.send('pond-club', "I'll bring cake");
    engine.openChat('marco');
    engine.send('marco', 'did you review it?');
    vi.advanceTimersByTime(2000);
    const sent = (id: string) => state().conversations[id].messages.findLast((m) => m.direction === 'out')!;
    expect(sent('marco').reactions).toEqual([{ emoji: '👀', people: ['marco'] }]);
    vi.runAllTimers();
    expect(sent('marco').reactions).toEqual([{ emoji: '✅', people: ['marco'] }]);
    expect(sent('pond-club').reactions).toEqual([{ emoji: '🎉', people: ['Amara', 'Kai', 'Mateo'] }]);
  });

  it('come from the others in a room to what one of them says', () => {
    const { engine, last } = setup();
    engine.tell('pond-club');
    vi.runAllTimers();
    expect(last('pond-club').reactions).toEqual([{ emoji: '😂', people: ['Mateo'] }]);
  });

  it.each([
    ['noah', '🙈'],
    ['priya', '✅'],
  ])('come from %s, back online, to the message that waited for them', (id, emoji) => {
    const { engine, state } = setup();
    engine.updateContact(id, { presence: 'available', status: null });
    vi.runAllTimers();
    expect(state().conversations[id].messages).toMatchObject([{ status: 'read', reactions: [{ emoji, people: [id] }] }]);
  });

  it('by the visitor toggle, count nothing unread, and get an answer once they have settled', () => {
    const { engine, state, last } = setup();
    engine.toggleReaction('lena-1580', '❤️');
    expect(reactionsOn(state(), 'lena', 'lena-1580')).toEqual([{ emoji: '❤️', people: ['me'] }]);
    vi.runAllTimers();
    expect(reactionsOn(state(), 'lena', 'lena-1580')).toEqual([{ emoji: '❤️', people: ['me', 'lena'] }]);
    expect(last('lena').body).toBe(SEEDED_QUESTIONS['lena-1580'].yes);
    engine.toggleReaction('lena-1580', '❤️');
    vi.runAllTimers();
    expect(reactionsOn(state(), 'lena', 'lena-1580')).toEqual([{ emoji: '❤️', people: ['lena'] }]);
    expect(last('lena').body).toBe(TAKEN_BACK_LINE);
  });

  it('wait with their answer until the conversation has replied to a message', () => {
    const { engine, state } = setup();
    engine.send('lena', 'what time?');
    engine.toggleReaction('lena-1580', '👍');
    vi.runAllTimers();
    const said = state()
      .conversations.lena.messages.slice(-2)
      .map((m) => m.body);
    expect(said).toEqual([PERSONAS.lena.lines.when![0], SEEDED_QUESTIONS['lena-1580'].yes]);
  });

  it('decide the vote', () => {
    const { engine, last } = setup();
    engine.openChat(VOTE.room);
    engine.toggleReaction(VOTE.messageId, '🌳');
    vi.runAllTimers();
    expect(last(VOTE.room)).toMatchObject({ sender: VOTE.host, body: VOTE.spots['🌳'].result[1] });
  });

  it.each([['The willow please'], ['Willow, thanks!'], ['haha the willow']])('come beside the count of a vote typed as "%s"', (text) => {
    const { engine, last } = setup();
    engine.openChat(VOTE.room);
    engine.send(VOTE.room, text);
    vi.runAllTimers();
    expect(last(VOTE.room).body).toBe(VOTE.spots['🌳'].result[1]);
  });

  it.each<[string, (engine: ReturnType<typeof setup>['engine']) => void]>([
    ['the tab was closed', (engine) => engine.closeTab(VOTE.room)],
    [
      'the visitor went offline',
      (engine) => {
        engine.setPresence('offline');
        engine.setPresence('available');
      },
    ],
    ['the visitor reacted to another message', (engine) => engine.toggleReaction('pond-club-840', '👍')],
    ['the host settles the vote', (engine) => engine.settleVote()],
  ])('count as a vote even when %s before the answer is due', (_, interrupt) => {
    const { engine, state, last } = setup();
    engine.openChat(VOTE.room);
    engine.toggleReaction(VOTE.messageId, '🌳');
    interrupt(engine);
    vi.runAllTimers();
    engine.settleVote();
    vi.runAllTimers();
    expect(last(VOTE.room).body).toBe(VOTE.spots['🌳'].result[1]);
    expect(reactionsOn(state(), VOTE.room, VOTE.messageId)).toEqual([
      { emoji: '🌳', people: ['Amara', 'me'] },
      { emoji: '🪨', people: ['Mateo'] },
    ]);
  });

  it('say nothing about an off-ballot emoji taken back at once', () => {
    const { engine, last } = setup();
    engine.openChat(VOTE.room);
    engine.toggleReaction(VOTE.messageId, '👍');
    engine.toggleReaction(VOTE.messageId, '👍');
    vi.runAllTimers();
    expect(last(VOTE.room).id).toBe(VOTE.messageId);
  });

  it('make it rain ducks with a duck, and rank the picker’s six', () => {
    const { engine, state } = setup();
    engine.toggleReaction('lena-1580', '🦆');
    engine.toggleReaction('lena-1452', '🦆');
    expect(state().splash).toBe(2);
    engine.openPicker('lena-1452');
    expect(state().popover).toMatchObject({ kind: 'picker', messageId: 'lena-1452', emojis: expect.arrayContaining(['🦆']) });
  });

  it('do nothing while offline, and get no answer from someone who signed off', () => {
    const { engine, state, last } = setup();
    engine.setPresence('offline');
    engine.toggleReaction('lena-1580', '❤️');
    expect(reactionsOn(state(), 'lena', 'lena-1580')).toEqual([]);
    engine.setPresence('available');
    engine.send('lena', 'bye!');
    vi.runAllTimers();
    engine.toggleReaction('lena-1580', '❤️');
    vi.runAllTimers();
    expect(reactionsOn(state(), 'lena', 'lena-1580')).toEqual([{ emoji: '❤️', people: ['me'] }]);
    expect(last('lena').body).toBe(PERSONAS.lena.signOff);
  });

  it('keep an emoji nobody has anymore in the open list, and take in a new one', () => {
    const { engine, state } = setup();
    engine.toggleReaction('lena-1580', '😮');
    engine.listReactions('lena-1580');
    engine.toggleReaction('lena-1580', '😮');
    engine.toggleReaction('lena-1580', '🎉');
    expect(state().popover).toMatchObject({ kind: 'reactions', emojis: ['😮', '🎉'] });
    expect(reactionsOn(state(), 'lena', 'lena-1580')).toEqual([{ emoji: '🎉', people: ['me'] }]);
  });
});

describe('replies', () => {
  it('quote the message the visitor answers, and keep to its question', () => {
    const { engine, state, last } = setup();
    engine.tell('lena');
    vi.runAllTimers();
    const asked = last('lena');
    engine.tell('lena');
    vi.runAllTimers();
    engine.startReply(asked.id);
    engine.send('lena', 'yes');
    expect(last('lena').quote).toEqual({ messageId: asked.id, sender: 'lena', body: asked.body });
    expect(state().conversations.lena.replyingTo).toBeNull();
    vi.runAllTimers();
    expect(last('lena').body).toBe((PERSONAS.lena.beats[0] as Question).yes);
  });

  it('come with a quote from the cast once other messages stand in between', () => {
    const { engine, last } = setup();
    engine.send('lena', 'what time?');
    const question = last('lena');
    vi.advanceTimersByTime(2100);
    engine.receive('lena', { sender: 'lena', body: 'by the way' });
    vi.runAllTimers();
    expect(last('lena').quote).toEqual({ messageId: question.id, sender: 'me', body: 'what time?' });
    engine.send('lena', 'where?');
    vi.runAllTimers();
    expect(last('lena').quote).toBeNull();
  });

  it('belong to their own conversation and can be cancelled', () => {
    const { engine, state } = setup();
    engine.startReply('lena-1580');
    engine.activateTab('marco');
    engine.cancelReply();
    expect(state().conversations.lena.replyingTo).toBe('lena-1580');
    engine.activateTab('lena');
    engine.cancelReply();
    expect(state().conversations.lena.replyingTo).toBeNull();
  });
});

describe('receive', () => {
  it('counts unread for every inactive conversation, open tab or not, and never for the active one', () => {
    const { engine, state } = setup();
    engine.closeTab('pond-club');
    engine.receive('marco', { sender: 'marco', body: 'ping' });
    engine.receive('pond-club', { sender: 'Kai', body: 'hey' });
    engine.receive('lena', { sender: 'lena', body: 'hi' });
    expect(state().conversations.marco.unread).toBe(1);
    expect(state().conversations['pond-club'].unread).toBe(4);
    expect(state().conversations.lena.unread).toBe(0);
    expect(state().openTabs).not.toContain('pond-club');
  });

  it('counts unread in the active conversation while the chat window is not key, until it is', () => {
    const { engine, state } = setup();
    engine.setFrontWindow('contacts');
    engine.receive('lena', { sender: 'lena', body: 'hi' });
    expect(state().conversations.lena.unread).toBe(1);
    engine.setFrontWindow('chat');
    expect(state().conversations.lena.unread).toBe(0);
  });

  it('gives a contact’s chat a background tab and opens a closed chat window behind Contacts, but not for a room', () => {
    const { engine, state } = setup();
    engine.closeChatWindow();
    engine.receive('pond-club', { sender: 'Kai', body: 'hey' });
    expect(state().chatWindowOpen).toBe(false);
    engine.receive('jonas', { sender: 'jonas', body: 'ping' });
    expect(state()).toMatchObject({
      chatWindowOpen: true,
      frontWindow: 'contacts',
      activeConversationId: 'lena',
      openTabs: ['lena', 'marco', 'pond-club', 'jonas'],
    });
    expect(state().conversations.jonas.unread).toBe(1);
  });

  it('shows a contact’s chat when it is the only tab, leaving the roster’s selection alone', () => {
    const { engine, state } = setup();
    ['lena', 'marco', 'pond-club'].forEach((id) => engine.closeTab(id));
    engine.closeChatWindow();
    engine.selectRow('priya');
    engine.receive('jonas', { sender: 'jonas', body: 'ping' });
    expect(state()).toMatchObject({ chatWindowOpen: true, frontWindow: 'contacts', activeConversationId: 'jonas', selectedRowId: 'priya' });
    expect(state().conversations.jonas.unread).toBe(1);
  });

  it('counts nothing for a contact’s chat shown in a key chat window that had no tab, and clears its old count', () => {
    const { engine, state } = setup();
    engine.receive('jonas', { sender: 'jonas', body: 'ping' });
    ['lena', 'marco', 'pond-club', 'jonas'].forEach((id) => engine.closeTab(id));
    engine.receive('jonas', { sender: 'jonas', body: 'again' });
    expect(state()).toMatchObject({ activeConversationId: 'jonas', frontWindow: 'chat' });
    expect(state().conversations.jonas.unread).toBe(0);
  });
});

describe('selectRow, openChat and activateTab', () => {
  it('selects a row without opening anything', () => {
    const { engine, state } = setup();
    engine.setFrontWindow('contacts');
    engine.selectRow('jonas');
    expect(state()).toMatchObject({ openTabs: ['lena', 'marco', 'pond-club'], activeConversationId: 'lena', selectedRowId: 'jonas', frontWindow: 'contacts' });
  });

  it('moves the selection through the expanded groups’ rows and stops at the ends', () => {
    const { engine, state } = setup();
    engine.toggleGroup('work');
    engine.selectAdjacentRow(1);
    engine.selectAdjacentRow(1);
    expect(state().selectedRowId).toBe('pond-club');
    engine.selectAdjacentRow(1);
    expect(state().selectedRowId).toBe('pond-club');
    engine.selectRow(null);
    engine.selectAdjacentRow(1);
    expect(state().selectedRowId).toBe('jonas');
  });

  it('opens one tab for a new conversation and brings the chat window forward', () => {
    const { engine, state } = setup();
    engine.closeChatWindow();
    engine.openChat('jonas');
    engine.openChat('jonas');
    expect(state().openTabs).toEqual(['lena', 'marco', 'pond-club', 'jonas']);
    expect(state()).toMatchObject({ activeConversationId: 'jonas', selectedRowId: 'jonas', chatWindowOpen: true, frontWindow: 'chat' });
  });

  it('closes the overflow menu when a tab is picked from it', () => {
    const { engine, state } = setup();
    engine.openOverflowMenu(['marco']);
    engine.activateTab('marco');
    expect(state()).toMatchObject({ openMenu: null, activeConversationId: 'marco', selectedRowId: 'lena' });
  });
});

describe('closeTab', () => {
  it('drops the pending reply and activates the right neighbor', () => {
    const { engine, state, last } = setup();
    engine.send('lena', 'hi');
    vi.advanceTimersByTime(2100);
    engine.closeTab('lena');
    vi.runAllTimers();
    expect(last('lena').direction).toBe('out');
    expect(state().conversations.lena.typing).toBe(false);
    expect(state().activeConversationId).toBe('marco');
  });

  it('falls back to the left neighbor when closing the rightmost tab', () => {
    const { engine, state } = setup();
    engine.activateTab('pond-club');
    engine.closeTab('pond-club');
    expect(state().activeConversationId).toBe('marco');
  });

  it('clears the neighbor’s unread and leaves the roster’s selection alone', () => {
    const { engine, state } = setup();
    engine.receive('marco', { sender: 'marco', body: 'ping' });
    engine.closeTab('lena');
    expect(state().conversations.marco.unread).toBe(0);
    expect(state().selectedRowId).toBe('lena');
  });

  it('leaves another conversation’s edit and the active conversation alone when closing a background tab', () => {
    const { engine, state } = setup();
    engine.startEdit('lena-1375');
    engine.closeTab('marco');
    expect(state().activeConversationId).toBe('lena');
    expect(state().conversations.lena.edit).toEqual({ messageId: 'lena-1375', text: 'See you there!' });
  });

  it('shows the empty state after the last tab and ignores sends', () => {
    const { engine, state } = setup();
    ['lena', 'marco', 'pond-club'].forEach((id) => engine.closeTab(id));
    expect(state().activeConversationId).toBeNull();
    engine.send('lena', 'hi');
    expect(state().conversations.lena.messages).toHaveLength(4);
  });
});

describe('closeChatWindow', () => {
  it('keeps the tabs and makes Contacts key, and a pending reply opens the window again behind it', () => {
    const { engine, state, last } = setup();
    engine.send('lena', 'hi');
    engine.closeChatWindow();
    expect(state()).toMatchObject({ chatWindowOpen: false, frontWindow: 'contacts', openTabs: ['lena', 'marco', 'pond-club'], activeConversationId: 'lena' });
    vi.runAllTimers();
    expect(last('lena').direction).toBe('in');
    expect(state()).toMatchObject({ chatWindowOpen: true, frontWindow: 'contacts' });
    expect(state().conversations.lena.unread).toBe(1);
  });
});

describe('offline', () => {
  it('changes the state once when going offline with nothing in flight', () => {
    const { store, engine } = setup();
    const updates = vi.fn();
    store.subscribe(updates);
    engine.setPresence('offline');
    expect(updates).toHaveBeenCalledOnce();
  });

  it('appends no reply when going offline mid-flight', () => {
    const { engine, last } = setup();
    engine.send('lena', 'hi');
    vi.advanceTimersByTime(800);
    engine.setPresence('offline');
    vi.runAllTimers();
    expect(last('lena')).toMatchObject({ direction: 'out', status: 'delivered' });
  });

  it('holds a message sent offline and resumes it on reconnect', () => {
    const { engine, last } = setup();
    engine.setPresence('offline');
    engine.send('lena', 'hi');
    expect(last('lena').status).toBe('sending');
    expect(vi.getTimerCount()).toBe(0);
    engine.setPresence('available');
    expect(last('lena').status).toBe('sent');
    vi.advanceTimersByTime(600);
    expect(last('lena').status).toBe('delivered');
    vi.advanceTimersByTime(900);
    expect(last('lena').status).toBe('read');
    vi.runAllTimers();
    expect(last('lena').direction).toBe('in');
  });

  it('sends a message held in a room or a closed tab on reconnect too', () => {
    const { engine, last } = setup();
    engine.setPresence('offline');
    for (const id of ['pond-club', 'marco']) {
      engine.openChat(id);
      engine.send(id, 'hi');
      expect(last(id).status).toBe('sending');
    }
    engine.closeTab('marco');
    engine.setPresence('available');
    expect(last('pond-club').status).toBe('sent');
    expect(last('marco').status).toBe('sent');
  });

  it('works with no active conversation, and the next one sends normally', () => {
    const { engine, last } = setup();
    ['lena', 'marco', 'pond-club'].forEach((id) => engine.closeTab(id));
    engine.setPresence('offline');
    engine.setPresence('available');
    engine.openChat('jonas');
    engine.send('jonas', 'hi');
    vi.runAllTimers();
    expect(last('jonas')).toMatchObject({ direction: 'in', sender: 'jonas' });
  });

  it('keeps pending replies through away, extended away and do not disturb', () => {
    const { engine, state, last } = setup();
    engine.send('lena', 'hi');
    engine.setPresence('away');
    engine.setPresence('xa');
    engine.setPresence('dnd');
    expect(state().ownPresence).toBe('dnd');
    vi.runAllTimers();
    expect(last('lena').direction).toBe('in');
  });
});

describe('edit', () => {
  it('replaces the body, closes the edit and schedules nothing', () => {
    const { engine, state, last } = setup();
    engine.startEdit('lena-1375');
    engine.setEditText('See you at six! ');
    engine.saveEdit();
    expect(last('lena')).toMatchObject({ id: 'lena-1375', body: 'See you at six!', edited: true });
    expect(state().conversations.lena.messages).toHaveLength(4);
    expect(state().conversations.lena.edit).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('leaves the draft alone, and sends it as a new message while the edit stays open', () => {
    const { engine, state, last } = setup();
    engine.setDraft('On my way');
    engine.startEdit('lena-1375');
    expect(state().conversations.lena.draft).toBe('On my way');
    engine.send('lena', 'On my way');
    expect(last('lena')).toMatchObject({ direction: 'out', body: 'On my way', edited: false });
    expect(state().conversations.lena.edit).toEqual({ messageId: 'lena-1375', text: 'See you there!' });
  });

  it('closes an unchanged edit without marking the message edited, and saves no blank text', () => {
    const { engine, state, last } = setup();
    engine.startEdit('lena-1375');
    engine.setEditText('  ');
    engine.saveEdit();
    expect(state().conversations.lena.edit).toEqual({ messageId: 'lena-1375', text: '  ' });
    engine.setEditText('See you there! ');
    engine.saveEdit();
    expect(state().conversations.lena.edit).toBeNull();
    expect(last('lena')).toMatchObject({ body: 'See you there!', edited: false });
  });

  it('opens only the visitor’s own messages, one at a time', () => {
    const { engine, state } = setup();
    engine.startEdit('lena-1372');
    expect(state().conversations.lena.edit).toBeNull();
    engine.startEdit('lena-1375');
    engine.setEditText('changed');
    engine.startEdit('lena-1375');
    expect(state().conversations.lena.edit).toEqual({ messageId: 'lena-1375', text: 'See you there!' });
  });

  it('edits the newest message from an empty composer only when it is the visitor’s own and none is open', () => {
    const { engine, state, last } = setup();
    engine.setDraft('x');
    expect(engine.editLastMessage()).toBe(false);
    engine.setDraft('');
    expect(engine.editLastMessage()).toBe(true);
    expect(state().conversations.lena.edit?.messageId).toBe(last('lena').id);
    engine.setEditText('changed');
    expect(engine.editLastMessage()).toBe(false);
    expect(state().conversations.lena.edit?.text).toBe('changed');
    engine.cancelEdit();
    engine.receive('lena', { sender: 'lena', body: 'hi' });
    expect(engine.editLastMessage()).toBe(false);
  });

  it('keeps an edit to its own conversation across tab switches', () => {
    const { engine, state, last } = setup();
    engine.startEdit('lena-1375');
    engine.activateTab('marco');
    expect(state().conversations.marco.edit).toBeNull();
    engine.setEditText('changed');
    expect(state().conversations.lena.edit?.text).toBe('See you there!');
    engine.send('marco', 'yo');
    expect(last('marco')).toMatchObject({ direction: 'out', body: 'yo', edited: false });
    expect(last('lena')).toMatchObject({ body: 'See you there!', edited: false });
    engine.activateTab('lena');
    expect(state().conversations.lena.edit).toEqual({ messageId: 'lena-1375', text: 'See you there!' });
  });

  it('keeps a draft across tab switches', () => {
    const { engine, state } = setup();
    engine.setDraft('hel');
    engine.activateTab('marco');
    engine.activateTab('lena');
    expect(state().conversations.lena.draft).toBe('hel');
  });

  it('lets a pending reply arrive after cancelling an edit', () => {
    const { engine, last } = setup();
    engine.send('lena', 'hi');
    engine.startEdit(last('lena').id);
    engine.cancelEdit();
    vi.runAllTimers();
    expect(last('lena').direction).toBe('in');
  });

  it('resets the composer of a closed conversation', () => {
    const { engine, state } = setup();
    engine.setDraft('hel');
    engine.startEdit('lena-1375');
    engine.closeTab('lena');
    expect(state().conversations.lena).toMatchObject({ draft: '', edit: null });
  });
});

describe('hints and the duck', () => {
  it('clears a hint on its own', () => {
    const { engine, state } = setup();
    engine.showHint('info');
    expect(state().hint).toEqual({ anchorId: 'info' });
    vi.advanceTimersByTime(2500);
    expect(state().hint).toBeNull();
  });

  it('turns on duck mode at the seventh quick poke, not before', () => {
    const { engine, state } = setup();
    for (let i = 0; i < 6; i++) engine.pokeDuck();
    expect(state().duckMode).toBe(false);
    engine.pokeDuck();
    expect(state().duckMode).toBe(true);
  });
});
