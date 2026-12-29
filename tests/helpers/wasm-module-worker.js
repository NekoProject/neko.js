// Runs a module of the main thread, and sends it back.
self.onmessage = ({ data: { module } }) => {
    const { exports } = new WebAssembly.Instance(module);

    self.postMessage({ module, isModule: module instanceof WebAssembly.Module, result: exports.answer() });
};
