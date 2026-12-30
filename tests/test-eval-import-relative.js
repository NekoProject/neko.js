// Code of eval() and new Function() imports from the directory of the module that calls them, as
// in Node.js, and not from the current directory.

import assert from 'neko:assert';

const expected = await import('./helpers/own-url.js');
const code = 'import("./helpers/own-url.js")';
const AsyncFunction = (async () => {}).constructor;
const GeneratorFunction = (function* () {}).constructor;

for (const [ name, load ] of Object.entries({
    'eval()': () => eval(code),
    'indirect eval()': () => (0, eval)(code),
    'new Function()': () => new Function(`return ${code}`)(),
    'Function()': () => Function(`return ${code}`)(),
    'default value of new Function()': () => new Function(`x = ${code}`, 'return x')(),
    'async function': () => new AsyncFunction(`return ${code}`)(),
    'generator function': () => new GeneratorFunction(`yield ${code}`)().next().value,
    'eval() called by a native function': () => [ code ].map(eval)[0],
    'eval() called by a native function that is written in JS': () => {
        const next = eval.bind(null, `globalThis.loaded = ${code}; ({ done: true })`);

        Iterator.zip([ { [Symbol.iterator]: () => ({ next }) } ]).next();

        return globalThis.loaded;
    },
    'bound eval()': () => eval.bind(null, code)(),
    'eval() in eval()': () => eval(`eval(${JSON.stringify(code)})`),
    'new Function() in indirect eval()': () => (0, eval)(`new Function(${JSON.stringify(`return ${code}`)})()`),
    'function in eval()': () => eval(`() => ${code}`)(),
    'class in eval()': () => eval(`(class { static x = ${code}; })`).x,
    'eval() that imports later': () => eval(`(async () => { await null; return ${code}; })()`),
    'eval() after await': async () => {
        await null;

        return eval(code);
    },
})) {
    const actual = await load().catch(String);

    assert.ok(actual === expected, `${name}: ${typeof actual === 'string' ? actual : 'another module'}`);
}
