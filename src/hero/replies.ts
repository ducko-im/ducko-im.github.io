import { DUCK } from './reactions';
import {
  type CastReaction,
  EGG_LINES,
  HOOK_ITEMS,
  type HookKind,
  type Intent,
  type Line,
  NO_EMOJIS,
  PERSONAS,
  PILE_LINE,
  PILE_SIZE,
  type Persona,
  type Question,
  RELAYS,
  SEEDED_QUESTIONS,
  type Spot,
  TAKEN_BACK_LINE,
  VOTE,
  YES_EMOJIS,
} from './script';

/** How the contact's presence shapes the next reply. `arriving` is the reply right after a message brought them online. */
export type Situation = 'available' | 'away' | 'dnd' | 'arriving';

/** Someone in the cast and the emoji they add to a message. */
export interface PersonReaction {
  person: string;
  emoji: string;
}

export interface Said {
  sender: string;
  body: string;
  /** What the others in the room react to it. */
  reactions: PersonReaction[];
  /** What it asks the visitor. The engine reports the message that asked with `asked`. */
  question: Question | null;
}

interface Reply extends Said {
  /** The contact leaves Do Not Disturb with this reply. */
  arrives: boolean;
  signsOff: boolean;
}

/**
 * A line the conversation can bring up on its own. `take` claims it on delivery. It refuses when the line was said
 * meanwhile, the conversation signed off, or what the line is about is settled.
 */
export interface Offer {
  said: Said;
  take(): boolean;
}

/** A change the visitor made to their reactions on a message. */
export interface VisitorReaction {
  messageId: string;
  emoji: string;
  added: boolean;
  /** All of the visitor's emoji on the message now. */
  own: string[];
}

const ITEM = new RegExp(`\\b(${HOOK_ITEMS.join('|')})\\b`);

