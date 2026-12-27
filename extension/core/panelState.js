import {filterEntries} from './search.js';

export class PanelState {
    #entries;
    #query = '';
    #visible;
    #selectedIndex;

    constructor(entries) {
        this.#entries = entries;
        this.#refilter();
        this.#selectedIndex = this.#visible.length > 0 ? 0 : -1;
    }

    setEntries(entries) {
        this.#entries = entries;
        this.#refilter();
        this.#selectedIndex = this.#clamp(this.#selectedIndex);
    }

    setQuery(query) {
        this.#query = query;
        this.#refilter();
        this.#selectedIndex = this.#visible.length > 0 ? 0 : -1;
    }

    get query() {
        return this.#query;
    }

    get visible() {
        return this.#visible;
    }

    get selectedIndex() {
        return this.#selectedIndex;
    }

    get selected() {
        return this.#visible[this.#selectedIndex] ?? null;
    }

    move(delta) {
        this.#selectedIndex = this.#clamp(this.#selectedIndex + delta);
    }

    entryForDigit(n) {
        if (!Number.isInteger(n) || n < 1 || n > 9)
            return null;
        return this.#visible[n - 1] ?? null;
    }

    #refilter() {
        this.#visible = filterEntries(this.#entries, this.#query);
    }

    #clamp(index) {
        if (this.#visible.length === 0)
            return -1;
        return Math.min(Math.max(index, 0), this.#visible.length - 1);
    }
}
