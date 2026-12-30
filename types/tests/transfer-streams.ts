export {};

const rs = new ReadableStream<string>(), ws = new WritableStream<string>(), ts = new TransformStream<string, number>();
structuredClone({ rs, ws, ts }, { transfer: [ rs, ws, ts ] });
new MessageChannel().port1.postMessage(rs, [ rs ]);
new Worker('x').postMessage(ts, { transfer: [ ts ] });
