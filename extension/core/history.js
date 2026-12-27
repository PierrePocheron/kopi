export const TTL_MS = 24 * 60 * 60 * 1000;
export const DEFAULT_MAX_ENTRIES = 200;
export const MAX_TOTAL_IMAGE_BYTES = 100 * 1024 * 1024;

export class History {
    #items = [];
    #nextId = 1;
    #maxEntries;
    #maxTotalImageBytes;
    #now;

    constructor({maxEntries = DEFAULT_MAX_ENTRIES, maxTotalImageBytes = MAX_TOTAL_IMAGE_BYTES, now = Date.now} = {}) {
        this.#maxEntries = maxEntries;
        this.#maxTotalImageBytes = maxTotalImageBytes;
        this.#now = now;
    }

    get entries() {
        return [...this.#items];
    }

    add(item) {
        const existing = this.#items.findIndex(e => e.key === item.key);
        let entry;
        if (existing >= 0) {
            [entry] = this.#items.splice(existing, 1);
            entry.copiedAt = this.#now();
        } else {
            entry = {...item, id: this.#nextId++, copiedAt: this.#now()};
        }
        this.#items.unshift(entry);
        this.#enforceCaps();
        return entry;
    }

    promote(id) {
        const index = this.#items.findIndex(e => e.id === id);
        if (index < 0)
            return false;
        const [entry] = this.#items.splice(index, 1);
        this.#items.unshift(entry);
        return true;
    }

    remove(id) {
        const index = this.#items.findIndex(e => e.id === id);
        if (index < 0)
            return false;
        this.#items.splice(index, 1);
        return true;
    }

    clear() {
        this.#items = [];
    }

    purgeExpired() {
        const now = this.#now();
        const before = this.#items.length;
        this.#items = this.#items.filter(e => now - e.copiedAt < TTL_MS);
        return before - this.#items.length;
    }

    setMaxEntries(n) {
        this.#maxEntries = n;
        this.#enforceCaps();
    }

    #enforceCaps() {
        if (this.#items.length > this.#maxEntries)
            this.#items.length = this.#maxEntries;

        let total = this.#items.reduce((sum, e) => sum + (e.kind === 'image' ? e.size : 0), 0);
        for (let i = this.#items.length - 1; i >= 0 && total > this.#maxTotalImageBytes; i--) {
            if (this.#items[i].kind !== 'image')
                continue;
            total -= this.#items[i].size;
            this.#items.splice(i, 1);
        }
    }
}
