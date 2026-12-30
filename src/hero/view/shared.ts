import { DUCK_AVATAR, PRESENCE_LABELS } from '../data';
import type { Avatar, AvatarHue, Conversation, HeroState, Message, MessageMenu, Participant, Presence, Room } from '../types';
import { escapeHtml } from './escape';
import { icon } from './icons';
import { tw } from './tw';

const DOT_CLASSES: Record<Presence, string> = {
  available: tw`bg-presence-available`,
  away: tw`bg-presence-away`,
  xa: tw`bg-presence-away`,
  dnd: tw`bg-presence-dnd`,
  offline: tw`bg-presence-offline`,
};

const EMOJI = /\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier}|\u200D\p{Extended_Pictographic})*/gu;

/**
 * Escapes `text` and draws its emoji as AppKit does. At the same font size, AppKit and WebKit draw an emoji about 1.28
 * times as large as Chrome. AppKit gives it 19 px of width at the 13 px body size. The width is set, since Chrome gives an
 * emoji less room on a Retina display than on others.
 */
export function emojiText(text: string): string {
  return escapeHtml(text).replace(
    EMOJI,
    (emoji) =>
      `<span class="${tw`inline-block w-[round(1.44em,1px)] text-center whitespace-nowrap`}"><span class="${tw`relative top-[1.5px] text-[1.28em] leading-0 webkit:top-0 webkit:text-[1em]`}">${emoji}</span></span>`,
  );
}

export function presenceDot(presence: Presence): string {
  return `<span class="${tw`size-2 shrink-0 rounded-full`} ${DOT_CLASSES[presence]}" data-presence="${presence}"></span>`;
}

/**
 * A contact's presence as the chat window shows it: the dot in its header and tabs, and the header's status line. While
 * the visitor is offline, the contact reads offline, as in the roster.
 */
export function chatPresence(state: HeroState, contactId: string): { dot: string; status: string } {
  const presence = displayedPresence(state, contactId);
  const status = presence === 'offline' ? PRESENCE_LABELS.offline : (state.contacts[contactId].status ?? PRESENCE_LABELS[presence]);
  return { dot: presenceDot(presence), status };
}

/** The presence the roster and the chat window show: everyone reads offline while the visitor is offline. */
export function displayedPresence(state: HeroState, contactId: string): Presence {
  return state.ownPresence === 'offline' ? 'offline' : state.contacts[contactId].presence;
}

export function conversationName(state: HeroState, id: string): string {
  return state.contacts[id]?.name ?? state.rooms[id].name;
}

export function activeConversation(state: HeroState): Conversation | null {
  return state.activeConversationId === null ? null : state.conversations[state.activeConversationId];
}

/** A message of the active conversation. */
export function activeMessage(state: HeroState, id: string | null): Message | undefined {
  return activeConversation(state)?.messages.find((m) => m.id === id);
}

export function messageMenuAt(state: HeroState, messageId: string): MessageMenu | null {
  const { contextMenu } = state;
  return contextMenu && 'messageId' in contextMenu && contextMenu.messageId === messageId ? contextMenu : null;
}

export function isInRooms(state: HeroState): boolean {
  return state.ownPresence !== 'offline';
}

/** The room's member count, which includes the visitor (hence `+ 1`), or null while the visitor is out of the rooms. */
export function participantCaption(state: HeroState, room: Room): string | null {
  return isInRooms(state) ? `${room.participants.length + 1} participants` : null;
}

/** Ducko's spoken unread count (`ConversationActivitySlot.unreadDescription`). */
export function unreadDescription(count: number): string {
  return count === 1 ? '1 unread message' : `${count} unread messages`;
}

/** The red count of unread messages, as short as Ducko's `ConversationActivitySlot.badgeText`. `className` sets its size and place. */
export function unreadBadge(count: number, className: string, attrs = ''): string {
  return `<span class="${tw`grid place-items-center rounded-full bg-mac-red text-[9px] leading-none font-semibold text-white`} ${className}" role="img" aria-label="${unreadDescription(count)}"${attrs && ` ${attrs}`}>${count > 9 ? '9+' : count}</span>`;
}

/** Ducko's activity slot on tabs and on contact and room rows: the unread count, else a contact typing, else `idle`. */
export function activityIndicator(conversation: Conversation, idle: string): string {
  if (conversation.unread > 0) return unreadBadge(conversation.unread, tw`size-4`, 'data-unread');
  if (conversation.kind === 'chat' && conversation.typing) return `<span class="${tw`text-secondary-label`}" data-typing>${icon('ellipsisBubbleFill')}</span>`;
  return idle;
}

