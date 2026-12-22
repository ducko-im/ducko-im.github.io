export type Presence = 'available' | 'away' | 'xa' | 'dnd' | 'offline';

export type HeroWindow = 'contacts' | 'chat';

export interface Avatar {
  emoji?: string;
  gradient?: [string, string];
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
}

export interface Room {
  id: string;
  name: string;
  subject: string | null;
  participants: Participant[];
}

/** `sending` holds an outgoing message until the visitor is online. */
export type MessageStatus = 'sending' | 'sent' | 'delivered' | 'read';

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
  /** A reply is owed for these outgoing messages, answered together. It survives going offline and resumes on reconnect. */
  pendingReply: { messageIds: string[]; egg: boolean } | null;
}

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
  contextMenu: { messageId: string } | null;
  hint: { anchorId: string } | null;
  duckMode: boolean;
  splash: number;
  forcedHover: { kind: 'status' | 'tab' | 'lights'; id: string } | null;
  /** A text selection drawn as markup, for the lab: `start` and `end` are UTF-16 offsets into the message body. */
  forcedSelection: { messageId: string; start: number; end: number } | null;
  format: { locale: string; timeZone: string };
}
