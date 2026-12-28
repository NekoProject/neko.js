export {};

const file = await neko.readFile('data.bin');
new Response(file);
new Blob([file]);

const proc = neko.spawn(['true'], { stdout: 'pipe' });
const output = await proc.stdout!.bytes();
new Response(output);
new Blob([output]);

const named: neko.NonSharedUint8Array = file;
const exact: Uint8Array<ArrayBuffer> = output;
const wide: Uint8Array = file;

// @ts-expect-error
const text: string = file;
// @ts-expect-error
const shared: neko.NonSharedUint8Array = new Uint8Array(new SharedArrayBuffer(1));
