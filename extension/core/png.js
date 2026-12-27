export const MAX_PIXELS = 50_000_000;
export const MAX_THUMBNAIL_PIXELS = 16_000_000;

const SIGNATURE = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A];
const IHDR = [0x49, 0x48, 0x44, 0x52];
const IHDR_LENGTH = 13;
const HEADER_BYTES = 24;

export function readPngSize(bytes) {
    if (!(bytes instanceof Uint8Array) || bytes.length < HEADER_BYTES)
        return null;
    if (!SIGNATURE.every((b, i) => bytes[i] === b))
        return null;

    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (view.getUint32(8) !== IHDR_LENGTH)
        return null;
    if (!IHDR.every((b, i) => bytes[12 + i] === b))
        return null;

    const width = view.getUint32(16);
    const height = view.getUint32(20);
    if (width === 0 || height === 0 || width * height > MAX_PIXELS)
        return null;

    return {width, height};
}

export function canShowThumbnail({width, height}) {
    return width * height <= MAX_THUMBNAIL_PIXELS;
}
