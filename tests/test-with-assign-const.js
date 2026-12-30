import assert from 'neko:assert';

const run = body => new Function('log', body)(value => {
    evaluated.push(value);

    return value;
});
let evaluated;

const programs = code => [
    `const x = 8; with ({}) { ${code} } return x;`,
    `const x = 8; with ({}) { (() => { ${code} })(); } return x;`,
    `with ({}) { const x = 8; ${code} return x; }`,
    `const x = 8; with ({ x: 1, [Symbol.unscopables]: { x: true } }) { ${code} } return x;`,
];

for (const assign of [ 'x = log(3);', 'x += log(3);', 'x &&= log(3);', '[ x = log(3) ] = [];' ]) {
    for (const source of programs(assign)) {
        evaluated = [];
        assert.throws(() => run(source), TypeError, source);
        assert.deepEqual(evaluated, [ 3 ], `the value is evaluated first: ${source}`);
    }
}

for (const assign of [ 'x ||= log(3);', 'x ??= log(3);' ]) {
    for (const source of programs(assign)) {
        evaluated = [];
        assert.eq(run(source), 8, source);
        assert.deepEqual(evaluated, [], source);
    }
}

assert.eq(run('const x = 8; const o = { x: 1 }; with (o) { x = 3; } return x + o.x;'), 11);
