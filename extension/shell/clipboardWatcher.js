import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';

import {
    MAX_IMAGE_BYTES,
    MAX_TEXT_BYTES,
    PASSWORD_HINT_MIME,
    PNG_MIME,
    admitImage,
    admitText,
    hasPasswordHint,
    isSecretHint,
    pickKind,
} from '../core/admission.js';
import {readPngSize} from '../core/png.js';

const CLIPBOARD = Meta.SelectionType.SELECTION_CLIPBOARD;
const HINT_MAX_BYTES = 64;
const PNG_HEADER_BYTES = 24;
const TEXT_MIME_PREFERENCE = ['text/plain;charset=utf-8', 'UTF8_STRING', 'text/plain', 'STRING', 'TEXT'];
const WRITE_TEXT_MIME = 'text/plain;charset=utf-8';

export class ClipboardWatcher {
    #history;
    #selection = null;
    #ownerChangedId = 0;
    #pending = null;
    #ownSource = null;
    #ownerVanished = false;

    constructor(history) {
        this.#history = history;
    }

    start() {
        if (this.#selection)
            return;
        this.#selection = global.display.get_selection();
        this.#ownerChangedId = this.#selection.connect('owner-changed',
            (_selection, type, source) => {
                if (type === CLIPBOARD)
                    this.#onOwnerChanged(source);
            });
    }

    stop() {
        this.#cancelPending();
        if (this.#selection)
            this.#selection.disconnect(this.#ownerChangedId);
        this.#selection = null;
        this.#ownerChangedId = 0;
        this.#ownSource = null;
        this.#ownerVanished = false;
    }

    write(entry) {
        const [mimetype, bytes] = entry.kind === 'text'
            ? [WRITE_TEXT_MIME, new GLib.Bytes(new TextEncoder().encode(entry.text))]
            : [PNG_MIME, entry.bytes];
        const source = Meta.SelectionSourceMemory.new(mimetype, bytes);
        this.#ownSource = source;
        global.display.get_selection().set_owner(CLIPBOARD, source);
    }

    // When the owning app exits, mutter's clipboard manager re-owns the content
    // it saved with a memory source that offers text or image only: the
    // password manager hint is gone. That restore is skipped, so a secret is
    // not captured when its app quits and a known item does not get a new
    // copiedAt.
    #onOwnerChanged(source) {
        this.#cancelPending();
        const restored = this.#ownerVanished && source instanceof Meta.SelectionSourceMemory;
        this.#ownerVanished = !source;
        if (!source || source === this.#ownSource || restored)
            return;
        this.#ownSource = null;

        const cancellable = new Gio.Cancellable();
        this.#pending = cancellable;
        this.#capture(cancellable).catch(() => {}).finally(() => {
            if (this.#pending === cancellable)
                this.#pending = null;
        });
    }

    #cancelPending() {
        this.#pending?.cancel();
        this.#pending = null;
    }

    #isCurrent(cancellable) {
        return this.#pending === cancellable && !cancellable.is_cancelled();
    }

    async #capture(cancellable) {
        const mimetypes = this.#selection.get_mimetypes(CLIPBOARD);

        if (hasPasswordHint(mimetypes)) {
            const hint = await this.#readHint(cancellable);
            if (!this.#isCurrent(cancellable) || isSecretHint(hint))
                return;
        }

        const kind = pickKind(mimetypes);
        if (kind === 'text')
            await this.#captureText(mimetypes, cancellable);
        else if (kind === 'image')
            await this.#captureImage(cancellable);
    }

    async #readHint(cancellable) {
        try {
            const data = (await this.#read(PASSWORD_HINT_MIME, HINT_MAX_BYTES + 1, cancellable)).toArray();
            if (data.length === 0 || data.length > HINT_MAX_BYTES)
                return null;
            return new TextDecoder('utf-8', {fatal: true}).decode(data);
        } catch {
            return null;
        }
    }

    async #captureText(mimetypes, cancellable) {
        const mimetype = TEXT_MIME_PREFERENCE.find(m => mimetypes.includes(m));
        const data = (await this.#read(mimetype, MAX_TEXT_BYTES + 1, cancellable)).toArray();
        if (!this.#isCurrent(cancellable))
            return;
        const text = data.length > MAX_TEXT_BYTES ? null : new TextDecoder().decode(data);
        if (!admitText(text, data.length))
            return;
        this.#history.add({kind: 'text', key: `text:${text}`, text});
    }

    async #captureImage(cancellable) {
        const bytes = await this.#read(PNG_MIME, MAX_IMAGE_BYTES + 1, cancellable);
        if (!this.#isCurrent(cancellable) || !admitImage(bytes.get_size()))
            return;
        const dimensions = readPngSize(bytes.new_from_bytes(0, Math.min(PNG_HEADER_BYTES, bytes.get_size())).toArray());
        if (!dimensions)
            return;
        const digest = GLib.compute_checksum_for_bytes(GLib.ChecksumType.SHA256, bytes);
        this.#history.add({
            kind: 'image',
            key: `image:${digest}`,
            bytes,
            size: bytes.get_size(),
            width: dimensions.width,
            height: dimensions.height,
        });
    }

    #read(mimetype, maxBytes, cancellable) {
        return new Promise((resolve, reject) => {
            const output = Gio.MemoryOutputStream.new_resizable();
            this.#selection.transfer_async(CLIPBOARD, mimetype, maxBytes, output, cancellable,
                (selection, result) => {
                    try {
                        selection.transfer_finish(result);
                        output.close(null);
                        resolve(output.steal_as_bytes());
                    } catch (e) {
                        reject(e);
                    }
                });
        });
    }
}
