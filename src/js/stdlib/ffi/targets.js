// What the addresses that JS writes into bytes for C point at. An address is a number to
// the GC, so without this the string behind a `char *` could be collected while C still
// holds the pointer.

// Maps an ArrayBuffer to the objects that its addresses point at, as an object keyed by
// the offset of the address. An address that is overwritten lets go of its target, or a
// struct that is packed into the same bytes over and over would keep all of them.
const targetsOf = new WeakMap();

export function retain(buffer, offset, target) {
    let targets = targetsOf.get(buffer);

    if (!targets) {
        targets = { __proto__: null };
        targetsOf.set(buffer, targets);
    }

    targets[offset] = target;
}

export function release(buffer, offset) {
    const targets = targetsOf.get(buffer);

    if (targets) {
        delete targets[offset];
    }
}

// Copies `bytes` to an offset of another Uint8Array, along with what they keep alive.
export function copyBytes(destination, offset, bytes) {
    destination.set(bytes, offset);

    const targets = targetsOf.get(bytes.buffer);

    if (targets) {
        for (const key of Object.keys(targets)) {
            const at = key - bytes.byteOffset;

            if (at >= 0 && at < bytes.length) {
                retain(destination.buffer, destination.byteOffset + offset + at, targets[key]);
            }
        }
    }
}

// Whether an address in the buffer points at memory that JS allocated.
export function pointsIntoJS(buffer) {
    return Object.values(targetsOf.get(buffer) ?? {}).some(target => target instanceof Uint8Array);
}
