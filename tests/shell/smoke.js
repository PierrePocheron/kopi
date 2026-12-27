// GNOME Shell automation script (gnome-shell --automation-script), started by
// run-isolated.sh. It drives Kopi through real clipboard owners (wl-copy,
// offer.js, in-process memory sources) and a virtual keyboard and pointer,
// and inspects Kopi only from outside: its actors, its settings and the
// History instance reached by wrapping History.prototype in this script.
// It exits the shell itself, because the perf helper that automation mode
// spawns quits on its own idle timeout before a long run ends.
import Clutter from 'gi://Clutter';
import GdkPixbuf from 'gi://GdkPixbuf';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as Scripting from 'resource:///org/gnome/shell/ui/scripting.js';
import {ExtensionState} from 'resource:///org/gnome/shell/misc/extensionUtils.js';

Gio._promisify(Gio.Subprocess.prototype, 'communicate_async');
Gio._promisify(Gio.Subprocess.prototype, 'wait_async');
Gio._promisify(Shell.Screenshot.prototype, 'screenshot_area');

export const METRICS = {};

const UUID = 'kopi@pierre.local';
const PROBE_UUID = 'rebase-probe@kopi.test';
const CLIPBOARD = Meta.SelectionType.SELECTION_CLIPBOARD;
const TEXT_MIME = 'text/plain;charset=utf-8';
const HINT_MIME = 'x-kde-passwordManagerHint';
const MAX_TEXT_BYTES = 1024 * 1024;
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const MARKER = GLib.getenv('KOPI_SMOKE_MARKER');
const FIXTURES = GLib.getenv('KOPI_SMOKE_FIXTURES');
const SHOTS = GLib.getenv('KOPI_SMOKE_SHOTS');
const TEST_ROOT = GLib.getenv('KOPI_TEST_RUN');
const OFFER_JS = GLib.build_filenamev([
    GLib.path_get_dirname(GLib.filename_from_uri(import.meta.url)[0]), 'offer.js']);
const KEY = {
    super: Clutter.KEY_Super_L,
    shift: Clutter.KEY_Shift_L,
    ctrl: Clutter.KEY_Control_L,
};
const EVDEV = {leftMeta: 125, digit2: 3};

let failures = 0;
let keyboard, pointer;
let liveHistory = null;
const children = [];

function check(name, ok) {
    print(`${ok ? 'PASS' : 'FAIL'} ${name}`);
    if (!ok)
        failures++;
    return ok;
}

function info(text) {
    print(`INFO ${text}`);
}

function now() {
    return GLib.get_monotonic_time();
}

async function waitFor(predicate, timeoutMs = 4000) {
    const end = now() + timeoutMs * 1000;
    while (now() < end) {
        if (predicate())
            return true;
        // eslint-disable-next-line no-await-in-loop
        await Scripting.sleep(50);
    }
    return predicate();
}

function selection() {
    return global.display.get_selection();
}

function kopi() {
    return Main.extensionManager.lookup(UUID);
}

function entries() {
    return liveHistory ? liveHistory.entries : [];
}

function top() {
    return entries()[0] ?? null;
}

function hasText(text) {
    return entries().some(e => e.kind === 'text' && e.text === text);
}

function writeFixture(name, data) {
    const path = GLib.build_filenamev([FIXTURES, name]);
    GLib.file_set_contents(path, data);
    return path;
}

function readSelection(mimetype, size = -1) {
    return new Promise((resolve, reject) => {
        const output = Gio.MemoryOutputStream.new_resizable();
        selection().transfer_async(CLIPBOARD, mimetype, size, output, null, (source, result) => {
            try {
                source.transfer_finish(result);
                output.close(null);
                resolve(output.steal_as_bytes().toArray());
            } catch (e) {
                reject(e);
            }
        });
    });
}

function ownWithMemory(mimetype, data) {
    const source = Meta.SelectionSourceMemory.new(mimetype, new GLib.Bytes(data));
    selection().set_owner(CLIPBOARD, source);
    return source;
}

async function runProcess(argv, {input = null, stdout = false} = {}) {
    let flags = Gio.SubprocessFlags.NONE;
    if (input)
        flags |= Gio.SubprocessFlags.STDIN_PIPE;
    if (stdout)
        flags |= Gio.SubprocessFlags.STDOUT_PIPE;
    const proc = Gio.Subprocess.new(argv, flags);
    const [out] = await proc.communicate_async(input ? new GLib.Bytes(input) : null, null);
    return {ok: proc.get_successful(), out: out ? out.toArray() : null};
}

async function wlCopy(text) {
    return (await runProcess(['wl-copy', '--type', 'text/plain', '--', text])).ok;
}

async function wlPaste() {
    const {ok, out} = await runProcess(['wl-paste', '--no-newline'], {stdout: true});
    return ok ? new TextDecoder().decode(out) : null;
}

function offer(pairs) {
    const proc = Gio.Subprocess.new(['gjs', '-m', OFFER_JS, ...pairs.flat()],
        Gio.SubprocessFlags.NONE);
    children.push(proc);
    return proc;
}

async function stopOffer(proc) {
    proc.force_exit();
    await proc.wait_async(null);
}

function ownerOffers(mimetypes) {
    const offered = selection().get_mimetypes(CLIPBOARD);
    return mimetypes.every(m => offered.includes(m));
}

async function sentinel(label) {
    const text = `${MARKER} sentinel ${label}`;
    await wlCopy(text);
    return waitFor(() => top()?.text === text);
}

async function seedText(text) {
    ownWithMemory(TEXT_MIME, new TextEncoder().encode(text));
    return waitFor(() => top()?.text === text);
}

function pngBytes(width, height, rgba) {
    const pixbuf = GdkPixbuf.Pixbuf.new(GdkPixbuf.Colorspace.RGB, true, 8, width, height);
    pixbuf.fill(rgba);
    const [, buffer] = pixbuf.save_to_bufferv('png', [], []);
    return buffer;
}

