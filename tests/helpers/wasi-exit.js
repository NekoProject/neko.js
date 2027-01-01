// Makes a WASI module call proc_exit(3) in the given way: `neko run wasi-exit.js <way> <returnOnExit>`.
import { WASI } from 'neko:wasi';

import { newCaller, newExiting } from './wasi-exit-modules.js';

const [ way, returnOnExit ] = neko.args.slice(3);
const wasi = new WASI({ version: 'wasi_snapshot_preview1', returnOnExit: returnOnExit === 'true' });
let instance;

function instantiate(options, callback = () => {}, wasi_snapshot_preview1 = wasi.wasiImport) {
    instance = new WebAssembly.Instance(newExiting(options), { wasi_snapshot_preview1, env: { callback } });

    return instance.exports;
}

const ways = {
    'export': () => instantiate().exit(),
    'table': () => instantiate().table.get(0)(),
    'initialize': () => {
        instantiate({ exitName: '_initialize' });
        wasi.initialize(instance);
    },
    'start function': () => instantiate({ startFunction: true }),
    'callback': () => instantiate({}, () => instance.exports.exit()).call(),
    'start': () => {
        instantiate({ exitName: '_start' });
        wasi.start(instance);
    },
    'start callback': () => {
        instantiate({ callName: '_start' }, () => instance.exports.exit());
        wasi.start(instance);
    },
    'from JS': () => {
        instantiate();
        wasi.initialize(instance);
        wasi.wasiImport.proc_exit(3);
    },
    'wrapped': () => {
        instantiate({}, undefined, { proc_exit: code => wasi.wasiImport.proc_exit(code) });
        wasi.initialize(instance);
        instance.exports.exit();
    },
    // Without JS between the two instances. The caller has no WASI itself.
    'other instance': () => new WebAssembly.Instance(newCaller('call'), { env: instantiate() }).exports.call(),
};

try {
    ways[way]();
} catch (e) {
    console.log(e.name);
} finally {
    console.log('end');
}
