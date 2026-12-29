import assert from 'neko:assert';
import path from 'neko:path';

// A getter inside the message changes the object or the Map that postMessage() is copying. The receiver
// gets the properties or records from before.

function listThat(change) {
    return Object.defineProperty([ 0 ], 0, {
        enumerable: true,
        get() {
            for (let i = 0; i < 200; i++) {
                change(`new${i}`, { i });
            }

            return 'read';
        }
    });
}

function newObject() {
    const object = {
        list: listThat((key, value) => {
            delete object.list;
            object[key] = value;
        }),
        b: 'x',
        c: { n: 1 }
    };

    return object;
}

function newMap() {
    let cleared = false;
    const map = new Map([
        [ 'list', listThat((key, value) => {
            if (!cleared) {
                map.clear();
                cleared = true;
            }

            map.set(key, value);
        }) ],
        [ 'b', 'x' ],
        [ { key: 1 }, { n: 1 } ]
    ]);

    return map;
}

function send(sender, receiver, message) {
    const { promise, resolve, reject } = Promise.withResolvers();
    const timer = setTimeout(() => reject(new Error('timeout')), 30000);

    receiver.onmessage = e => resolve(e.data);
    receiver.onmessageerror = () => reject(new Error('messageerror'));
    sender.postMessage(message);

    return promise.finally(() => clearTimeout(timer));
}

const { port1, port2 } = new MessageChannel();
const broadcast1 = new BroadcastChannel('getter-changes-message');
const broadcast2 = new BroadcastChannel('getter-changes-message');
const worker = new Worker(path.join(import.meta.dirname, 'helpers', 'worker-echo.js'));

try {
    for (const [ name, sender, receiver ] of [
        [ 'MessagePort', port1, port2 ],
        [ 'BroadcastChannel', broadcast1, broadcast2 ],
        [ 'Worker', worker, worker ]
    ]) {
        const object = newObject();
        const [ objectCopy, afterObject ] = await send(sender, receiver, [ object, 'after' ]);

        assert.eq(objectCopy, { list: [ 'read' ], b: 'x', c: { n: 1 } }, `${name}: properties of the object`);
        assert.eq(afterObject, 'after', `${name}: the value after the object`);
        assert.eq(Object.keys(object).length, 202, `${name}: the getter changed the object`);

        const map = newMap();
        const [ mapCopy, afterMap ] = await send(sender, receiver, [ map, 'after' ]);

        assert.eq(
            [ ...mapCopy ],
            [ [ 'list', [ 'read' ] ], [ 'b', 'x' ], [ { key: 1 }, { n: 1 } ] ],
            `${name}: records of the Map`
        );
        assert.eq(afterMap, 'after', `${name}: the value after the Map`);
        assert.eq(map.size, 200, `${name}: the getter changed the Map`);
    }
} finally {
    port1.close();
    port2.close();
    broadcast1.close();
    broadcast2.close();
    worker.terminate();
}