async function keys(...keyvals) {
    for (const k of keyvals)
        keyboard.notify_keyval(now(), k, Clutter.KeyState.PRESSED);
    for (const k of [...keyvals].reverse())
        keyboard.notify_keyval(now(), k, Clutter.KeyState.RELEASED);
    await Scripting.sleep(200);
}

async function physicalKeys(...codes) {
    for (const c of codes)
        keyboard.notify_key(now(), c, Clutter.KeyState.PRESSED);
    for (const c of [...codes].reverse())
        keyboard.notify_key(now(), c, Clutter.KeyState.RELEASED);
    await Scripting.sleep(200);
}

async function type(text) {
    for (const ch of text)
        // eslint-disable-next-line no-await-in-loop
        await keys(Clutter.unicode_to_keysym(ch.codePointAt(0)));
}

async function movePointer(x, y) {
    pointer.notify_absolute_motion(now(), x, y);
    await Scripting.sleep(100);
}

async function click(x, y) {
    await movePointer(x, y);
    pointer.notify_button(now(), Clutter.BUTTON_PRIMARY, Clutter.ButtonState.PRESSED);
    pointer.notify_button(now(), Clutter.BUTTON_PRIMARY, Clutter.ButtonState.RELEASED);
    await Scripting.sleep(200);
}

function panel() {
    for (const root of Main.layoutManager.modalDialogGroup.get_children()) {
        const box = root.get_first_child();
        if (box instanceof St.Widget && box.has_style_class_name('kopi-panel')) {
            const [search, scroll, placeholder, footer] = box.get_children();
            return {root, box, search, scroll, placeholder, footer};
        }
    }
    return null;
}

function rows() {
    const p = panel();
    if (!p)
        return [];
    return p.scroll.child.get_children().map(button => {
        const parts = button.child.get_children();
        const badge = parts.find(a => a.has_style_class_name?.('kopi-badge'));
        const label = parts.find(a => a instanceof St.Label && a !== badge);
        const thumbnail = parts.find(a => a.has_style_class_name?.('kopi-thumbnail')) ?? null;
        return {
            button,
            label,
            thumbnail,
            text: label.text,
            badge: badge.visible ? badge.text : '',
            selected: button.has_style_pseudo_class('selected'),
        };
    });
}

async function openPanel(x = 200, y = 150) {
    await movePointer(x, y);
    await keys(KEY.super, KEY.shift, Clutter.KEY_c);
    return waitFor(() => panel() !== null, 2000);
}

async function closePanel() {
    if (panel())
        await keys(Clutter.KEY_Escape);
    return waitFor(() => panel() === null, 2000);
}

async function screenshot(name, x, y, width, height) {
    const file = Gio.File.new_for_path(GLib.build_filenamev([SHOTS, name]));
    const stream = file.replace(null, false, Gio.FileCreateFlags.NONE, null);
    await new Shell.Screenshot().screenshot_area(x, y, width, height, stream);
    stream.close(null);
}

async function screenshotPanel(name) {
    const {box} = panel();
    const [x, y] = box.get_transformed_position();
    const [width, height] = box.get_transformed_size();
    const margin = 24;
    await screenshot(name, Math.max(0, x - margin), Math.max(0, y - margin),
        width + 2 * margin, height + 2 * margin);
}

function setColorScheme(scheme) {
    new Gio.Settings({schema_id: 'org.gnome.desktop.interface'}).set_string('color-scheme', scheme);
}

async function exposeWaylandDisplayToActivatedServices() {
    await Gio.DBus.session.call('org.freedesktop.DBus', '/org/freedesktop/DBus',
        'org.freedesktop.DBus', 'UpdateActivationEnvironment',
        new GLib.Variant('(a{ss})', [{WAYLAND_DISPLAY: GLib.getenv('WAYLAND_DISPLAY')}]),
        null, Gio.DBusCallFlags.NONE, -1, null);
}

async function instrumentHistory() {
    const dir = Gio.File.new_for_path(GLib.build_filenamev([global.userdatadir, 'extensions', UUID]));
    const {History} = await import(dir.get_child('core').get_child('history.js').get_uri());
    const setMaxEntries = History.prototype.setMaxEntries;
    History.prototype.setMaxEntries = function (n) {
        liveHistory = this;
        return setMaxEntries.call(this, n);
    };
}

async function scenarioIsolation() {
    check('isolation: XDG config, data and cache dirs are inside the test work dir',
        [GLib.get_user_config_dir(), GLib.get_user_data_dir(), GLib.get_user_cache_dir()]
            .every(d => d.startsWith(TEST_ROOT)));
    check('isolation: test shell starts with no enabled extension',
        global.settings.get_strv('enabled-extensions').length === 0);
    check('isolation: only system extensions and the two test extensions are known',
        Main.extensionManager.getUuids().every(uuid => {
            const path = Main.extensionManager.lookup(uuid).path;
            return path.startsWith(TEST_ROOT) || path.startsWith('/usr/');
        }));
}

async function scenarioEnable() {
    await instrumentHistory();
    global.settings.set_strv('enabled-extensions', [PROBE_UUID, UUID]);
    await waitFor(() => kopi()?.state === ExtensionState.ACTIVE, 5000);
    const ext = kopi();
    check('enable: Kopi reaches ACTIVE', ext?.state === ExtensionState.ACTIVE);
    check('enable: no extension error recorded', !ext?.error && !(ext?.errors?.length));
    check('enable: History instance reached', liveHistory !== null && entries().length === 0);
    const dconf = Gio.File.new_for_path(GLib.build_filenamev([GLib.get_user_config_dir(), 'dconf', 'user']));
    await waitFor(() => dconf.query_exists(null), 3000);
    check('isolation: settings are written to the isolated dconf database', dconf.query_exists(null));
}

