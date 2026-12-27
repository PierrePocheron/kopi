import Adw from 'gi://Adw';
import Gdk from 'gi://Gdk';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk';

import {ExtensionPreferences, gettext as _} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

const TOGGLE_KEY = 'toggle-panel';
const HISTORY_SIZE_KEY = 'history-size';
const APPEARANCE_KEY = 'appearance';
const APPEARANCES = ['system', 'light', 'dark'];

function isUsableAccelerator(accelerator) {
    const [parsed, key, modifiers] = Gtk.accelerator_parse(accelerator);
    return parsed && key !== 0 && (modifiers & ~Gdk.ModifierType.SHIFT_MASK) !== 0;
}

export default class KopiPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();

        const sizeRow = new Adw.SpinRow({
            title: _('History size'),
            adjustment: new Gtk.Adjustment({lower: 10, upper: 500, step_increment: 10, page_increment: 50}),
        });
        settings.bind(HISTORY_SIZE_KEY, sizeRow, 'value', Gio.SettingsBindFlags.DEFAULT);

        const shortcutRow = new Adw.EntryRow({
            title: _('Shortcut'),
            text: settings.get_strv(TOGGLE_KEY)[0] ?? '',
            show_apply_button: true,
        });
        shortcutRow.connect('apply', () => {
            const accelerator = shortcutRow.text.trim();
            if (isUsableAccelerator(accelerator)) {
                settings.set_strv(TOGGLE_KEY, [accelerator]);
                shortcutRow.remove_css_class('error');
            } else {
                shortcutRow.add_css_class('error');
            }
        });

        const appearanceRow = new Adw.ComboRow({
            title: _('Appearance'),
            model: Gtk.StringList.new([_('Follow system'), _('Light'), _('Dark')]),
            selected: Math.max(0, APPEARANCES.indexOf(settings.get_string(APPEARANCE_KEY))),
        });
        appearanceRow.connect('notify::selected',
            () => settings.set_string(APPEARANCE_KEY, APPEARANCES[appearanceRow.selected]));

        const group = new Adw.PreferencesGroup();
        group.add(sizeRow);
        group.add(shortcutRow);
        group.add(appearanceRow);
        const page = new Adw.PreferencesPage();
        page.add(group);
        window.add(page);
    }
}
