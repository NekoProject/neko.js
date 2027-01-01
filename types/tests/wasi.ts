import { WASI } from 'neko:wasi';

declare const instance: WebAssembly.Instance;
const wasi = new WASI({ version: 'wasi_snapshot_preview1' });

declare const module: WebAssembly.Module;

new WebAssembly.Instance(module, wasi.getImportObject());

const { path_open, ...rest } = wasi.wasiImport;

new WebAssembly.Instance(module, { wasi_snapshot_preview1: { ...rest, fd_write: () => 0 } });
new WebAssembly.Instance(module, { wasi_snapshot_preview1: { fd_write: wasi.wasiImport.fd_write } });

const { fd_write } = wasi.wasiImport;

new WebAssembly.Instance(module, {
    wasi_snapshot_preview1: { ...rest, fd_write: (...args: unknown[]) => fd_write(...args) },
});

// @ts-expect-error
wasi.wasiImport = {};

const nothing: void = wasi.initialize(instance);
const exitCode: number = wasi.start(instance);

// @ts-expect-error
wasi.initialize();
// @ts-expect-error
const code: number = wasi.initialize(instance);