async function scenarioTextCapture() {
    const text = `${MARKER} plain text from wl-copy`;
    check('text: wl-copy succeeds in the test compositor', await wlCopy(text));
    check('text: copied text appears at the top of the history',
        await waitFor(() => top()?.kind === 'text' && top()?.text === text));
    check('text: blank text is ignored', ownWithMemory(TEXT_MIME, new TextEncoder().encode('  \n\t ')) &&
        await sentinel('blank') && !entries().some(e => e.text.trim() === ''));
}

async function scenarioSecretHint() {
    const secret = `${MARKER} secret from a password manager`;
    const secretPath = writeFixture('secret.txt', secret);
    const proc = offer([[TEXT_MIME, secretPath], [HINT_MIME, writeFixture('hint-secret', 'secret')]]);
    const offered = await waitFor(() => ownerOffers([TEXT_MIME, HINT_MIME]), 8000);
    check('secret: offer.js owns the clipboard with text and x-kde-passwordManagerHint', offered);
    await Scripting.sleep(500);
    check('secret: text marked secret is not captured', offered && !hasText(secret));

    await stopOffer(proc);
    await Scripting.sleep(1000);
    check('secret: still not captured after the password manager exits', !hasText(secret));
    info(`after the secret owner exited, clipboard offers: ${selection().get_mimetypes(CLIPBOARD).join(', ') || '(nothing)'}`);
    await sentinel('after secret');

    const restoredText = `${MARKER} restored by mutter`;
    const proc3 = offer([[TEXT_MIME, writeFixture('restored.txt', restoredText)]]);
    await waitFor(() => top()?.text === restoredText, 8000);
    const before = top();
    await Scripting.sleep(50);
    await stopOffer(proc3);
    await Scripting.sleep(1000);
    info(`after a plain owner exited, clipboard offers: ${selection().get_mimetypes(CLIPBOARD).join(', ') || '(nothing)'}`);
    check('restore: content re-owned by mutter after its app exits keeps its copiedAt',
        top()?.id === before?.id && top()?.copiedAt === before?.copiedAt);

    const visible = `${MARKER} hint says public`;
    const proc2 = offer([[TEXT_MIME, writeFixture('public.txt', visible)],
        [HINT_MIME, writeFixture('hint-public', 'public')]]);
    check('secret: a non-secret hint value is captured', await waitFor(() => hasText(visible), 8000));
    await stopOffer(proc2);
    await sentinel('after public');
}

async function scenarioImages() {
    const png = pngBytes(64, 48, 0x3584e4ff);
    const proc = offer([['image/png', writeFixture('small.png', png)]]);
    const captured = await waitFor(() => top()?.kind === 'image', 8000);
    check('image: PNG from a Wayland client is captured', captured);
    check('image: dimensions and size are recorded',
        captured && top().width === 64 && top().height === 48 && top().size === png.length);
    await stopOffer(proc);
    await sentinel('after png');

    const oversized = new Uint8Array(MAX_IMAGE_BYTES + 4096);
    oversized.set(pngBytes(8, 8, 0xff0000ff).slice(0, 24));
    const big = offer([['image/png', writeFixture('oversized.png', oversized)]]);
    await waitFor(() => ownerOffers(['image/png']), 8000);
    await Scripting.sleep(1500);
    check('image: PNG over 10 MiB is rejected', top()?.kind !== 'image');
    await stopOffer(big);

    ownWithMemory('image/png', new TextEncoder().encode('not a png at all, just text bytes'));
    await Scripting.sleep(500);
    check('image: bytes with a bad PNG signature are rejected', top()?.kind !== 'image');
    await sentinel('after bad png');
}

async function scenarioBoundedReads() {
    ownWithMemory(TEXT_MIME, new Uint8Array([97, 98, 99, 100, 101]));
    let truncated = null;
    try {
        truncated = await readSelection(TEXT_MIME, 3);
    } catch (e) {
        info(`bounded transfer error: ${e.name}`);
    }
    check('bounded read: Meta.Selection.transfer_async stops at the requested size',
        truncated?.length === 3);

    const exact = `${MARKER}`.padEnd(MAX_TEXT_BYTES, 'x');
    const proc = offer([[TEXT_MIME, writeFixture('exact.txt', exact)]]);
    check('bounded read: text of exactly 1 MiB is captured', await waitFor(() => top()?.text === exact, 8000));
    await stopOffer(proc);

    const over = `${MARKER}`.padEnd(MAX_TEXT_BYTES + 1, 'y');
    const proc2 = offer([[TEXT_MIME, writeFixture('over.txt', over)]]);
    await Scripting.sleep(3000);
    check('bounded read: text of 1 MiB + 1 byte is rejected', !hasText(over));
    await stopOffer(proc2);
    await sentinel('after bounded');
}

async function scenarioRapidCopies() {
    const a = `${MARKER} rapid A`;
    const b = `${MARKER} rapid B`;
    ownWithMemory(TEXT_MIME, new TextEncoder().encode(a));
    const lastSource = ownWithMemory(TEXT_MIME, new TextEncoder().encode(b));
    check('rapid: the last of two back-to-back owners is captured', await waitFor(() => top()?.text === b));
    await Scripting.sleep(300);
    check('rapid: the superseded owner is not captured', !hasText(a));

    let threw = false;
    try {
        selection().unset_owner(CLIPBOARD, lastSource);
        await Scripting.sleep(300);
    } catch {
        threw = true;
    }
    check('rapid: an owner that becomes null is ignored without error', !threw && top()?.text === b);

    const c = `${MARKER} rapid C`;
    const d = `${MARKER} rapid D`;
    const before = entries().length;
    await wlCopy(c);
    await wlCopy(d);
    check('rapid: two wl-copy calls in a row end with the last one on top',
        await waitFor(() => top()?.text === d));
    const ids = entries().map(e => e.id);
    check('rapid: history stays consistent (unique ids, at most two new entries)',
        new Set(ids).size === ids.length && entries().length <= before + 2);
}

