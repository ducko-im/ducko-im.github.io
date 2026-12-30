import { isAction, parseOutgoing } from './commands';
import { EMPTY_INPUT, newMessageId } from './data';
import { DUCK, canReact, countUse, emojisOf, hasReacted, isListingAt, popoverAt, withReaction, withoutReaction } from './reactions';
import { type Offer, type PersonReaction, type Said, type Situation, type VisitorReaction, createReplyBook } from './replies';
import { type Spot, VOTE } from './script';
import type { Store } from './store';
import type { Timers } from './timers';
import type { Contact, Conversation, HeroState, HeroWindow, Message, MessageStatus, Popover, Presence, Quote, Reaction } from './types';

const STATUS_RANK: Record<MessageStatus, number> = { sending: 0, sent: 1, delivered: 2, read: 3 };
const SITUATIONS: Record<Exclude<Presence, 'offline'>, Situation> = { available: 'available', away: 'away', xa: 'away', dnd: 'dnd' };
const POKES_FOR_DUCK_MODE = 7;
/** Between two of the cast's reactions: a room's members come one after another, and a contact changes their mind later. */
const ROOM_REACTION_GAP_MS = 700;
const CONTACT_REACTION_GAP_MS = 4000;
/** How long the cast waits for the visitor to finish reacting. */
const REACTION_ANSWER_DELAY_MS = 1000;
/** No context menu, popover or tapped message, as after the conversation changes. */
const NOTHING_OPEN: Pick<HeroState, 'contextMenu' | 'popover' | 'tappedMessageId'> = { contextMenu: null, popover: null, tappedMessageId: null };

function patchConversation(state: HeroState, id: string, fn: (conversation: Conversation) => Conversation): HeroState {
  return { ...state, conversations: { ...state.conversations, [id]: fn(state.conversations[id]) } };
}

/** As in Ducko, a reaction counts as nothing unread. The open list of all reactions takes in a new emoji. */
function patchReactions(state: HeroState, conversationId: string, messageId: string, fn: (reactions: Reaction[]) => Reaction[]): HeroState {
  const message = state.conversations[conversationId].messages.find((m) => m.id === messageId);
  const reactions = message && fn(message.reactions);
  if (!reactions || reactions === message.reactions) return state;
  const next = patchConversation(state, conversationId, (c) => ({ ...c, messages: c.messages.map((m) => (m === message ? { ...m, reactions } : m)) }));
  if (!isListingAt(state, messageId)) return next;
  return { ...next, popover: { ...state.popover, emojis: [...new Set([...state.popover.emojis, ...reactions.map((r) => r.emoji)])] } };
}

/** As in Ducko, the visitor sees a conversation only while it is the active one in an open, key chat window. */
function isInView(state: HeroState, id: string): boolean {
  return state.chatWindowOpen && state.frontWindow === 'chat' && state.activeConversationId === id;
}

function markSeen(state: HeroState): HeroState {
  const id = state.activeConversationId;
  if (id === null || !isInView(state, id) || state.conversations[id].unread === 0) return state;
  return patchConversation(state, id, (c) => ({ ...c, unread: 0 }));
}

/** Switches the chat window's conversation and, unless `quietly`, brings the window forward. */
function activate(state: HeroState, id: string | null, { quietly = false } = {}): HeroState {
  return markSeen({
    ...state,
    activeConversationId: id,
    tabReveals: state.tabReveals + 1,
    ...NOTHING_OPEN,
    frontWindow: quietly ? state.frontWindow : 'chat',
  });
}

function withChatTab(state: HeroState, id: string): HeroState {
  return { ...state, openTabs: state.openTabs.includes(id) ? state.openTabs : [...state.openTabs, id], chatWindowOpen: true };
}

/** As in Ducko, a contact's message gives its chat a tab, shown only when no other is, and opens a closed chat window behind the key one. */
function openQuietly(state: HeroState, id: string): HeroState {
  const next = withChatTab(state, id);
  return next.activeConversationId === null ? activate(next, id, { quietly: true }) : next;
}

type NewMessageExtras = Partial<Pick<Message, 'id' | 'time' | 'quote' | 'reactions'>>;

export interface EngineOptions {
  random?: () => number;
  now?: () => number;
}

