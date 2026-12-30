import { early } from '../test-module-assign-import-early.js';

function nameOfError(fn) {
    try {
        fn();
    } catch (e) {
        return e.name;
    }
}

let assign;

try {
    early = 2;
} catch (e) {
    assign = e.name;
}

export const errors = {
    read: nameOfError(() => early),
    assign,
    assignInFunction: nameOfError(() => {
        early = 2;
    }),
};
