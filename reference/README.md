# Fidelity references

The hero recreates Ducko's Contacts and chat windows and its Dock icon. This folder holds what they are compared against.

- `states.json` is the manifest of window and Dock icon states the site can render. Each state has an `id`, the `window` it shows (`contacts`, `chat` or `dock`), the `appearances` to capture, and a `description`. The ducko repo's `Skills/demo-screenshots` reference mode reads it and captures each state from the real app.
- `captures/` holds one capture run, imported untouched and kept local (gitignored): `<id>.<appearance>.png` per state, `<id>.<appearance>.menu.png` with the window's menu or popover open, the run's `capture.json`, and the `content.json` it was captured with. Prettier ignores the folder, so `content.json` keeps the SHA-256 that `capture.json` records.
- `motion.json` lists the motion clips to record from the real app: the state each clip starts from, the region to record, and the steps to drive.
- `src/hero/fixtures.ts` builds every state from `captures/content.json`. That file is a copy: the ducko repo's `Skills/demo-screenshots/content.json` owns what each state shows, and a change there needs a recapture.

Run `pnpm dev` and open `/lab/`. It validates the capture set and shows every state in both appearances in difference mode. `/lab/<id>/` compares one state side by side, in overlay or in difference. The lab exists only in development; `pnpm build` emits no lab pages and no captures.

The procedure for a rerun (capture, compare, import, validate, tune, sign off) is the project skill `.claude/skills/fidelity-pass/SKILL.md`.

## Known deviations

These are the accepted differences from the real app. Any other difference the lab shows is a regression.

- **Dock backdrop and running indicator.** The Dock crop holds the Dock's glass and the dot under the icon, which have no web counterpart.
- **Menu fill past the window edge.** Where the context menu reaches past its window, its captured glass shows the capture VM's wallpaper.
- **Text cursor.** A capture of a key chat window with a focused field shows a held caret. The lab draws none.
- **Traffic-light gloss.** A two-stop gradient and an edge stand in for macOS's radial gloss and halo.
- **Menu glass tint.** Over colored content, such as a blue bubble, the app's glass tints more strongly than the web's translucent, blurred fill. The same goes for the emoji picker and the list of reactions.
- **Popover arrow.** The arrow of the emoji picker and of the list of reactions is a little narrower than the app's.
- **Text rasterization.** AppKit draws text slightly heavier than browsers, and pixel snapping leaves offsets of up to 1 pt.
- **Icon snapping.** Browsers snap an SVG to whole CSS pixels, so some icons sit 0.5 pt off the capture. The chat header's icons, the delivery icon and the group chevrons are off vertically. The room header's icons, the contact header's phone, the status chevron and the close button's hover glyph are off horizontally.
- **Selection highlight.** The highlight behind selected message text sits 0.5 pt below the capture's, because the browser draws it on whole CSS pixels. Beside an emoji it has a hairline gap, because each emoji has a fixed width of its own.
- **Menu checkmark.** NSMenu draws its own state mark. The status menu shows the closest SF Symbol from the table in `symbols.swift`, which has its shape but not its exact pixels.
- **Edited bubble width.** The editor in an edited bubble can be up to 1 pt narrower than the capture's. AppKit rounds the text's width up before adding the padding, and the browser lays the text out at its own fractional width.
- **Context menu position.** In the lab, the message context menu can sit up to 1 pt left of the capture's. The captures open it at the center of the message's text, whose width AppKit rounds up, and the browser keeps the text's width fractional.
- **Tab places.** Ducko rounds each tab's width up to a whole point, and the browser keeps the name's fractional width. The difference adds up along the bar, to 2 pt at the fifth tab.
- **Emoji panel.** More Emoji in the reaction picker opens a panel of the site's own with a few dozen emoji. Ducko opens the emoji panel of macOS, which a page can't.
- **Tabs by touch.** In Ducko, holding a tab and then dragging it with a finger moves it, and the selected tab shows its close button while the window is used by touch. The hero has only the menu, which a long press opens.
- **No reactions while offline.** In a one-to-one chat, Ducko offers React while offline and then shows an error. The hero offers it only while the visitor is online.
- **No save error.** An edit in the hero can't fail, so it never shows the red one-line caption Ducko puts beside Cancel and Save when a correction fails.

## Not yet compared

No capture shows a tab's menu, the red count on the tab bar's overflow button or the counts in that button's menu. They follow Ducko's source and pictures from its smoke tests.

No motion is compared yet, because the ducko repo's reference mode can't record clips. `motion.json` lists the clips to record.

The motion Ducko's source defines is ported as is: the Contacts window's resize with its row slide (AppKit's 0.2 s per 150 pt, ease-in-out), the group chevron (0.2 s), the tabs gliding to a new place (0.2 s, ease-in-out) and the burst of the sleeping duck's bubble (0.32 s, which Ducko draws in 8 frames). When a tab closes, the others take its space at once. The clips will check all of it but the burst, which none covers yet.

macOS draws the rest, and Ducko's source says nothing about it: menus and popovers opening and closing, the Dock bounce and badge, window activation, and the chat window opening and closing. The clips are what that motion will be tuned against. None covers the emoji picker, the list of reactions or a tab's menu yet.
