# Kopi manual checklist

Run this on a real GNOME Shell 48 Wayland session before a release. `make test-shell` covers most of the behaviour in an isolated headless shell; the steps below cover what it cannot: the real session, real apps, XWayland, several monitors, the real lock screen and a real password manager.

Use made-up text for every copy, for example `kopi-check-1234`, so that steps 19 and 20 can search for it.

## Install

1. Build and test the archive: `make test && make pack`.
   Expected: all core tests pass; `kopi@pierre.local.shell-extension.zip` is created and its listing shows only `metadata.json`, `extension.js`, `prefs.js`, `stylesheet.css`, the schema XML, `core/*.js` and `shell/*.js` (`make pack` fails otherwise).
2. Install it for your user: `gnome-extensions install --force kopi@pierre.local.shell-extension.zip`.
   Expected: no error; `~/.local/share/gnome-shell/extensions/kopi@pierre.local/schemas/gschemas.compiled` exists.
3. Log out and log back in. On Wayland, GNOME Shell cannot be restarted in place, so a newly installed extension is only loaded by a new session.
4. Enable it: `gnome-extensions enable kopi@pierre.local`, then `gnome-extensions info kopi@pierre.local`.
   Expected: `State: ACTIVE`.

## Gesture

5. Copy three different texts from an app (text editor, terminal, browser). Point the mouse somewhere on the screen and press `Super+Shift+C`.
   Expected: the panel opens with its top-left corner at the pointer, the search field has the focus, the most recent text is first and selected, and the first nine rows show `1` … `9`.
6. Press `↓` twice, then `Enter`. Paste into the app with `Ctrl+V`.
   Expected: the panel closes, the third text is pasted, and it is now first in the panel.
7. Open the panel and press `Super+2` (on AZERTY, `Super` + the key under `2`/`é`).
   Expected: the panel closes and the second row is pasted by `Ctrl+V`. The overview does not open.
8. Open the panel and press `Esc`; open it and click outside it; open it and click a row.
   Expected: `Esc` and the outside click close it without changing the clipboard; the click on a row copies that row.
9. Open the panel and press `Super+Shift+C` again. Then open the GNOME overview (`Super`) and press `Super+Shift+C`; do the same right after logging in, while the startup overview is shown.
   Expected: the panel closes the first time. From the overview, the overview hides and the panel opens.
10. Open the panel and type part of one entry, in another case.
    Expected: only matching texts remain, images are hidden; a search with no match shows `No match` and `Enter` does nothing.
11. Select an entry and press `Shift+Del`; then press `Ctrl+Shift+Del`.
    Expected: the entry disappears; then the whole list is cleared and `Nothing copied yet` is shown.

## Placement and look

12. Open the panel with the pointer near each screen corner, and on each monitor if you have several.
    Expected: the panel is always fully visible, on the monitor under the pointer, never under the top bar.
13. Switch Settings › Appearance between light and dark, and change the accent colour.
    Expected: the panel follows both: background, text, selected row in the accent colour, rounded corners.
14. Copy a screenshot to the clipboard (`Print`, then copy), a PNG over 16 megapixels but under 10 MB (for example a 5000 × 4000 image with few colours), and a large image (over 10 MB as PNG) from an image editor.
    Expected: the screenshot appears as a thumbnail with `Image W × H` and its real proportions; the 16+ megapixel image appears as `Image 5000 × 4000` with a plain grey placeholder instead of a thumbnail; the image over 10 MB does not appear.

## Apps and paste targets

15. Paste an entry chosen in Kopi into a native Wayland app (GNOME Text Editor) and into an XWayland app (any app started with `GDK_BACKEND=x11`, or an X11-only app).
    Expected: the text is pasted in both. XWayland is not covered by the automated test.
16. Copy a file in Files (`Ctrl+C`) and open Kopi.
    Expected: the file path appears as text.

## Security

17. In KeePassXC, copy a password (`Ctrl+C` on an entry). Open Kopi. Then quit KeePassXC while the password is still on the clipboard, and open Kopi again.
    Expected: the password is never in the list, neither before nor after KeePassXC quits.
18. Copy a text, lock the screen (`Super+L`), press `Super+Shift+C` on the lock screen, then unlock and run `gnome-extensions info kopi@pierre.local`.
    Expected: nothing opens while locked; after unlocking, the state is `ACTIVE`, the text copied before locking is still in the list and the shortcut works again.
19. Search the journal for the test strings: `journalctl --user -b | grep -c kopi-check` and `journalctl -b /usr/bin/gnome-shell | grep -ci kopi`.
    Expected: `0` for the first; the second shows no clipboard content (Kopi logs nothing).
20. Search the disk for the test strings: `grep -rl kopi-check ~/.local ~/.config ~/.cache /tmp 2>/dev/null`.
    Expected: no file (shell history files of your terminal excepted, if you typed the string there).

## Settings and lifecycle

21. Open the preferences: `gnome-extensions prefs kopi@pierre.local`. Set History size to 10 with more than 10 entries; set Shortcut to `<Super>v`, then to `c` and to `<Shift>c`.
    Expected: the list is cut to the 10 most recent at once; `Super+V` opens the panel without logging out; `c` and `<Shift>c` are refused (red field) and the previous shortcut keeps working. Restore `<Super><Shift>c`.
    Then set Appearance to Light, open the panel, set it to Dark, open the panel, and set it back to Follow system.
    Expected: the panel is light, then dark, whatever the desktop style; with Follow system it matches the top-bar menus again.
22. Disable then re-enable Kopi: `gnome-extensions disable kopi@pierre.local && gnome-extensions enable kopi@pierre.local`.
    Expected: the history is empty after re-enabling.
23. Leave one entry for 24 hours (or check the next day).
    Expected: it has disappeared.

## Known limits to confirm, not failures

- The shortcut is ignored while another modal shell UI is open (for example a system dialog or the Alt+Tab switcher). The overview is not one of them.
- A secret copied from a source that does not mark it (terminal, browser) is kept until removed or expired.
- Opening the panel while sharing the screen shows the history.
- While the panel is open, its rows may be readable on the accessibility bus (unconfirmed; an AT-SPI browser such as Accerciser can check it).
