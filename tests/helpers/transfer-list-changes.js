// The program must not crash, whatever the native code reads. postMessage() may throw.
const { port1, port2 } = new MessageChannel();

// Says that it is empty first, and then has something else each time.
for (const type of [ 0, 1, 2, 3, 1000 ]) {
    const elements = [ {}, type, null, new ArrayBuffer(1) ];
    let reads = 0;
    const list = new Proxy([], {
        get(target, key, receiver) {
            switch (key) {
                case 'length': return reads++ === 0 ? 0 : 1;
                case '0': return elements.shift();
                default: return Reflect.get(target, key, receiver);
            }
        }
    });

    attempt(() => port1.postMessage(1, list));
    attempt(() => port1.postMessage(1, { transfer: list }));
}

// The lists that neko itself makes are not what it expects either: one element of them is wrong.
const { push } = Array.prototype;

function attemptWith(element, at, fn) {
    let calls = 0;

    Array.prototype.push = function(...args) {
        return Reflect.apply(push, this, calls++ === at ? [ element ] : args);
    };

    const result = attempt(fn);

    Array.prototype.push = push;

    return result;
}

for (const element of [ undefined, 0, 1, 3, 2 ** 31 ]) {
    for (let at = 0; at < 14; at++) {
        attemptWith(element, at, () => {
            return structuredClone(1, { transfer: [ new TransformStream(), new MessageChannel().port1 ] });
        });
    }
}

// 3 stands for a TransformStream, which is made of the next two elements. Here are none.
for (let at = 0; at < 4; at++) {
    const stream = new ReadableStream();

    if (attemptWith(3, at, () => structuredClone(stream, { transfer: [ stream ] })) instanceof TransformStream) {
        console.log('a TransformStream without sides');
    }
}

function attempt(fn) {
    try {
        return fn();
    } catch {
        // Which error it is doesn't matter.
    }
}

port1.close();
port2.close();
console.log('done');
neko.exit(0);
