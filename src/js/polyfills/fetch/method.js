import { isValidHeaderName } from './headers.js';

// 'PATCH' is not in the list: the standard keeps 'patch' as a method of its own.
// https://fetch.spec.whatwg.org/#concept-method-normalize
const kNormalizedMethods = new Set([ 'DELETE', 'GET', 'HEAD', 'OPTIONS', 'POST', 'PUT' ]);

// https://fetch.spec.whatwg.org/#forbidden-method
const kForbiddenMethods = new Set([ 'CONNECT', 'TRACE', 'TRACK' ]);

// A method is a token, like a header name. The method starts the request, so a
// line break in it would let the rest be sent as headers of its own.
export function isValidMethod(method) {
    return isValidHeaderName(method);
}

export function isForbiddenMethod(method) {
    return kForbiddenMethods.has(method.toUpperCase());
}

export function normalizeMethod(method) {
    const upcased = method.toUpperCase();

    return kNormalizedMethods.has(upcased) ? upcased : method;
}