/** The timers of the cast's reactions in a conversation, apart from its own, which the visitor's next message cancels. */
const castOwner = (conversationId: string) => `cast:${conversationId}`;
/** The timer that waits for the visitor to finish reacting. */
const visitorOwner = (conversationId: string) => `visitor:${conversationId}`;

/**
 * Owns every change to the live hero. Messages enter a conversation only through `send`, `receive` and the intro's
 * `replay`, reactions change only through `patchReactions`, and the active conversation changes only through `activate`, so
 * that bookkeeping lives in one place.
 */
export function createEngine(store: Store<HeroState>, timers: Timers, { random = Math.random, now = Date.now }: EngineOptions = {}) {
  const { getState, update } = store;
  const pick = <T>(items: T[]): T => items[Math.floor(random() * items.length)];
  const between = (min: number, max: number) => min + random() * (max - min);
  const book = createReplyBook(voice);
  let pokes = 0;

  /** `id`, `time` and `reactions` are for the intro, which replays the seeded messages as they are. */
  function newMessage(message: Pick<Message, 'direction' | 'sender' | 'body' | 'action'> & NewMessageExtras): Message {
    return { id: newMessageId(), time: now(), status: 'sent', edited: false, reactions: [], quote: null, ...message };
  }

  function receive(conversationId: string, incoming: Pick<Message, 'sender' | 'body'> & NewMessageExtras): string {
    const message = newMessage({ ...incoming, direction: 'in', action: isAction(incoming.body) });
    update((s) => {
      const opened = s.conversations[conversationId].kind === 'chat' ? openQuietly(s, conversationId) : s;
      return patchConversation(opened, conversationId, (c) => ({
        ...c,
        messages: [...c.messages, message],
        unread: isInView(opened, conversationId) ? c.unread : c.unread + 1,
      }));
    });
    return message.id;
  }

  /** The intro's own lines: an outgoing message with no lifecycle, whose status the intro advances itself. */
  function replay(conversationId: string, { id, body, time }: Pick<Message, 'id' | 'body' | 'time'>) {
    const message = newMessage({ id, direction: 'out', sender: 'me', body, time, action: false });
    update((s) => patchConversation(s, conversationId, (c) => ({ ...c, messages: [...c.messages, message] })));
  }

  function updateReactions(conversationId: string, messageId: string, fn: (reactions: Reaction[]) => Reaction[]) {
    update((s) => patchReactions(s, conversationId, messageId, fn));
  }

  /** Puts the cast's reactions on a message, one after another. A contact's next one takes the last one's place. */
  function castReact(conversationId: string, messageId: string, reactions: PersonReaction[]) {
    const isRoom = getState().conversations[conversationId].kind === 'room';
    reactions.forEach(({ person, emoji }, index) => {
      timers.schedule(castOwner(conversationId), 400 + index * (isRoom ? ROOM_REACTION_GAP_MS : CONTACT_REACTION_GAP_MS), () =>
        updateReactions(conversationId, messageId, (current) => {
          const replaced = isRoom ? undefined : reactions[index - 1];
          return withReaction(replaced ? withoutReaction(current, person, replaced.emoji) : current, person, emoji);
        }),
      );
    });
  }

  function say(conversationId: string, said: Said, quote: Quote | null = null) {
    const messageId = receive(conversationId, { sender: said.sender, body: said.body, quote });
    if (said.question) book.asked(conversationId, messageId, said.question);
    castReact(conversationId, messageId, said.reactions);
  }

  /** Moves the matching messages forward to `status`, never back, in one update. Leaves the state untouched when none moves. */
  function advanceMessages(conversationId: string, status: MessageStatus, matches: (message: Message) => boolean) {
    update((s) => {
      const { messages } = s.conversations[conversationId];
      const advanced = messages.map((m) => (matches(m) && STATUS_RANK[status] > STATUS_RANK[m.status] ? { ...m, status } : m));
      return advanced.every((m, index) => m === messages[index]) ? s : patchConversation(s, conversationId, (c) => ({ ...c, messages: advanced }));
    });
  }

  function advanceStatus(conversationId: string, messageId: string, status: MessageStatus) {
    advanceMessages(conversationId, status, (m) => m.id === messageId);
  }

  function advanceOutgoing(conversationId: string, status: MessageStatus) {
    advanceMessages(conversationId, status, (m) => m.direction === 'out');
  }

  function setTyping(conversationId: string, typing: boolean) {
    update((s) => (s.conversations[conversationId].typing === typing ? s : patchConversation(s, conversationId, (c) => ({ ...c, typing }))));
  }

  /** Who says a line that names no sender: the contact, or someone in the room. */
  function voice(conversationId: string): string {
    const s = getState();
    return s.conversations[conversationId].kind === 'room' ? pick(s.rooms[conversationId].participants).nickname : conversationId;
  }

  /** A signed-off contact stays offline for the rest of the visit. */
  function updateContact(id: string, patch: Partial<Pick<Contact, 'presence' | 'status'>>) {
    if (book.isSignedOff(id) && patch.presence !== 'offline') return;
    const comesOnline = patch.presence === 'available' && ['offline', 'dnd'].includes(getState().contacts[id].presence);
    update((s) => {
      const contact = { ...s.contacts[id], ...patch };
      // A contact who comes online has no last-seen time to show the next time they go offline.
      if (contact.presence !== 'offline') contact.lastSeen = null;
      return { ...s, contacts: { ...s.contacts, [id]: contact } };
    });
    if (comesOnline) catchUp(id);
  }

  /**
   * The first time a contact with an `arriveReaction` is back at their screen, they read the message that waited longest
   * for them and react to it, however old it is.
   */
  function catchUp(id: string) {
    const waiting = getState().conversations[id].messages.find((m) => m.direction === 'out' && m.status !== 'read');
    const reaction = waiting && book.arrivalReaction(id);
    if (!reaction) return;
    advanceStatus(id, waiting.id, 'read');
    castReact(id, waiting.id, [reaction]);
  }

  function situationOf(conversationId: string, arriving: boolean): Situation {
    const s = getState();
    if (arriving) return 'arriving';
    if (s.conversations[conversationId].kind === 'room') return 'available';
    const { presence } = s.contacts[conversationId];
    return presence === 'offline' ? 'available' : SITUATIONS[presence];
  }

  /** The visitor's messages that await a reply, as they read now, edits included. */
  function awaitingReply(conversationId: string): { messages: Message[]; text: string; egg: boolean } {
    const { messages, pendingReply } = getState().conversations[conversationId];
    const awaiting = messages.filter((m) => pendingReply!.messageIds.includes(m.id));
    return { messages: awaiting, text: awaiting.map((m) => m.body).join('\n'), egg: pendingReply!.egg };
  }

  /** The cast's reactions to the visitor's messages. Returns whether they say it all, which leaves no reply owed. */
  function reactToVisitor(conversationId: string): boolean {
    const { messages, text, egg } = awaitingReply(conversationId);
    const newest = messages.at(-1)!;
    const { reactions, isAnswer } = book.reactTo(conversationId, text, egg, newest.quote?.messageId);
    castReact(conversationId, newest.id, reactions);
    if (!isAnswer) return false;
    book.hear(conversationId, text);
    update((s) => patchConversation(s, conversationId, (c) => ({ ...c, pendingReply: null })));
    return true;
  }

  function commitReply(conversationId: string, arriving: boolean) {
    const conversation = getState().conversations[conversationId];
    const { messages, text, egg } = awaitingReply(conversationId);
    const newest = messages.at(-1)!;
    book.hear(conversationId, text);
    const reply = book.reply(conversationId, text, situationOf(conversationId, arriving), egg, newest.quote?.messageId);
    update((state) => patchConversation(state, conversationId, (c) => ({ ...c, typing: false, pendingReply: null })));
    if (reply.arrives) updateContact(conversationId, { presence: 'available', status: null });
    // With other messages in between, the reply says which one it answers.
    const isLast = conversation.messages.at(-1) === newest;
    say(conversationId, reply, isLast ? null : quoteOf(newest));
    // Not the conversation's own timer, which a message sent right after the sign-off would cancel.
    if (reply.signsOff && conversation.kind === 'chat')
      timers.schedule('presence', 1500, () => updateContact(conversationId, { presence: 'offline', status: null }));
  }

  /** Delivered, then read once the contact gets to it, then a reaction or not, and unless that says it all, typing and one reply. */
  function replyLifecycle(conversationId: string, arriving: boolean) {
    const presence = getState().contacts[conversationId].presence;
    const readAt = presence === 'available' ? 1500 : between(5000, 9000);
    timers.schedule(conversationId, 600, () => advanceOutgoing(conversationId, 'delivered'));
    timers.schedule(conversationId, readAt, () => {
      advanceOutgoing(conversationId, 'read');
      // Someone on Do Not Disturb or just back online doesn't react, since their reply is about that first.
      if (presence !== 'dnd' && !arriving && reactToVisitor(conversationId)) return;
      timers.schedule(conversationId, 500, () => setTyping(conversationId, true));
      timers.schedule(conversationId, 500 + between(1500, 3000), () => commitReply(conversationId, arriving));
    });
  }

  /**
   * The reply owed for the visitor's latest messages, timed by the contact's presence. Away and Do Not Disturb read late.
   * An offline contact signs on first, leaving the messages undelivered until then. A conversation that signed off never
   * answers. Rooms skip the receipts and typing and get only the reactions and the reply.
   */
  function scheduleLifecycle(conversationId: string) {
    timers.cancelOwner(conversationId);
    if (book.isSignedOff(conversationId)) return;
    const s = getState();
    if (s.conversations[conversationId].kind === 'room') {
      timers.schedule(conversationId, 1000, () => {
        if (!reactToVisitor(conversationId)) timers.schedule(conversationId, between(1500, 3000), () => commitReply(conversationId, false));
      });
    } else if (s.contacts[conversationId].presence === 'offline') {
      timers.schedule(conversationId, between(10_000, 20_000), () => {
        updateContact(conversationId, { presence: 'available', status: null });
        replyLifecycle(conversationId, true);
      });
    } else {
      replyLifecycle(conversationId, false);
    }
  }

  /**
   * Whether the conversation is busy with the visitor (a reply owed, even one held while the visitor is offline) or
   * typing, so anything it would bring up on its own waits.
   */
  function isBusy(conversationId: string): boolean {
    const { pendingReply, typing } = getState().conversations[conversationId];
    return pendingReply !== null || typing;
  }

  /** Whether the conversation can bring something up now: it hasn't signed off, isn't busy, and is a room or an online contact. */
  function canSpeak(conversationId: string): boolean {
    const s = getState();
    if (book.isSignedOff(conversationId) || isBusy(conversationId)) return false;
    return s.conversations[conversationId].kind === 'room' || s.contacts[conversationId].presence !== 'offline';
  }

  /**
   * Says an offered line after typing, as a reply has; a room skips the typing. The line is claimed only on delivery, so
   * one cancelled by the visitor's message or going offline is offered again later.
   */
  function speak(conversationId: string, offer: Offer | null) {
    if (!offer) return;
    const deliver = () => {
      if (offer.take()) say(conversationId, offer.said);
    };
    if (getState().conversations[conversationId].kind === 'room') return deliver();
    setTyping(conversationId, true);
    timers.schedule(conversationId, 1500, () => {
      setTyping(conversationId, false);
      deliver();
    });
  }

  /** Stops a conversation's lifecycle where it stands: messages keep their status and typing stops. `pendingReply` stays, so `resumePending` can restart it. */
  function abortConversation(conversationId: string) {
    for (const owner of [conversationId, castOwner(conversationId), visitorOwner(conversationId)]) timers.cancelOwner(owner);
    setTyping(conversationId, false);
  }

  function resumePending() {
    for (const conversation of Object.values(getState().conversations)) {
      if (conversation.pendingReply) scheduleLifecycle(conversation.id);
    }
  }

  /** The active conversation, whose composer and edit the visitor works in. */
  function activeConversation(): Conversation | undefined {
    const { activeConversationId, conversations } = getState();
    return activeConversationId === null ? undefined : conversations[activeConversationId];
  }

  function activeMessage(messageId: string): Message | undefined {
    return activeConversation()?.messages.find((m) => m.id === messageId);
  }

  function quoteOf({ id, sender, body }: Message): Quote {
    return { messageId: id, sender, body };
  }

  /** The cast's answer to the visitor's reactions, once they have settled and the conversation isn't busy with the visitor. */
  function scheduleReactionAnswer(conversationId: string, reaction: Omit<VisitorReaction, 'own'>) {
    const owner = visitorOwner(conversationId);
    timers.cancelOwner(owner);
    timers.schedule(owner, REACTION_ANSWER_DELAY_MS, () => {
      const { conversations, contacts } = getState();
      const { kind, messages } = conversations[conversationId];
      if (book.isSignedOff(conversationId) || (kind === 'chat' && ['offline', 'dnd'].includes(contacts[conversationId].presence))) return;
      if (isBusy(conversationId)) return scheduleReactionAnswer(conversationId, reaction);
      const own = emojisOf(messages.find((m) => m.id === reaction.messageId)!.reactions, 'me');
      const { reactions, offer } = book.answerReaction(conversationId, { ...reaction, own });
      castReact(conversationId, reaction.messageId, reactions);
      speak(conversationId, offer);
    });
  }

  /** Opens one of the visitor's own messages for editing in its bubble, in place of any open edit. Returns whether it did. */
  function startEdit(messageId: string): boolean {
    const conversation = activeConversation();
    const message = activeMessage(messageId);
    if (!conversation || message?.direction !== 'out') return false;
    update((s) => ({ ...patchConversation(s, conversation.id, (c) => ({ ...c, edit: { messageId, text: message.body } })), ...NOTHING_OPEN }));
    return true;
  }

  function closeEdit(conversationId: string) {
    update((s) => patchConversation(s, conversationId, (c) => ({ ...c, edit: null })));
  }

  /** Opens something at a message of the active conversation, in place of any menu. */
  function openPopover(kind: Popover['kind'], messageId: string) {
    const message = activeMessage(messageId);
    if (message) update((s) => ({ ...s, ...NOTHING_OPEN, openMenu: null, popover: popoverAt(kind, message, s.emojiUses) }));
  }

  return {
    state: getState,
    receive,
    updateReactions,
    replay,
    advanceStatus,
    setTyping,
    updateContact,
    isBusy,
    isSignedOff: book.isSignedOff,

    /** Says the conversation's next storyline beat, if it can speak and has one left. */
    tell(conversationId: string) {
      if (canSpeak(conversationId)) speak(conversationId, book.beat(conversationId));
    },

    /** Says the contact's `arrive` line, if it can speak and hasn't said it yet. */
    announce(conversationId: string) {
      if (canSpeak(conversationId)) speak(conversationId, book.arrival(conversationId));
    },

    /** Has Lena send the visitor to the vote, unless it is settled. */
    nudgeToVote() {
      if (canSpeak(VOTE.nudge.from)) speak(VOTE.nudge.from, book.voteNudge());
    },

    /**
     * Has the vote's host announce what the visitor voted for with a reaction that got no answer yet, or else break the
     * tie with a vote of their own.
     */
    settleVote() {
      if (!canSpeak(VOTE.room)) return;
      const vote = getState().conversations[VOTE.room].messages.find((m) => m.id === VOTE.messageId)!;
      const result = book.voteResult(emojisOf(vote.reactions, 'me'));
      if (result) {
        // The answer to that reaction, should it still be due.
        timers.cancelOwner(visitorOwner(VOTE.room));
        return speak(VOTE.room, result);
      }
      const spot = pick(Object.keys(VOTE.spots) as Spot[]);
      const settlement = book.voteSettlement(spot);
      if (settlement) castReact(VOTE.room, VOTE.messageId, [{ person: VOTE.host, emoji: spot }]);
      speak(VOTE.room, settlement);
    },

    /** Has a conversation that can speak pass on the vote's outcome or a plan. Returns whether one did. */
    relay(): boolean {
      const offer = book.relay(canSpeak);
      if (offer) speak(offer.conversationId, offer);
      return offer !== null;
    },

    selectRow(id: string | null) {
      update((s) => (s.selectedRowId === id ? s : { ...s, selectedRowId: id }));
    },

    /**
     * Moves the selection one row down or up across the expanded groups, stopping at the ends, as the arrow keys do in
     * Ducko's table. With no visible row selected, it starts at the first or last row.
     */
    selectAdjacentRow(step: 1 | -1) {
      update((s) => {
        const rows = s.groups.flatMap((group) => (group.collapsed ? [] : group.memberIds));
        const index = s.selectedRowId === null ? -1 : rows.indexOf(s.selectedRowId);
        let next: string | undefined;
        if (index === -1) next = rows.at(step === 1 ? 0 : -1);
        else next = rows[Math.min(Math.max(index + step, 0), rows.length - 1)];
        return next === undefined || next === s.selectedRowId ? s : { ...s, selectedRowId: next };
      });
    },

    openChat(id: string) {
      update((s) => activate({ ...withChatTab(s, id), selectedRowId: id }, id));
    },

    activateTab(id: string) {
      update((s) => activate({ ...s, openMenu: null }, id));
    },

    closeTab(id: string) {
      const { openTabs, activeConversationId } = getState();
      const index = openTabs.indexOf(id);
      if (index === -1) return;
      abortConversation(id);
      const remaining = openTabs.filter((tab) => tab !== id);
      update((s) => {
        const next = patchConversation({ ...s, openTabs: remaining }, id, (c) => ({ ...c, ...EMPTY_INPUT, pendingReply: null }));
        return activeConversationId === id ? activate(next, remaining[index] ?? remaining[index - 1] ?? null) : next;
      });
    },

    /** Keeps the tabs, as Ducko does, and leaves the Contacts window key. */
    closeChatWindow() {
      update((s) => ({ ...s, chatWindowOpen: false, frontWindow: 'contacts' }));
    },

    send(conversationId: string, text: string) {
      const s = getState();
      if (text.trim() === '' || s.activeConversationId === null) return;
      const { kind, body, egg } = parseOutgoing(text);
      const { messages, replyingTo } = s.conversations[conversationId];
      const repliedTo = messages.find((m) => m.id === replyingTo);
      const message: Message = {
        ...newMessage({ direction: 'out', sender: 'me', body, action: kind === 'me', quote: repliedTo ? quoteOf(repliedTo) : null }),
        status: s.ownPresence === 'offline' ? 'sending' : 'sent',
      };
      const owesReply = !book.isSignedOff(conversationId);
      update((state) => ({
        ...patchConversation(state, conversationId, (c) => ({
          ...c,
          messages: [...c.messages, message],
          draft: '',
          replyingTo: null,
          pendingReply: owesReply ? { messageIds: [...(c.pendingReply?.messageIds ?? []), message.id], egg } : null,
        })),
        splash: egg ? state.splash + 1 : state.splash,
      }));
      if (s.ownPresence !== 'offline') scheduleLifecycle(conversationId);
    },

    setPresence(presence: Presence) {
      const previous = getState().ownPresence;
      update((s) => ({ ...s, ownPresence: presence, openMenu: null, ...NOTHING_OPEN }));
      if (presence === 'offline') {
        Object.keys(getState().conversations).forEach(abortConversation);
      } else if (previous === 'offline') {
        Object.keys(getState().conversations).forEach((id) => advanceOutgoing(id, 'sent'));
        resumePending();
      }
    },

    setDraft(draft: string) {
      update((s) => (s.activeConversationId === null ? s : patchConversation(s, s.activeConversationId, (c) => ({ ...c, draft }))));
    },

    startReply(messageId: string) {
      const conversation = activeConversation();
      if (!conversation || !activeMessage(messageId)) return;
      update((s) => ({ ...patchConversation(s, conversation.id, (c) => ({ ...c, replyingTo: messageId })), ...NOTHING_OPEN }));
    },

    cancelReply() {
      const conversation = activeConversation();
      if (conversation?.replyingTo) update((s) => patchConversation(s, conversation.id, (c) => ({ ...c, replyingTo: null })));
    },

    /** Adds the visitor's emoji to a message of the active conversation, or takes it back. A duck makes it rain ducks. */
    toggleReaction(messageId: string, emoji: string) {
      const conversation = activeConversation();
      const message = activeMessage(messageId);
      if (!conversation || !message || !canReact(getState())) return;
      const added = !hasReacted(message.reactions, 'me', emoji);
      update((s) => {
        const next = patchReactions(s, conversation.id, messageId, (reactions) => (added ? withReaction : withoutReaction)(reactions, 'me', emoji));
        return added ? { ...next, emojiUses: countUse(s.emojiUses, emoji), splash: emoji === DUCK ? s.splash + 1 : s.splash } : next;
      });
      scheduleReactionAnswer(conversation.id, { messageId, emoji, added });
    },

    /** Opens the picker at a message. Its six emoji stay as they are while it is open. */
    openPicker(messageId: string) {
      openPopover('picker', messageId);
    },

    openEmojiPanel(messageId: string) {
      openPopover('panel', messageId);
    },

    /** Lists all reactions on a message. */
    listReactions(messageId: string) {
      openPopover('reactions', messageId);
    },

    /** Shows a message's bar on a touch screen, or hides the one shown. */
    tapMessage(messageId: string | null) {
      update((s) => (s.tappedMessageId === messageId ? s : { ...s, tappedMessageId: messageId }));
    },

    startEdit,

    /**
     * As ↑ does in Ducko's empty composer: edits the newest message when it is the visitor's own and no edit is open.
     * Returns whether it did.
     */
    editLastMessage(): boolean {
      const conversation = activeConversation();
      const last = conversation?.messages.at(-1);
      if (!conversation || conversation.draft !== '' || conversation.edit !== null || !last) return false;
      return startEdit(last.id);
    },

    setEditText(text: string) {
      const conversation = activeConversation();
      const edit = conversation?.edit;
      if (!conversation || !edit) return;
      update((s) => patchConversation(s, conversation.id, (c) => ({ ...c, edit: { ...edit, text } })));
    },

    /**
     * Saves the open edit as its message's correction and closes it, returning whether it closed. Text unchanged from
     * the message closes the edit without a correction. Blank text saves nothing and leaves the edit open.
     */
    saveEdit(): boolean {
      const conversation = activeConversation();
      const edit = conversation?.edit;
      const text = edit?.text.trim() ?? '';
      if (!conversation || !edit || text === '') return false;
      const message = activeMessage(edit.messageId);
      if (message?.body.trim() !== text) {
        const { kind, body } = parseOutgoing(text);
        update((s) =>
          patchConversation(s, conversation.id, (c) => ({
            ...c,
            messages: c.messages.map((m) => (m.id === edit.messageId ? { ...m, body, edited: true, action: kind === 'me' } : m)),
          })),
        );
      }
      closeEdit(conversation.id);
      return true;
    },

    cancelEdit() {
      const conversation = activeConversation();
      if (conversation?.edit) closeEdit(conversation.id);
    },

    moveTab(id: string, index: number) {
      update((s) => {
        const others = s.openTabs.filter((tab) => tab !== id);
        return { ...s, openTabs: [...others.slice(0, index), id, ...others.slice(index)] };
      });
    },

    openStatusMenu() {
      update((s) => ({ ...s, openMenu: 'status', ...NOTHING_OPEN }));
    },

    openOverflowMenu(overflowTabs: string[]) {
      update((s) => ({ ...s, openMenu: 'overflow', overflowTabs, ...NOTHING_OPEN }));
    },

    closeMenus() {
      update((s) => (s.openMenu === null && s.contextMenu === null && s.popover === null ? s : { ...s, openMenu: null, contextMenu: null, popover: null }));
    },

    openMessageMenu(messageId: string, { fromBar = false } = {}) {
      if (activeMessage(messageId)) update((s) => ({ ...s, ...NOTHING_OPEN, contextMenu: { messageId, fromBar }, openMenu: null }));
    },

    openTabMenu(tabId: string) {
      update((s) => (s.openTabs.includes(tabId) ? { ...s, ...NOTHING_OPEN, contextMenu: { tabId }, openMenu: null } : s));
    },

    setFrontWindow(frontWindow: HeroWindow) {
      // A closed chat window can't become key.
      update((s) => (s.frontWindow === frontWindow || (frontWindow === 'chat' && !s.chatWindowOpen) ? s : markSeen({ ...s, frontWindow })));
    },

    toggleGroup(id: string) {
      update((s) => ({ ...s, groups: s.groups.map((g) => (g.id === id ? { ...g, collapsed: !g.collapsed } : g)) }));
    },

    showHint(anchorId: string) {
      update((s) => ({ ...s, hint: { anchorId }, openMenu: null, ...NOTHING_OPEN }));
      timers.cancelOwner('hint');
      timers.schedule('hint', 2500, () => update((s) => ({ ...s, hint: null })));
    },

    pokeDuck() {
      pokes += 1;
      timers.cancelOwner('poke');
      timers.schedule('poke', 1000, () => (pokes = 0));
      if (pokes < POKES_FOR_DUCK_MODE) return;
      pokes = 0;
      update((s) => ({ ...s, duckMode: true }));
      timers.cancelOwner('duck');
      timers.schedule('duck', 4000, () => update((s) => ({ ...s, duckMode: false })));
    },

    setTabBarWidth(tabBarWidth: number) {
      update((s) => (s.tabBarWidth === tabBarWidth ? s : { ...s, tabBarWidth }));
    },
  };
}

export type Engine = ReturnType<typeof createEngine>;