async function scenarioPanel() {
    liveHistory.clear();
    const literal = '<b>bold</b> & co\nline two\tend\u0000';
    await seedText(literal);
    await seedText(`${MARKER} ${'long line '.repeat(40)}`);
    ownWithMemory('image/png', pngBytes(1280, 720, 0xe66100ff));
    await waitFor(() => top()?.kind === 'image');
    for (let i = 1; i <= 9; i++)
        // eslint-disable-next-line no-await-in-loop
        await seedText(`${MARKER} item ${i}`);

    check('panel: opens with Super+Shift+C', await openPanel(200, 150));
    const p = panel();
    if (!p)
        return;
    const [x, y] = p.box.get_transformed_position();
    const [width, height] = p.box.get_transformed_size();
    info(`panel at ${x},${y} size ${width}x${height}`);
    check('panel: top-left corner at the pointer', x === 200 && y === 150);
    check('panel: about 340 px wide', width >= 338 && width <= 344);
    check('panel: search entry has the key focus', global.stage.get_key_focus() === p.search.clutter_text);
    const list = rows();
    check('panel: one row per entry', list.length === entries().length);
    check('panel: first row selected', list[0]?.selected && list.filter(r => r.selected).length === 1);
    check('panel: digit badges 1..9 on the first nine rows only',
        list.slice(0, 9).every((r, i) => r.badge === `${i + 1}`) && list.slice(9).every(r => r.badge === ''));
    const visibleHeight = p.scroll.get_transformed_size()[1];
    const rowHeight = list[0].button.get_transformed_size()[1];
    info(`row height ${rowHeight}, list viewport ${visibleHeight}, rows ${list.length}`);
    check('panel: list viewport limited to about eight rows',
        list.length > 8 && visibleHeight <= rowHeight * 8 + 2 && visibleHeight >= rowHeight * 7);

    const literalRow = list.find(r => r.text.startsWith('<b>'));
    check('display: <b>, & and newlines shown literally on one line',
        literalRow?.text === '<b>bold</b> & co line two end' &&
        literalRow.label.clutter_text.use_markup === false &&
        literalRow.label.clutter_text.get_layout().get_text() === '<b>bold</b> & co line two end');
    const longRow = list.find(r => r.text.includes('long line'));
    check('display: long text is ellipsized to the row width',
        longRow?.label.clutter_text.get_layout().is_ellipsized());

    const imageRow = list.find(r => r.thumbnail);
    check('image row: label reads "Image 1280 × 720"', imageRow?.text === 'Image 1280 × 720');
    await waitFor(() => imageRow?.thumbnail.content !== null, 3000);
    const [, contentWidth, contentHeight] = imageRow?.thumbnail.content?.get_preferred_size() ?? [false, 0, 0];
    info(`thumbnail content ${contentWidth}x${contentHeight}, actor ${imageRow?.thumbnail.get_transformed_size()}`);
    check('image row: thumbnail decoded in memory into an St.ImageContent',
        imageRow?.thumbnail.content instanceof St.ImageContent);
    check('image row: thumbnail keeps the 16:9 aspect ratio', contentWidth === 96 && contentHeight === 54 &&
        imageRow.thumbnail.content_gravity === Clutter.ContentGravity.RESIZE_ASPECT);

    check('footer: Copy, Remove, Pick and Close hints',
        p.footer.get_children().map(h => h.get_children().map(l => l.text).join(' ')).join(' | ') ===
        '↵ Copy | ⇧ Del Remove | Super 1–9 Pick | Esc Close');

    setColorScheme('prefer-dark');
    await Scripting.sleep(800);
    await screenshotPanel('panel-test-dark.png');
    setColorScheme('prefer-light');
    await Scripting.sleep(800);
    await screenshotPanel('panel-test-light.png');
    setColorScheme('default');
    await Scripting.sleep(300);

    await keys(Clutter.KEY_Down);
    await keys(Clutter.KEY_Down);
    check('keys: Down moves the selection', rows()[2]?.selected === true);
    await keys(Clutter.KEY_Up);
    check('keys: Up moves the selection back', rows()[1]?.selected === true);
    await closePanel();
}

async function scenarioCopyBack() {
    check('copy: panel opens', await openPanel());
    const chosen = entries()[2];
    const length = entries().length;
    await keys(Clutter.KEY_Down);
    await keys(Clutter.KEY_Down);
    await keys(Clutter.KEY_Return);
    check('copy: Enter closes the panel', await waitFor(() => panel() === null, 1000));
    await Scripting.sleep(300);
    check('copy: chosen entry moves to the top with the same id', top()?.id === chosen.id);
    check('copy: copiedAt is unchanged', top()?.copiedAt === chosen.copiedAt);
    check('copy: own write is not added again', entries().length === length);
    const bytes = await readSelection(TEXT_MIME).catch(() => null);
    check('copy: clipboard holds the chosen text', bytes && new TextDecoder().decode(bytes) === chosen.text);
    check('copy: a Wayland client (wl-paste) pastes the chosen text', await wlPaste() === chosen.text);

    check('super-digit: panel opens', await openPanel());
    const second = entries()[1];
    await keys(KEY.super, Clutter.KEY_2);
    check('super-digit: Super+2 closes the panel', await waitFor(() => panel() === null, 1000));
    await Scripting.sleep(300);
    check('super-digit: Super+2 copies the second row', top()?.id === second.id &&
        new TextDecoder().decode(await readSelection(TEXT_MIME)) === second.text);
    check('super-digit: overview was not opened by Super', !Main.overview.visible);

    check('super-digit: panel opens (physical key)', await openPanel());
    const secondAgain = entries()[1];
    await physicalKeys(EVDEV.leftMeta, EVDEV.digit2);
    await waitFor(() => panel() === null, 1000);
    check('super-digit: Super + physical top-row key 2 copies the second row', top()?.id === secondAgain.id);
    await closePanel();
}

