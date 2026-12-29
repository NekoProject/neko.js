import { isValidHeaderName as isToken, trimHeaderValue as trim } from './headers.js';

// Returns null if the input is not a MIME type.
// https://mimesniff.spec.whatwg.org/#parse-a-mime-type
export function parseMimeType(input) {
    const string = trim(input);
    const [ start, type = '', subtype = '' ] = /^([^/]*)\/([^;]*[^;\t\n\r ])?[^;]*/.exec(string) ?? [];

    if (!isToken(type) || !isToken(subtype)) {
        return null;
    }

    const parameters = new Map();
    const parameter = /;[\t\n\r ]*([^;=]*)(?:=(?:"((?:[^"\\]|\\.?)*)|([^;]*[^;\t\n\r ])?)[^;]*)?/gs;

    for (const [ , name, quoted, unquoted ] of string.slice(start.length).matchAll(parameter)) {
        const value = quoted?.replace(/\\(.)/gs, '$1') ?? unquoted;
        const key = name.toLowerCase();

        if (value !== undefined && isToken(name) && /^[\t\x20-\x7e\x80-\xff]*$/.test(value) && !parameters.has(key)) {
            parameters.set(key, value);
        }
    }

    return { essence: `${type}/${subtype}`.toLowerCase(), parameters };
}

// https://mimesniff.spec.whatwg.org/#serialize-a-mime-type
export function serializeMimeType({ essence, parameters }) {
    let result = essence;

    for (const [ name, value ] of parameters) {
        result += `;${name}=${isToken(value) ? value : `"${value.replace(/["\\]/g, '\\$&')}"`}`;
    }

    return result;
}
