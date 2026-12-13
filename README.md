# Ideal Bookmark Bar

English | [日本語](README.ja.md)

> Not happy with this extension? Fork it, or do whatever you like, and have your LLM improve it (MIT License).

A Chrome extension that recreates the bookmarks bar on the New Tab page and lets you lay out folder menus
as lists, grids and icon rows. Like Chrome's own New Tab page, it can also show today's Google logo, a search box and shortcuts.

- Your bookmarks stay in Chrome. The extension only stores how they are displayed (blocks, headings, widths, highlight colors and so on).
- Languages: English / 日本語 / 简体中文 / 繁體中文 / 한국어 (Settings → Appearance → Language; follows Chrome's language by default)

## Getting started

When you first open a new tab after installing, Chrome may ask whether to keep the extension's New Tab page. Choose **Keep it**.

### Recommended: hide Chrome's own bookmarks bar

This extension draws a bookmarks bar inside the New Tab page, so Chrome's own bar would appear twice.
Turn off **Show bookmarks bar** in Chrome's menu → Bookmarks and lists (`Ctrl+Shift+B`).

## How to use

- **Bar**: click a folder to open its menu. While a menu is open, hover another folder to switch. Click outside or press Esc to close.
  Items that don't fit go into `»` on the right, and **Other bookmarks** is shown at the right end.
- **Links**: click to open in this tab; middle-click or Ctrl+click to open in a new tab; Shift+click to open in a new window.
- **Subfolders** open to the right and can be laid out the same way.

### Editing the layout (right-click and drag)

| Action | What it does |
| --- | --- |
| Right-click an item → List / Grid / Icons | Change how the whole block containing the item is shown |
| Right-click an item → Split here | Start a new block from that item |
| Right-click an item → Edit block… | Change the heading, view and columns; merge with the block above or below |
| Right-click an item → a color dot | Background color (7 colors; the crossed dot removes it) |
| Right-click an item → Open in Incognito window | Open a bookmark in an Incognito window (also on shortcuts) |
| Right-click an item → Rename… | Rename in place (Enter to confirm, Esc to cancel) |
| Right-click an item → Change URL… | Change a bookmark's URL (Enter to confirm, Esc to cancel) |
| Right-click an item → Delete | Delete a bookmark or a folder (with its contents). `Ctrl+Z` brings it back, including its layout and colors |
| Right-click an item → Add page… / Add folder… | Add a bookmark (name and URL) or a folder right after the item, in the same block. Right-click empty space in a menu or on the bar to add at the end. A new folder starts as "New folder" with its name ready to edit |
| Click a heading | Collapse or expand the block |
| Hold the right mouse button and drag inside a menu | Select a range. When you release, a menu for the selection appears (change the view of just the range, color it, make it a block, or delete it). The Delete key also deletes the selection. The selection stays after the menu closes, and dragging it moves the whole range. Press Esc or click elsewhere to clear it |
| Drag an item | Reorder bookmarks. Drop onto a folder to move into it; hover to open it. Bar items can be dragged too. Esc cancels |
| Drag an item out of the page | It drags as a real link: drop it on the tab strip to open it, or on the address bar, another window or another app to pass its URL |
| Drop a link from outside onto the bar or a menu | Drop the address bar's site icon or a link from another page to add a bookmark there (undo with `Ctrl+Z`). You can also drop links onto your own shortcuts |
| Drag the right edge of a menu | Resize the menu (double-click to reset) |
| `Ctrl+Z` / `Ctrl+Shift+Z`, `Ctrl+Y` | Undo / redo (for changes made while this tab is open; nothing is undone if the bookmarks were changed elsewhere) |
| `Ctrl+V` (with an image copied) | Opens the image in a new tab (until you close or leave the new tab page; reloading the opened tab no longer shows it) |

### Today's logo, search box and shortcuts

- **Today's logo**: shows the Google Doodle, like Chrome's New Tab page (click to see the search results). On days without a Doodle, choose the Google logo or nothing.
- **Search box**: searches with the search engine set in Chrome. `Enter` opens results in this tab, `Alt+Enter` / `Ctrl+Enter` in a new tab, `Shift+Enter` in a new window. It sits near the top when today's logo is shown, and in the middle of the page when it isn't.
- **Shortcuts**: choose **Most visited sites** or **My shortcuts**.
  - Most visited sites: right-click for **Don't show** and **Add to my shortcuts**. Hidden sites can be restored in Settings.
  - My shortcuts: add with **+**, edit or remove with right-click, reorder by dragging. They are synced to your other computers with Chrome sync.
- **Top-right links**: where Chrome's New Tab page shows "Gmail  Images  ⋮⋮⋮", you can place your own links and groups (Gmail, Images and a Google apps group are there at first).
  - Each link can show its name, its icon or both (right-click). A group is a ⋮⋮⋮ button that opens a panel of its links.
  - Drag a bookmark, a shortcut tile or a link from another window onto this area to add it (the bookmark itself stays where it is). Hover over a group to open it and drop inside.
  - Drag to reorder or to move links into and out of groups. Right-click an empty spot to add a page or a group. Synced with Chrome sync.

### Settings (⚙ at the bottom right)

- **Appearance**: language; theme (pick a Chrome theme's folder to import its background image and colors); background image (file or URL); text (font and size)
- **Page**: today's logo, top-right links, search box, shortcuts
- **Data**: export / import all data (you can also drop an exported file to import it)
- **Tips**: a list of easy-to-miss controls such as undo / redo and right-drag selection

## Backup and moving to another computer

Settings → Data → **Export** saves all data of this extension (layout, highlight colors, background image, theme, text, page settings, shortcuts, top-right links and language) to one JSON file.
**Import…** shows what the file contains and overwrites those items.

Your bookmarks themselves are not included. When moving to another computer, bring your bookmarks first (for example with Chrome sync), then import.
Layouts are tied to bookmark IDs, so they can't be restored if the bookmark IDs change (for example after exporting bookmarks to HTML and importing them again).

## Permissions

| Permission | Why |
| --- | --- |
| `bookmarks` | Show the bookmarks bar and folders, reorder and rename bookmarks |
| `favicon` | Show site icons |
| `storage` | Save settings and layouts (shortcuts are synced) |
| `search` | The search box (uses the search engine set in Chrome) |
| `topSites` | **Most visited sites** shortcuts |
| `https://www.google.com/*` | Fetch information about today's Google logo (Doodle). No cookies are sent; it is fetched about once a day and kept inside the extension |

Your browsing history and bookmarks are never sent anywhere.

## Acknowledgments

The screenshots on the Chrome Web Store use the Chrome theme "Ninelooks" by 2dbonsai as the background. Thank you for the wonderful theme!

## License

[MIT](LICENSE)