async function scenarioCloseAndMouse() {
    await openPanel();
    await keys(KEY.super, KEY.shift, Clutter.KEY_c);
    check('close: the toggle shortcut closes the panel while it holds the grab',
        await waitFor(() => panel() === null, 1000));

    await openPanel();
    await keys(Clutter.KEY_Escape);
    const clipboardBefore = top()?.id;
    check('close: Escape closes the panel', await waitFor(() => panel() === null, 1000));
    check('close: Escape changes nothing', top()?.id === clipboardBefore);

    await openPanel(200, 150);
    await click(1000, 700);
    check('mouse: click outside closes the panel', await waitFor(() => panel() === null, 1000));

    await openPanel(200, 150);
    const target = rows()[3];
    const chosen = entries()[3];
    const [rx, ry] = target.button.get_transformed_position();
    const [rw, rh] = target.button.get_transformed_size();
    await click(rx + rw / 2, ry + rh / 2);
    check('mouse: click on a row closes the panel', await waitFor(() => panel() === null, 1000));
    check('mouse: click on a row copies it', top()?.id === chosen.id);
    await closePanel();

    await openPanel(1270, 790);
    const p = panel();
    const [x, y] = p.box.get_transformed_position();
    const [w, h] = p.box.get_transformed_size();
    const area = Main.layoutManager.getWorkAreaForMonitor(Main.layoutManager.primaryIndex);
    info(`panel near the corner at ${x},${y}; work area ${area.x},${area.y} ${area.width}x${area.height}`);
    check('placement: panel near the bottom-right corner stays inside the work area',
        x >= area.x && y >= area.y && x + w <= area.x + area.width && y + h <= area.y + area.height);
    await closePanel();
}

async function scenarioOverview() {
    Main.overview.show();
    check('overview: shown with its own grab', await waitFor(() => Main.overview.visible && Main.modalCount === 1, 5000));
    await Scripting.sleep(500);
    await keys(KEY.super, KEY.shift, Clutter.KEY_c);
    check('overview: the shortcut opens the panel', await waitFor(() => panel() !== null, 2000));
    check('overview: the overview is hidden', await waitFor(() => !Main.overview.visible, 3000));
    check('overview: only the panel grab remains', await waitFor(() => Main.modalCount === 1, 2000));
    await keys(KEY.super, KEY.shift, Clutter.KEY_c);
    check('overview: the shortcut closes the panel', await waitFor(() => panel() === null && Main.modalCount === 0, 2000));

    const foreign = new St.Widget({reactive: true});
    Main.uiGroup.add_child(foreign);
    const grab = Main.pushModal(foreign, {actionMode: Shell.ActionMode.NORMAL});
    await keys(KEY.super, KEY.shift, Clutter.KEY_c);
    check('modal: the shortcut is ignored under a foreign grab', panel() === null);
    Main.popModal(grab);
    foreign.destroy();
    check('modal: the shortcut works again after the grab is released', await openPanel());
    await closePanel();
}

async function scenarioSearchAndRemove() {
    await openPanel();
    await type('zzqq');
    check('search: no match shows "No match"', panel().placeholder.visible && panel().placeholder.text === 'No match');
    const before = {id: top()?.id, length: entries().length};
    await keys(Clutter.KEY_Return);
    await keys(KEY.super, Clutter.KEY_1);
    await keys(KEY.shift, Clutter.KEY_Delete);
    await keys(Clutter.KEY_Down);
    check('search: Enter, Super+1, Shift+Del and arrows do nothing on an empty result',
        panel() !== null && top()?.id === before.id && entries().length === before.length);
    for (let i = 0; i < 4; i++)
        // eslint-disable-next-line no-await-in-loop
        await keys(Clutter.KEY_BackSpace);
    await type('BOLD');
    check('search: case-insensitive substring filter', rows().length === 1 && rows()[0].text.startsWith('<b>'));
    for (let i = 0; i < 4; i++)
        // eslint-disable-next-line no-await-in-loop
        await keys(Clutter.KEY_BackSpace);
    await type('i');
    check('search: images are hidden while searching', rows().every(r => !r.thumbnail) && rows().length > 0);
    await closePanel();

    await openPanel();
    const removed = top();
    const count = entries().length;
    await keys(KEY.shift, Clutter.KEY_Delete);
    check('remove: Shift+Del removes the selected entry',
        entries().length === count - 1 && !entries().some(e => e.id === removed.id) &&
        rows().length === count - 1 && panel() !== null);
    await keys(KEY.ctrl, KEY.shift, Clutter.KEY_Delete);
    check('clear: Ctrl+Shift+Del empties the history', entries().length === 0 && rows().length === 0);
    check('empty: shows "Nothing copied yet"',
        panel().placeholder.visible && panel().placeholder.text === 'Nothing copied yet');
    await keys(Clutter.KEY_Return);
    await keys(Clutter.KEY_Up);
    await keys(Clutter.KEY_Down);
    await keys(KEY.super, Clutter.KEY_1);
    await keys(KEY.shift, Clutter.KEY_Delete);
    check('empty: Enter, arrows, Super+1 and Shift+Del do nothing', panel() !== null && entries().length === 0);
    await closePanel();
}

function countDecodes() {
    const original = GdkPixbuf.Pixbuf.new_from_stream_at_scale_async;
    const stats = {started: 0, inFlight: 0, maxInFlight: 0};
    GdkPixbuf.Pixbuf.new_from_stream_at_scale_async = function (stream, width, height, keepRatio, cancellable, callback) {
        stats.started++;
        stats.inFlight++;
        stats.maxInFlight = Math.max(stats.maxInFlight, stats.inFlight);
        return original.call(this, stream, width, height, keepRatio, cancellable, (...args) => {
            stats.inFlight--;
            return callback(...args);
        });
    };
    stats.restore = () => {
        GdkPixbuf.Pixbuf.new_from_stream_at_scale_async = original;
    };
    return stats;
}

