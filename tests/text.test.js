import {test, assertEqual} from './harness.js';
import {toSingleLine} from '../extension/core/text.js';

test('text: control characters and whitespace collapse to one space', () => {
    assertEqual(toSingleLine('a\n\tb\u0000c'), 'a b c');
    assertEqual(toSingleLine('a\u2028b\u2029c\u0085d\u007Fe'), 'a b c d e');
    assertEqual(toSingleLine('a \r\n \t b'), 'a b');
});

test('text: markup characters are left untouched', () => {
    assertEqual(toSingleLine('<b>x</b> & y'), '<b>x</b> & y');
    assertEqual(toSingleLine('safe‮txt.exe​'), 'safe txt.exe');
});

test('text: one megabyte line is cut to maxChars plus ellipsis', () => {
    assertEqual(toSingleLine('x'.repeat(1_000_000)).length, 201);
    assertEqual(toSingleLine('x'.repeat(1_000_000)).endsWith('…'), true);
});

test('text: edges are trimmed', () => {
    assertEqual(toSingleLine('  hi  '), 'hi');
});

test('text: exactly maxChars is not cut', () => {
    assertEqual(toSingleLine('x'.repeat(200)), 'x'.repeat(200));
});

test('text: custom maxChars', () => {
    assertEqual(toSingleLine('abcdef', 3), 'abc…');
});

test('text: leading whitespace flood does not hide the content after it', () => {
    assertEqual(toSingleLine(`${' '.repeat(5000)}abc`), 'abc');
    assertEqual(toSingleLine(`${'\u0000\n\u200B'.repeat(2000)}abc`), 'abc');
});

test('text: empty input', () => {
    assertEqual(toSingleLine(''), '');
});
