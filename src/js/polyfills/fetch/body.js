import { getFormDataBlob } from '../form-data.js';

import { extractMimeType, serializeMimeType } from './mime-type.js';


// The WHATWG spec models Body as a mixin that Request and Response "include",
// not a base class. We mirror that: mixinBody() installs the members onto each
// prototype, and the per-instance state ({ stream, size, moved }) lives under a
// Symbol that never leaves this module, so it is unreachable from user code.
const kBodyState = Symbol('bodyState');

// Whether a stream was ever read from or cancelled, by whomever. Nothing public tells
// that: this is where web-streams-polyfill keeps [[disturbed]] of the standard.
function isDisturbed(stream) {
    return stream._disturbed;
}

function isUsed({ stream, moved }) {
    return moved || stream !== null && isDisturbed(stream);
}

// Throws if the body can't be read from its start to its end any more.
// https://fetch.spec.whatwg.org/#body-unusable
function checkUsable(state) {
    if (isUsed(state)) {
        throw new TypeError('The body has already been used');
    }

    if (state.stream?.locked) {
        throw new TypeError('The body is locked to a reader');
    }
}

// Copy exactly the bytes a BufferSource views. Avoids ArrayBuffer.prototype.slice,
// which throws on pinned (immutable) buffers.
function bufferClone(buf) {
    if (ArrayBuffer.isView(buf)) {
        return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength).slice();
    }

    return new Uint8Array(buf).slice();
}

function isPrototypeOf(a, b) {
    return Object.prototype.isPrototypeOf.call(a, b);
}

async function readAllChunks(stream) {
    const reader = stream.getReader();
    const chunks = [];


    while (true) {
        const { done, value } = await reader.read();

        if (done) {
            break;
        }

        chunks.push(value);
    }

    // Calculate total length
    let totalLength = 0;

    for (const chunk of chunks) {
        totalLength += chunk.byteLength;
    }

    // Combine all chunks into a single Uint8Array
    const result = new Uint8Array(totalLength);
    let offset = 0;

    for (const chunk of chunks) {
        result.set(chunk, offset);
        offset += chunk.byteLength;
    }

    return result;
}

// arrayBuffer() and bytes() share this instead of calling each other: a caller
// may have replaced bytes() with a polyfill built on arrayBuffer().
async function readBytes(target) {
    const state = target[kBodyState];

    checkUsable(state);

    return state.stream === null ? new Uint8Array(0) : readAllChunks(state.stream);
}

// What a body is sent as: a Blob or a copy of the bytes, and the Content-Type to
// give it unless the caller did, or null.
// https://fetch.spec.whatwg.org/#concept-bodyinit-extract
export function extractBody(body) {
    if (isPrototypeOf(Blob.prototype, body)) {
        return { source: body, type: body.type || null };
    }

    if (isPrototypeOf(FormData.prototype, body)) {
        // Serialize as multipart/form-data so File/Blob parts are sent as
        // their raw bytes (WHATWG Fetch). getFormDataBlob() builds the
        // multipart body and reports the boundary via the Blob's type.
        const source = getFormDataBlob(body);

        return { source, type: source.type };
    }

    if (isPrototypeOf(ArrayBuffer.prototype, body) || ArrayBuffer.isView(body)) {
        return { source: bufferClone(body), type: null };
    }

    return {
        source: new TextEncoder().encode(`${body}`),
        type: isPrototypeOf(URLSearchParams.prototype, body)
            ? 'application/x-www-form-urlencoded;charset=UTF-8'
            : 'text/plain;charset=UTF-8',
    };
}

// Build the body state for a Request/Response and apply default content-type
// headers. Called from their constructors once target.headers is set.
export function initBody(target, body) {
    let stream = null;
    let size = 0;

    if (body instanceof ReadableStream) {
        if (body.locked || isDisturbed(body)) {
            throw new TypeError('The stream given as body is locked, or was read from or cancelled');
        }

        size = -1;  // Unknown size (streaming)
        stream = body;
    } else if (body !== null && body !== undefined) {
        const { source, type } = extractBody(body);

        if (isPrototypeOf(Blob.prototype, source)) {
            size = source.size;
            stream = source.stream();
        } else {
            size = source.byteLength;
            stream = new ReadableStream({
                type: 'bytes',
                start(controller) {
                    if (size > 0) {
                        controller.enqueue(source);
                    }

                    controller.close();
                }
            });
        }

        if (type !== null && !target.headers.get('content-type')) {
            target.headers.set('content-type', type);
        }
    }

    target[kBodyState] = { stream, size, moved: false };
}

