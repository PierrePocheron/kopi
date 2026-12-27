const tests = [];

export function test(name, fn) {
    tests.push({name, fn});
}

export function assert(cond, msg = 'assertion failed') {
    if (!cond)
        throw new Error(msg);
}

function deepEqual(a, b) {
    if (a === b)
        return true;
    if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null)
        return Number.isNaN(a) && Number.isNaN(b);
    if (Array.isArray(a) !== Array.isArray(b))
        return false;
    if (ArrayBuffer.isView(a) !== ArrayBuffer.isView(b))
        return false;
    const keysA = Object.keys(a);
    const keysB = Object.keys(b);
    if (keysA.length !== keysB.length)
        return false;
    return keysA.every(k => Object.hasOwn(b, k) && deepEqual(a[k], b[k]));
}

function show(value) {
    try {
        return JSON.stringify(value) ?? String(value);
    } catch (_e) {
        return String(value);
    }
}

export function assertEqual(actual, expected, msg = '') {
    if (!deepEqual(actual, expected))
        throw new Error(`${msg ? `${msg}: ` : ''}expected ${show(expected)}, got ${show(actual)}`);
}

export function assertThrows(fn) {
    try {
        fn();
    } catch (_e) {
        return;
    }
    throw new Error('expected function to throw');
}

export function runAll() {
    let failures = 0;
    for (const {name, fn} of tests) {
        try {
            fn();
            print(`ok   ${name}`);
        } catch (e) {
            failures++;
            print(`FAIL ${name}\n     ${e.message}`);
        }
    }
    print(`\n${tests.length - failures} passed, ${failures} failed, ${tests.length} total`);
    return failures;
}
