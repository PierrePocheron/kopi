export const PASSWORD_HINT_MIME = 'x-kde-passwordManagerHint';
export const PNG_MIME = 'image/png';
export const MAX_TEXT_BYTES = 1024 * 1024;
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

const TEXT_MIMES = new Set([
    'text/plain',
    'text/plain;charset=utf-8',
    'UTF8_STRING',
    'STRING',
    'TEXT',
]);

export function hasPasswordHint(mimetypes) {
    return mimetypes.includes(PASSWORD_HINT_MIME);
}

export function isSecretHint(hintValue) {
    if (typeof hintValue !== 'string')
        return true;
    return hintValue.trim().toLowerCase() === 'secret';
}

export function pickKind(mimetypes) {
    if (mimetypes.some(m => TEXT_MIMES.has(m)))
        return 'text';
    if (mimetypes.includes(PNG_MIME))
        return 'image';
    return null;
}

export function admitText(text, byteLength) {
    if (text === null || text.trim() === '')
        return false;
    return byteLength <= MAX_TEXT_BYTES;
}

export function admitImage(byteLength) {
    return byteLength > 0 && byteLength <= MAX_IMAGE_BYTES;
}
