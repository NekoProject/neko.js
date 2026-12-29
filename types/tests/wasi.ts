import { WASI } from 'neko:wasi';

declare const instance: WebAssembly.Instance;
const wasi = new WASI({ version: 'wasi_snapshot_preview1' });

const nothing: void = wasi.initialize(instance);
const exitCode: number = wasi.start(instance);

// @ts-expect-error
wasi.initialize();
// @ts-expect-error
const code: number = wasi.initialize(instance);
