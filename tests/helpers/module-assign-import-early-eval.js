import early, { early as named, renamed } from '../test-module-assign-import-early-eval.js';

// Called before `own` is initialized, and before the module of the imports runs.
function errorsOf(name, read) {
    const assign = `${name} = 3`;
    const ways = {
        [assign]: () => eval(assign),
        [`${assign}, in an arrow function`]: () => eval(`(() => { ${assign}; })()`),
        [`${assign}, in a class`]: () => eval(`new (class { x = (${assign}); })()`),
        [`${assign}, in another eval()`]: () => eval(`eval('${assign}')`),
        [`${assign}, in another eval() in a function`]: () => eval(`(function () { eval('${assign}'); })()`),
        [`[ ${name} ] = [ 3 ]`]: () => eval(`[ ${name} ] = [ 3 ]`),
        [`for (${name} of [ 3 ])`]: () => eval(`for (${name} of [ 3 ]);`),
    };

    try {
        read();
        throw new Error(`${name} is initialized already`);
    } catch (e) {
        if (!(e instanceof ReferenceError)) {
            throw e;
        }
    }

    return Object.fromEntries(Object.entries(ways).map(([ code, run ]) => {
        try {
            run();
        } catch (e) {
            return [ code, e.name ];
        }

        return [ code, 'no error' ];
    }));
}

export const importedErrors = {
    ...errorsOf('early', () => early),
    ...errorsOf('named', () => named),
    ...errorsOf('renamed', () => renamed),
};

export const ownErrors = errorsOf('own', () => own);

const own = 1;
