# 📋 Kopi

Keyboard-driven clipboard history for GNOME Shell. Kopi keeps what you copy (text and PNG images) in memory and opens it in a compact panel under the pointer, with search, so you can copy something again without leaving the keyboard.

![Kopi panel](docs/screenshot.png)

The screenshot uses made-up sample data.

## 🧩 Requirements

- GNOME Shell **48**. This is the only version Kopi has been tested on (`metadata.json` declares `48` only).
- A Wayland session. XWayland paste targets are covered by the manual checklist, not by the automated tests.

## 📦 Install

Kopi is not published on extensions.gnome.org. Download the archive from the [releases page](https://github.com/PierrePocheron/kopi/releases) and run the last command below, or build it yourself with `make pack`:

```sh
git clone https://github.com/PierrePocheron/kopi.git
cd kopi
make pack
gnome-extensions install --force kopi@pierre.local.shell-extension.zip
```

`make pack` needs the `gnome-extensions` command-line tool. On Wayland, GNOME Shell cannot be restarted in place: **log out and log back in** so that the newly installed extension is found, then enable it:

```sh
gnome-extensions enable kopi@pierre.local
```

The extension UUID `kopi@pierre.local` is provisional and will change before any publication on the GNOME extensions site.

## ⌨️ Usage

Press `Super+Shift+C`. The panel opens at the pointer, kept inside the screen. The search field has focus and the most recent entry is selected. The same shortcut closes the panel. It also works from the GNOME overview: the overview is hidden and the panel opens.

| Key or action | Effect |
|---|---|
| `Super+Shift+C` | Open or close the panel (configurable) |
| Typing | Filter by text, case-insensitive; images are hidden while searching |
| `↑` / `↓` | Move the selection |
| `Enter` | Put the selected entry back on the clipboard and close the panel |
| `Super+1` … `Super+9` | Put the entry shown with that digit on the clipboard and close the panel |
| `Shift+Del` | Remove the selected entry |
| `Ctrl+Shift+Del` | Clear the whole history, without confirmation |
| `Esc` | Close without changing anything |
| `Ctrl+,` or the gear icon | Open the preferences |
| Click a row | Same as `Enter` on that row |
| Click outside the panel | Close |

Kopi puts the entry on the clipboard; you paste it yourself. Choosing an entry moves it to the top but does not extend its lifetime (see below).

## ⚙️ Settings

Three settings, in the extension preferences (`Ctrl+,` or the gear icon in the panel, or `gnome-extensions prefs kopi@pierre.local`), stored in GSettings. They are the only data Kopi persists.

- **History size**: 10 to 500 entries, 200 by default. The oldest entries leave first.
- **Shortcut**: an accelerator such as `<Super><Shift>c`. It needs at least one modifier besides Shift; a bare letter such as `c` is refused. It applies without logging out.
- **Appearance**: *Follow system* (default), *Light* or *Dark*. By default the panel uses the GNOME Shell theme, which stays dark unless the desktop style is set to light, even when applications are light. *Light* and *Dark* force the panel's colours; the change applies the next time the panel opens.

## 🗂️ What Kopi keeps

- Plain text only, up to 1 MiB per entry. Empty or whitespace-only text is ignored.
- `image/png` only, up to 10 MiB per image and 100 MiB of images in total (oldest images leave first). Dimensions are read from the PNG header; invalid or truncated files are rejected. An image over 16 megapixels is kept and listed as `Image W × H` with a plain placeholder instead of a thumbnail.
- Files copied in the file manager are kept as their path, as text.
- Copying the same content again moves it to the top and refreshes its timestamp.
- Every entry is removed 24 hours after the last copy made in an application. The delay is fixed.
- The history lives in memory only. It survives screen locking. It is dropped when you disable or uninstall the extension, and when the session ends.

## 🔒 Security model

### ✅ What is protected

- **No content on disk.** Copied content is never written to a file, to GSettings, to the journal or to a notification. Kopi does not log clipboard content at all. The automated shell test checks that a marker copied during the run appears in no file of its isolated tree and in no log.
- **No network, no D-Bus interface, no subprocess.** The extension opens no connection and starts no process.
- **Password managers.** When a copy carries the `x-kde-passwordManagerHint` type (set by KeePassXC and others), Kopi reads that hint first. If it is `secret`, the copy is dropped without reading the text or the image. If the hint cannot be read, or is empty, the copy is dropped too.
- **Hostile text is displayed as plain text.** Never interpreted as Pango markup or HTML. Newlines and control characters are neutralised so each entry is one line.
- **Size limits.** Reads are bounded: a source cannot make Kopi buffer more than the limit plus one byte.
- **Screen locked.** Kopi runs in the user session only, so GNOME Shell disables it while the screen is locked: no capture, no shortcut, no panel, none of its code runs. The history stays in memory and comes back on unlock, without the entries that expired in the meantime.
- **Overview and other modal UI.** The shortcut works in the overview, but is ignored while any other modal grab is active.
- Removed, expired and cleared entries are no longer referenced by Kopi once the panel is closed, thumbnails included. The entry Kopi last put back on the clipboard stays referenced until the next copy, as the clipboard content itself.

### ⚠️ Known limits

- **Secrets from sources that do not mark them are kept.** A password copied from a terminal or a browser, for instance, enters the history and stays until you remove it or it expires after 24 hours.
- **Restores after a password manager quits are skipped.** When an application that owns the clipboard exits, the compositor re-owns the saved content without the password hint. Kopi skips that restore so that a secret does not get in at that moment. The cost: if an app exits while owning content the compositor could not save, the next copy made by the shell itself may be skipped once.
- **Memory, swap and hibernation.** JavaScript cannot reliably erase memory, so the desktop's memory may be written to disk by swap or hibernation. Encrypt your disk and swap.
- **Screen sharing.** Opening the panel while sharing the screen shows the history to the viewers.
- **Accessibility bus.** While the panel is open, its rows may be exposed on the accessibility bus (AT-SPI), where other programs of your session could read them. This has not been confirmed.
- **Disabled or uninstalled while locked.** Kopi is not running while the screen is locked, so if it is disabled or uninstalled at that moment (from another terminal, for instance), the history is not dropped: it stays in memory until the session ends, or comes back if Kopi is enabled again in the same session, without its expired entries.
- **Other extensions.** Every GNOME Shell extension runs in the same process as Kopi and can read the clipboard, or Kopi's data, as well. Install only extensions you trust.
- **Image decoding.** Showing a thumbnail makes the desktop's image library (GdkPixbuf) decode the PNG. Only PNG is accepted, the signature and dimensions are validated and size limits apply, but a decoder flaw in that library would still be reachable by copying a crafted image. Decoding briefly uses memory proportional to the image's full size, so thumbnails are decoded one at a time, and an image over 16 megapixels (about 64 MB decoded) is never decoded.
- **Tested scope.** Tested on GNOME Shell 48 only. Real KeePassXC, multiple monitors, HiDPI and the real lock screen are covered by the manual checklist, not by the automated tests.

To report a vulnerability, see [SECURITY.md](SECURITY.md).

## 🛠️ Development

```sh
make test         # core unit tests (gjs)
make schemas      # compile the GSettings schema
make test-shell   # integration checks in a headless, isolated GNOME Shell 48
make pack         # build kopi@pierre.local.shell-extension.zip
```

- The core (`extension/core/`) is plain JavaScript with no GNOME import; `extension/shell/` and `extension/extension.js` connect it to GNOME Shell.
- `make test-shell` starts its own GNOME Shell with a private session bus, a fake system bus and its own XDG directories, so it does not touch your session. It needs a full GNOME Shell 48 install, `wl-copy`/`wl-paste` and the GTK 3 typelibs, and takes a couple of minutes. It does not run in CI. Each run leaves its work directory (`/tmp/kopi-shell.*`: log, screenshots, test settings) for inspection; remove it when done.
- Before a release, go through [docs/manual-checklist.md](docs/manual-checklist.md) on a real session.

## 📄 License

GPL-3.0-or-later. See [LICENSE](LICENSE).
