import { type ContactId, type ConversationId, ME } from './data';
import { DUCK } from './reactions';
import type { Presence } from './types';

/** What a visitor's message can be about, most specific first. */
export type Intent =
  | 'bread'
  | 'bring'
  | 'notComing'
  | 'coming'
  | 'when'
  | 'where'
  | 'howAreYou'
  | 'thanks'
  | 'sorry'
  | 'bye'
  | 'greeting'
  | 'coffee'
  | 'food'
  | 'peas'
  | 'pond'
  | 'gym'
  | 'work'
  | 'weather'
  | 'app'
  | 'laugh'
  | 'yes'
  | 'no'
  | 'question'
  | 'emoji';

/** An emoji by the conversation's own contact, or `[nickname, emoji]` in a room. */
export type CastReaction = string | readonly [sender: string, emoji: string];

/**
 * A line said by the conversation's own voice (the contact, or a random room participant), or `[nickname, body]` for a
 * room, with what the others there react to it. `{item}` stands for the thing the visitor said they'd bring.
 */
export type Line = string | readonly [sender: string, body: string, reactions?: readonly CastReaction[]];

export type HookKind = Extract<Intent, 'bring' | 'coming' | 'notComing'>;

/** A line that asks the visitor something, with what the conversation says to an answer, typed or given as a reaction. */
export interface Question {
  ask: Line;
  yes?: Line;
  no?: Line;
  /** Answers by a word in the message or an emoji, the first match counting. */
  picks?: readonly { match: readonly string[]; line: Line }[];
  /** The plan a no stands for, which other conversations pass on. */
  noMeans?: HookKind;
}

export interface Persona {
  /** How many replies the visitor gets before the conversation signs off. */
  budget: number;
  lines: Partial<Record<Intent, Line[]>>;
  /** What the conversation brings up on its own, in order: the storyline's lines and the reply when nothing else fits. */
  beats: (Line | Question)[];
  signOff: Line;
  /** The first reply while Away or Extended Away. */
  away?: Line;
  /** The first reply while Do Not Disturb. The next reply brings them out with `arrive`. */
  dnd?: Line;
  /** Said once, when they come online: after a message signs them on, out of Do Not Disturb, or at a storyline `announce`. */
  arrive?: Line;
  /** Put once, when they come online, on the visitor's message that has waited longest. */
  arriveReaction?: string;
  /** What goes on the visitor's message before the reply, one after the other. A contact's next one takes the last one's place. */
  reactions: Partial<Record<Intent, readonly CastReaction[]>>;
  /** What a reaction answers on its own, without a line. */
  wordless?: readonly Intent[];
  /** The emoji they add their own to when the visitor reacts with them. */
  joins: readonly CastReaction[];
  /** The emoji they put beside the visitor's when they don't join in with it, once per visit. */
  stamp?: string;
  /** What they say when the visitor reacts with one of these. */
  remarks?: Record<string, Line>;
}

/**
 * What the visitor can say they'll bring: a message counts as `bring` only when it names one, and the relay repeats it.
 * Bread is left out: the room has views on bread.
 */
export const HOOK_ITEMS = [
  'cake',
  'cookies',
  'coffee',
  'tea',
  'snacks',
  'crisps',
  'pretzels',
  'peas',
  'oats',
  'pizza',
  'lemonade',
  'drinks',
  'strawberries',
  'music',
];

export const EGG_LINES = ['Quack quack! 🦆', 'Did someone say duck? 🦆🦆', 'Adium walked so Ducko could waddle 🦆', 'QUACK. (That means hi.)'];

/** What a reaction says as an answer to a question. */
export const YES_EMOJIS = ['👍', '❤️', '🎉', '🙌', '💪', '😍', '😄', '👏', '💙', '💯', '✅', '🙋', '🤝', DUCK];
export const NO_EMOJIS = ['👎', '😢', '😭', '😱'];

/** How many of their own emoji on one message earn the visitor `PILE_LINE`. */
export const PILE_SIZE = 6;
/** Each said once per visit, by whoever gets the reactions. */
export const PILE_LINE = "That's a lot of feelings 😄";
export const TAKEN_BACK_LINE = 'I saw that 👀';

