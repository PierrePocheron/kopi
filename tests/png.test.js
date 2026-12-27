import {test, assertEqual} from './harness.js';
import {MAX_THUMBNAIL_PIXELS, canShowThumbnail, readPngSize} from '../extension/core/png.js';

function pngHeader(width, height) {
    const bytes = new Uint8Array(24);
    bytes.set([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]);
    const view = new DataView(bytes.buffer);
    view.setUint32(8, 13);
    bytes.set([0x49, 0x48, 0x44, 0x52], 12);
    view.setUint32(16, width);
    view.setUint32(20, height);
    return bytes;
}

function withChunkType(bytes, type) {
    const copy = bytes.slice();
    copy.set(Array.from(type, c => c.charCodeAt(0)), 12);
    return copy;
}

test('png: valid header', () => {
    assertEqual(readPngSize(pngHeader(1280, 720)), {width: 1280, height: 720});
});

test('png: truncated header', () => {
    assertEqual(readPngSize(pngHeader(1280, 720).slice(0, 23)), null);
});

test('png: bad signature', () => {
    assertEqual(readPngSize(new Uint8Array(24)), null);
});

test('png: first chunk is not IHDR', () => {
    assertEqual(readPngSize(withChunkType(pngHeader(10, 10), 'IDAT')), null);
});

test('png: zero dimension', () => {
    assertEqual(readPngSize(pngHeader(0, 720)), null);
    assertEqual(readPngSize(pngHeader(720, 0)), null);
});

test('png: over MAX_PIXELS', () => {
    assertEqual(readPngSize(pngHeader(100000, 100000)), null);
});

test('png: 8K accepted', () => {
    assertEqual(readPngSize(pngHeader(7680, 4320)), {width: 7680, height: 4320});
});

test('png: maximum uint32 dimensions rejected without overflow', () => {
    assertEqual(readPngSize(pngHeader(0xFFFFFFFF, 0xFFFFFFFF)), null);
});

test('png: wrong IHDR length field', () => {
    const bytes = pngHeader(10, 10);
    new DataView(bytes.buffer).setUint32(8, 12);
    assertEqual(readPngSize(bytes), null);
});

test('png: non-Uint8Array input', () => {
    assertEqual(readPngSize(null), null);
});

test('thumbnail: shown up to MAX_THUMBNAIL_PIXELS', () => {
    assertEqual(MAX_THUMBNAIL_PIXELS, 16_000_000);
    assertEqual(canShowThumbnail({width: 3840, height: 2160}), true);
    assertEqual(canShowThumbnail({width: 4000, height: 4000}), true);
});

test('thumbnail: not shown above MAX_THUMBNAIL_PIXELS', () => {
    assertEqual(canShowThumbnail({width: 4001, height: 4000}), false);
    assertEqual(canShowThumbnail({width: 7680, height: 4320}), false);
});
