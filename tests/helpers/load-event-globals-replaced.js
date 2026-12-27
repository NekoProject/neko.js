addEventListener('load', () => console.log('load'));

globalThis.Event = class {};
globalThis.dispatchEvent = () => {
    throw new Error('not the original');
};

// Skips 'beforeunload', which needs the originals.
setTimeout(() => neko.exit(0), 1);