export const PERSONAS: Record<ConversationId, Persona> = {
  lena: {
    budget: 8,
    lines: {
      bread: ["Shh, don't let Kai hear that 🤫"],
      bring: ["{item}?! You're the best 🙌"],
      notComing: ['Nooo 😢 Next time then!'],
      coming: ['Yay, see you at six! 🎉'],
      when: ['Six! By the reeds, near the bench.', "Six-ish. Ducks don't wear watches 😄"],
      where: ['The bench by the reeds. Where the heron hangs out.', 'Same spot as last time 📍'],
      howAreYou: ['Good! Sunburnt nose, happy ducks 🦆', 'Still good. Counting down to six.'],
      thanks: ['Any time 😊'],
      sorry: ['No worries at all!'],
      greeting: ['Hey you 👋', 'Hi again 😄'],
      coffee: ['Oat flat white for me, please ☕️', "You're a hero. Bring the big thermos."],
      food: ['Jonas has snacks covered. Allegedly 😅', "I'm bringing strawberries 🍓"],
      pond: ['The ducklings are SO big now 🐣', 'Peas only, Kai will check 😄'],
      weather: ['Sun till eight, I checked twice ☀️'],
      work: ["No work talk at the pond, that's the rule 😄"],
      app: ['Wait, is this Ducko? It looks so Mac 😍'],
      laugh: ["Stop, I'm crying 😂"],
      yes: ['Yay! 🎉', 'Perfect 👌'],
      no: ['Oh no 😢', 'Fair enough!'],
      question: ['Hmm, good question 🤔', 'Ask me again at the pond 😄'],
      emoji: ['😄'],
    },
    beats: [
      {
        ask: 'Do you have a blanket? Mine has a duck-sized hole 😅',
        yes: "You're saving my jeans 🙏",
        no: "Then we're sharing the hole 😄",
      },
      {
        ask: 'And cups, for the coffee? ☕️',
        yes: 'Perfect, then I only carry myself 😄',
        no: "I'll bring four. Plus one for Jonas, he always forgets.",
      },
      {
        ask: 'Have you met the ducklings yet? 🐣',
        yes: "Aren't they ridiculous?!",
        no: "Oh, you're in for a treat 😍",
      },
      'Leaving in a bit, see you there!',
    ],
    signOff: 'Okay, heading to the pond now. See you at six! 🦆',
    reactions: { bring: ['❤️'], coming: ['❤️'], notComing: ['😢'], thanks: ['❤️'], sorry: ['❤️'], coffee: ['❤️'], laugh: ['😂'], pond: ['❤️'] },
    wordless: ['thanks', 'laugh'],
    joins: ['❤️', '😂', '🎉', DUCK],
    remarks: { '🍞': "Don't let Kai see that 🤫", '🐣': 'They have names now. Ask Amara.' },
  },
  jonas: {
    budget: 6,
    lines: {
      bread: ['Bread is just a pretzel that gave up.'],
      bring: ["{item}? Nice, then I'll skip the extra pretzels"],
      notComing: ['Booo. More snacks for me then 😄'],
      coming: ["Let's gooo 🙌"],
      when: ["Six, Lena said. I'll be late, as is tradition."],
      where: ['The reeds. Follow the quacking.'],
      howAreYou: ['Sore. Leg day 🦵', 'Alive. Barely 😅'],
      thanks: ['Anytime 👊'],
      sorry: ['All good!'],
      greeting: ['Yo! 👊', 'Yo again'],
      coffee: ['Coffee after leg day? Bold.'],
      food: ['Snacks are handled, relax 😄', "I'm bringing peas for the ducks too 🫛"],
      gym: ['Leg day. Do not ask me to walk far 🦵', 'Come with me next week, I dare you 💪'],
      pond: ["If a duck steals my pretzel again, I'm done."],
      laugh: ['lol'],
      yes: ['👍', 'Bet.'],
      no: ['Fair.'],
      question: ['No clue tbh 🤷'],
      emoji: ['💪'],
    },
    beats: [
      {
        ask: 'Crisps or pretzels for tonight?',
        picks: [
          { match: ['both'], line: "Both. This is why we're friends 🤝" },
          { match: ['pretzels', 'pretzel', '🥨'], line: 'Pretzels it is 🥨 The ducks will be jealous.' },
          { match: ['crisps', 'chips', '🍟'], line: 'Crisps. A person of taste.' },
        ],
      },
      'Got both in the end. Crisps AND pretzels 🥨',
      {
        ask: 'Is it cheating to take the bus after leg day?',
        yes: 'Harsh. Fair, but harsh.',
        no: 'Knew it. Bus it is 🚌',
      },
      'Lena says six sharp. So 6:20 for me 😄',
    ],
    signOff: 'Showering, then pond. Laters 👋',
    away: 'Mid-set 💪 Back in 10',
    reactions: { bring: ['🥨'], food: ['🥨'], coffee: ['💪'], gym: ['💪'], coming: ['💪'], notComing: ['😢'], laugh: ['😂'] },
    wordless: ['laugh'],
    joins: ['💪', '😂', '🎉', DUCK],
    remarks: { '🥨': 'Hands off, those are mine 🥨', '🐼': 'Hey, that is my good side' },
  },
  noah: {
    budget: 5,
    lines: {
      bring: ['{item}, nice. Save me some?'],
      notComing: ["Ah, then I'm skipping too 😅"],
      coming: ["Ok ok, then I'm coming too"],
      when: ["Six? I'll try to make it 🤞"],
      where: ['The pond, I assume? 😄'],
      howAreYou: ['Tired but good. Long day.'],
      thanks: ['np!'],
      greeting: ['Hey! 👋'],
      food: ['I could eat. I can always eat.'],
      pond: ["Haven't been to the pond in ages"],
      laugh: ['haha'],
      yes: ['Cool cool'],
      no: ['Ah ok'],
      question: ['Not sure tbh'],
    },
    beats: [
      {
        ask: 'Did I miss anything important?',
        yes: 'Ugh, of course I did 😅',
        no: 'Phew 😌',
      },
      'Ok, reading the Pond Club backlog now 😅',
      {
        ask: 'Is it bad if I only come for the snacks?',
        yes: "Ok, ok, I'll bring some too",
        no: 'This is why I like you people',
      },
      'Charging my phone, then I might come by 🔋',
    ],
    signOff: "Battery at 2%, I'm out. Later! 🔋",
    arrive: 'Sorry, just saw this! Phone was dead 🔋',
    arriveReaction: '🙈',
    reactions: { bring: ['😍'], food: ['😍'], thanks: ['👍'], laugh: ['😂'] },
    joins: ['👍', '😂', DUCK],
    remarks: { '🔋': 'Too soon 😭', '💤': 'I was resting my eyes.' },
  },
  priya: {
    budget: 6,
    lines: {
      bring: ['{item}? Count me in then 😄'],
      notComing: ['Next time!'],
      coming: ['Have fun tonight! 🦆'],
      when: ["I'm free after 4 if you need me"],
      howAreYou: ['Brain fried, but the migration is done 🎉'],
      thanks: ['Of course!'],
      sorry: ['No worries!'],
      greeting: ['Hey! 👋'],
      coffee: ['Coffee is the only reason I survived today ☕️'],
      pond: ['The pond thing at six? I might swing by 🦆'],
      work: ['The migration finally passed. All green ✅', "Marco's on your PR, right? He's thorough 😅"],
      laugh: ['The ✅ is me laughing, by the way'],
      yes: ['Great 👍'],
      no: ['Ok!'],
      question: ['Let me check and get back to you'],
    },
    beats: [
      'Standup notes are in the doc, by the way 📝',
      {
        ask: 'Your PR passed CI, did you see? ✅',
        yes: 'Then merge it before Marco finds another nit 😄',
        no: "Now you have. Go look, it's beautiful.",
      },
      {
        ask: 'Deploying this late in the day. Good idea?',
        yes: 'I like your confidence. Green so far ✅',
        no: 'Too late, I pressed it. Green so far ✅',
      },
      'Might come to the pond if the deploy behaves 🤞',
    ],
    signOff: 'Logging off for today. Have fun at the pond! 🦆',
    dnd: 'Heads down till 3, will reply properly after 🦉',
    arrive: "Surfaced! 🦉 What's up?",
    arriveReaction: '✅',
    reactions: { bring: ['✅'], notComing: ['✅'], coming: ['✅'], thanks: ['✅'], coffee: ['✅'], pond: ['✅'], work: ['✅'], laugh: ['✅'], yes: ['✅'] },
    wordless: ['thanks', 'yes'],
    joins: [],
    stamp: '✅',
    remarks: { '🔥': 'Nothing is on fire. I checked ✅' },
  },
  marco: {
    budget: 6,
    lines: {
      bread: ['Focaccia is not bread, just so we agree 😄'],
      bring: ['{item}? Save me some 😄'],
      notComing: ['Next time then!'],
      coming: ['Have fun! 🦆'],
      howAreYou: ['Good! Drowning in reviews, as usual 😅'],
      thanks: ['Prego 😄'],
      sorry: ['No problem at all'],
      greeting: ['Ciao! 👋'],
      coffee: ['Espresso, please. Just one. Ok, two ☕️'],
      food: ['Did someone say snacks? 👀'],
      pond: ['The pond thing? I might come after the release 🤞'],
      work: ['The nit: duck typing works until it quacks like a goose 🪿', 'Two comments, nothing blocking 👍', 'Tests are green on my side ✅'],
      app: ['Is this the new XMPP client? Very slick 👀'],
      laugh: ['😂'],
      yes: ['Perfect 👌'],
      no: ['Ok, fair'],
      question: ['Let me look and get back to you 👀'],
    },
    beats: [
      'Saw your fix for the nit 👀',
      {
        ask: 'Rebase, squash or merge commit? Choose wisely.',
        picks: [
          { match: ['rebase'], line: 'Clean history. I knew I liked you.' },
          { match: ['squash'], line: 'Squash. Nobody will ever know what happened 🤫' },
          { match: ['merge'], line: 'A merge commit. I respect the chaos.' },
        ],
      },
      'Approved ✅ Merge when ready.',
      {
        ask: 'Can I call the release "Mallard"?',
        yes: 'Mallard it is 🦆',
        no: 'Fine. "Goose" then 🪿',
      },
      "And it's merged 🚀 Nice one.",
    ],
    signOff: "Release is out, I'm logging off. Ciao! 👋",
    reactions: { work: ['👀', '✅'], food: ['👀'], bring: ['👀'], app: ['👀'], coffee: ['❤️'], laugh: ['😂'] },
    joins: ['👀', '😂', DUCK],
    remarks: { '🪿': "That's a goose. It won't compile 🪿", '🚀': 'Not before the tests pass 😄' },
  },
  'pond-club': {
    budget: 8,
    lines: {
      bread: [['Kai', 'Did somebody say BREAD?', [['Mateo', '😂']]]],
      bring: [['Kai', '{item}! Nice 🙌']],
      notComing: [['Kai', 'Boo 😢 The ducks will miss you']],
      coming: [['Amara', 'Yay, the more the merrier 🎉']],
      when: [['Kai', "Six! Lena's organizing 🦆"]],
      where: [['Mateo', 'By the reeds. Willow to the left, rocks to the right']],
      howAreYou: [['Mateo', 'Living the pond life 😎', [['Amara', '😂']]]],
      thanks: [['Amara', '🙌']],
      greeting: [
        ['Kai', `Hey ${ME.name} 👋`],
        ['Amara', 'Hi! 🦆'],
      ],
      food: [['Amara', "Defrosted peas are a duck's dream"]],
      pond: [
        ['Kai', 'Peas. Not bread. I will check bags 🫛', [['Mateo', '😂']]],
        ['Mateo', 'The heron is back, by the way 🪶', [['Amara', '😍']]],
      ],
      weather: [['Mateo', 'Sunny till eight ☀️']],
      laugh: [['Amara', '😂']],
      yes: [['Kai', '👍']],
      question: [['Mateo', 'Good question 🤔']],
    },
    beats: [
      {
        ask: ['Amara', 'Does anyone have a spare blanket? Mine smells of swan', [['Mateo', '😂']]],
        yes: ['Amara', "You're a lifesaver 🧺", [['Kai', '👍']]],
        no: ['Mateo', 'I have one! It has ducks on it, obviously', [['Amara', '❤️']]],
      },
      [
        'Mateo',
        'I can bring my speaker 🎶',
        [
          ['Amara', '🎉'],
          ['Kai', '🤔'],
        ],
      ],
      [
        'Kai',
        'Reminder: PEAS 🫛',
        [
          ['Mateo', '😂'],
          ['Amara', '🫛'],
        ],
      ],
      {
        ask: ['Kai', 'Can we call the heron Gerald?', [['Amara', '😂']]],
        yes: ['Kai', 'Gerald it is 🪶', [['Mateo', '🎉']]],
        no: ['Kai', 'Too late, he answers to it 🪶', [['Mateo', '😂']]],
      },
      [
        'Amara',
        "Saw the ducklings this morning, they're huge 🐣",
        [
          ['Kai', '😍'],
          ['Mateo', '😍'],
        ],
      ],
      [
        'Mateo',
        'Leaving in 20!',
        [
          ['Amara', '👍'],
          ['Kai', '🫛'],
        ],
      ],
    ],
    signOff: ['Kai', 'Right, off to the pond. Later all 👋'],
    reactions: {
      bread: [
        ['Kai', '🚨'],
        ['Amara', '😱'],
        ['Mateo', '😂'],
      ],
      bring: [
        ['Amara', '🎉'],
        ['Kai', '🎉'],
        ['Mateo', '🎉'],
      ],
      coming: [
        ['Amara', '🎉'],
        ['Mateo', '😎'],
      ],
      notComing: [
        ['Amara', '😢'],
        ['Kai', '😢'],
      ],
      thanks: [['Amara', '❤️']],
      greeting: [['Mateo', '👋']],
      peas: [
        ['Kai', '🫛'],
        ['Amara', '🫛'],
      ],
      weather: [['Mateo', '😎']],
      laugh: [
        ['Amara', '😂'],
        ['Mateo', '😂'],
      ],
    },
    wordless: ['thanks', 'laugh'],
    joins: [
      ['Amara', '🎉'],
      ['Amara', '❤️'],
      ['Mateo', '😂'],
      ['Kai', '🫛'],
      ['Mateo', '😎'],
      ['Amara', DUCK],
      ['Kai', DUCK],
      ['Mateo', DUCK],
    ],
    remarks: {
      '🍞': ['Kai', 'NOT. BREAD.', [['Mateo', '😂']]],
      '🥖': ['Kai', 'A long bread is still bread 🚨'],
      '🪿': ['Mateo', 'Wrong bird, but I respect it'],
    },
  },
};