async function seedImageOfSize(width, height, rgba) {
    ownWithMemory('image/png', pngBytes(width, height, rgba));
    return waitFor(() => top()?.kind === 'image' && top().width === width && top().height === height, 8000);
}

async function scenarioThumbnails() {
    liveHistory.clear();
    const smallCount = 5;
    for (let i = 0; i < smallCount; i++)
        // eslint-disable-next-line no-await-in-loop
        await seedImageOfSize(1280 + i, 720, 0x1c71d8ff + i * 0x10000);
    check('thumbnails: a PNG over 16 MP is captured', await seedImageOfSize(4001, 4000, 0x77767bff));

    const stats = countDecodes();
    try {
        check('thumbnails: panel opens', await openPanel());
        const list = rows();
        const large = list.find(r => r.text === 'Image 4001 × 4000');
        const small = list.filter(r => r !== large);
        await waitFor(() => small.every(r => r.thumbnail?.content), 5000);
        info(`thumbnails: ${stats.started} decode(s) started, at most ${stats.maxInFlight} at once`);
        check('thumbnails: every image up to 16 MP gets a thumbnail',
            small.length === smallCount && small.every(r => r.thumbnail?.content instanceof St.ImageContent));
        check('thumbnails: images are decoded one at a time', stats.maxInFlight === 1);
        check('thumbnails: the image over 16 MP is never decoded', stats.started === smallCount);
        const [largeWidth, largeHeight] = large?.thumbnail?.get_transformed_size() ?? [0, 0];
        const [smallWidth, smallHeight] = small[0]?.thumbnail?.get_transformed_size() ?? [-1, -1];
        check('thumbnails: the image over 16 MP keeps its label and an empty placeholder of the same size',
            large?.thumbnail?.content === null && large.thumbnail.has_style_class_name('kopi-thumbnail-placeholder') &&
            largeWidth === smallWidth && largeHeight === smallHeight);
        await closePanel();

        stats.started = 0;
        const {stateObj} = kopi();
        stateObj._onToggle();
        const opened = panel() !== null;
        stateObj._onToggle();
        await Scripting.sleep(1000);
        check('thumbnails: closing the panel cancels the decodes not yet started',
            opened && panel() === null && stats.started === 1 && stats.inFlight === 0);
    } finally {
        stats.restore();
    }
}

async function scenarioSettings() {
    const settings = kopi().stateObj.getSettings();
    for (let i = 0; i < 12; i++)
        // eslint-disable-next-line no-await-in-loop
        await seedText(`${MARKER} size ${i}`);
    settings.set_int('history-size', 10);
    await Scripting.sleep(300);
    check('settings: lowering history-size trims the history at once',
        entries().length === 10 && top()?.text === `${MARKER} size 11`);
    settings.set_int('history-size', 200);

    settings.set_strv('toggle-panel', ['<Super><Shift>v']);
    await Scripting.sleep(300);
    await movePointer(200, 150);
    await keys(KEY.super, KEY.shift, Clutter.KEY_c);
    check('settings: the old shortcut no longer opens the panel', panel() === null);
    await keys(KEY.super, KEY.shift, Clutter.KEY_v);
    check('settings: the new shortcut opens the panel without restart', await waitFor(() => panel() !== null, 1000));
    await keys(KEY.super, KEY.shift, Clutter.KEY_v);
    check('settings: the new shortcut closes the panel', await waitFor(() => panel() === null, 1000));
    settings.reset('toggle-panel');
    await Scripting.sleep(300);
    check('settings: default shortcut works again after reset', await openPanel());
    await closePanel();
}

async function scenarioAppearance() {
    const settings = kopi().stateObj.getSettings();
    const forced = () => ['light', 'dark'].filter(v => panel().box.has_style_class_name(`kopi-${v}`));
    check('appearance: follows the system by default', settings.get_string('appearance') === 'system');
    await openPanel();
    check('appearance: no forced colours by default', forced().length === 0);
    await closePanel();

    for (const variant of ['light', 'dark']) {
        settings.set_string('appearance', variant);
        // eslint-disable-next-line no-await-in-loop
        await openPanel();
        check(`appearance: ${variant} is applied on the next opening`, forced().join() === variant);
        const {red} = panel().box.get_theme_node().get_background_color();
        check(`appearance: ${variant} background`, variant === 'light' ? red > 200 : red < 100);
        // eslint-disable-next-line no-await-in-loop
        await screenshotPanel(`panel-forced-${variant}.png`);
        // eslint-disable-next-line no-await-in-loop
        await closePanel();
    }
    settings.reset('appearance');
}

function countLifecycle(ext) {
    const stateObj = ext.stateObj;
    const {disable, enable} = stateObj;
    const counts = {disables: 0, enables: 0};
    stateObj.disable = function () {
        counts.disables++;
        return disable.call(this);
    };
    stateObj.enable = function () {
        counts.enables++;
        return enable.call(this);
    };
    counts.restore = () => {
        delete stateObj.disable;
        delete stateObj.enable;
    };
    return counts;
}

function kopiDisabled() {
    return kopi()?.state === ExtensionState.INACTIVE && !Main.extensionManager._enabledExtensions.includes(UUID);
}

