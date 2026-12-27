const weakRefs = new WeakMap();

/**
 * Get the WeakRef of an object. There is only one for each: QuickJS keeps the weak
 * references to an object in a linked list, and dropping one searches that list.
 * @param {object} object The object.
 * @returns {WeakRef} Its WeakRef.
 */
export function weakRefTo(object) {
    let ref = weakRefs.get(object);

    if (!ref) {
        ref = new WeakRef(object);
        weakRefs.set(object, ref);
    }

    return ref;
}

/**
 * A set of objects, in the order they were added, which does not keep them alive.
 */
export class WeakObjects {
    #refs = new Set();
    #sweepAt = 16;

    add(object) {
        if (this.#refs.size >= this.#sweepAt) {
            this.#sweep();
        }

        this.#refs.add(weakRefTo(object));
    }

    delete(object) {
        this.#refs.delete(weakRefTo(object));
    }

    /**
     * @returns {object[]} The objects that are still alive.
     */
    alive() {
        const objects = [];

        for (const ref of this.#refs) {
            const object = ref.deref();

            if (object) {
                objects.push(object);
            }
        }

        return objects;
    }

    // Waiting until the set has doubled keeps add() cheap, and the set in proportion
    // to the objects that are alive.
    #sweep() {
        for (const ref of this.#refs) {
            if (!ref.deref()) {
                this.#refs.delete(ref);
            }
        }

        this.#sweepAt = Math.max(16, this.#refs.size * 2);
    }
}