/**
 * What the seeded messages ask, by message id. None counts as a conversation's latest question, so the visitor answers one
 * with a reaction or by replying to the message, not with a plain message.
 */
export const SEEDED_QUESTIONS: Record<string, Question> = {
  'lena-1580': {
    ask: 'Meeting at the pond at six. Are you in? 🦆',
    yes: 'Already counted you in 😄',
    no: "Wait, you're not coming after all? 😢",
    noMeans: 'notComing',
  },
  'jonas-5400': { ask: 'Spotting you at the pond later? 🏋️', yes: 'That is the spirit 💪', no: 'Snacks are staying with me then 😄' },
  'marco-2400': {
    ask: 'Your PR looks great. One nit about duck typing 🦆',
    yes: "Great, I'll wait for the fix 👀",
    no: "It's a tiny nit, I promise 😄",
  },
};

export type Spot = '🌳' | '🪨';

/** The Pond Club's tied vote on where the blanket goes. The visitor's reaction, or the word in a message, breaks the tie. */
export const VOTE = {
  room: 'pond-club' satisfies ConversationId,
  messageId: 'pond-club-780',
  /** Who asked, and settles it when the visitor doesn't. */
  host: 'Kai',
  nudge: { from: 'lena' satisfies ConversationId, line: "Kai can't decide on a blanket spot in Pond Club. Your vote counts 👀" },
  spots: {
    '🌳': {
      word: /\b(willow|tree|shade)\b|🌳/u,
      result: ['Kai', 'Willow wins! 🌳 Blanket goes in the shade', [['Amara', '🎉']]],
      settled: ['Kai', "No more votes? Then I'm picking the willow 🌳", [['Amara', '🎉']]],
      echoes: [
        ['pond-club', ['Mateo', 'Betrayed. The rocks had a view 😤', [['Amara', '😂']]]],
        ['lena', 'Willow it is, I hear 🌳 Good call'],
        ['jonas', 'Under the willow? Birds sit in that thing 😬'],
      ],
    },
    '🪨': {
      word: /\b(rocks?|stones?)\b|🪨/u,
      result: ['Kai', 'Rocks win! 🪨 Bring something soft to sit on', [['Mateo', '🎉']]],
      settled: ['Kai', "No more votes? Then I'm picking the rocks 🪨", [['Mateo', '🎉']]],
      echoes: [
        ['pond-club', ['Mateo', 'YES. Best seats for watching the heron 🪶', [['Amara', '😢']]]],
        ['lena', 'The rocks?! Ok, bringing a cushion 🪨'],
        ['jonas', 'Rocks. After leg day. Thanks a lot 😩'],
      ],
    },
  } satisfies Record<Spot, { word: RegExp; result: Line; settled: Line; echoes: [ConversationId, Line][] }>,
  both: ['Kai', "Both?! That's not how this works 😄", [['Mateo', '😂']]],
  offBallot: ['Kai', "That's not on the ballot 😄", [['Amara', '😂']]],
  late: ['Kai', "Too late, the blanket's packed 🧺", [['Mateo', '😂']]],
} as const;

