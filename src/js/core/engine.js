import core from 'tjs:internal/core';

const engine = Object.create(null);

Object.defineProperty(engine, 'compile', {
    enumerable: true,
    configurable: false,
    writable: false,
    value: core.compile
});

Object.defineProperty(engine, 'serialize', {
    enumerable: true,
    configurable: false,
    writable: false,
    value: core.serialize
});

Object.defineProperty(engine, 'deserialize', {
    enumerable: true,
    configurable: false,
    writable: false,
    value: core.deserialize
});

Object.defineProperty(engine, 'evalBytecode', {
    enumerable: true,
    configurable: false,
    writable: false,
    value: core.evalBytecode
});

// Interface for the garbage collection
const gcState = {
    enabled: true,
    // Only used while disabled: the engine changes its own threshold after each automatic collection.
    threshold: undefined
};

Object.defineProperty(engine, 'gc', {
    enumerable: true,
    configurable: false,
    writable: false,
    value: {
        run: () => core.gc.run(),

        set enabled(value) {
            if (value && !gcState.enabled) {
                core.gc.setThreshold(gcState.threshold);
            } else if (!value && gcState.enabled) {
                gcState.threshold = core.gc.getThreshold();
                core.gc.setThreshold(-1);
            }

            gcState.enabled = value;
        },
        get enabled() {
            return gcState.enabled;
        },

        set threshold(value) {
            if (gcState.enabled) {
                core.gc.setThreshold(value);
            } else {
                gcState.threshold = value;
            }
        },
        get threshold() {
            return gcState.enabled ? core.gc.getThreshold() : gcState.threshold;
        },
    }
});

Object.defineProperty(engine, 'features', {
    enumerable: true,
    configurable: false,
    writable: false,
    value: Object.freeze(core.features)
});

Object.defineProperty(engine, 'versions', {
    enumerable: true,
    configurable: false,
    writable: false,
    value: Object.freeze(core.versions)
});

export default engine;
