import {test, assertEqual} from './harness.js';
import {filterEntries} from '../extension/core/search.js';

const entries = [
    {id: 1, kind: 'text', text: 'ssh admin@host'},
    {id: 2, kind: 'image', width: 1, height: 1},
    {id: 3, kind: 'text', text: 'hello world'},
];

test('search: case-insensitive match', () => {
    assertEqual(filterEntries(entries, 'SSH').map(e => e.id), [1]);
});

test('search: blank query returns everything including images', () => {
    assertEqual(filterEntries(entries, '  ').map(e => e.id), [1, 2, 3]);
    assertEqual(filterEntries(entries, '').map(e => e.id), [1, 2, 3]);
});

test('search: no match returns empty array', () => {
    assertEqual(filterEntries(entries, 'zzz'), []);
});

test('search: images never match a non-empty query', () => {
    assertEqual(filterEntries(entries, 'i').some(e => e.kind === 'image'), false);
});

test('search: order is kept', () => {
    assertEqual(filterEntries(entries, 'o').map(e => e.id), [1, 3]);
});

test('search: query is literal, not a pattern', () => {
    assertEqual(filterEntries(entries, '.*'), []);
});
