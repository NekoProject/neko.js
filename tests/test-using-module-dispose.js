import assert from 'neko:assert';

import { log } from './helpers/using-module.js';

// The module has been evaluated, so its resources are disposed of.
assert.eq(log.join(), 'body c b a,dispose c,dispose b,dispose a');
