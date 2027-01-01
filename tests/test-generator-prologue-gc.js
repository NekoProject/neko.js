import assert from 'neko:assert';

// The parameters of a generator are evaluated before the generator object exists. What refers to them has to keep the
// generator alive all the same, or it reads freed memory after a garbage collection.
const collect = async () => {
    await new Promise(resolve => setTimeout(resolve));
    neko.engine.gc.run();
};

for (const constructor of [ function* () {}.constructor, async function* () {}.constructor ]) {
    for (const [ parameters, body, read ] of [
        [ 'self, keep', 'keep(arguments); yield;', kept => kept[0] ],
        [ 'self, keep, { [keep(() => self)]: a }', 'yield;', kept => kept() ],
        [ 'self, keep, { a = keep(() => self) }', 'yield;', kept => kept() ],
        [ 'self, keep, { a = keep(() => arguments) }', 'yield;', kept => kept()[0] ],
    ]) {
        let kept;
        const ref = (function () {
            const self = {};

            self.generator = constructor(parameters, body)(self, value => {
                kept = value;
            }, {});
            self.generator.next();

            return new WeakRef(self);
        })();

        await collect();
        assert.ok(ref.deref(), `(${parameters}) { ${body} }`);
        assert.eq(read(kept), ref.deref(), `(${parameters}) { ${body} }`);

        // Nothing stays alive without them.
        kept = null;
        await collect();
        assert.eq(ref.deref(), undefined, `(${parameters}) { ${body} } is collected`);
    }
}
