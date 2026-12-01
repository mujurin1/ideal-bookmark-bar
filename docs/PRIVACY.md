# Privacy Policy — Ideal Bookmark Bar

Last updated: 2026-12-01

Ideal Bookmark Bar is a Chrome extension that replaces the New Tab page. It does not collect, sell or share your data. It has no analytics, no tracking and no server of its own.

## Data the extension uses

- **Bookmarks, most visited sites and site icons** are read through Chrome's APIs and only displayed on the New Tab page. Bookmarks are changed only when you move or rename them.
- **Settings** (panel layout, colors, background, shortcut tiles, top-right links, language, font) are saved in your browser with `chrome.storage`. The shortcut tiles, the list of hidden sites and the top-right links use `chrome.storage.sync`, so Chrome syncs them across your own devices when Chrome sync is on. The developer cannot access this data.
- **Background images** are stored locally in your browser.
- **Export / import** of settings uses a file you choose on your computer.

## Network requests

- About once a day, the extension requests today's Google Doodle from `https://www.google.com/async/ddljson` (a GET request without cookies) and loads the Doodle image from Google.
- If you set a background image by URL, the image is loaded from that URL.
- Searches from the search box are sent by Chrome to your default search engine.

No personal data is added to these requests. Google's handling of its own requests is covered by Google's privacy policy.

## Remote code

The extension does not load or run code from outside its package.

## Contact

Please use the support tab of the extension's Chrome Web Store page.