async function scenarioRebase() {
    await seedText(`${MARKER} before rebase`);
    const instance = liveHistory;
    const count = entries().length;
    const order = Main.extensionManager._extensionOrder;
    check('rebase: the probe is enabled before Kopi', order.indexOf(PROBE_UUID) >= 0 && order.indexOf(PROBE_UUID) < order.indexOf(UUID));
    const counts = countLifecycle(kopi());
    global.settings.set_strv('enabled-extensions', [UUID]);
    await waitFor(() => Main.extensionManager.lookup(PROBE_UUID).state === ExtensionState.INACTIVE && counts.enables > 0, 3000);
    counts.restore();
    check('rebase: disabling the probe calls disable() then enable() on Kopi, which stays ACTIVE',
        counts.disables === 1 && counts.enables === 1 && kopi().state === ExtensionState.ACTIVE);
    check('rebase: history kept', liveHistory === instance && entries().length === count);
    check('rebase: capture works after the rebase', await sentinel('after rebase'));
    global.settings.set_strv('enabled-extensions', [PROBE_UUID, UUID]);
    await waitFor(() => Main.extensionManager.lookup(PROBE_UUID).state === ExtensionState.ACTIVE, 3000);
}

const USER_DISABLES = [
    ['the extension toggle', () => Main.extensionManager.disableExtension(UUID),
        () => Main.extensionManager.enableExtension(UUID)],
    ['enabled-extensions', () => global.settings.set_strv('enabled-extensions', [PROBE_UUID]),
        () => global.settings.set_strv('enabled-extensions', [PROBE_UUID, UUID])],
    ['disabled-extensions', () => global.settings.set_strv('disabled-extensions', [UUID]),
        () => global.settings.set_strv('disabled-extensions', [])],
    ['disable-user-extensions', () => global.settings.set_boolean('disable-user-extensions', true),
        () => global.settings.set_boolean('disable-user-extensions', false)],
];

async function scenarioRealDisable() {
    for (const [how, disableKopi, enableKopi] of USER_DISABLES) {
        // eslint-disable-next-line no-await-in-loop
        await seedText(`${MARKER} before disable through ${how}`);
        const instance = liveHistory;
        disableKopi();
        // eslint-disable-next-line no-await-in-loop
        await waitFor(kopiDisabled, 3000);
        check(`disable (${how}): Kopi is disabled`, kopiDisabled());
        check(`disable (${how}): the history is emptied`, instance.entries.length === 0);
        enableKopi();
        // eslint-disable-next-line no-await-in-loop
        await waitFor(() => kopi().state === ExtensionState.ACTIVE, 3000);
        check(`disable (${how}): re-enabling starts from a new, empty history`,
            kopi().state === ExtensionState.ACTIVE && liveHistory !== instance && entries().length === 0);
        // eslint-disable-next-line no-await-in-loop
        check(`disable (${how}): capture works after re-enabling`, await sentinel(`after ${how}`));
    }
}

// Uninstalling calls unloadExtension() and then deletes the extension's
// directory. The directory here links to the project's source, so only the
// unload is reproduced.
async function scenarioUnload() {
    await seedText(`${MARKER} before unload`);
    const instance = liveHistory;
    const ext = kopi();
    await Main.extensionManager.unloadExtension(ext);
    check('unload: Kopi is unloaded while enabled', ext.state === ExtensionState.UNINSTALLED && !kopi());
    check('unload: the history is emptied', instance.entries.length === 0);
    await Main.extensionManager.loadExtension(Main.extensionManager.createExtensionObject(UUID, ext.dir, ext.type));
    check('unload: loading Kopi again starts from a new, empty history',
        kopi()?.state === ExtensionState.ACTIVE && liveHistory !== instance && entries().length === 0);
    check('unload: capture works after loading again', await sentinel('after unload'));
}

async function scenarioLock() {
    for (let i = 0; i < 3; i++)
        // eslint-disable-next-line no-await-in-loop
        await seedText(`${MARKER} before lock ${i}`);
    const expiring = `${MARKER} expires while locked`;
    await seedText(expiring);
    info(`lock: extension order ${Main.extensionManager._extensionOrder.join(', ')}`);
    const ext = kopi();
    const instance = liveHistory;
    const count = entries().length;
    const counts = countLifecycle(ext);

    await openPanel();
    Main.screenShield.lock(false);
    const locked = await waitFor(() => Main.sessionMode.isLocked && Main.sessionMode.currentMode === 'unlock-dialog', 5000);
    check('lock: the session reaches unlock-dialog', locked);
    info(`lock: Kopi disable() ${counts.disables}, enable() ${counts.enables}, state ${ext.state}`);
    check('lock: Kopi is disabled while locked', counts.disables === 1 && counts.enables === 0 &&
        ext.state === ExtensionState.INACTIVE);
    check('lock: the panel is closed', panel() === null && !ext.stateObj._panel);
    check('lock: history kept', liveHistory === instance && entries().length === count);
    check('lock: shortcut is unbound', (Main.wm._allowedKeybindings['toggle-panel'] ?? 0) === Shell.ActionMode.NONE);
    await keys(KEY.super, KEY.shift, Clutter.KEY_c);
    check('lock: the shortcut does not open the panel', panel() === null);
    const lockedText = `${MARKER} copied while locked`;
    ownWithMemory(TEXT_MIME, new TextEncoder().encode(lockedText));
    await Scripting.sleep(500);
    check('lock: nothing is captured while locked', !hasText(lockedText));
    entries().find(e => e.text === expiring).copiedAt -= 25 * 60 * 60 * 1000;

    Main.screenShield.deactivate(false);
    const unlocked = await waitFor(() => !Main.sessionMode.isLocked && Main.sessionMode.currentMode === 'user' &&
        ext.state === ExtensionState.ACTIVE, 5000);
    counts.restore();
    check('unlock: the session is back in user mode and Kopi is enabled again',
        unlocked && counts.disables === 1 && counts.enables === 1);
    check('unlock: history still there', liveHistory === instance && entries().length === count - 1);
    check('unlock: an entry that expired while locked is purged by enable()', !hasText(expiring));
    check('unlock: capture works again', await sentinel('after unlock'));
    check('unlock: shortcut works again', await openPanel());
    await closePanel();
}

