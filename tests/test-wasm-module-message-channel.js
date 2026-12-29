import assert from 'neko:assert';
import bytes from './wasm/answer.wasm' with { type: 'bytes' };

// A module arrives through a MessagePort and a BroadcastChannel, where two channels get it.

const module = new WebAssembly.Module(bytes);
const { port1, port2 } = new MessageChannel();
const sender = new BroadcastChannel('wasm-module');
const receivers = [ new BroadcastChannel('wasm-module'), new BroadcastChannel('wasm-module') ];
const timer = setTimeout(() => {
    throw new Error('timeout');
}, 30000);

const received = [ port2, ...receivers ].map(target => new Promise((resolve, reject) => {
    target.onmessage = e => resolve(e.data);
    target.onmessageerror = () => reject(new Error('messageerror'));
}));

port1.postMessage(module);
sender.postMessage(module);

for (const copy of await Promise.all(received)) {
    assert.ok(copy instanceof WebAssembly.Module);
    assert.is(new WebAssembly.Instance(copy).exports.answer(), 42);
}

clearTimeout(timer);
port1.close();
port2.close();
sender.close();
receivers.forEach(channel => channel.close());
