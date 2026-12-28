import rl, { c, createInterface, isColorSupported } from 'neko:readline';
import alias from 'tjs:readline';

const viaDefault: boolean = rl.isColorSupported();
const viaAlias: boolean = alias.isColorSupported();
const named: boolean = isColorSupported();
const property: boolean = rl.c.isColorSupported;

const sameFunctions: typeof rl = { c, createInterface, isColorSupported };

// @ts-expect-error
rl.isColorSupported().length;
// @ts-expect-error
rl.c.isColorSupported();
