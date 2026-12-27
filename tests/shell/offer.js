// Usage: gjs -m offer.js MIME PATH [MIME PATH...]
// A Wayland client that owns the clipboard with several MIME types at once,
// which wl-copy cannot do (needed for x-kde-passwordManagerHint), and serves
// binary data from memory without wl-copy's temporary files. It uses GTK 3
// because GTK 4 refuses to serve a MIME type without a slash, such as
// x-kde-passwordManagerHint, and sends empty data instead.
import GLib from 'gi://GLib';
import Gdk from 'gi://Gdk?version=3.0';
import Gtk from 'gi://Gtk?version=3.0';

Gtk.init(null);

const clipboard = Gdk.Atom.intern('CLIPBOARD', false);
const offers = [];
for (let i = 0; i + 1 < ARGV.length; i += 2) {
    const [, contents] = GLib.file_get_contents(ARGV[i + 1]);
    offers.push({mimetype: ARGV[i], target: Gdk.Atom.intern(ARGV[i], false), contents});
}

const window = new Gtk.Window({title: 'kopi-offer', default_width: 120, default_height: 60});
window.connect('selection-get', (_widget, data, index) => {
    const {target, contents} = offers[index];
    data.set(target, 8, contents);
});
window.connect('focus-in-event', () => {
    Gtk.selection_owner_set(window, clipboard, Gtk.get_current_event_time());
    Gtk.selection_add_targets(window, clipboard,
        offers.map(({mimetype}, index) => Gtk.TargetEntry.new(mimetype, 0, index)));
    return Gdk.EVENT_PROPAGATE;
});
window.connect('destroy', () => Gtk.main_quit());
window.show_all();
Gtk.main();
