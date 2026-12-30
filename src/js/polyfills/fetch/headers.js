import core from 'tjs:internal/core';

export function isIterableObject(value) {
    if ((typeof value !== 'object' || value === null) && typeof value !== 'function') {
        return false;
    }

    const iterator = value[Symbol.iterator];

    return iterator !== undefined && iterator !== null;
}

let entriesToSend;
let copyHeaders;

export class Headers {
    // By lower-case name: the name as it was first given, which is how it is sent, and the value.
    #map = new Map();

    static {
        entriesToSend = headers => headers.#entries(entry => entry.name);

        copyHeaders = headers => {
            // `headers` of a Request or Response can be assigned to.
            if (!(#map in headers)) {
                return new Headers(headers);
            }

            const copy = new Headers();

            for (const [ key, { name, value } ] of headers.#map) {
                copy.#map.set(key, { name, value: Array.isArray(value) ? [ ...value ] : value });
            }

            return copy;
        };
    }

    constructor(headers) {
        core.markUncloneable(this);

        // Fill through the private methods only: the spec's "fill" never
        // calls the public ones, which a subclass may override.
        if (isIterableObject(headers)) {
            // Headers iterate with their names in lower case.
            const list = #map in headers && headers[Symbol.iterator] === Headers.prototype[Symbol.iterator]
                ? entriesToSend(headers) : headers;

            for (const header of list) {
                if (!isIterableObject(header)) {
                    throw new TypeError('Expected name/value pair to be an iterable object');
                }

                const pair = [ ...header ];

                if (pair.length !== 2) {
                    throw new TypeError('Expected name/value pair to be length 2, found ' + pair.length);
                }

                this.#append(pair[0], pair[1]);
            }
        } else if (headers) {
            for (const name of Object.getOwnPropertyNames(headers)) {
                this.#append(name, headers[name]);
            }
        }
    }

    append(name, value) {
        this.#append(name, value);
    }

    // Set-Cookie values are kept as a list: they must never be combined into
    // one line (RFC 6265 § 3), so iteration yields one entry per cookie.
    #append(name, value) {
        const key = normalizeName(name);
        const entry = this.#map.get(key);

        value = normalizeValue(value);

        if (!entry) {
            this.#store(key, name, value);
        } else if (key === 'set-cookie') {
            entry.value.push(value);
        } else {
            entry.value += `, ${value}`;
        }
    }

    #store(key, name, value) {
        this.#map.set(key, { name: `${name}`, value: key === 'set-cookie' ? [ value ] : value });
    }

    delete(name) {
        this.#map.delete(normalizeName(name));
    }

    get(name) {
        const key = normalizeName(name);
        const value = this.#map.get(key)?.value ?? null;

        return key === 'set-cookie' && value ? value.join(', ') : value;
    }

    getSetCookie() {
        return [ ...this.#map.get('set-cookie')?.value ?? [] ];
    }

    has(name) {
        return this.#map.has(normalizeName(name));
    }

    set(name, value) {
        this.#store(normalizeName(name), name, normalizeValue(value));
    }

    forEach(callback, thisArg) {
        for (const [ name, value ] of this.#entries()) {
            callback.call(thisArg, value, name, this);
        }
    }

    *#entries(nameOf = (entry, key) => key) {
        for (const [ key, entry ] of this.#map) {
            for (const value of key === 'set-cookie' ? [ ...entry.value ] : [ entry.value ]) {
                yield [ nameOf(entry, key), value ];
            }
        }
    }

    keys() {
        return Array.from(this.#entries(), ([ name ]) => name).values();
    }

    values() {
        return Array.from(this.#entries(), ([ , value ]) => value).values();
    }

    entries() {
        return Array.from(this.#entries()).values();
    }

    get [Symbol.toStringTag]() {
        return 'Headers';
    }

    [Symbol.iterator]() {
        return this.entries();
    }
}

// entriesToSend(): [ name, value ] pairs with the names as they were given.
// copyHeaders(): the constructor would trim the values, and one that ends with an empty
// one, "a, ", would lose its last space.
export { copyHeaders, entriesToSend };

export function isValidHeaderName(name) {
    return /^[a-z0-9\-#$%&'*+.^_`|~!]+$/i.test(name);
}

const kWhitespace = '\t\n\r ';

// Not a regular expression: /[\t\n\r ]+$/ scans a run of spaces inside the value again from each one,
// which takes seconds for the thousands of them that a client can send to neko.serve.
export function trimHeaderValue(value) {
    value = String(value);

    let start = 0;
    let end = value.length;

    while (start < end && kWhitespace.includes(value[start])) {
        start++;
    }

    while (end > start && kWhitespace.includes(value[end - 1])) {
        end--;
    }

    return value.slice(start, end);
}

// A CR or LF left inside a value would end the header line on the wire and
// let the rest of the value be sent as headers of its own.
export function isValidHeaderValue(value) {
    return !/[\0\r\n]/.test(value);
}

export function normalizeName(name) {
    if (typeof name !== 'string') {
        name = String(name);
    }

    if (!isValidHeaderName(name)) {
        throw new TypeError('Invalid character in header field name: "' + name + '"');
    }

    return name.toLowerCase();
}


export function normalizeValue(value) {
    value = trimHeaderValue(value);

    if (!isValidHeaderValue(value)) {
        throw new TypeError('Invalid character in header field value');
    }

    return value;
}