/** Who passes on a plan heard in another conversation, in order of preference. */
export const RELAYS: Record<HookKind, [ConversationId, Line][]> = {
  bring: [
    ['jonas', "Heard you're bringing {item}? Legend 🙌"],
    ['lena', "Heard you're bringing {item}! 🙌"],
    ['pond-club', ['Amara', "Heard someone's bringing {item} 👀", [['Mateo', '🎉']]]],
  ],
  coming: [
    ['pond-club', ['Mateo', `Heard ${ME.name} is coming tonight 🎉`, [['Amara', '🎉']]]],
    ['lena', "Heard you're coming! 🎉"],
    ['noah', "Heard you're going tonight? Might join 👀"],
  ],
  notComing: [
    ['pond-club', ['Kai', `Heard ${ME.name} is skipping tonight 😢`, [['Amara', '😢']]]],
    ['lena', "Heard you can't make it tonight 😢"],
  ],
};

export type StoryStep =
  | { say: ConversationId }
  | { vote: 'nudge' | 'settle' }
  | {
      presence: ContactId;
      to: [Presence, string | null];
      /** Also says the contact's `arrive` line. */
      announce?: boolean;
    };

/** The afternoon the ambient stream plays once: the six o'clock pond meetup coming together. */
export const STORY: StoryStep[] = [
  { vote: 'nudge' },
  { say: 'jonas' },
  { presence: 'noah', to: ['available', null] },
  { say: 'pond-club' },
  { say: 'lena' },
  { say: 'marco' },
  { say: 'pond-club' },
  { say: 'noah' },
  { presence: 'priya', to: ['available', null], announce: true },
  { say: 'jonas' },
  { vote: 'settle' },
  { presence: 'jonas', to: ['available', 'Back from the gym'] },
  { say: 'pond-club' },
  { say: 'priya' },
  { say: 'lena' },
  { say: 'marco' },
  { say: 'noah' },
  { say: 'pond-club' },
  { say: 'jonas' },
  { say: 'priya' },
  { say: 'marco' },
  { say: 'pond-club' },
  { say: 'lena' },
  { say: 'noah' },
  { say: 'pond-club' },
  { say: 'priya' },
  { say: 'marco' },
];
