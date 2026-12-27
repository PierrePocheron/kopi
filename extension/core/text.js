const SPACE_CLASS = '[\\s\\u0000-\\u001F\\u007F-\\u009F\\u200B-\\u200F\\u2028-\\u202E\\u2066-\\u2069\\uFEFF]';
const WHITESPACE_AND_CONTROLS = new RegExp(`${SPACE_CLASS}+`, 'g');
const LEADING_SPACE = new RegExp(`^${SPACE_CLASS}*`);

export function toSingleLine(text, maxChars = 200) {
    const start = text.match(LEADING_SPACE)[0].length;
    const line = text
        .slice(start, start + maxChars * 4)
        .replace(WHITESPACE_AND_CONTROLS, ' ')
        .trim();
    return line.length > maxChars ? `${line.slice(0, maxChars)}…` : line;
}