function isByteStream(stream) {
    try {
        stream.getReader({ mode: 'byob' }).releaseLock();

        return true;
    } catch {
        return false;
    }
}

// Like stream.tee(), but whoever reads one branch may change or transfer the bytes
// without the other branch noticing. A byte stream's own tee() is like that already, any
// other gives the same chunk to both. The algorithm of the standard can make copies
// (cloneForBranch2), but tee() has no option for it.
// https://streams.spec.whatwg.org/#abstract-opdef-readablestreamdefaulttee
function teeBody(stream) {
    if (isByteStream(stream)) {
        return stream.tee();
    }

    const reader = stream.getReader();
    const finished = Promise.withResolvers();
    const open = new Set();
    const reasons = [];
    let reading = null;

    function pull() {
        reading ??= reader.read().then(({ done, value }) => {
            // First, because a branch that wants more asks for it during enqueue().
            reading = null;

            const chunks = [ value, open.size > 1 && value instanceof Uint8Array ? bufferClone(value) : value ];

            for (const branch of open) {
                if (done) {
                    branch.controller.close();
                } else {
                    branch.controller.enqueue(chunks.pop());
                }
            }
        });

        return reading;
    }

    const branches = [ 0, 1 ].map(i => {
        const branch = {};

        return new ReadableStream({
            start(controller) {
                branch.controller = controller;
                open.add(branch);
            },
            pull,
            // The stream is cancelled once nobody reads it any more.
            cancel(reason) {
                open.delete(branch);
                reasons[i] = reason;

                if (open.size === 0) {
                    finished.resolve(reader.cancel(reasons));
                }

                return finished.promise;
            },
        });
    });

    reader.closed.catch(error => {
        for (const { controller } of open) {
            controller.error(error);
        }
    }).then(finished.resolve);

    return branches;
}

// Tee a body for clone(): rewire the source to one branch of the tee and return
// the other for the clone (null when there is no body). Throws, per the WHATWG
// clone() steps, if the body was already consumed. The clone's body is a fresh
// ReadableStream, so it reports an unknown size (-1) unless copyBodySize()
// follows.
export function cloneBody(source) {
    const state = source[kBodyState];

    checkUsable(state);

    if (state.stream === null) {
        return null;
    }

    const [ mine, theirs ] = teeBody(state.stream);

    state.stream = mine;

    return theirs;
}

// Move the body of a Request to the one made from it, which leaves the source used.
export function moveBody(source, target) {
    const state = source[kBodyState];

    checkUsable(state);
    target[kBodyState] = { ...state };
    state.moved = true;
}

// Keep the size known when a Request is cloned. fetch() buffers a body of known size
// and can send it again after a redirect; one of unknown size it can't.
export function copyBodySize(source, target) {
    target[kBodyState].size = source[kBodyState].size;
}

// WHATWG Body mixin members, installed onto the Request and Response prototypes
// by mixinBody(). Each reads the per-instance state stored under kBodyState.
const bodyMixin = {
    get body() {
        return this[kBodyState].stream;
    },

    get bodyUsed() {
        return isUsed(this[kBodyState]);
    },

    get bodySize() {
        return this[kBodyState].size;
    },

    blob() {
        const mimeType = extractMimeType(this.headers);
        const type = mimeType ? serializeMimeType(mimeType) : '';

        return readBytes(this).then(bytes => new Blob([ bytes ], { type }));
    },

    arrayBuffer() {
        return readBytes(this).then(bytes => bytes.buffer);
    },

    bytes() {
        return readBytes(this);
    },

    text() {
        return readBytes(this).then(bytes => new TextDecoder().decode(bytes));
    },

    formData() {
        const contentType = this.headers.get('content-type') ?? '';

        if (/^multipart\/form-data/i.test(contentType)) {
            const boundary = getBoundary(contentType);

            if (!boundary) {
                return Promise.reject(new TypeError('Failed to parse body as FormData: missing multipart boundary'));
            }

            return readBytes(this).then(bytes => parseMultipart(bytes, boundary));
        }

        return this.text().then(decode);
    },

    json() {
        return this.text().then(JSON.parse);
    },
};

