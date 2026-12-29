import core from 'tjs:internal/core';

// The classes written in JS that structured clone can copy. All runtimes evaluate this
// bundle, so an index here means the same class in the thread that gets a message.
const types = [];

// QuickJS calls these while it walks a message. They must not run user code, which could
// change the objects it is about to write. That rules out more than calling a method that
// a program can replace: for...of, push() and a saved slice() run user code as well.
core.setCloneFuncs(
    object => {
        // The last one first, because a File is a Blob too.
        for (let i = types.length - 1; i >= 0; i--) {
            const data = types[i].write(object);

            if (data !== undefined) {
                return { type: i, data };
            }
        }

        // Of a class that called core.markUncloneable(this). Nothing is written after this, so it
        // can run user code. Becomes a DataCloneError.
        throw new TypeError(`${object.constructor?.name ?? 'This'} object can't be cloned`);
    },
    ({ type, data }) => types[type].read(data)
);

/**
 * Let structured clone copy a class. Its constructor has to call core.markCloneable(this).
 *
 * @param {(object: object) => object | undefined} write returns the data of an object, or
 * undefined if it is of another class. Can throw a TypeError
 * @param {(data: object) => object} read makes an object from a copy of that data
 */
export function registerCloneable(write, read) {
    types.push({ write, read });
}
