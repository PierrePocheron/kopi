import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import {ExtensionState} from 'resource:///org/gnome/shell/misc/extensionUtils.js';

import {History} from './core/history.js';
import {ClipboardWatcher} from './shell/clipboardWatcher.js';
import {Panel} from './shell/panel.js';

const TOGGLE_KEY = 'toggle-panel';
const HISTORY_SIZE_KEY = 'history-size';
const PURGE_INTERVAL_SECONDS = 300;

let history = null;

export default class KopiExtension extends Extension {
    enable() {
        this._settings = this.getSettings();
        history ??= new History();
        history.setMaxEntries(this._settings.get_int(HISTORY_SIZE_KEY));
        history.purgeExpired();

        this._watcher = new ClipboardWatcher(history);
        this._panel = new Panel({
            history,
            watcher: this._watcher,
            settings: this._settings,
            openPreferences: () => this.openPreferences(),
        });
        this._shortcutBound = false;

        this._settings.connectObject(
            `changed::${HISTORY_SIZE_KEY}`, () => history.setMaxEntries(this._settings.get_int(HISTORY_SIZE_KEY)),
            `changed::${TOGGLE_KEY}`, () => this._rebindShortcut(),
            this);
        this._purgeSourceId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, PURGE_INTERVAL_SECONDS, () => {
            history.purgeExpired();
            return GLib.SOURCE_CONTINUE;
        });

        this._watcher.start();
        this._bindShortcut();
    }

    // The history is a module variable so that it survives the two cases where
    // GNOME Shell calls disable() without the user turning Kopi off:
    // - screen lock: Kopi runs in the user session mode only, so it is
    //   disabled while the screen is locked and enabled again on unlock;
    // - rebase: when an extension enabled before Kopi is disabled or updated,
    //   the shell calls disable() then enable() on Kopi directly, without
    //   changing its state, which stays ACTIVE.
    // Every other path (user disable, uninstall, reload) sets the state to
    // DEACTIVATING first and drops the history. disable() always releases
    // every object, signal, timeout and keybinding; enable() purges entries
    // older than 24 hours before anything else.
    disable() {
        this._watcher.stop();
        this._watcher = null;
        this._unbindShortcut();
        GLib.Source.remove(this._purgeSourceId);
        this._purgeSourceId = 0;
        Main.overview.disconnectObject(this);
        this._settings.disconnectObject(this);
        this._settings = null;
        this._panel.destroy();
        this._panel = null;

        if (!this._keepsHistory()) {
            history.clear();
            history = null;
        }
    }

    _keepsHistory() {
        const isRebase = Main.extensionManager.lookup(this.uuid)?.state === ExtensionState.ACTIVE;
        return isRebase || Main.sessionMode.isLocked;
    }

    _bindShortcut() {
        if (this._shortcutBound)
            return;
        Main.wm.addKeybinding(TOGGLE_KEY, this._settings, Meta.KeyBindingFlags.NONE,
            Shell.ActionMode.NORMAL | Shell.ActionMode.OVERVIEW | Shell.ActionMode.POPUP,
            () => this._onToggle());
        this._shortcutBound = true;
    }

    _unbindShortcut() {
        if (!this._shortcutBound)
            return;
        Main.wm.removeKeybinding(TOGGLE_KEY);
        this._shortcutBound = false;
    }

    _rebindShortcut() {
        if (!this._shortcutBound)
            return;
        this._unbindShortcut();
        this._bindShortcut();
    }

    _onToggle() {
        if (this._panel.isOpen) {
            this._panel.close();
            return;
        }
        if (Main.overview.visible) {
            this._openAfterOverviewHides();
            return;
        }
        if (Main.modalCount > 0)
            return;
        this._panel.toggle();
    }

    // The overview emits 'hidden' just before releasing its own keyboard grab,
    // so that one grab is still counted when the panel opens here.
    _openAfterOverviewHides() {
        Main.overview.disconnectObject(this);
        Main.overview.connectObject('hidden', () => {
            Main.overview.disconnectObject(this);
            if (!this._panel.isOpen && Main.modalCount <= 1)
                this._panel.toggle();
        }, this);
        Main.overview.hide();
    }
}
