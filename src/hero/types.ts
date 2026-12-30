export type Presence = 'available' | 'away' | 'xa' | 'dnd' | 'offline';

export type HeroWindow = 'contacts' | 'chat';

/** The hues of Tailwind's palette that the avatars here use. */
export type AvatarHue = 'amber' | 'blue' | 'cyan' | 'emerald' | 'orange' | 'pink' | 'purple' | 'sky' | 'violet' | 'yellow';

/** Without an emoji, it shows the person's initials. */
export interface Avatar {
  emoji?: string;
  hue: AvatarHue;
}

export interface Contact {
  id: string;
  name: string;
  presence: Presence;
  status: string | null;
  lastSeen: string | null;
  avatar: Avatar;
}

export interface Group {
  id: string;
  name: string;
  kind: 'contacts' | 'rooms';
  memberIds: string[];
  collapsed: boolean;
}

export interface Participant {
  nickname: string;
  color: { light: string; dark: string };
  avatar: Avatar;
}

export interface Room {
  id: string;
  name: string;
  subject: string | null;
  participants: Participant[];
}

/** `sending` holds an outgoing message until the visitor is online. */
export type MessageStatus = 'sending' | 'sent' | 'delivered' | 'read';

/** An emoji on a message, and who has it there in the order they added it: `me`, a contact id or room nicknames. */
export interface Reaction {
  emoji: string;
  people: string[];
}

/** What a reply shows of the message it answers. */
export interface Quote {
  messageId: string;
  /** As `Message.sender`. */
  sender: string;
  body: string;
}

export interface Message {
  id: string;
  direction: 'in' | 'out';
  /** A contact id, a room nickname, or `me`. */
  sender: string;
  body: string;
  time: number;
  status: MessageStatus;
  edited: boolean;
  /** How long ago the edit happened, for the "Edited" label's accessible name. The live hero leaves it unset. */
  editedSecondsAgo?: number;
  action: boolean;
  /** In the order the emoji first arrived. */
  reactions: Reaction[];
  quote: Quote | null;
}

/** A sent message opened for editing in its bubble, apart from the composer's draft. */
export interface MessageEdit {
  messageId: string;
  text: string;
}

export interface Conversation {
  id: string;
  kind: 'chat' | 'room';
  messages: Message[];
  unread: number;
  typing: boolean;
  draft: string;
  edit: MessageEdit | null;
  /** The message the composer's draft replies to. */
  replyingTo: string | null;
  /** A reply is owed for these outgoing messages, answered together. It survives going offline and resumes on reconnect. */
  pendingReply: { messageIds: string[]; egg: boolean } | null;
}

export interface MessageMenu {
  messageId: string;
  /** Opened by the bar's "…", with only what the bar leaves out. */
  fromBar: boolean;
}

/**
 * What is open at a message: the picker with its six `emojis`, the emoji panel behind its last button, or the list of
 * all reactions behind "+N". The list keeps an emoji nobody has anymore, so nothing moves under the pointer.
 */
export type Popover = { kind: 'picker' | 'reactions'; messageId: string; emojis: string[] } | { kind: 'panel'; messageId: string };

export interface HeroState {
  ownPresence: Presence;
  contacts: Record<string, Contact>;
  groups: Group[];
  rooms: Record<string, Room>;
  conversations: Record<string, Conversation>;
  openTabs: string[];
  activeConversationId: string | null;
  tabBarWidth: number;
  /** Counts the times a chat was made the active one, which brings its tab into view, also when it already was. */
  tabReveals: number;
  selectedRowId: string | null;
  chatWindowOpen: boolean;
  frontWindow: HeroWindow;
  openMenu: 'status' | 'overflow' | null;
  /** What the overflow menu lists: the tabs that were not fully in view when it opened. */
  overflowTabs: string[];
  contextMenu: MessageMenu | { tabId: string } | null;
  popover: Popover | null;
  /** The message whose bar a tap shows. With a mouse, the bar follows the pointer without any state. */
  tappedMessageId: string | null;
  /** The visitor's uses of each emoji, faded with every later use of any. They rank the six the picker offers. */
  emojiUses: Record<string, number>;
  hint: { anchorId: string } | null;
  duckMode: boolean;
  splash: number;
  forcedHover: { kind: 'status' | 'tab' | 'lights'; id: string } | null;
  /** A text selection drawn as markup, for the lab: `start` and `end` are UTF-16 offsets into the message body. */
  forcedSelection: { messageId: string; start: number; end: number } | null;
  format: { locale: string; timeZone: string };
}
