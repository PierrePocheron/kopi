import Clutter from 'gi://Clutter';
import Cogl from 'gi://Cogl';
import GdkPixbuf from 'gi://GdkPixbuf';
import Gio from 'gi://Gio';
import Mtk from 'gi://Mtk';
import Pango from 'gi://Pango';
import Shell from 'gi://Shell';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {gettext as _} from 'resource:///org/gnome/shell/extensions/extension.js';

import {PanelState} from '../core/panelState.js';
import {placePanel} from '../core/placement.js';
import {canShowThumbnail} from '../core/png.js';
import {toSingleLine} from '../core/text.js';

const MAX_VISIBLE_ROWS = 8;
const APPEARANCE_KEY = 'appearance';
const DIGIT_ROWS = 9;
const THUMBNAIL_WIDTH = 96;
const THUMBNAIL_HEIGHT = 64;
const FIRST_DIGIT_KEYCODE = 10;
const SUPER_MASK = Clutter.ModifierType.SUPER_MASK | Clutter.ModifierType.MOD4_MASK;
const ENTER_KEYS = [Clutter.KEY_Return, Clutter.KEY_KP_Enter, Clutter.KEY_ISO_Enter];
const DELETE_KEYS = [Clutter.KEY_Delete, Clutter.KEY_KP_Delete];

// Super+digit also matches the physical top-row key, because layouts such as
// AZERTY produce symbols rather than digits on that row without Shift.
function digitForKey(event) {
    const symbol = event.get_key_symbol();
    if (symbol >= Clutter.KEY_1 && symbol <= Clutter.KEY_9)
        return symbol - Clutter.KEY_1 + 1;
    if (symbol >= Clutter.KEY_KP_1 && symbol <= Clutter.KEY_KP_9)
        return symbol - Clutter.KEY_KP_1 + 1;
    const code = event.get_key_code();
    if (code >= FIRST_DIGIT_KEYCODE && code < FIRST_DIGIT_KEYCODE + DIGIT_ROWS)
        return code - FIRST_DIGIT_KEYCODE + 1;
    return 0;
}

function decodeThumbnail({thumbnail, bytes, cancellable}, done) {
    const {scaleFactor} = St.ThemeContext.get_for_stage(global.stage);
    GdkPixbuf.Pixbuf.new_from_stream_at_scale_async(Gio.MemoryInputStream.new_from_bytes(bytes),
        THUMBNAIL_WIDTH * scaleFactor, THUMBNAIL_HEIGHT * scaleFactor, true, cancellable,
        (_source, result) => {
            try {
                const pixbuf = GdkPixbuf.Pixbuf.new_from_stream_finish(result);
                if (!cancellable.is_cancelled()) {
                    const content = St.ImageContent.new_with_preferred_size(pixbuf.width, pixbuf.height);
                    content.set_bytes(global.stage.context.get_backend().get_cogl_context(),
                        pixbuf.read_pixel_bytes(),
                        pixbuf.has_alpha ? Cogl.PixelFormat.RGBA_8888 : Cogl.PixelFormat.RGB_888,
                        pixbuf.width, pixbuf.height, pixbuf.rowstride);
                    thumbnail.content = content;
                }
            } catch {}
            done();
        });
}

function rowText(entry) {
    if (entry.kind === 'image')
        return _('Image %d × %d').format(entry.width, entry.height);
    return toSingleLine(entry.text);
}

export class Panel {
    #history;
    #watcher;
    #settings;
    #openPreferences;
    #state = null;
    #grab = null;
    #root = null;
    #box = null;
    #entry = null;
    #scroll = null;
    #list = null;
    #placeholder = null;
    #rows = new Map();
    #selectedActor = null;
    #thumbnailQueue = [];
    #decoding = false;

    constructor({history, watcher, settings, openPreferences}) {
        this.#history = history;
        this.#watcher = watcher;
        this.#settings = settings;
        this.#openPreferences = openPreferences;
    }

    get isOpen() {
        return this.#root !== null;
    }

    toggle() {
        if (this.isOpen)
            this.close();
        else
            this.#open();
    }