async function scenarioAzerty() {
    const sources = new Gio.Settings({schema_id: 'org.gnome.desktop.input-sources'});
    sources.set_value('sources', new GLib.Variant('a(ss)', [['xkb', 'fr+latin9']]));
    await Scripting.sleep(1000);
    await seedText(`${MARKER} azerty one`);
    await seedText(`${MARKER} azerty two`);
    await openPanel();
    await physicalKeys(EVDEV.digit2);
    const typed = panel()?.search.get_text();
    info(`azerty: the top-row key 2 types U+${(typed?.codePointAt(0) ?? 0).toString(16)}`);
    check('azerty: layout is active (top-row key 2 types é)', typed === 'é');
    await keys(Clutter.KEY_BackSpace);
    const second = entries()[1];
    await physicalKeys(EVDEV.leftMeta, EVDEV.digit2);
    check('azerty: Super + top-row key 2 copies the second row',
        await waitFor(() => panel() === null, 1000) && top()?.id === second.id);
    await closePanel();
    sources.reset('sources');
    await Scripting.sleep(500);
}

async function scenarioPrefsFromPanel() {
    const prefsWindow = () => global.display.list_all_windows()
        .find(w => w.get_wm_class() === 'org.gnome.Shell.Extensions' && w.get_title());
    await openPanel();
    check('prefs shortcut: the search field shows a settings icon', panel().search.secondary_icon instanceof St.Icon);
    await keys(KEY.ctrl, Clutter.KEY_comma);
    check('prefs shortcut: Ctrl+comma closes the panel', await waitFor(() => panel() === null, 1000));
    check('prefs shortcut: Ctrl+comma opens the preferences', await waitFor(() => prefsWindow(), 20000));
    prefsWindow()?.delete(global.get_current_time());
    await waitFor(() => !prefsWindow(), 5000);
}

async function scenarioPrefs() {
    Main.extensionManager.openExtensionPrefs(UUID, '', {});
    const found = await waitFor(() => global.display.list_all_windows()
        .some(w => w.get_wm_class() === 'org.gnome.Shell.Extensions' && w.get_title()), 20000);
    check('prefs: the preferences window opens', found);
    if (!found)
        return;
    await Scripting.sleep(1500);
    const window = global.display.list_all_windows().find(w => w.get_wm_class() === 'org.gnome.Shell.Extensions');
    info(`prefs window title: ${window.get_title()}`);
    const rect = window.get_frame_rect();
    await screenshot('prefs.png', rect.x, rect.y, rect.width, rect.height);
    window.delete(global.get_current_time());
    await Scripting.sleep(500);
}

function twoTonePng(width, height, top, bottom) {
    const pixbuf = GdkPixbuf.Pixbuf.new(GdkPixbuf.Colorspace.RGB, true, 8, width, height);
    pixbuf.fill(bottom);
    pixbuf.new_subpixbuf(0, 0, width, height / 2).fill(top);
    const [, buffer] = pixbuf.save_to_bufferv('png', [], []);
    return buffer;
}

async function seedImage(png) {
    ownWithMemory('image/png', png);
    return waitFor(() => top()?.kind === 'image' && top()?.size === png.length);
}

async function scenarioShowcase() {
    liveHistory.clear();
    await seedText('#!/usr/bin/env bash');
    await seedText('Meeting moved to Thursday 14:00');
    await seedImage(twoTonePng(640, 412, 0x8ff0a4ff, 0x99c1f1ff));
    await seedText('SELECT id, name FROM projects WHERE active = true;');
    await seedText('https://example.com/docs/getting-started');
    await seedText('Hello, please find attached the quarterly report and the meeting notes.');
    await seedImage(twoTonePng(1280, 720, 0xf6d32dff, 0xff7800ff));
    await seedText('ssh deploy@staging.example.com -p 2222');

    for (const [scheme, name] of [['prefer-dark', 'panel-dark.png'], ['prefer-light', 'panel-light.png']]) {
        setColorScheme(scheme);
        // eslint-disable-next-line no-await-in-loop
        await Scripting.sleep(800);
        // eslint-disable-next-line no-await-in-loop
        await openPanel(470, 160);
        // eslint-disable-next-line no-await-in-loop
        await screenshotPanel(name);
        // eslint-disable-next-line no-await-in-loop
        await closePanel();
    }
    setColorScheme('default');
}

export function init() {
    print('INFO smoke script loaded');
}

export async function run() {
    const seat = Clutter.get_default_backend().get_default_seat();
    keyboard = seat.create_virtual_device(Clutter.InputDeviceType.KEYBOARD_DEVICE);
    pointer = seat.create_virtual_device(Clutter.InputDeviceType.POINTER_DEVICE);
    await exposeWaylandDisplayToActivatedServices();
    Main.overview.hide();
    check('setup: the startup overview is hidden', await waitFor(() => !Main.overview.visible && Main.modalCount === 0, 5000));

    const scenarios = [
        scenarioIsolation, scenarioEnable, scenarioTextCapture, scenarioSecretHint, scenarioImages,
        scenarioBoundedReads, scenarioRapidCopies, scenarioPanel, scenarioCopyBack, scenarioCloseAndMouse,
        scenarioOverview, scenarioSearchAndRemove, scenarioThumbnails, scenarioSettings, scenarioAppearance, scenarioRebase,
        scenarioRealDisable, scenarioUnload, scenarioLock, scenarioAzerty, scenarioPrefsFromPanel, scenarioPrefs, scenarioShowcase,
    ];
    for (const scenario of scenarios) {
        try {
            // eslint-disable-next-line no-await-in-loop
            await scenario();
        } catch (e) {
            check(`${scenario.name} ran without exception (${e.name}: ${e.message})`, false);
        }
        if (scenario === scenarioEnable && kopi()?.state !== ExtensionState.ACTIVE)
            break;
    }

    for (const proc of children)
        proc.force_exit();
    print(`INFO smoke done, ${failures} failure(s)`);
    Meta.exit(failures > 0 ? Meta.ExitCode.ERROR : Meta.ExitCode.SUCCESS);
}