/** In priority order: the first intent with an unused line answers. */
const PATTERNS: [Intent, RegExp][] = [
  ['bread', /\b(bread|toast|baguettes?|focaccia|sourdough)\b|🍞|🥖/u],
  ['bring', /\b(bring|bringing|grab|grabbing|get|getting|make|making|bake|baking)\b/],
  ['notComing', /\b(can'?t (make it|come)|cannot (make it|come)|not coming|won'?t (make it|be there)|skip(ping)? (it|tonight)|i'?m out)\b/],
  ['coming', /\b(i'?m in|count me in|i'?ll (be there|come)|i'?m coming|see you (there|at six|tonight)|on my way|omw)\b/],
  ['when', /\b(what time|when)\b/],
  ['where', /\bwhere\b/],
  ['howAreYou', /\b(how are (you|u|things)|how'?s it going|how r u|hru|what'?s up|what'?s new|how have you been|how'?s your day)\b/],
  ['thanks', /\b(thanks|thank you|thx|ty|cheers)\b/],
  ['sorry', /\b(sorry|my bad|apologies|oops)\b/],
  ['bye', /\b(bye|cya|see ya|ttyl|gotta (go|run)|good ?night|(talk|speak|chat) (to you )?later)\b/],
  ['greeting', /^(hi|hey|heya|hello|hiya|yo|howdy|sup|morning|good (morning|afternoon|evening))\b|\bhello\b/],
  ['coffee', /\b(coffee|latte|espresso|cappuccino|flat white|thermos|tea)\b/],
  ['food', /\b(snacks?|crisps|chips|pretzels?|food|hungry|eat|pizza|lunch|dinner|cake|cookies|strawberr(y|ies))\b/],
  ['peas', /\b(peas|oats)\b|🫛/u],
  ['pond', /\b(pond|ducks|ducklings?|peas|oats|heron|swans?|geese|reeds|bench|picnic)\b/],
  ['gym', /\b(gym|workout|leg day|lifting|training|running|exercise)\b/],
  ['work', /\b(pr|pull request|review|code|bug|merge|deploy|nit|ci|tests?|release|migration|standup|meeting|work)\b/],
  ['weather', /\b(weather|rain|raining|sun|sunny|cold|warm|hot|sunset)\b/],
  ['app', /\b(ducko|xmpp|jabber|app|mac|messenger|client)\b/],
  ['laugh', /\b(haha+|hehe+|lol|lmao|rofl)\b|😂|🤣|😆/u],
  ['yes', /^(yes|yeah|yep|yup|sure|ok|okay|sounds good|deal|definitely|of course|absolutely)\b|^👍/u],
  ['no', /^(no|nope|nah|not really|never)\b|^👎/u],
  ['question', /\?/],
];

/** What the visitor asks or announces comes before a yes or no in the same message. A choice they name still answers first. */
const BEFORE_AN_ANSWER: readonly Intent[] = ['bread', 'bring', 'when', 'where', 'howAreYou'];

function normalize(text: string): string {
  return text.toLowerCase().replaceAll('’', "'").trim();
}

/** What the visitor's text is about, most specific first, and the hook item it names, if any. English only. */
function intentsOf(text: string): { intents: Intent[]; item: string | null } {
  const normalized = normalize(text);
  const item = ITEM.exec(normalized)?.[1] ?? null;
  const intents = PATTERNS.filter(([intent, pattern]) => pattern.test(normalized) && (intent !== 'bring' || item !== null)).map(([intent]) => intent);
  if (intents.length === 0 && !/[\p{L}\p{N}]/u.test(normalized)) intents.push('emoji');
  return { intents, item };
}

function fill(body: string, item: string | null): string {
  if (item === null) return body;
  return body.replace('{item}', body.startsWith('{item}') ? item.charAt(0).toUpperCase() + item.slice(1) : item);
}

function isQuestion(beat: Line | Question): beat is Question {
  return typeof beat === 'object' && 'ask' in beat;
}

/** The spot a message or an emoji votes for, or null when it names none or both. */
function spotIn(text: string): Spot | null {
  const named = (Object.keys(VOTE.spots) as Spot[]).filter((spot) => VOTE.spots[spot].word.test(normalize(text)));
  return named.length === 1 ? named[0] : null;
}

/**
 * What each conversation still has to say, and the reactions it still has to give. A conversation says each of its lines
 * at most once per visit. `EGG_LINES`, `PILE_LINE` and `TAKEN_BACK_LINE` are said once across all of them. A conversation
 * signs off at a goodbye, or once its budget or its material runs out. `voice` says the lines that name no sender: the
 * contact, or a room participant.
 */
export function createReplyBook(voice: (conversationId: string) => string) {
  const personas: Record<string, Persona> = PERSONAS;
  const taken = new Map<string, Set<Line>>();
  const takenAnywhere = new Set<Line>();
  /** The reactions a conversation has given, by what they were for, so none becomes a habit. */
  const reacted = new Map<string, Set<string>>();
  const replies = new Map<string, number>();
  const signedOff = new Set<string>();
  const hooks = new Map<HookKind, { item: string | null; from: string }>();
  const relayed = new Set<HookKind>();
  /** The questions the visitor can still answer, by the message that asked. */
  const questions = new Map(Object.entries(SEEDED_QUESTIONS));
  /** The conversation's latest question, which a message answers without quoting it. */
  const latestQuestion = new Map<string, string>();
  let voted = false;
  const echoes: [conversationId: string, Line][] = [];

  function takenIn(id: string): Set<Line> {
    let lines = taken.get(id);
    if (!lines) taken.set(id, (lines = new Set()));
    return lines;
  }

  function take(lines: readonly (Line | undefined)[], from: Set<Line>): Line | undefined {
    const line = lines.find((l) => l !== undefined && !from.has(l));
    if (line !== undefined) from.add(line);
    return line;
  }

  /** Claims `reason` for the conversation's reactions. Returns false when an earlier reaction used it. */
  function claimReaction(id: string, reason: string): boolean {
    const reasons = reacted.get(id) ?? new Set();
    reacted.set(id, reasons);
    if (reasons.has(reason)) return false;
    reasons.add(reason);
    return true;
  }

  function byPerson(id: string, reactions: readonly CastReaction[]): PersonReaction[] {
    return reactions.map((r) => (typeof r === 'string' ? { person: id, emoji: r } : { person: r[0], emoji: r[1] }));
  }

  function joinsOf(id: string, emoji: string): PersonReaction[] {
    return byPerson(id, personas[id].joins).filter((join) => join.emoji === emoji);
  }

  function said(id: string, line: Line, item: string | null = null, question: Question | null = null): Said {
    if (typeof line === 'string') return { sender: voice(id), body: fill(line, item), reactions: [], question };
    return { sender: line[0], body: fill(line[1], item), reactions: byPerson(id, line[2] ?? []), question };
  }

  function answer(
    id: string,
    line: Line,
    {
      item = null,
      question = null,
      arrives = false,
      signsOff = false,
    }: Partial<Pick<Reply, 'question' | 'arrives' | 'signsOff'>> & { item?: string | null } = {},
  ): Reply {
    return { ...said(id, line, item, question), arrives, signsOff };
  }

  function signOff(id: string): Reply {
    signedOff.add(id);
    return answer(id, personas[id].signOff, { signsOff: true });
  }

  /**
   * An offer to say `line`, or null once it was said or the conversation signed off. With `from` as `takenAnywhere`, it is
   * said once across all conversations. `take` refuses once `isSettled`, and otherwise runs `onTake`.
   */
  function offer(
    id: string,
    line: Line | undefined,
    {
      from = takenIn(id),
      item = null,
      question = null,
      isSettled = () => false,
      onTake,
    }: { from?: Set<Line>; item?: string | null; question?: Question | null; isSettled?: () => boolean; onTake?: () => void } = {},
  ): Offer | null {
    if (line === undefined || signedOff.has(id) || from.has(line)) return null;
    return {
      said: said(id, line, item, question),
      take() {
        if (signedOff.has(id) || from.has(line) || isSettled()) return false;
        from.add(line);
        onTake?.();
        return true;
      },
    };
  }

  function nextBeat(id: string): { line: Line; question: Question | null } | undefined {
    const lines = takenIn(id);
    return personas[id].beats
      .map((beat) => (isQuestion(beat) ? { line: beat.ask, question: beat } : { line: beat, question: null }))
      .find(({ line }) => !lines.has(line));
  }

  /** Notes a plan the visitor mentioned, for another conversation to pick up. Only the first of each counts, and coming or not is one plan. */
  function hearPlan(id: string, kind: HookKind, item: string | null = null) {
    const known = kind === 'bring' ? hooks.has('bring') : hooks.has('coming') || hooks.has('notComing');
    if (!known) hooks.set(kind, { item, from: id });
  }

  /** The line that answers what the visitor typed or reacted to the question in `messageId`, which is then settled. */
  function settleQuestion(id: string, messageId: string | undefined, pick: (question: Question) => Line | undefined): Line | undefined {
    const question = messageId === undefined ? undefined : questions.get(messageId);
    const line = question && pick(question);
    if (!question || line === undefined) return undefined;
    questions.delete(messageId!);
    if (line === question.no && question.noMeans) hearPlan(id, question.noMeans);
    return line;
  }

  function answerInText(text: string, intents: Intent[]): (question: Question) => Line | undefined {
    const normalized = normalize(text);
    const names = (match: string) => (/^\w/.test(match) ? new RegExp(`\\b${match}\\b`).test(normalized) : normalized.includes(match));
    return ({ yes, no, picks }) => {
      const picked = picks?.find(({ match }) => match.some(names));
      if (picked) return picked.line;
      if (intents.some((intent) => BEFORE_AN_ANSWER.includes(intent))) return undefined;
      if (intents.includes('no') || intents.includes('notComing')) return no;
      return intents.includes('yes') || intents.includes('coming') ? yes : undefined;
    };
  }

  function answerInEmojis(emojis: string[]): (question: Question) => Line | undefined {
    return ({ yes, no, picks }) => {
      const picked = picks?.find(({ match }) => match.some((m) => emojis.includes(m)));
      if (picked) return picked.line;
      if (emojis.some((emoji) => NO_EMOJIS.includes(emoji))) return no;
      return emojis.some((emoji) => YES_EMOJIS.includes(emoji)) ? yes : undefined;
    };
  }

  function voteFor(spot: Spot) {
    voted = true;
    echoes.push(...VOTE.spots[spot].echoes);
  }

  /** The spot the visitor's text votes for, or null when it names no single one or the vote is no longer open. */
  function votedIn(id: string, text: string): Spot | null {
    return id === VOTE.room && !voted ? spotIn(text) : null;
  }

  const spotsAmong = (emojis: string[]) => emojis.filter((e): e is Spot => e in VOTE.spots);

  /** The result of the vote with all of the visitor's emoji on it, or null when they hold no single spot or the vote is settled. */
  function voteResult(own: string[]): Offer | null {
    const [spot, another] = spotsAmong(own);
    if (voted || !spot || another) return null;
    return offer(VOTE.room, VOTE.spots[spot].result, { isSettled: () => voted, onTake: () => voteFor(spot) });
  }

  /** What the vote's host says to the visitor's reactions on it. */
  function offerOnVote({ emoji, added, own }: VisitorReaction): Offer | null {
    if (!(emoji in VOTE.spots)) return added ? offer(VOTE.room, VOTE.offBallot) : null;
    if (voted) return offer(VOTE.room, VOTE.late);
    return spotsAmong(own).length > 1 ? offer(VOTE.room, VOTE.both) : voteResult(own);
  }

  return {
    isSignedOff: (id: string) => signedOff.has(id),

    /** Notes that the message asked the visitor `question`. */
    asked(id: string, messageId: string, question: Question) {
      questions.set(messageId, question);
      latestQuestion.set(id, messageId);
    },

    /**
     * What the cast puts on the visitor's message before any reply, once per topic. `isAnswer` tells that the reactions
     * say it all and no reply follows, which they never do for a vote or while a question the text may answer is open.
     * `quoted` is as in `reply`.
     */
    reactTo(id: string, text: string, egg: boolean, quoted?: string): { reactions: PersonReaction[]; isAnswer: boolean } {
      const persona = personas[id];
      if (egg && claimReaction(id, DUCK)) return { reactions: joinsOf(id, DUCK), isAnswer: false };
      const { intents } = intentsOf(text);
      const topic = intents.find((intent) => persona.reactions[intent]);
      if (topic === undefined || !claimReaction(id, topic)) return { reactions: [], isAnswer: false };
      const isAsked = votedIn(id, text) !== null || questions.has(quoted ?? latestQuestion.get(id) ?? '');
      const isAnswer = !isAsked && intents.every((intent) => persona.wordless?.includes(intent));
      return { reactions: byPerson(id, persona.reactions[topic]!), isAnswer };
    },

    /** `quoted` is the message the visitor replied to, whose question their text answers rather than the latest one's. */
    reply(id: string, text: string, situation: Situation, egg: boolean, quoted?: string): Reply {
      const persona = personas[id];
      const lines = takenIn(id);
      const count = (replies.get(id) ?? 0) + 1;
      replies.set(id, count);

      if (situation === 'dnd') {
        const dnd = take([persona.dnd], lines);
        if (dnd !== undefined) return answer(id, dnd);
        const arrive = take([persona.arrive], lines);
        if (arrive !== undefined) return answer(id, arrive, { arrives: true });
      }
      if (situation === 'away' || situation === 'arriving') {
        const first = take([situation === 'away' ? persona.away : persona.arrive], lines);
        if (first !== undefined) return answer(id, first);
      }

      const { intents, item } = intentsOf(text);
      if (count > persona.budget || intents.includes('bye')) return signOff(id);
      const spot = votedIn(id, text);
      if (spot) {
        voteFor(spot);
        return answer(id, take([VOTE.spots[spot].result], lines)!);
      }
      const settled = settleQuestion(id, quoted ?? latestQuestion.get(id), answerInText(text, intents));
      if (settled !== undefined) return answer(id, settled);
      const duck = egg ? take(EGG_LINES, takenAnywhere) : undefined;
      if (duck !== undefined) return answer(id, duck);
      for (const intent of intents) {
        const line = take(persona.lines[intent] ?? [], lines);
        if (line !== undefined) return answer(id, line, { item });
      }
      const beat = nextBeat(id);
      if (beat === undefined) return signOff(id);
      lines.add(beat.line);
      return answer(id, beat.line, { question: beat.question });
    },

    /**
     * What the cast makes of the visitor's reaction: the emoji they add to it, and what they say, if anything. Each
     * joining emoji, stamp, remark and answer comes once.
     */
    answerReaction(id: string, reaction: VisitorReaction): { reactions: PersonReaction[]; offer: Offer | null } {
      const { messageId, emoji, added, own } = reaction;
      const persona = personas[id];
      let reactions: PersonReaction[] = [];
      if (added) {
        const { stamp } = persona;
        reactions = joinsOf(id, emoji);
        if (reactions.length > 0 && !claimReaction(id, `join ${emoji}`)) reactions = [];
        if (reactions.length === 0 && stamp && claimReaction(id, 'stamp')) reactions = [{ person: id, emoji: stamp }];
      }
      if (messageId === VOTE.messageId) return { reactions, offer: offerOnVote(reaction) };
      if (!added) return { reactions, offer: offer(id, TAKEN_BACK_LINE, { from: takenAnywhere }) };
      const settled = settleQuestion(id, messageId, answerInEmojis(own));
      const pile = own.length >= PILE_SIZE ? offer(id, PILE_LINE, { from: takenAnywhere }) : null;
      return { reactions, offer: offer(id, settled) ?? pile ?? offer(id, persona.remarks?.[emoji]) };
    },

    /**
     * What a contact puts on the message that waited for them as they come online, or null after the first time or for one
     * without an `arriveReaction`.
     */
    arrivalReaction(id: string): PersonReaction | null {
      const emoji = personas[id].arriveReaction;
      return emoji !== undefined && claimReaction(id, 'arrival') ? { person: id, emoji } : null;
    },

    /** The conversation's next beat, or null once it has signed off or has none left. */
    beat(id: string): Offer | null {
      const beat = nextBeat(id);
      return beat ? offer(id, beat.line, { question: beat.question }) : null;
    },

    /** The conversation's `arrive` line, or null once it was said or the conversation signed off. */
    arrival(id: string): Offer | null {
      return offer(id, personas[id].arrive);
    },

    /** The line that sends the visitor to the vote, or null once it is settled. */
    voteNudge(): Offer | null {
      return voted ? null : offer(VOTE.nudge.from, VOTE.nudge.line, { isSettled: () => voted });
    },

    voteResult,

    /** The host's own decision, or null when the visitor already made it. */
    voteSettlement(spot: Spot): Offer | null {
      return voted ? null : offer(VOTE.room, VOTE.spots[spot].settled, { isSettled: () => voted, onTake: () => voteFor(spot) });
    },

    /** Notes the plans the visitor's text mentions. */
    hear(id: string, text: string) {
      const { intents, item } = intentsOf(text);
      if (intents.includes('bring')) hearPlan(id, 'bring', item);
      const plan = (['notComing', 'coming'] as const).find((kind) => intents.includes(kind));
      if (plan) hearPlan(id, plan);
    },

    /**
     * Offers what is left to pass on. The vote's outcome comes first, and each conversation in the spot's `echoes` says its
     * own line about it. A plan the visitor mentioned goes to one conversation that can speak, never the one it was said
     * in, and stays heard until that one takes it.
     */
    relay(canSpeak: (id: string) => boolean): (Offer & { conversationId: string }) | null {
      for (const echo of echoes) {
        const offered = canSpeak(echo[0]) ? offer(echo[0], echo[1]) : null;
        if (offered) return { conversationId: echo[0], ...offered };
      }
      for (const [kind, { item, from }] of hooks) {
        if (relayed.has(kind)) continue;
        const target = RELAYS[kind].find(([id]) => id !== from && canSpeak(id));
        const offered = target && offer(target[0], target[1], { item, isSettled: () => relayed.has(kind), onTake: () => relayed.add(kind) });
        if (offered) return { conversationId: target[0], ...offered };
      }
      return null;
    },
  };
}