// Install the Body mixin members onto a Request/Response prototype as
// non-enumerable properties, matching normal prototype-method semantics.
export function mixinBody(prototype) {
    const descriptors = Object.getOwnPropertyDescriptors(bodyMixin);

    for (const descriptor of Object.values(descriptors)) {
        descriptor.enumerable = false;
    }

    Object.defineProperties(prototype, descriptors);
}

function decode(body) {
    const form = new FormData();

    body
        .trim()
        .split('&')
        .forEach(function(bytes) {
            if (bytes) {
                const split = bytes.split('=');
                const name = split.shift().replace(/\+/g, ' ');
                const value = split.join('=').replace(/\+/g, ' ');

                form.append(decodeURIComponent(name), decodeURIComponent(value));
            }
        });

    return form;
}

function getBoundary(contentType) {
    const match = /;\s*boundary=(?:"([^"]+)"|([^;]+))/i.exec(contentType);

    if (!match) {
        return null;
    }

    return (match[1] ?? match[2]).trim();
}

function indexOfBytes(haystack, needle, from) {
    const last = haystack.length - needle.length;

    outer: for (let i = from; i <= last; i++) {
        for (let j = 0; j < needle.length; j++) {
            if (haystack[i + j] !== needle[j]) {
                continue outer;
            }
        }

        return i;
    }

    return -1;
}

// Inverse of the escaping the multipart serializer applies to field names and
// filenames (see form-data.js _blob()).
function unescapeFieldName(value) {
    return value
        .replace(/%0A/gi, '\n')
        .replace(/%0D/gi, '\r')
        .replace(/%22/gi, '"');
}

function appendPart(form, headerText, content) {
    let name = null;
    let filename = null;
    let partType = null;

    for (const line of headerText.split('\r\n')) {
        const colon = line.indexOf(':');

        if (colon === -1) {
            continue;
        }

        const headerName = line.slice(0, colon).trim().toLowerCase();
        const headerValue = line.slice(colon + 1).trim();

        if (headerName === 'content-disposition') {
            const nameMatch = /;\s*name="([^"]*)"/i.exec(headerValue);
            const filenameMatch = /;\s*filename="([^"]*)"/i.exec(headerValue);

            if (nameMatch) {
                name = unescapeFieldName(nameMatch[1]);
            }

            if (filenameMatch) {
                filename = unescapeFieldName(filenameMatch[1]);
            }
        } else if (headerName === 'content-type') {
            partType = headerValue;
        }
    }

    if (name === null) {
        return;
    }

    if (filename === null) {
        form.append(name, new TextDecoder().decode(content));
    } else {
        const options = partType ? { type: partType } : {};

        form.append(name, new File([ content ], filename, options), filename);
    }
}

function parseMultipart(bytes, boundary) {
    const form = new FormData();
    const delimiter = new TextEncoder().encode('--' + boundary);
    const CRLFCRLF = [ 0x0d, 0x0a, 0x0d, 0x0a ];

    let pos = indexOfBytes(bytes, delimiter, 0);

    if (pos === -1) {
        return form;
    }

    pos += delimiter.length;

    while (true) {
        // Closing delimiter "--boundary--" terminates the body.
        if (bytes[pos] === 0x2d && bytes[pos + 1] === 0x2d) {
            break;
        }

        // Skip the CRLF that follows the delimiter.
        if (bytes[pos] === 0x0d && bytes[pos + 1] === 0x0a) {
            pos += 2;
        }

        const next = indexOfBytes(bytes, delimiter, pos);

        if (next === -1) {
            break;
        }

        // The delimiter is preceded by a CRLF that belongs to the framing.
        let end = next;

        if (bytes[end - 2] === 0x0d && bytes[end - 1] === 0x0a) {
            end -= 2;
        }

        // Split the part into headers and content at the blank line.
        const part = bytes.subarray(pos, end);
        const headerEnd = indexOfBytes(part, CRLFCRLF, 0);

        if (headerEnd !== -1) {
            const headerText = new TextDecoder().decode(part.subarray(0, headerEnd));
            const content = part.subarray(headerEnd + CRLFCRLF.length);

            appendPart(form, headerText, content);
        }

        pos = next + delimiter.length;
    }

    return form;
}
