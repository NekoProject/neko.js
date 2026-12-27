function toPem(value) {
    if (typeof value === 'string') {
        return value;
    }

    if (ArrayBuffer.isView(value)) {
        return new TextDecoder().decode(value);
    }

    throw new TypeError('ca must be a string, a TypedArray, a DataView, or an array of these');
}

/**
 * Turns a `ca` option into one PEM string, or undefined if it isn't set. Accepts what Node accepts.
 */
export function caToPem(ca) {
    // As in Node, a falsy value counts as not set. The empty string is an exception: a program that
    // read an empty CA file must not end up trusting the default CAs.
    if (!ca && ca !== '') {
        return undefined;
    }

    return Array.isArray(ca) ? ca.map(toPem).join('\n') : toPem(ca);
}
