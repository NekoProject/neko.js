import assert from 'neko:assert';

// Each round of a loop has variables of its own, also for the functions that a direct eval() returns. Here, the code that
// ends a round comes before the eval().
const continued = `
    const list = [];
    rounds: for (let i = 0; i < 3; i++) {
        const x = i;
        for (let first = true; ; first = false) {
            if (!first) {
                continue rounds;
            }
            list.push(eval('() => x'));
        }
    }
    result = list.map(f => f()).join();`;
const increment = `
    const list = [];
    for (let i = 0; i < 3; list.push(eval('() => i')), i++);
    result = list.map(f => f()).join();`;

let result;

// At the top level of a module
{
    const list = [];

    rounds: for (let i = 0; i < 3; i++) {
        const x = i;

        for (let first = true; ; first = false) {
            if (!first) {
                continue rounds;
            }

            list.push(eval('() => x'));
        }
    }

    assert.eq(list.map(f => f()).join(), '0,1,2');
}

for (const [ code, expected ] of [ [ continued, '0,1,2' ], [ increment, '1,2,3' ] ]) {
    eval(code);
    assert.eq(result, expected, `eval: ${code}`);

    eval(`(() => { ${code} })()`);
    assert.eq(result, expected, `function: ${code}`);

    (0, eval)(`{ let result; ${code} globalThis.result = result; }`);
    assert.eq(globalThis.result, expected, `indirect eval: ${code}`);

    const script = neko.spawn([ neko.exePath, 'eval', `let result; ${code} console.log(result);` ], { stdout: 'pipe' });

    assert.eq((await script.stdout.text()).trim(), expected, `script: ${code}`);
    await script.wait();
}