/** What the composer shows for the active conversation. The server renders it and the client syncs the live textarea to it. */
export function composerView(state: HeroState): { draft: string; canSend: boolean } {
  const draft = activeConversation(state)?.draft ?? '';
  return { draft, canSend: draft.trim() !== '' };
}

export function totalUnread(state: HeroState): number {
  return Object.values(state.conversations).reduce((sum, c) => sum + c.unread, 0);
}

function initials(name: string): string {
  const parts = name.split(' ');
  return (parts.length >= 2 ? parts[0][0] + parts[1][0] : name.slice(0, 2)).toUpperCase();
}

/**
 * Ducko's avatar colors: shades of Tailwind's palette, lighter at the top. Only initials use the dark
 * ones: an emoji avatar stands for a photo, which looks the same in both appearances.
 */
const AVATAR_COLORS: Record<AvatarHue, { light: string; dark: string }> = {
  amber: { light: tw`from-amber-200 to-amber-400 text-amber-900`, dark: tw`dark:from-amber-700 dark:to-amber-900 dark:text-amber-200` },
  blue: { light: tw`from-blue-200 to-blue-400 text-blue-900`, dark: tw`dark:from-blue-700 dark:to-blue-900 dark:text-blue-200` },
  cyan: { light: tw`from-cyan-200 to-cyan-400 text-cyan-900`, dark: tw`dark:from-cyan-700 dark:to-cyan-900 dark:text-cyan-200` },
  emerald: { light: tw`from-emerald-200 to-emerald-400 text-emerald-900`, dark: tw`dark:from-emerald-700 dark:to-emerald-900 dark:text-emerald-200` },
  orange: { light: tw`from-orange-200 to-orange-400 text-orange-900`, dark: tw`dark:from-orange-700 dark:to-orange-900 dark:text-orange-200` },
  pink: { light: tw`from-pink-200 to-pink-400 text-pink-900`, dark: tw`dark:from-pink-700 dark:to-pink-900 dark:text-pink-200` },
  purple: { light: tw`from-purple-200 to-purple-400 text-purple-900`, dark: tw`dark:from-purple-700 dark:to-purple-900 dark:text-purple-200` },
  sky: { light: tw`from-sky-200 to-sky-400 text-sky-900`, dark: tw`dark:from-sky-700 dark:to-sky-900 dark:text-sky-200` },
  violet: { light: tw`from-violet-200 to-violet-400 text-violet-900`, dark: tw`dark:from-violet-700 dark:to-violet-900 dark:text-violet-200` },
  yellow: { light: tw`from-yellow-200 to-yellow-400 text-yellow-900`, dark: tw`dark:from-yellow-700 dark:to-yellow-900 dark:text-yellow-200` },
};

export function avatar(avatar: Avatar, name: string, size: number, duckMode: boolean): string {
  const { emoji, hue } = duckMode ? DUCK_AVATAR : avatar;
  const { light, dark } = AVATAR_COLORS[hue];
  const base = `${tw`grid shrink-0 place-items-center overflow-hidden rounded-full leading-none`} ${light}`;
  const style = (fontSize: number) => `width:${size}px;height:${size}px;font-size:${fontSize}px`;
  if (emoji) {
    // In Ducko, an emoji avatar is a picture. Its gradient is blended in sRGB, while SwiftUI blends the one behind initials
    // in Oklab. Its emoji is drawn large and scaled down, so WebKit's enlargement is taken back.
    return `<span class="${base} ${tw`bg-linear-to-b/srgb`}" style="${style(Math.round(size * 0.58))}" data-avatar><span class="${tw`webkit:text-[0.8em]`}">${emoji}</span></span>`;
  }
  return `<span class="${base} ${dark} ${tw`bg-linear-to-b font-medium`}" style="${style(size * 0.4)}" data-avatar>${escapeHtml(initials(name))}</span>`;
}

export function nicknameStyle(participant: Participant): string {
  return `--nick-light:${participant.color.light};--nick-dark:${participant.color.dark}`;
}

/** A menu carries the window's typography itself: the status and context menus are drawn in layers outside their windows. */
export const menuClass = tw`absolute z-30 cursor-default rounded-[10px] bg-menu p-[5px] font-mac text-mac-body leading-[1.25] text-label shadow-menu backdrop-blur-xl backdrop-saturate-150 select-none`;
export const menuSeparatorClass = tw`my-[5px] mr-[11px] h-px bg-menu-separator`;
export const menuItemClass = tw`flex h-6 w-full items-center rounded-[5px] px-[11.5px] text-left whitespace-nowrap hover:bg-accent hover:text-white`;
