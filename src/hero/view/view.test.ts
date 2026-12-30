// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { FIXTURE_NOW, initialState } from '../data';
import type { HeroState, Message, MessageStatus } from '../types';
import { renderChatHeader, renderChatWindow, renderContextMenu, renderComposer, renderTabs, renderTimeline } from './chat';
import { contactsWindowHeight, renderContactsList, renderContactsWindow, rosterHeight } from './contacts';
import { escapeHtml } from './escape';
import { formatTime } from './format';
import { renderReplyBar } from './reactions';
import { emojiText } from './shared';

function state(edit: (state: HeroState) => void = () => {}): HeroState {
  const s = structuredClone(initialState(FIXTURE_NOW));
  edit(s);
  return s;
}

function dom(html: string): Document {
  return new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');
}

describe('escapeHtml', () => {
  it('neutralizes markup, attribute breakouts and ampersands', () => {
    expect(escapeHtml('<script>alert(1)</script>')).toBe('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(escapeHtml('" onmouseover="x')).toBe('&quot; onmouseover=&quot;x');
    expect(escapeHtml('Tom & Jerry')).toBe('Tom &amp; Jerry');
  });
});

describe('formatTime', () => {
  it('formats in the given time zone', () => {
    expect(formatTime(FIXTURE_NOW, { locale: 'en-GB', timeZone: 'UTC' })).toBe('14:30');
    expect(formatTime(FIXTURE_NOW, { locale: 'en-GB', timeZone: 'Europe/Berlin' })).toBe('16:30');
  });
});

describe('renderContactsList', () => {
  it('drops a collapsed group’s rows and keeps its count', () => {
    const html = renderContactsList(state((s) => (s.groups[0].collapsed = true)));
    expect(html).not.toContain('data-id="jonas"');
    expect(html).toContain('2 of 3');
  });

  it('labels a single unread in the singular', () => {
    const doc = dom(renderContactsList(state((s) => (s.conversations['pond-club'].unread = 1))));
    expect(doc.querySelector('[data-id="pond-club"] [role="img"]')!.getAttribute('aria-label')).toBe('1 unread message');
  });

  it('shows unread and typing in a contact row’s leading slot', () => {
    const doc = dom(
      renderContactsList(
        state((s) => {
          s.conversations.marco.unread = 2;
          s.conversations.jonas.typing = true;
        }),
      ),
    );
    expect(doc.querySelector('[data-id="marco"] [data-unread]')?.textContent).toBe('2');
    expect(doc.querySelector('[data-id="jonas"] [data-typing]')).not.toBeNull();
  });

  it('shows every contact offline while the visitor is offline', () => {
    const doc = dom(renderContactsList(state((s) => (s.ownPresence = 'offline'))));
    const presences = new Set([...doc.querySelectorAll('[data-action="select-row"] [data-presence]')].map((dot) => dot.getAttribute('data-presence')));
    expect([...presences]).toEqual(['offline']);
  });
});

describe('renderContactsWindow', () => {
  it('draws the open status menu outside the window, which would clip it once fitted to a few rows', () => {
    const doc = dom(renderContactsWindow(state((s) => (s.openMenu = 'status'))));
    const menu = doc.querySelector('[role="menu"][aria-label="Status"]')!;
    expect(doc.querySelector('[data-window] [role="menu"]')).toBeNull();
    // The layer covers the window, so it must let clicks through to it while its menu takes them.
    expect(menu.parentElement!.classList.contains('pointer-events-none')).toBe(true);
    expect(menu.classList.contains('pointer-events-auto')).toBe(true);
  });
});

describe('contactsWindowHeight', () => {
  it('drops a collapsed group’s rows', () => {
    expect(contactsWindowHeight(state((s) => (s.groups[1].collapsed = true)))).toBe(contactsWindowHeight(state()) - 2 * 40);
  });
});

describe('rosterHeight', () => {
  it('counts a collapsed group’s rows', () => {
    expect(rosterHeight(state((s) => (s.groups[1].collapsed = true)))).toBe(contactsWindowHeight(state()));
  });
});

describe('emojiText', () => {
  it('enlarges each emoji as one unit, skin tones and joined sequences included', () => {
    const spans = [...dom(emojiText('hi 👋🏽 from 👩‍💻 with ☕️')).querySelectorAll('body > span')];
    expect(spans.map((span) => span.textContent)).toEqual(['👋🏽', '👩‍💻', '☕️']);
  });
});

describe('renderTimeline', () => {
  function deliveryIcon(status: MessageStatus): Element {
    const doc = dom(renderTimeline(state((s) => (s.conversations.lena.messages.at(-1)!.status = status))));
    return doc.querySelector('[data-message-id="lena-1375"] [data-delivery]')!;
  }

  it('escapes typed bodies, including /me actions', () => {
    for (const body of ['<img src=x onerror=alert(1)>', '/me <img src=x onerror=alert(1)>']) {
      const doc = dom(renderTimeline(state((s) => Object.assign(s.conversations.lena.messages.at(-1)!, { body, action: body.startsWith('/me ') }))));
      expect(doc.querySelector('img')).toBeNull();
      expect(doc.querySelector('[data-message-id="lena-1375"]')!.textContent).toContain('<img src=x onerror=alert(1)>');
    }
  });

  it('renders /me as an italic action with the sender’s name', () => {
    const doc = dom(renderTimeline(state((s) => Object.assign(s.conversations.lena.messages.at(-1)!, { body: '/me waves', action: true }))));
    const row = doc.querySelector('[data-message-id="lena-1375"]')!;
    expect(row.querySelector('em')?.textContent).toBe('* Tobias waves');
  });

  it('labels the day separator with a date', () => {
    expect(dom(renderTimeline(state())).body.textContent).toContain('10 Oct 2026');
  });

  it('renders one delivery icon of one size for every status, each named and drawn differently', () => {
    const icons = (['sending', 'sent', 'delivered', 'read'] as const).map(deliveryIcon);
    expect(icons.map((icon) => icon.getAttribute('aria-label'))).toEqual(['Sending', 'Sent', 'Delivered', 'Read']);
    expect(icons.map((icon) => icon.querySelectorAll('svg').length)).toEqual([1, 1, 1, 1]);
    expect(new Set(icons.map((icon) => icon.querySelector('svg')!.getAttribute('viewBox'))).size).toBe(1);
    expect(new Set(icons.map((icon) => icon.querySelector('path')!.getAttribute('d'))).size).toBe(4);
  });

  it('renders no delivery icon on an incoming message', () => {
    expect(dom(renderTimeline(state())).querySelector('[data-message-id="lena-1452"] [data-delivery]')).toBeNull();
  });

  it('draws every message’s time inside its bubble, within a group too, after an edited message’s label', () => {
    const doc = dom(
      renderTimeline(
        state((s) => {
          const last = s.conversations.lena.messages.at(-1)!;
          s.conversations.lena.messages.push({ ...last, id: 'next', time: last.time + 30_000, edited: true });
        }),
      ),
    );
    const bubbles = [...doc.querySelectorAll('[data-bubble]')];
    expect(bubbles.every((bubble) => /\d\d:\d\d$/.test(bubble.querySelector('[data-metadata]')!.textContent!))).toBe(true);
    expect(doc.querySelector('[data-bubble][data-id="next"] [data-metadata]')!.textContent).toBe('Edited14:07');
  });
});

describe('reactions and quotes', () => {
  function lenaRow(edit: (message: Message) => void): Element {
    return dom(renderTimeline(state((s) => edit(s.conversations.lena.messages[0])))).querySelector('[data-message-id="lena-1580"]')!;
  }

  it('shows an emoji once with its count, and who has it with the visitor first', () => {
    const chip = lenaRow((m) => (m.reactions = [{ emoji: '🎉', people: ['lena', 'me'] }])).querySelector('[data-emoji]')!;
    expect(chip.textContent).toBe('🎉2');
    expect(chip.getAttribute('title')).toBe('You and Lena Fischer');
    expect(chip.getAttribute('aria-label')).toBe('🎉, 2, You and Lena Fischer');
    expect(chip.getAttribute('aria-pressed')).toBe('true');
  });

  it('puts all but the first five emoji behind +N', () => {
    const row = lenaRow((m) => (m.reactions = ['1', '2', '3', '4', '5', '6', '7'].map((emoji) => ({ emoji, people: [emoji === '7' ? 'me' : 'lena'] }))));
    expect(row.querySelectorAll('[data-emoji]')).toHaveLength(5);
    const more = row.querySelector('[data-action="list-reactions"]')!;
    expect(more.textContent).toBe('+2');
    expect(more.getAttribute('aria-label')).toBe('2 more reactions, including yours');
  });

  it('can’t be changed while offline, when the bar has no React either', () => {
    const doc = dom(renderTimeline(state((s) => (s.ownPresence = 'offline'))));
    expect(doc.querySelector('[data-chips]')!.textContent).toBe('❤️');
    expect(doc.querySelector('[data-action="toggle-reaction"], [data-action="open-picker"]')).toBeNull();
    expect(doc.querySelector('[data-action="start-reply"]')).not.toBeNull();
  });

  it('hides every bar, and an edited message’s reactions, while an edit is open', () => {
    const doc = dom(renderTimeline(state((s) => (s.conversations.lena.edit = { messageId: 'lena-1488', text: 'x' }))));
    expect(doc.querySelector('[data-bar], [data-chips]')).toBeNull();
  });

  it('escapes a quoted text in the bubble and above the composer', () => {
    const body = '<img src=x onerror=alert(1)>';
    const quoting = lenaRow((m) => (m.quote = { messageId: 'x', sender: 'me', body }));
    expect(quoting.querySelector('img')).toBeNull();
    expect(quoting.querySelector('[data-quote]')!.textContent).toContain(body);
    const bar = dom(
      renderReplyBar(
        state((s) => {
          s.conversations.lena.messages[0].body = body;
          s.conversations.lena.replyingTo = 'lena-1580';
        }),
      ),
    );
    expect(bar.querySelector('img')).toBeNull();
    expect(bar.body.textContent).toContain(body);
  });
});

describe('renderTabs', () => {
  function lenaSlot(edit: (state: HeroState) => void): Element {
    return dom(renderTabs(state(edit))).querySelector('[data-tab="lena"]')!;
  }

  it('shows unread over typing over the presence dot', () => {
    expect(lenaSlot(() => {}).querySelector('[data-presence]')).not.toBeNull();
    expect(lenaSlot((s) => (s.conversations.lena.typing = true)).querySelector('[data-typing]')).not.toBeNull();
    const both = lenaSlot((s) => Object.assign(s.conversations.lena, { typing: true, unread: 2 }));
    expect(both.querySelector('[data-unread]')?.textContent).toBe('2');
    expect(both.querySelector('[data-typing]')).toBeNull();
  });

  it('never nests a button inside a button', () => {
    expect(dom(renderTabs(state())).querySelectorAll('button button')).toHaveLength(0);
  });

  it('draws a forced hover tab with its close button showing', () => {
    const close = lenaSlot((s) => (s.forcedHover = { kind: 'tab', id: 'lena' })).querySelector('[data-action="close-tab"]')!;
    expect(close.classList.contains('grid')).toBe(true);
    expect(close.classList.contains('hidden')).toBe(false);
  });

  it('keeps every tab in its place when they do not fit, and lists the hidden ones in the overflow menu', () => {
    const tabs = ['lena', 'marco', 'pond-club', 'jonas', 'noah', 'priya'];
    const crowded = { openTabs: tabs, activeConversationId: 'priya', tabBarWidth: 300, openMenu: 'overflow' as const, overflowTabs: ['lena', 'noah'] };
    const doc = dom(renderTabs(state((s) => Object.assign(s, crowded))));
    expect([...doc.querySelectorAll('[data-tab]')].map((tab) => tab.getAttribute('data-tab'))).toEqual(tabs);
    const listed = [...doc.querySelectorAll('[role="menu"] [data-action="activate-tab"]')].map((item) => item.getAttribute('data-id'));
    expect(listed).toEqual(['lena', 'noah']);
  });

  it('shows each unread count in the overflow menu', () => {
    const doc = dom(
      renderTabs(
        state((s) => {
          Object.assign(s, { tabBarWidth: 200, openMenu: 'overflow', overflowTabs: ['marco', 'lena'] });
          Object.assign(s.conversations.marco, { unread: 12 });
        }),
      ),
    );
    const counts = [...doc.querySelectorAll('[role="menuitem"]')].map((item) => item.querySelector('[role="img"]')?.getAttribute('aria-label'));
    expect(counts).toEqual(['12 unread messages', undefined]);
  });

  it.each([
    [
      ['lena', 'marco', 'noah'],
      ['Close Tab', '', 'Move Tab Right'],
    ],
    [
      ['marco', 'lena', 'noah'],
      ['Close Tab', '', 'Move Tab Left', 'Move Tab Right'],
    ],
    [
      ['marco', 'noah', 'lena'],
      ['Close Tab', '', 'Move Tab Left'],
    ],
    [['lena'], ['Close Tab']],
  ])('offers in the menu of Lena’s tab among %j only the moves it can make', (openTabs, items) => {
    const doc = dom(renderContextMenu(state((s) => Object.assign(s, { openTabs, contextMenu: { tabId: 'lena' } }))));
    expect([...doc.querySelector('[role="menu"]')!.children].map((item) => item.textContent)).toEqual(items);
  });
});

describe('renderComposer', () => {
  function composer(draft: string): Document {
    return dom(renderComposer(state((s) => (s.conversations.lena.draft = draft))));
  }

  it('escapes the draft and enables sending only for a non-blank draft', () => {
    expect(composer('<b>"hi"</b>').querySelector('textarea')!.value).toBe('<b>"hi"</b>');
    expect(composer('').querySelector('[data-action="send"]')!.hasAttribute('disabled')).toBe(true);
    expect(composer(' \n ').querySelector('[data-action="send"]')!.hasAttribute('disabled')).toBe(true);
    expect(composer('hi').querySelector('[data-action="send"]')!.hasAttribute('disabled')).toBe(false);
  });

  it('enables sending while offline', () => {
    const offline = state((s) => {
      s.ownPresence = 'offline';
      s.conversations.lena.draft = 'hi';
    });
    const doc = dom(renderComposer(offline));
    expect(doc.querySelector('[data-action="send"]')!.hasAttribute('disabled')).toBe(false);
  });
});

describe('the edited bubble', () => {
  function timeline(text: string): Document {
    return dom(renderTimeline(state((s) => (s.conversations.lena.edit = { messageId: 'lena-1375', text }))));
  }

  it('puts an editor with Cancel and Save in place of the bubble and its metadata, and dims the other messages', () => {
    const doc = timeline('<b>See</b> you');
    const row = doc.querySelector('[data-message-id="lena-1375"]')!;
    expect(row.querySelector('[data-bubble]')).toBeNull();
    expect(row.querySelector('textarea')!.value).toBe('<b>See</b> you');
    expect(row.querySelector('[data-action="cancel-edit"]')).not.toBeNull();
    expect(row.textContent).not.toContain(':');
    expect(row.classList.contains('opacity-45')).toBe(false);
    const others = [...doc.querySelectorAll('[data-message-id]')].filter((r) => r !== row);
    expect(others.every((r) => r.classList.contains('opacity-45'))).toBe(true);
  });

  it('disables Save while the text is blank', () => {
    expect(timeline(' \n ').querySelector('[data-action="save-edit"]')!.hasAttribute('disabled')).toBe(true);
    expect(timeline('hi').querySelector('[data-action="save-edit"]')!.hasAttribute('disabled')).toBe(false);
  });
});

describe('renderChatHeader', () => {
  it('shows a room’s participant count while the visitor is in the room, whatever the status, and not offline', () => {
    const room = (edit: (s: HeroState) => void = () => {}) =>
      renderChatHeader(
        state((s) => {
          s.activeConversationId = 'pond-club';
          edit(s);
        }),
      );
    expect(room()).toContain('4 participants');
    expect(room((s) => (s.ownPresence = 'away'))).toContain('4 participants');
    expect(room((s) => (s.ownPresence = 'offline'))).not.toContain('4 participants');
  });

  it('shows a contact’s own presence in the header and the tab while online', () => {
    const away = state((s) => Object.assign(s.contacts.lena, { presence: 'away', status: null }));
    const header = dom(renderChatHeader(away));
    expect(header.querySelector('[data-presence="away"]')).not.toBeNull();
    expect(header.body.textContent).toContain('Away');
    expect(dom(renderChatHeader(state())).body.textContent).toContain('Feeding the ducks');
    expect(dom(renderTabs(away)).querySelector('[data-tab="lena"] [data-presence="away"]')).not.toBeNull();
  });

  it('shows the contact offline in the header and the tab while the visitor is offline', () => {
    const offline = state((s) => (s.ownPresence = 'offline'));
    const header = dom(renderChatHeader(offline));
    expect(header.querySelector('[data-presence="offline"]')).not.toBeNull();
    expect(header.body.textContent).toContain('Offline');
    expect(header.body.textContent).not.toContain('Feeding the ducks');
    expect(dom(renderTabs(offline)).querySelector('[data-tab="lena"] [data-presence="offline"]')).not.toBeNull();
    expect(dom(renderChatHeader(state())).querySelector('[data-presence="offline"]')).toBeNull();
  });

  it('offers a call only to an online contact while the visitor is online, and never in a room', () => {
    const phone = (edit: (s: HeroState) => void = () => {}) => dom(renderChatHeader(state(edit))).querySelector('[data-action="hint"][aria-label="Call"]');
    expect(phone()).not.toBeNull();
    expect(phone((s) => (s.contacts.lena.presence = 'dnd'))).not.toBeNull();
    expect(phone((s) => (s.contacts.lena.presence = 'offline'))).toBeNull();
    expect(phone((s) => (s.ownPresence = 'offline'))).toBeNull();
    expect(phone((s) => (s.activeConversationId = 'pond-club'))).toBeNull();
  });

  it('shows a room’s subject under its header, its emoji enlarged', () => {
    const room = state((s) => (s.activeConversationId = 'pond-club'));
    const subject = dom(renderChatHeader(room)).querySelector('[data-room-subject]')!;
    expect(subject.textContent).toContain(room.rooms['pond-club'].subject);
    expect(subject.innerHTML).toContain(emojiText(room.rooms['pond-club'].subject!));
  });

  it('adds the offline strip while offline', () => {
    expect(renderChatHeader(state((s) => (s.ownPresence = 'offline')))).toContain("You're offline. Messages can't be sent until you're connected.");
    expect(renderChatHeader(state())).not.toContain("You're offline");
  });
});

describe('renderChatWindow', () => {
  it('lets clicks through the context menu’s layer to the window, while the menu takes them', () => {
    const menu = dom(renderChatWindow(state((s) => (s.contextMenu = { messageId: 'lena-1375', fromBar: false })))).querySelector(
      '[role="menu"][aria-label="Message"]',
    )!;
    expect(menu.parentElement!.classList.contains('pointer-events-none')).toBe(true);
    expect(menu.classList.contains('pointer-events-auto')).toBe(true);
  });

  it('shows the empty state when no conversation is active', () => {
    const doc = dom(renderChatWindow(state((s) => Object.assign(s, { activeConversationId: null, openTabs: [] }))));
    expect(doc.querySelector('[data-view="empty"]')!.hasAttribute('hidden')).toBe(false);
    expect(doc.querySelector('[data-view="conversation"]')!.hasAttribute('hidden')).toBe(true);
  });
});