    close() {
        if (!this.isOpen)
            return;
        if (this.#grab)
            Main.popModal(this.#grab);
        this.#grab = null;
        this.#selectedActor = null;
        this.#thumbnailQueue = [];
        for (const row of this.#rows.values())
            row.actor.destroy();
        this.#rows.clear();
        this.#root.destroy();
        this.#root = this.#box = this.#entry = this.#scroll = this.#list = this.#placeholder = null;
        this.#state = null;
    }

    destroy() {
        this.close();
        this.#history = null;
        this.#watcher = null;
        this.#settings = null;
        this.#openPreferences = null;
    }

    #open() {
        if (Main.sessionMode.isLocked)
            return;
        this.#history.purgeExpired();
        this.#state = new PanelState(this.#history.entries);
        this.#build();
        Main.layoutManager.modalDialogGroup.add_child(this.#root);
        this.#render();
        this.#place();

        const grab = Main.pushModal(this.#root, {actionMode: Shell.ActionMode.POPUP});
        if (grab.get_seat_state() !== Clutter.GrabState.ALL) {
            Main.popModal(grab);
            this.close();
            return;
        }
        this.#grab = grab;
        this.#entry.grab_key_focus();
    }

    #build() {
        this.#root = new St.Widget({reactive: true});
        this.#root.add_constraint(new Clutter.BindConstraint({
            source: global.stage,
            coordinate: Clutter.BindCoordinate.ALL,
        }));
        this.#root.connect('button-press-event', (_actor, event) => this.#onRootPress(event));

        const appearance = this.#settings.get_string(APPEARANCE_KEY);
        this.#box = new St.BoxLayout({
            style_class: appearance === 'system'
                ? 'popup-menu-content kopi-panel'
                : `popup-menu-content kopi-panel kopi-${appearance}`,
            orientation: Clutter.Orientation.VERTICAL,
        });
        this.#root.add_child(this.#box);

        this.#entry = new St.Entry({
            style_class: 'kopi-search',
            hint_text: _('Search'),
            can_focus: true,
            x_expand: true,
            primary_icon: new St.Icon({style_class: 'kopi-search-icon', icon_name: 'edit-find-symbolic'}),
            secondary_icon: new St.Icon({style_class: 'kopi-search-icon', icon_name: 'cog-wheel-symbolic'}),
        });
        this.#entry.connect('secondary-icon-clicked', () => this.#showPreferences());
        this.#entry.clutter_text.connect('text-changed', () => this.#onQueryChanged());
        this.#entry.clutter_text.connect('key-press-event', (_actor, event) => this.#onKeyPress(event));
        this.#box.add_child(this.#entry);

        this.#list = new St.BoxLayout({
            style_class: 'kopi-list',
            orientation: Clutter.Orientation.VERTICAL,
            x_expand: true,
        });
        this.#scroll = new St.ScrollView({
            style_class: 'kopi-scroll',
            hscrollbar_policy: St.PolicyType.NEVER,
            vscrollbar_policy: St.PolicyType.AUTOMATIC,
            overlay_scrollbars: true,
            child: this.#list,
        });
        this.#box.add_child(this.#scroll);

        this.#placeholder = new St.Label({style_class: 'kopi-placeholder', x_align: Clutter.ActorAlign.CENTER});
        this.#box.add_child(this.#placeholder);

        this.#box.add_child(this.#buildFooter());
    }

    #buildFooter() {
        const footer = new St.BoxLayout({style_class: 'kopi-footer'});
        const hints = [
            ['↵', _('Copy'), Clutter.ActorAlign.START],
            [`⇧ ${_('Del')}`, _('Remove'), Clutter.ActorAlign.CENTER],
            [`${_('Super')} 1–9`, _('Pick'), Clutter.ActorAlign.CENTER],
            [_('Esc'), _('Close'), Clutter.ActorAlign.END],
        ];
        for (const [keys, action, align] of hints) {
            const hint = new St.BoxLayout({style_class: 'kopi-hint', x_expand: true, x_align: align});
            hint.add_child(new St.Label({style_class: 'kopi-key', text: keys, y_align: Clutter.ActorAlign.CENTER}));
            hint.add_child(new St.Label({text: action, y_align: Clutter.ActorAlign.CENTER}));
            footer.add_child(hint);
        }
        return footer;
    }

    #place() {
        const [pointerX, pointerY] = global.get_pointer();
        const monitor = global.display.get_monitor_index_for_rect(
            new Mtk.Rectangle({x: pointerX, y: pointerY, width: 1, height: 1}));
        const workArea = Main.layoutManager.getWorkAreaForMonitor(
            monitor >= 0 ? monitor : Main.layoutManager.primaryIndex);
        const [, panelWidth] = this.#box.get_preferred_width(-1);
        const [, panelHeight] = this.#box.get_preferred_height(panelWidth);
        const {x, y} = placePanel({pointerX, pointerY, panelWidth, panelHeight, workArea});
        this.#box.set_position(x, y);
    }

    #render() {
        const visible = this.#state.visible;
        this.#list.remove_all_children();
        visible.forEach((entry, index) => {
            const row = this.#rowFor(entry);
            row.badge.text = index < DIGIT_ROWS ? `${index + 1}` : '';
            row.badge.visible = index < DIGIT_ROWS;
            this.#list.add_child(row.actor);
        });

        this.#scroll.visible = visible.length > 0;
        this.#placeholder.visible = visible.length === 0;
        this.#placeholder.text = this.#state.query.trim() === ''
            ? _('Nothing copied yet')
            : _('No match');

        this.#limitListHeight();
        this.#syncSelection();
    }

    #limitListHeight() {
        const rows = this.#list.get_children();
        if (rows.length <= MAX_VISIBLE_ROWS) {
            this.#scroll.height = -1;
            return;
        }
        this.#scroll.height = rows
            .slice(0, MAX_VISIBLE_ROWS)
            .reduce((sum, row) => sum + row.get_preferred_height(-1)[1], 0);
    }

    #rowFor(entry) {
        let row = this.#rows.get(entry.id);
        if (!row) {
            row = this.#createRow(entry);
            this.#rows.set(entry.id, row);
        }
        return row;
    }

    #createRow(entry) {
        const content = new St.BoxLayout({style_class: 'kopi-row-content', x_expand: true});
        if (entry.kind === 'image')
            content.add_child(this.#createThumbnail(entry));

        const label = new St.Label({
            x_expand: true,
            y_align: Clutter.ActorAlign.CENTER,
        });
        label.clutter_text.use_markup = false;
        label.clutter_text.ellipsize = Pango.EllipsizeMode.END;
        label.text = rowText(entry);
        content.add_child(label);

        const badge = new St.Label({style_class: 'kopi-badge', y_align: Clutter.ActorAlign.CENTER});
        content.add_child(badge);

        const actor = new St.Button({
            style_class: 'kopi-row',
            child: content,
            can_focus: false,
            track_hover: true,
            x_expand: true,
        });
        actor.connect('clicked', () => this.#copy(entry));
        return {actor, badge};
    }

    // St.Icon would stretch the image to a square, so the thumbnail is a widget
    // whose content keeps the aspect ratio. GdkPixbuf decodes the whole PNG at
    // full size in a worker thread; only the scaled-down result is kept. To
    // bound the shell's memory, an image over MAX_THUMBNAIL_PIXELS gets an
    // empty placeholder, and the others are decoded one at a time.
    #createThumbnail(entry) {
        const thumbnail = new St.Widget({
            style_class: 'kopi-thumbnail',
            y_align: Clutter.ActorAlign.CENTER,
            content_gravity: Clutter.ContentGravity.RESIZE_ASPECT,
        });
        if (!canShowThumbnail(entry)) {
            thumbnail.add_style_class_name('kopi-thumbnail-placeholder');
            return thumbnail;
        }
        const cancellable = new Gio.Cancellable();
        thumbnail.connect('destroy', () => cancellable.cancel());
        this.#thumbnailQueue.push({thumbnail, bytes: entry.bytes, cancellable});
        this.#decodeNextThumbnail();
        return thumbnail;
    }

    #decodeNextThumbnail() {
        if (this.#decoding)
            return;
        let job = this.#thumbnailQueue.shift();
        while (job?.cancellable.is_cancelled())
            job = this.#thumbnailQueue.shift();
        if (!job)
            return;
        this.#decoding = true;
        decodeThumbnail(job, () => {
            this.#decoding = false;
            this.#decodeNextThumbnail();
        });
    }

    #dropRow(id) {
        const row = this.#rows.get(id);
        if (!row)
            return;
        if (row.actor === this.#selectedActor)
            this.#selectedActor = null;
        row.actor.destroy();
        this.#rows.delete(id);
    }

    #syncSelection() {
        this.#selectedActor?.remove_style_pseudo_class('selected');
        const entry = this.#state.selected;
        this.#selectedActor = entry ? this.#rows.get(entry.id).actor : null;
        if (!this.#selectedActor)
            return;
        this.#selectedActor.add_style_pseudo_class('selected');
        if (this.#state.selectedIndex === 0)
            this.#scroll.vadjustment.value = 0;
        else
            this.#scrollIntoView(this.#selectedActor);
    }

    #scrollIntoView(actor) {
        const adjustment = this.#scroll.vadjustment;
        const {y1, y2} = actor.get_allocation_box();
        const [value, , , , , pageSize] = adjustment.get_values();
        if (y1 < value)
            adjustment.value = y1;
        else if (y2 > value + pageSize)
            adjustment.value = y2 - pageSize;
    }

    #onQueryChanged() {
        this.#state.setQuery(this.#entry.get_text());
        this.#render();
    }

    #onKeyPress(event) {
        const symbol = event.get_key_symbol();
        const state = event.get_state();

        if (state & SUPER_MASK) {
            const digit = digitForKey(event);
            if (digit > 0)
                this.#copy(this.#state.entryForDigit(digit));
            return Clutter.EVENT_STOP;
        }

        if (symbol === Clutter.KEY_Escape) {
            this.close();
        } else if (symbol === Clutter.KEY_comma && (state & Clutter.ModifierType.CONTROL_MASK)) {
            this.#showPreferences();
        } else if (ENTER_KEYS.includes(symbol)) {
            this.#copy(this.#state.selected);
        } else if (symbol === Clutter.KEY_Up || symbol === Clutter.KEY_KP_Up) {
            this.#move(-1);
        } else if (symbol === Clutter.KEY_Down || symbol === Clutter.KEY_KP_Down) {
            this.#move(1);
        } else if (DELETE_KEYS.includes(symbol) && (state & Clutter.ModifierType.SHIFT_MASK)) {
            if (state & Clutter.ModifierType.CONTROL_MASK)
                this.#clear();
            else
                this.#removeSelected();
        } else {
            return Clutter.EVENT_PROPAGATE;
        }
        return Clutter.EVENT_STOP;
    }

    #showPreferences() {
        const openPreferences = this.#openPreferences;
        this.close();
        openPreferences();
    }

    #onRootPress(event) {
        const [x, y] = event.get_coords();
        const [boxX, boxY] = this.#box.get_transformed_position();
        const [width, height] = this.#box.get_transformed_size();
        if (x >= boxX && x < boxX + width && y >= boxY && y < boxY + height)
            return Clutter.EVENT_PROPAGATE;
        this.close();
        return Clutter.EVENT_STOP;
    }

    #move(delta) {
        const before = this.#state.selectedIndex;
        this.#state.move(delta);
        if (this.#state.selectedIndex !== before)
            this.#syncSelection();
    }

    #copy(entry) {
        if (!entry)
            return;
        if (this.#history.promote(entry.id))
            this.#watcher.write(entry);
        this.close();
    }

    #removeSelected() {
        const entry = this.#state.selected;
        if (!entry)
            return;
        this.#history.remove(entry.id);
        this.#dropRow(entry.id);
        this.#state.setEntries(this.#history.entries);
        this.#render();
    }

    #clear() {
        this.#history.clear();
        for (const id of [...this.#rows.keys()])
            this.#dropRow(id);
        this.#state.setEntries(this.#history.entries);
        this.#render();
    }
}
