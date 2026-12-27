import {test, assert, assertEqual} from './harness.js';
import {
    MAX_IMAGE_BYTES, MAX_TEXT_BYTES, PASSWORD_HINT_MIME, PNG_MIME,
    admitImage, admitText, hasPasswordHint, isSecretHint, pickKind,
} from '../extension/core/admission.js';

test('admission: constants', () => {
    assertEqual(PASSWORD_HINT_MIME, 'x-kde-passwordManagerHint');
    assertEqual(PNG_MIME, 'image/png');
});

test('admission: hasPasswordHint', () => {
    assert(hasPasswordHint(['text/plain', 'x-kde-passwordManagerHint']));
    assert(!hasPasswordHint(['text/plain']));
    assert(!hasPasswordHint([]));
});

test('admission: pickKind prefers text over image', () => {
    assertEqual(pickKind(['image/png', 'text/plain;charset=utf-8']), 'text');
});

test('admission: pickKind image when no plain text', () => {
    assertEqual(pickKind(['text/html', 'image/png']), 'image');
});

test('admission: pickKind null otherwise', () => {
    assertEqual(pickKind(['application/x-foo']), null);
    assertEqual(pickKind(['text/html']), null);
    assertEqual(pickKind(['image/jpeg']), null);
    assertEqual(pickKind([]), null);
});

test('admission: pickKind recognizes every plain text type', () => {
    for (const mime of ['text/plain', 'text/plain;charset=utf-8', 'UTF8_STRING', 'STRING', 'TEXT'])
        assertEqual(pickKind([mime]), 'text', mime);
});

test('admission: isSecretHint', () => {
    assert(isSecretHint(null));
    assert(isSecretHint(undefined));
    assert(isSecretHint(5));
    assert(isSecretHint('secret'));
    assert(isSecretHint(' Secret\n'));
    assert(!isSecretHint('public'));
    assert(!isSecretHint(''));
});

test('admission: admitText', () => {
    assert(!admitText(null, 5));
    assert(!admitText('', 0));
    assert(!admitText('   \n\t', 5));
    assert(!admitText('a', MAX_TEXT_BYTES + 1));
    assert(admitText('a', MAX_TEXT_BYTES));
    assert(admitText('a', 1));
});

test('admission: admitImage', () => {
    assert(admitImage(MAX_IMAGE_BYTES));
    assert(!admitImage(MAX_IMAGE_BYTES + 1));
    assert(!admitImage(0));
});
