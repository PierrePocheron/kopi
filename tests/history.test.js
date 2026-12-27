import {test, assert, assertEqual} from './harness.js';
import {History, TTL_MS} from '../extension/core/history.js';

let t = 0;
const now = () => t;
const text = s => ({kind: 'text', key: `text:${s}`, text: s});
const image = (k, size) => ({kind: 'image', key: `image:${k}`, bytes: new Uint8Array(1), size, width: 1, height: 1});
const fresh = opts => {
    t = 0;
    return new History({now, ...opts});
};

test('history: add keeps most recent first with distinct ids', () => {
    const h = fresh();
    h.add(text('a'));
    h.add(text('b'));
    h.add(text('c'));
    assertEqual(h.entries.map(e => e.text), ['c', 'b', 'a']);
    assertEqual(new Set(h.entries.map(e => e.id)).size, 3);
});

test('history: duplicate key moves to front, keeps id, refreshes copiedAt', () => {
    const h = fresh();
    const a = h.add(text('a'));
    h.add(text('b'));
    t = 50;
    const again = h.add(text('a'));
    assertEqual(h.entries.length, 2);
    assertEqual(h.entries[0].text, 'a');
    assertEqual(again.id, a.id);
    assertEqual(h.entries[0].copiedAt, 50);
});

test('history: maxEntries drops the oldest', () => {
    const h = fresh({maxEntries: 3});
    ['1', '2', '3', '4'].forEach(s => h.add(text(s)));
    assertEqual(h.entries.map(e => e.text), ['4', '3', '2']);
});

test('history: image byte cap drops tail images, keeps texts', () => {
    const h = fresh({maxTotalImageBytes: 100});
    h.add(image('a', 60));
    h.add(text('between'));
    h.add(image('b', 60));
    assertEqual(h.entries.map(e => e.key), ['image:b', 'text:between']);
});

test('history: promote moves to front without touching copiedAt', () => {
    const h = fresh();
    const a = h.add(text('a'));
    h.add(text('b'));
    t = 10;
    assert(h.promote(a.id));
    assertEqual(h.entries[0].text, 'a');
    assertEqual(h.entries[0].copiedAt, 0);
    assert(!h.promote(999));
});

test('history: remove', () => {
    const h = fresh();
    const a = h.add(text('a'));
    assert(h.remove(a.id));
    assert(!h.remove(a.id));
});

test('history: clear', () => {
    const h = fresh();
    h.add(text('a'));
    h.clear();
    assertEqual(h.entries.length, 0);
});

test('history: expiry at TTL boundary', () => {
    const h = fresh();
    h.add(text('a'));
    t = TTL_MS - 1;
    assertEqual(h.purgeExpired(), 0);
    t = TTL_MS;
    assertEqual(h.purgeExpired(), 1);
    assertEqual(h.entries.length, 0);
});

test('history: promoted entry still expires on original copiedAt', () => {
    const h = fresh();
    const a = h.add(text('a'));
    h.add(text('b'));
    t = TTL_MS - 1;
    h.promote(a.id);
    t = TTL_MS;
    assertEqual(h.purgeExpired(), 2);
});

test('history: setMaxEntries trims immediately', () => {
    const h = fresh();
    ['1', '2', '3'].forEach(s => h.add(text(s)));
    h.setMaxEntries(1);
    assertEqual(h.entries.map(e => e.text), ['3']);
});

test('history: entries is a copy', () => {
    const h = fresh();
    h.add(text('a'));
    h.entries.pop();
    h.entries.push({});
    assertEqual(h.entries.length, 1);
});

test('history: ids keep increasing after removals', () => {
    const h = fresh();
    const a = h.add(text('a'));
    h.remove(a.id);
    const b = h.add(text('b'));
    assert(b.id > a.id);
});

test('history: oversized single image is not kept', () => {
    const h = fresh({maxTotalImageBytes: 100});
    h.add(text('t'));
    h.add(image('big', 101));
    assertEqual(h.entries.map(e => e.key), ['text:t']);
});
