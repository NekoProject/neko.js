import assert from 'neko:assert';

// Like the constructor itself, code in a direct eval() can't use `this` before super() has returned.
const construct = (parameters, body) => new Function(`
    return new (class extends Object { constructor(${parameters}) { ${body} } })();
`)();

for (const parameters of [ '', 'x = 1', '{ x } = {}' ]) {
    for (const body of [
        'eval("this"); super();',
        'eval("typeof this"); super();',
        'eval("() => this")(); super();',
        'eval("eval(\'this\')"); super();',
        'const get = () => eval("this"); get(); super();',
        'super(); eval("super()");',
    ]) {
        assert.throws(() => construct(parameters, body), ReferenceError, `(${parameters}) { ${body} }`);
    }

    for (const body of [
        'super(); this.same = eval("this") === this;',
        'eval("super()"); this.same = true;',
        'const get = () => eval("this"); super(); this.same = get() === this;',
    ]) {
        assert.ok(construct(parameters, body).same, `(${parameters}) { ${body} }`);
    }
}

assert.throws(() => construct('x = eval("this")', 'super();'), ReferenceError);
assert.throws(() => construct('get = () => eval("this")', 'get(); super();'), ReferenceError);
assert.ok(construct('get = () => eval("this")', 'super(); this.same = get() === this;').same);
