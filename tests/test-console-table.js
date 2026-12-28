import assert from 'neko:assert';

const lines = [];
const { table } = neko.createConsole({ printer: (_level, args) => lines.push(...args) });

function check(args, expected) {
    lines.length = 0;
    table(...args);
    assert.deepEqual(lines, [ expected.join('\n') ]);
}

// Falsy values are shown, only a missing property leaves its cell empty.
check([ [ { count: 0, ok: false }, { count: 1, ok: true } ] ], [
    '┌─────────┬───────┬───────┐',
    '│ (index) │ count │ ok    │',
    '├─────────┼───────┼───────┤',
    '│ 0       │ 0     │ false │',
    '│ 1       │ 1     │ true  │',
    '└─────────┴───────┴───────┘'
]);

check([ [ { a: null, b: undefined, c: '' }, { a: NaN, b: 0n } ] ], [
    '┌─────────┬──────┬───────────┬────┐',
    '│ (index) │ a    │ b         │ c  │',
    '├─────────┼──────┼───────────┼────┤',
    '│ 0       │ null │ undefined │ \'\' │',
    '│ 1       │ NaN  │ 0n        │    │',
    '└─────────┴──────┴───────────┴────┘'
]);

// Rows that are not objects are shown in a column of their own.
check([ [ 5, 6 ] ], [
    '┌─────────┬────────┐',
    '│ (index) │ Values │',
    '├─────────┼────────┤',
    '│ 0       │ 5      │',
    '│ 1       │ 6      │',
    '└─────────┴────────┘'
]);

check([ { x: 0, y: { a: false }, z: null } ], [
    '┌─────────┬───────┬────────┐',
    '│ (index) │ a     │ Values │',
    '├─────────┼───────┼────────┤',
    '│ x       │       │ 0      │',
    '│ y       │ false │        │',
    '│ z       │       │ null   │',
    '└─────────┴───────┴────────┘'
]);

// A property named like that column does not share it.
check([ [ { Values: 1 }, 2 ] ], [
    '┌─────────┬────────┬────────┐',
    '│ (index) │ Values │ Values │',
    '├─────────┼────────┼────────┤',
    '│ 0       │ 1      │        │',
    '│ 1       │        │ 2      │',
    '└─────────┴────────┴────────┘'
]);

check([ [ { f() {} }.f, 1 ] ], [
    '┌─────────┬────────┐',
    '│ (index) │ Values │',
    '├─────────┼────────┤',
    '│ 0       │        │',
    '│ 1       │ 1      │',
    '└─────────┴────────┘'
]);

// The properties argument decides alone which columns there are.
check([ [ { a: 0, b: 1 }, { b: 2 }, 5, null ], [ 'a' ] ], [
    '┌─────────┬───┐',
    '│ (index) │ a │',
    '├─────────┼───┤',
    '│ 0       │ 0 │',
    '│ 1       │   │',
    '│ 2       │   │',
    '│ 3       │   │',
    '└─────────┴───┘'
]);
